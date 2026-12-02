import { randomUUID } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	artifactLinks,
	artifacts,
	conversations,
	projectKnowledgeLinks,
	projects,
} from "$lib/server/db/schema";
import { buildConversationContextScopeCondition } from "$lib/server/services/conversation-scope";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import {
	getConversationProjectId,
	getProject,
} from "$lib/server/services/projects";
import type { ArtifactKind } from "$lib/shared/artifacts/kinds";
import {
	getLogicalDocumentForArtifact,
	safeStem,
	toCanonicalLinkedContextSource,
} from "./store";
import {
	buildArtifactCanonicalOwnershipCondition,
	getArtifactOwnershipScope,
} from "./store/core";
import type { ArtifactType, KnowledgeDocumentItem } from "./types";

/**
 * Project files (Workspaces feature 1, Slice E): which ordinary Library
 * Documents a project knows about.
 *
 * A link is a link. Linking copies nothing, unlinking deletes nothing, and no
 * code path in this module ever writes to `artifacts` other than to read it —
 * a project file is the library's document, with the library's bytes, and the
 * only thing that changes when it is linked is that the project's chats are
 * told it exists.
 *
 * Ownership is checked on every write against the knowledge boundary's own
 * scope, never against a bare `artifacts.id` lookup, and every read joins
 * `projects` on the caller's id — so "somebody else's project" is structurally
 * incapable of producing a row rather than remembered to be checked.
 */

export interface ProjectKnowledgeItem {
	artifactId: string;
	name: string;
	mimeType: string | null;
	type: ArtifactType;
	/**
	 * `null` for a document whose size was never recorded. Deliberately not
	 * defaulted to 0: the Files modal prints an em dash for an unknown size, and
	 * "0 B" would be a claim the library cannot make.
	 */
	sizeBytes: number | null;
	/** Unix seconds, when the link was added — this is the "Added" column. */
	linkedAt: number;
	summary: string | null;
	/**
	 * Set on a Document, an App or a Canvas (the artifact family, never a file or
	 * Slides) and on nothing else: the kind the row's own metadata names, which
	 * the UI turns into its word. A bundle row is a file unless this says it is
	 * one of these.
	 */
	artifactKind?: ArtifactKind;
	/** The chat that made it, when it has one. Family rows only. */
	sourceConversationId?: string | null;
	/** That chat's title, for the row's "from “…”" line. Family rows only. */
	sourceConversationTitle?: string | null;
	/**
	 * Whether a project link row puts this in the bundle. Family rows only: a
	 * Document made in one of the project's chats is in the bundle through that
	 * chat and has no link to remove, so the row offers no unlink. Absent on a
	 * file, which is in the bundle through its link and nothing else.
	 */
	linked?: boolean;
}

export class ProjectKnowledgeError extends Error {
	constructor(
		message: string,
		public readonly status: number,
		public readonly code: "project_not_found" | "artifact_not_owned",
	) {
		super(message);
		this.name = "ProjectKnowledgeError";
	}
}

export function isProjectKnowledgeError(
	error: unknown,
): error is ProjectKnowledgeError {
	return (
		error instanceof ProjectKnowledgeError ||
		(typeof error === "object" &&
			error !== null &&
			"name" in error &&
			(error as { name?: unknown }).name === "ProjectKnowledgeError")
	);
}

interface LinkRow {
	artifactId: string;
	createdAt: Date;
}

interface OwnedArtifactRow {
	id: string;
	type: string;
	name: string;
	mimeType: string | null;
	sizeBytes: number | null;
	summary: string | null;
	conversationId: string | null;
	updatedAt: Date;
}

/**
 * One linked document, resolved: the display row the library would show, the
 * artifact retrieval actually returns for it, and the link that joined them.
 */
interface ResolvedProjectDocument {
	displayId: string;
	/** The normalized artifact, when the document has one. */
	normalizedId: string | null;
	display: OwnedArtifactRow;
	summary: string | null;
	linkedAt: number;
}

/**
 * The project's link rows, and only the caller's.
 *
 * The join is the ownership check, not a convenience: a link row can only come
 * back through a project whose `user_id` is the caller's, so guessing somebody
 * else's project id yields no rows at all. A project that does not exist, is
 * not the caller's, or simply has no files are the same answer here — an empty
 * list — on purpose, and the API layer is where a 404 is distinguished.
 */
async function readOwnedLinkRows(
	userId: string,
	projectId: string,
): Promise<LinkRow[]> {
	return db
		.select({
			artifactId: projectKnowledgeLinks.artifactId,
			createdAt: projectKnowledgeLinks.createdAt,
		})
		.from(projectKnowledgeLinks)
		.innerJoin(
			projects,
			and(
				eq(projects.id, projectKnowledgeLinks.projectId),
				eq(projects.userId, userId),
			),
		)
		.where(
			and(
				eq(projectKnowledgeLinks.userId, userId),
				eq(projectKnowledgeLinks.projectId, projectId),
			),
		);
}

/**
 * The upload pipeline's `derived_from` links, in both directions, for the given
 * artifact ids.
 *
 * A link is stored against the document's *display* artifact — the row the
 * library shows, with the real file name, type and size — while retrieval
 * returns the normalized artifact. Both directions are needed: to canonicalise
 * an id on the way in (a caller may well hold the normalized one), and to reach
 * the normalized row on the way out.
 */
async function readDerivedSiblings(
	userId: string,
	artifactIds: string[],
): Promise<{
	normalizedToSource: Map<string, string>;
	sourceToNormalized: Map<string, string>;
}> {
	const normalizedToSource = new Map<string, string>();
	const sourceToNormalized = new Map<string, string>();
	if (artifactIds.length === 0)
		return { normalizedToSource, sourceToNormalized };

	const rows = await db
		.select({
			normalizedId: artifactLinks.artifactId,
			sourceId: artifactLinks.relatedArtifactId,
		})
		.from(artifactLinks)
		.where(
			and(
				eq(artifactLinks.userId, userId),
				or(
					inArray(artifactLinks.artifactId, artifactIds),
					inArray(artifactLinks.relatedArtifactId, artifactIds),
				),
				eq(artifactLinks.linkType, "derived_from"),
			),
		);

	for (const row of rows) {
		if (!row.sourceId) continue;
		normalizedToSource.set(row.normalizedId, row.sourceId);
		sourceToNormalized.set(row.sourceId, row.normalizedId);
	}

	return { normalizedToSource, sourceToNormalized };
}

/**
 * The rows among `artifactIds` the user can actually reach, through the
 * knowledge boundary's canonical ownership scope.
 *
 * This is the read half of the ownership rule: a link row is not a grant, so a
 * document that has since been deleted, moved into another user's hands, or
 * left only inside an incognito chat simply stops resolving — the caller sees
 * one fewer file rather than somebody else's document.
 */
async function readOwnedArtifactRows(
	userId: string,
	artifactIds: string[],
): Promise<Map<string, OwnedArtifactRow>> {
	if (artifactIds.length === 0) return new Map();

	const ownershipScope = await getArtifactOwnershipScope(userId);
	const rows = await db
		.select({
			id: artifacts.id,
			type: artifacts.type,
			name: artifacts.name,
			mimeType: artifacts.mimeType,
			sizeBytes: artifacts.sizeBytes,
			summary: artifacts.summary,
			conversationId: artifacts.conversationId,
			updatedAt: artifacts.updatedAt,
		})
		.from(artifacts)
		.where(
			and(
				buildArtifactCanonicalOwnershipCondition({ userId, ownershipScope }),
				inArray(artifacts.id, artifactIds),
			),
		);

	return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The one resolution both reads share: link rows in, display documents out.
 *
 * Two links that resolve to the same document — one through the source row and
 * one through its normalized artifact — collapse into one entry, because the
 * library shows one document and so must this.
 */
async function resolveProjectDocuments(
	userId: string,
	projectId: string,
): Promise<ResolvedProjectDocument[]> {
	const linkRows = await readOwnedLinkRows(userId, projectId);
	if (linkRows.length === 0) return [];

	const linkedIds = [...new Set(linkRows.map((row) => row.artifactId))];
	const { normalizedToSource, sourceToNormalized } = await readDerivedSiblings(
		userId,
		linkedIds,
	);
	const owned = await readOwnedArtifactRows(userId, [
		...new Set([
			...linkedIds,
			...normalizedToSource.keys(),
			...sourceToNormalized.values(),
		]),
	]);

	const resolved: ResolvedProjectDocument[] = [];
	const seenDisplayIds = new Set<string>();

	for (const linkRow of linkRows) {
		const displayId =
			normalizedToSource.get(linkRow.artifactId) ?? linkRow.artifactId;
		const display = owned.get(displayId);
		if (!display) continue;
		if (seenDisplayIds.has(displayId)) continue;
		seenDisplayIds.add(displayId);

		const normalizedId = normalizedToSource.has(linkRow.artifactId)
			? linkRow.artifactId
			: (sourceToNormalized.get(displayId) ?? null);
		const normalized = normalizedId ? owned.get(normalizedId) : undefined;

		resolved.push({
			displayId,
			normalizedId: normalized ? normalizedId : null,
			display,
			// The normalized artifact carries the summary the pipeline wrote for
			// this document; the source row's own summary is the fallback, exactly
			// as the library's logical-document row prefers it.
			summary: normalized?.summary ?? display.summary,
			linkedAt: Math.floor(linkRow.createdAt.getTime() / 1000),
		});
	}

	return resolved;
}

/**
 * Name order, case-insensitively, with the link as the tie-break.
 *
 * One order, shared by the Files modal, the prompt section and the read
 * targets, so the list is stable turn over turn and the model's prefix cache
 * keeps matching. Generic over the three fields it reads: the read targets are
 * the same list in a different shape. Exported for the bundle, which merges
 * what the project's chats made into the files and must not order them twice.
 */
export function sortProjectKnowledgeItems<
	T extends { name: string; linkedAt: number; artifactId: string },
>(items: T[]): T[] {
	return items.sort(
		(left, right) =>
			left.name.localeCompare(right.name, "en", { sensitivity: "base" }) ||
			right.linkedAt - left.linkedAt ||
			left.artifactId.localeCompare(right.artifactId),
	);
}

/**
 * The project's FILES: the library documents it is linked to, and nothing the
 * artifact family made.
 *
 * This is the list a turn reads — the prompt section and the file-name
 * mentions — so it stays to what can be served as context. A Document, an App
 * or a Canvas is a row of the same table, and a link can name one, but the
 * mention path hands its candidates to the linked-source check, which refuses
 * anything that is not prompt-ready with a 409 that fails the turn: a family
 * row is never prompt-ready as a linked source (it has no normalized sibling),
 * so listing one here would turn "the user said its name" into a failed
 * message. The bundle the person sees — files and what the chats made — is
 * `listProjectBundle` in the artifacts service, which builds on this list.
 */
export async function listProjectKnowledge(params: {
	userId: string;
	projectId: string;
}): Promise<ProjectKnowledgeItem[]> {
	const resolved = await resolveProjectDocuments(
		params.userId,
		params.projectId,
	);

	return sortProjectKnowledgeItems(
		resolved
			.filter((document) => document.display.type !== "artifact")
			.map((document) => ({
				artifactId: document.displayId,
				name: document.display.name,
				mimeType: document.display.mimeType,
				type: document.display.type as ArtifactType,
				sizeBytes: document.display.sizeBytes,
				linkedAt: document.linkedAt,
				summary: document.summary,
			})),
	);
}

/**
 * The project's link rows as they are: the id each names and when it was
 * linked, whatever it names. Only the caller's own links, through the same
 * project join every read here uses.
 *
 * It exists for the bundle, which has to tell an item the person put there
 * (a link) from one that is there because its chat is in the project, and
 * which dates a linked item by its link. It does not check what a link names
 * — that is the reader's scope, applied where the row is read.
 */
export async function listProjectLinks(params: {
	userId: string;
	projectId: string;
}): Promise<{ artifactId: string; linkedAt: number }[]> {
	const rows = await readOwnedLinkRows(params.userId, params.projectId);
	return rows.map((row) => ({
		artifactId: row.artifactId,
		linkedAt: Math.floor(row.createdAt.getTime() / 1000),
	}));
}

/**
 * Every artifact id the project's files answer to, each keyed to the file it
 * belongs to — the file's display id.
 *
 * An uploaded document answers to two ids: the display artifact the library
 * shows, and the normalized artifact it was derived from, which is the row
 * retrieval and the read tool actually return. Both are here, and both map to
 * the same file, so a caller holding either id reaches the same document.
 */
async function readProjectArtifactDocumentIds(
	userId: string,
	projectId: string,
): Promise<Map<string, string>> {
	const resolved = await resolveProjectDocuments(userId, projectId);

	const documentIdByArtifactId = new Map<string, string>();
	for (const document of resolved) {
		documentIdByArtifactId.set(document.displayId, document.displayId);
		if (document.normalizedId) {
			documentIdByArtifactId.set(document.normalizedId, document.displayId);
		}
	}

	return documentIdByArtifactId;
}

/**
 * The ids only: the retrieval boost needs them without the metadata.
 *
 * Both the display artifact and the normalized artifact a document was derived
 * from are returned, because retrieval returns the normalized row for an
 * uploaded document — a boost that named only the source row would never fire.
 */
export async function listProjectKnowledgeArtifactIds(params: {
	userId: string;
	projectId: string;
}): Promise<string[]> {
	const documentIdByArtifactId = await readProjectArtifactDocumentIds(
		params.userId,
		params.projectId,
	);

	return [...documentIdByArtifactId.keys()].sort();
}

/**
 * The conversation's project, its name and the files it knows — the shape the
 * evidence step stamps and counts project evidence with. `null` when the
 * conversation is in no project at all, so a turn outside a project stops at
 * one lookup.
 *
 * The files ride as a map from every id they answer to onto the file itself
 * (see `readProjectArtifactDocumentIds`), because the count is of files, not of
 * ids: a turn that reached one document through both of its ids read one file.
 *
 * Ownership rides the same joins everything else in this module uses: the
 * project is read through `projects.userId` for the caller, so a project that is
 * not theirs reads as no project rather than as a project with no files.
 */
export async function resolveConversationProjectFiles(params: {
	userId: string;
	conversationId: string;
}): Promise<{
	projectId: string;
	projectName: string;
	documentIdByArtifactId: Map<string, string>;
} | null> {
	const projectId = await getConversationProjectId(
		params.userId,
		params.conversationId,
	);
	if (!projectId) return null;

	const project = await getProject(params.userId, projectId);
	if (!project) return null;

	return {
		projectId,
		projectName: project.name,
		documentIdByArtifactId: await readProjectArtifactDocumentIds(
			params.userId,
			projectId,
		),
	};
}

export interface ProjectKnowledgeContentTarget {
	/** The name the user sees, and the one a turn may ask for. */
	name: string;
	displayArtifactId: string;
	/**
	 * Where the text lives: the normalized artifact when the upload pipeline
	 * made one, because that is the row an extraction wrote, and the display
	 * row itself when the document was never normalized.
	 */
	contentArtifactId: string;
	conversationId: string | null;
	updatedAt: Date;
}

/**
 * The project's files as read targets, for `read_generated_file`.
 *
 * A name list in the same order as everything else the project shows, with the
 * id whose text answers for each name. Same ownership and incognito scope as
 * `listProjectKnowledge`: a link row is not a grant, and a document that has
 * since become unreachable simply stops being a target.
 */
export async function listProjectKnowledgeContentTargets(params: {
	userId: string;
	projectId: string;
}): Promise<ProjectKnowledgeContentTarget[]> {
	const resolved = await resolveProjectDocuments(
		params.userId,
		params.projectId,
	);

	// The order keys ride along through the sort and are not part of the
	// target: the Files modal and the prompt section must list the project in
	// the same order a turn reads it.
	const targets: (ProjectKnowledgeContentTarget & {
		artifactId: string;
		linkedAt: number;
	})[] = resolved.map((document) => ({
		artifactId: document.displayId,
		linkedAt: document.linkedAt,
		name: document.display.name,
		displayArtifactId: document.displayId,
		contentArtifactId: document.normalizedId ?? document.displayId,
		conversationId: document.display.conversationId,
		updatedAt: document.display.updatedAt,
	}));

	return sortProjectKnowledgeItems(targets);
}

/**
 * The shortest stem a mention may match on. The same floor the read tool puts
 * on a "contains" needle, for the same reason: `re` matching half the words in
 * a sentence is not somebody naming a file.
 */
const MIN_MENTION_STEM_LENGTH = 3;

/**
 * Is this file's name something the message says?
 *
 * The whole name, or its stem — a library document's name usually carries the
 * extension the user would not type ("the Wien itinerary.pdf" is asked for as
 * "the Wien itinerary"). Deliberately NOT a word-overlap score: a loose matcher
 * would make an ordinary turn look like a request for a file, and a mentioned
 * file that is not prompt-ready fails the turn with the same 409 an attached
 * one does. A mention has to be something the user actually said.
 */
function isFileMentionedInMessage(message: string, fileName: string): boolean {
	const haystack = message.trim().toLowerCase();
	const name = fileName.trim().toLowerCase();
	if (!haystack || !name) return false;
	if (haystack.includes(name)) return true;

	const stem = safeStem(fileName).trim().toLowerCase();
	return (
		stem.length >= MIN_MENTION_STEM_LENGTH &&
		stem !== name &&
		haystack.includes(stem)
	);
}

/**
 * The project files whose name the message says, as linked-context-source
 * candidates.
 *
 * Candidates only: this resolves names and shapes, and the caller hands the
 * result to `resolveLinkedContextSourcesForConversation`, which owns the
 * ownership check, the prompt-readiness check and the attachment dedupe. A
 * second resolver here would be a second set of rules for the same question.
 *
 * `files` is the list the caller already read for this turn, when it has one —
 * the prompt section and the mention then speak about exactly the same list,
 * and a turn that names nothing costs no extra read at all.
 */
export async function resolveProjectFileMentions(params: {
	userId: string;
	projectId: string;
	message: string;
	files?: ProjectKnowledgeItem[];
}): Promise<LinkedContextSource[]> {
	const message = params.message.trim();
	if (!message) return [];

	const files =
		params.files ??
		(await listProjectKnowledge({
			userId: params.userId,
			projectId: params.projectId,
		}));

	const mentioned = files.filter((file) =>
		isFileMentionedInMessage(message, file.name),
	);
	if (mentioned.length === 0) return [];

	const sources: LinkedContextSource[] = [];
	for (const file of mentioned) {
		// The document the library would show, through the same canonical
		// ownership scope every other read goes through — a link row is not a
		// grant, so a document that has since become unreachable is simply not a
		// candidate.
		const document = await getLogicalDocumentForArtifact(
			params.userId,
			file.artifactId,
		);
		if (!document) continue;
		sources.push(toCanonicalLinkedContextSource(document));
	}

	return sources;
}

/**
 * The ids a caller named, as ids: trimmed, blanks dropped, duplicates collapsed.
 *
 * Both of the module's id-list entry points take their list from a request, and
 * the two have to agree about what "the same id twice" and "an id that is only
 * spaces" mean before either of them looks anything up — one shared reading, so
 * a link request and a token request can never disagree about the same input.
 */
function normalizeArtifactIds(artifactIds: string[]): string[] {
	return [
		...new Set(
			artifactIds.map((id) => id.trim()).filter((id) => id.length > 0),
		),
	];
}

/**
 * One document's membership, from the document's side: the projects the caller
 * owns that know it.
 *
 * This is the reverse of `listProjectKnowledge`, and it exists for exactly one
 * caller — the library's token on a row ("In 1 project"). The join carries the
 * caller's user id, so the answer can only ever name the caller's own
 * projects, and a document asked about through either of its ids (the source
 * row the library shows, or the normalized artifact retrieval returns) answers
 * the same way.
 *
 * Ordered by the caller's own id list and then by project name, so a row's
 * token does not reshuffle between two reads of the same page.
 */
export async function listProjectLinksForArtifacts(params: {
	userId: string;
	artifactIds: string[];
}): Promise<{ artifactId: string; projectId: string; projectName: string }[]> {
	const requestedIds = normalizeArtifactIds(params.artifactIds);
	if (requestedIds.length === 0) return [];

	const { normalizedToSource, sourceToNormalized } = await readDerivedSiblings(
		params.userId,
		requestedIds,
	);
	const candidateIds = new Set<string>();
	for (const id of requestedIds) {
		candidateIds.add(id);
		const sourceId = normalizedToSource.get(id);
		if (sourceId) candidateIds.add(sourceId);
		const normalizedId = sourceToNormalized.get(id);
		if (normalizedId) candidateIds.add(normalizedId);
	}

	const rows = await db
		.select({
			artifactId: projectKnowledgeLinks.artifactId,
			projectId: projects.id,
			projectName: projects.name,
		})
		.from(projectKnowledgeLinks)
		.innerJoin(
			projects,
			and(
				eq(projects.id, projectKnowledgeLinks.projectId),
				eq(projects.userId, params.userId),
			),
		)
		.where(
			and(
				eq(projectKnowledgeLinks.userId, params.userId),
				inArray(projectKnowledgeLinks.artifactId, [...candidateIds]),
			),
		);

	const links: {
		artifactId: string;
		projectId: string;
		projectName: string;
	}[] = [];
	const seen = new Set<string>();
	for (const requestedId of requestedIds) {
		const aliases = new Set(
			[
				requestedId,
				normalizedToSource.get(requestedId),
				sourceToNormalized.get(requestedId),
			].filter((id): id is string => Boolean(id)),
		);
		for (const row of rows) {
			if (!aliases.has(row.artifactId)) continue;
			const key = `${requestedId}\u0000${row.projectId}`;
			if (seen.has(key)) continue;
			seen.add(key);
			links.push({
				artifactId: requestedId,
				projectId: row.projectId,
				projectName: row.projectName,
			});
		}
	}

	return links.sort(
		(left, right) =>
			left.artifactId.localeCompare(right.artifactId) ||
			left.projectName.localeCompare(right.projectName, "en", {
				sensitivity: "base",
			}),
	);
}

/**
 * Link documents to a project.
 *
 * Both ids are attacker-controlled, so both are checked before anything is
 * written: the project through `getProject` (which is scoped to the caller) and
 * every artifact through the knowledge ownership scope. The whole call fails if
 * any id is not the caller's — a partial link would tell the caller both
 * documents were added.
 *
 * Ids are canonicalised to the document's display artifact first, so linking
 * a normalized artifact is the same act as linking the row the library shows,
 * and the unique index stays a real guarantee rather than a formality.
 */
export async function linkProjectKnowledge(params: {
	userId: string;
	projectId: string;
	artifactIds: string[];
}): Promise<ProjectKnowledgeItem[]> {
	const { userId, projectId } = params;
	const project = await getProject(userId, projectId);
	if (!project) {
		throw new ProjectKnowledgeError(
			"Project not found or access denied",
			404,
			"project_not_found",
		);
	}

	const requestedIds = normalizeArtifactIds(params.artifactIds);
	if (requestedIds.length === 0) {
		return listProjectKnowledge({ userId, projectId });
	}

	const { normalizedToSource } = await readDerivedSiblings(
		userId,
		requestedIds,
	);
	const displayIds = [
		...new Set(requestedIds.map((id) => normalizedToSource.get(id) ?? id)),
	];

	const owned = await readOwnedArtifactRows(userId, displayIds);
	if (displayIds.some((id) => !owned.has(id))) {
		throw new ProjectKnowledgeError(
			"Artifact not found or access denied",
			404,
			"artifact_not_owned",
		);
	}

	const linkedAt = new Date();
	db.transaction((tx) => {
		for (const artifactId of displayIds) {
			tx.insert(projectKnowledgeLinks)
				.values({
					id: randomUUID(),
					userId,
					projectId,
					artifactId,
					createdAt: linkedAt,
				})
				.onConflictDoNothing()
				.run();
		}
	});

	return listProjectKnowledge({ userId, projectId });
}

/**
 * Unlink only. The document, its row and its bytes are untouched; removing a
 * link is not removing a file, and the Files modal's footer says so.
 *
 * Unlinking a document through either of its ids removes the link, so a caller
 * holding the library's own id never has to know which id was stored. Asking
 * twice is not an error — it answers `false`, and a project that is not the
 * caller's is a 404 rather than a silent no-op.
 */
export async function unlinkProjectKnowledge(params: {
	userId: string;
	projectId: string;
	artifactId: string;
}): Promise<boolean> {
	const { userId, projectId } = params;
	const project = await getProject(userId, projectId);
	if (!project) {
		throw new ProjectKnowledgeError(
			"Project not found or access denied",
			404,
			"project_not_found",
		);
	}

	const artifactId = params.artifactId.trim();
	if (artifactId.length === 0) return false;

	const { normalizedToSource, sourceToNormalized } = await readDerivedSiblings(
		userId,
		[artifactId],
	);
	const candidates = [
		...new Set(
			[
				artifactId,
				normalizedToSource.get(artifactId),
				sourceToNormalized.get(artifactId),
			].filter((id): id is string => Boolean(id)),
		),
	];

	const result = db
		.delete(projectKnowledgeLinks)
		.where(
			and(
				eq(projectKnowledgeLinks.userId, userId),
				eq(projectKnowledgeLinks.projectId, projectId),
				inArray(projectKnowledgeLinks.artifactId, candidates),
			),
		)
		.run();

	return result.changes > 0;
}

/** The library's project filter uses the same explicit and chat-origin membership as the project bundle. */
export async function findProjectLibraryDocumentIds(
	userId: string,
	documents: readonly KnowledgeDocumentItem[],
): Promise<ReadonlySet<string>> {
	if (documents.length === 0) return new Set();
	const artifactIds = documents.map((document) => document.displayArtifactId);
	async function linkedArtifactIds() {
		const linked = new Set<string>();
		for (let start = 0; start < artifactIds.length; start += 200) {
			const links = await listProjectLinksForArtifacts({
				userId,
				artifactIds: artifactIds.slice(start, start + 200),
			});
			for (const link of links) linked.add(link.artifactId);
		}
		return linked;
	}
	const [linked, projectChats] = await Promise.all([
		linkedArtifactIds(),
		db
			.select({ id: conversations.id })
			.from(conversations)
			.innerJoin(
				projects,
				and(
					eq(conversations.projectId, projects.id),
					eq(projects.userId, userId),
				),
			)
			.where(
				and(
					eq(conversations.userId, userId),
					buildConversationContextScopeCondition(),
				),
			),
	]);
	const chatIds = new Set(projectChats.map((chat) => chat.id));
	return new Set(
		documents
			.filter((document) => {
				const chatId = document.originConversationId ?? document.conversationId;
				return (
					linked.has(document.displayArtifactId) ||
					(chatId && chatIds.has(chatId))
				);
			})
			.map((document) => document.id),
	);
}
