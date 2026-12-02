// The artifact row itself: create, read, write the body, delete — and the one
// place that decides which rows belong to the family and what kind each is.
//
// Every read here starts from `readScopedArtifactRow`, which takes the scope
// from `getArtifactOwnershipScope` and filters with the canonical ownership
// condition, so an artifact is reachable exactly where a library document
// would be: through a conversation of the user's that is in scope, or through
// the user's own stamp once no conversation holds it. Versions, comments and
// the key-value store reach their rows through the same function, which is
// what makes a child row as private as the artifact it hangs off.
import { randomUUID } from "node:crypto";
import { and, count, desc, eq, inArray, lt } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	artifactComments,
	artifactKv,
	artifacts,
	artifactVersions,
} from "$lib/server/db/schema";
import { deleteChatFile } from "$lib/server/services/chat-files";
import { GENERATED_DOCUMENT_RENDERED_CHAT_FILE_IDS_KEY } from "$lib/server/services/file-production/source-persistence";
import {
	deleteImageFilesById,
	listImageFileIdsForArtifact,
} from "$lib/server/services/images/files";
import { deleteVideoFilesById } from "$lib/server/services/images/video-files";
import {
	buildArtifactCanonicalOwnershipCondition,
	getArtifactOwnershipScope,
} from "$lib/server/services/knowledge/store/core";
import { deleteSemanticEmbeddingsForSubjects } from "$lib/server/services/semantic-embeddings";
import { parseJsonRecord } from "$lib/server/utils/json";
import { classifyVersionSummary } from "$lib/shared/artifacts/version-summaries";
import { deleteBoardPosters } from "./canvas-posters";
import { hashArtifactBody } from "./hash";
import {
	ARTIFACT_BODY_MAX_BYTES,
	ARTIFACT_TITLE_MAX_CHARS,
	ARTIFACT_USER_BURST_MAX_MS,
	ARTIFACT_USER_VERSION_COALESCE_MS,
	ARTIFACT_VERSION_SUMMARY_MAX_CHARS,
} from "./limits";
import type {
	ArtifactAuthor,
	ArtifactDetail,
	ArtifactKind,
	ArtifactMetadata,
	ArtifactRecord,
	ArtifactScopeOptions,
	CreateArtifactInput,
	RowArtifactKind,
} from "./types";

export type ArtifactRow = typeof artifacts.$inferSelect;

type ArtifactTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The row type the four new kinds are written with. A produced file keeps
 * `generated_output` (ruling 18): `buildArtifactCanonicalOwnershipCondition`
 * and Clear Memory both key on that value, so re-typing it would change who
 * owns it and make Clear Memory delete it.
 */
const ARTIFACT_ROW_TYPE = "artifact";

/**
 * The one key `updateArtifactBody`'s optional `snapshot` param writes to
 * `artifact_kv` (Slice 1). Exported so `document-ops.ts` reads back the exact
 * key this function wrote, rather than a second string literal that could
 * drift from it.
 */
export const ALFY_SNAPSHOT_KV_KEY = "alfy.snapshot";

/** The two row types the family spans in slice 0. */
export const FAMILY_ROW_TYPES = [ARTIFACT_ROW_TYPE, "generated_output"];

const KNOWN_KINDS: Record<ArtifactKind, true> = {
	document: true,
	app: true,
	canvas: true,
	slides: true,
	file: true,
	image: true,
	video: true,
};

function isArtifactKind(value: unknown): value is ArtifactKind {
	return typeof value === "string" && Object.hasOwn(KNOWN_KINDS, value);
}

const ROW_KINDS: Record<RowArtifactKind, true> = {
	document: true,
	app: true,
	canvas: true,
	slides: true,
	image: true,
	video: true,
};

/**
 * The runtime half of `RowArtifactKind` (an Image is a row of the family; the
 * model-facing tools are kept off it by `CreatableArtifactKind`, not here). The type alone only protects a
 * caller that goes through TypeScript; slice 5's tools hand this a
 * model-supplied string, so "file" (a produced file stays `generated_output`
 * — ruling 18, never a second representation of the same row) and anything
 * else unrecognised must be refused here too.
 */
function isRowArtifactKind(value: unknown): value is RowArtifactKind {
	return typeof value === "string" && Object.hasOwn(ROW_KINDS, value);
}

/**
 * `metadata_json` as the family writes it: `{ artifactType, title, … }`.
 * Validating, never throwing — malformed JSON, a non-object, an unknown kind
 * or a missing title all read as `null`.
 */
export function parseArtifactMetadata(
	json: string | null,
): ArtifactMetadata | null {
	const record = parseJsonRecord(json);
	if (!record) return null;
	const { artifactType, title } = record;
	if (!isArtifactKind(artifactType) || typeof title !== "string") return null;
	return { ...record, artifactType, title };
}

/** The only place row type ↔ kind is decided. Never throws: an unknown row is a file. */
export function kindForArtifactRow(row: {
	type: string;
	metadataJson: string | null;
}): ArtifactKind {
	return parseArtifactMetadata(row.metadataJson)?.artifactType ?? "file";
}

/**
 * The title a card shows: the family's own `metadata.title`, a produced
 * file's document label, and otherwise the row's name.
 */
export function titleForArtifactRow(row: {
	type: string;
	name: string;
	metadataJson: string | null;
}): string {
	const title = parseArtifactMetadata(row.metadataJson)?.title.trim();
	if (title) return title;
	if (row.type === "generated_output") {
		const metadata = parseJsonRecord(row.metadataJson);
		const label = metadata?.fileDisplayName ?? metadata?.documentLabel;
		if (typeof label === "string" && label.trim()) return label.trim();
	}
	return row.name;
}

function clampChars(value: string, max: number): string {
	const chars = Array.from(value);
	return chars.length > max ? chars.slice(0, max).join("") : value;
}

function exceedsBodyCap(body: string): boolean {
	return Buffer.byteLength(body, "utf8") > ARTIFACT_BODY_MAX_BYTES;
}

/**
 * THE scoped read. Every other function in this module and in `versions.ts`,
 * `comments.ts` and `kv.ts` resolves its artifact through it before touching a
 * row, so an id that came from anywhere — a route, a model tool, a bridge —
 * reaches nothing the user's scope does not.
 */
export async function readScopedArtifactRow(
	params: { userId: string; artifactId: string } & ArtifactScopeOptions,
): Promise<ArtifactRow | null> {
	const ownershipScope = await getArtifactOwnershipScope(params.userId, {
		conversationId: params.conversationId ?? null,
		includeIncognito: params.includeIncognito === true,
	});
	const [row] = await db
		.select()
		.from(artifacts)
		.where(
			and(
				eq(artifacts.id, params.artifactId),
				inArray(artifacts.type, FAMILY_ROW_TYPES),
				buildArtifactCanonicalOwnershipCondition({
					userId: params.userId,
					ownershipScope,
				}),
			),
		)
		.limit(1);
	return row ?? null;
}

/**
 * Whether the family may write this row in place. Only the four new kinds are
 * edited or restored here: a File is a produced file, and AGENTS.md's
 * Knowledge Library rule (no in-app editing of generated files) still binds
 * it, so its id answers like any id the family cannot write. (Deleting is not
 * writing: `deleteArtifact` takes a File through its own store.)
 */
export function isEditableArtifactRow(row: ArtifactRow): boolean {
	return row.type === ARTIFACT_ROW_TYPE;
}

function metadataForRow(
	row: ArtifactRow,
	kind: ArtifactKind,
	title: string,
): ArtifactMetadata {
	// A produced file's metadata is the file pipeline's own bookkeeping (it can
	// carry a whole generated-document source); the family exposes only what
	// it is.
	if (row.type !== ARTIFACT_ROW_TYPE) return { artifactType: kind, title };
	return {
		...(parseJsonRecord(row.metadataJson) ?? {}),
		artifactType: kind,
		title,
	};
}

function insertVersionRow(
	tx: ArtifactTransaction,
	version: {
		artifactId: string;
		userId: string;
		versionNumber: number;
		author: ArtifactAuthor;
		summary: string;
		body: string;
		bodyHash: string;
		createdAt: Date;
	},
): string {
	const id = randomUUID();
	tx.insert(artifactVersions)
		.values({
			id,
			artifactId: version.artifactId,
			userId: version.userId,
			versionNumber: version.versionNumber,
			author: version.author,
			summary: clampChars(version.summary, ARTIFACT_VERSION_SUMMARY_MAX_CHARS),
			body: version.body,
			bodyHash: version.bodyHash,
			createdAt: version.createdAt,
			// A burst's first save: a coalesced update moves `createdAt` and never this.
			startedAt: version.createdAt,
		})
		.run();
	return id;
}

function newestVersion(
	tx: ArtifactTransaction | typeof db,
	artifactId: string,
):
	| {
			versionNumber: number;
			bodyHash: string;
			author: string;
			summary: string;
	  }
	| undefined {
	return tx
		.select({
			versionNumber: artifactVersions.versionNumber,
			bodyHash: artifactVersions.bodyHash,
			author: artifactVersions.author,
			summary: artifactVersions.summary,
		})
		.from(artifactVersions)
		.where(eq(artifactVersions.artifactId, artifactId))
		.orderBy(desc(artifactVersions.versionNumber))
		.limit(1)
		.get();
}

/**
 * The hash a writer must quote as `baseHash`: the newest version's, which is
 * the hash of the body as it was stored. A row with no version yet (a produced
 * file, or an artifact created empty) hashes its current body directly, so the
 * two can never disagree about the same stored string.
 */
function currentBodyHash(
	row: Pick<ArtifactRow, "contentText">,
	newest: { bodyHash: string } | undefined,
): string | null {
	if (newest) return newest.bodyHash;
	return row.contentText === null ? null : hashArtifactBody(row.contentText);
}

/**
 * Whether ANY row of the `artifacts` table — any user's, any type — already
 * holds this id. It is what `createArtifact({ id })` refuses with `id_taken`,
 * and what Regenerate asks before it spends a model call on an item that is
 * still there, just out of the chat's reach (the parent of a forked incognito
 * chat). The answer is a bare yes or no about an id the caller already holds:
 * nothing about the row is read out.
 */
export async function artifactIdInUse(artifactId: string): Promise<boolean> {
	const [taken] = await db
		.select({ id: artifacts.id })
		.from(artifacts)
		.where(eq(artifacts.id, artifactId))
		.limit(1);
	return Boolean(taken);
}

export async function createArtifact(input: CreateArtifactInput): Promise<
	| { ok: true; artifact: ArtifactRecord }
	| {
			ok: false;
			reason:
				| "conversation_not_found"
				| "too_large"
				| "invalid_kind"
				| "invalid_title"
				| "id_taken";
	  }
> {
	// Pure input-shape checks first, before any DB round trip: a caller whose
	// kind or title never went through TypeScript (a model-supplied tool call,
	// slice 5) gets refused without spending a conversation-ownership query on
	// input that was never going to be written anyway.
	if (!isRowArtifactKind(input.kind)) {
		return { ok: false, reason: "invalid_kind" };
	}
	const title = clampChars(input.title.trim(), ARTIFACT_TITLE_MAX_CHARS);
	if (title.length === 0) {
		return { ok: false, reason: "invalid_title" };
	}

	if (input.conversationId) {
		// The ownership scope already answers "is this one of the user's
		// conversations" — served conversation included, so an incognito chat can
		// make artifacts of its own. One reason for "missing" and "someone
		// else's", so a caller cannot probe for another user's conversation id.
		const scope = await getArtifactOwnershipScope(input.userId, {
			conversationId: input.conversationId,
		});
		if (!scope.conversationIds.has(input.conversationId)) {
			return { ok: false, reason: "conversation_not_found" };
		}
	}

	const body = input.body ?? null;
	if (body !== null && exceedsBodyCap(body)) {
		return { ok: false, reason: "too_large" };
	}

	const id = input.id ?? randomUUID();
	if (input.id !== undefined && (await artifactIdInUse(id))) {
		return { ok: false, reason: "id_taken" };
	}
	const metadata: ArtifactMetadata = {
		...(input.metadata ?? {}),
		artifactType: input.kind,
		title,
	};
	const bodyHash = body === null ? null : hashArtifactBody(body);
	const now = new Date();

	db.transaction((tx) => {
		tx.insert(artifacts)
			.values({
				id,
				userId: input.userId,
				conversationId: input.conversationId ?? null,
				type: ARTIFACT_ROW_TYPE,
				// No retrieval query selects `type = 'artifact'`, so the family cannot
				// reach a prompt by accident; evidence integration is slice 5's.
				retrievalClass: "durable",
				name: title,
				contentText: body,
				metadataJson: JSON.stringify(metadata),
				createdAt: now,
				updatedAt: now,
			})
			.run();
		if (body !== null && bodyHash !== null) {
			insertVersionRow(tx, {
				artifactId: id,
				userId: input.userId,
				versionNumber: 1,
				author: input.author ?? "user",
				summary: input.versionSummary ?? "",
				body,
				bodyHash,
				createdAt: now,
			});
		}
	});

	return {
		ok: true,
		artifact: {
			id,
			userId: input.userId,
			conversationId: input.conversationId ?? null,
			kind: input.kind,
			title,
			body,
			bodyHash,
			metadata,
			versionNumber: body === null ? 0 : 1,
			createdAt: now.getTime(),
			updatedAt: now.getTime(),
		},
	};
}

export async function getArtifact(
	params: { userId: string; artifactId: string } & ArtifactScopeOptions,
): Promise<ArtifactDetail | null> {
	const row = await readScopedArtifactRow(params);
	if (!row) return null;

	const newest = newestVersion(db, row.id);
	const [comments] = await db
		.select({ total: count() })
		.from(artifactComments)
		.where(eq(artifactComments.artifactId, row.id));
	const kind = kindForArtifactRow(row);
	const title = titleForArtifactRow(row);
	// Who made the newest version and what kind of moment it was (ruling 76, A1),
	// read off its author and summary alone, as the card summary does.
	const latest = newest
		? classifyVersionSummary({
				author: newest.author === "alfy" ? "alfy" : "user",
				summary: newest.summary,
				versionNumber: newest.versionNumber,
			})
		: null;

	return {
		id: row.id,
		kind,
		title,
		conversationId: row.conversationId ?? null,
		versionNumber: newest?.versionNumber ?? 0,
		...(latest ? { lastAuthor: latest.actor, lastKind: latest.kind } : {}),
		commentCount: comments?.total ?? 0,
		updatedAt: row.updatedAt.getTime(),
		body: row.contentText ?? null,
		bodyHash: currentBodyHash(row, newest),
		metadata: metadataForRow(row, kind, title),
	};
}

/** Upsert one `artifact_kv` row inside an already-open transaction. */
function writeArtifactKvInTx(
	tx: ArtifactTransaction,
	artifactId: string,
	key: string,
	valueJson: string,
): void {
	const existing = tx
		.select({ id: artifactKv.id })
		.from(artifactKv)
		.where(and(eq(artifactKv.artifactId, artifactId), eq(artifactKv.key, key)))
		.get();
	const now = new Date();
	if (existing) {
		tx.update(artifactKv)
			.set({ valueJson, updatedAt: now })
			.where(eq(artifactKv.id, existing.id))
			.run();
	} else {
		tx.insert(artifactKv)
			.values({ id: randomUUID(), artifactId, key, valueJson, updatedAt: now })
			.run();
	}
}

export async function updateArtifactBody(
	params: {
		userId: string;
		artifactId: string;
		body: string;
		author: ArtifactAuthor;
		summary: string;
		/** Optional optimistic guard: the hash the caller last read. */
		baseHash?: string;
		/**
		 * Shallow-merged into the row's metadata alongside the new body — the
		 * durable home for state that belongs to a version, not to a whole
		 * artifact's identity (Slice 2's App verification/glitch summary is the
		 * first caller; Slice 1's Document tab strip is another). Never touches
		 * `artifactType`/`title`, which stay whatever they already were, unless
		 * a caller names those keys itself.
		 */
		metadataPatch?: Record<string, unknown>;
		/**
		 * Written to `artifact_kv['alfy.snapshot']` in the same transaction as the
		 * body (Slice 1). `docVersion` is advisory: this function always
		 * overwrites it with the version number IT computes below, so a caller
		 * can never persist a snapshot claiming a version that was not, in fact,
		 * the one just written.
		 */
		snapshot?: {
			at: number;
			docVersion: number;
			index: Record<string, string>;
		};
		/**
		 * Ruling 47, opt-in. When true AND `author === "user"`, this save updates
		 * the latest version in place instead of appending — but only when that
		 * latest version is ALSO the user's and less than
		 * `ARTIFACT_USER_VERSION_COALESCE_MS` old. Left unset (the default), every
		 * write appends, which is what every existing caller still gets: Alfy's
		 * edits, `createArtifact`, and — the reason this is opt-in rather than
		 * automatic on `author === "user"` — `restoreVersion`. A restore is
		 * authored `"user"` too, but ruling 47 lists it under "always a new
		 * version" beside Alfy's own writes: a restore immediately after an
		 * ordinary user edit must not merge into it, or "restore" would silently
		 * eat the edit it was supposed to sit beside in the history.
		 */
		coalesceUserEdits?: boolean;
		/** Refuses unless the artifact's current version number matches (the panel's autosave race). */
		expectVersion?: number;
	} & ArtifactScopeOptions,
): Promise<
	| { ok: true; versionId: string; bodyHash: string; versionNumber: number }
	| {
			ok: false;
			reason:
				| "not_found"
				| "too_large"
				| "stale"
				| "hash_mismatch"
				| "version_conflict";
	  }
> {
	const row = await readScopedArtifactRow(params);
	if (!row || !isEditableArtifactRow(row)) {
		return { ok: false, reason: "not_found" };
	}
	if (exceedsBodyCap(params.body)) return { ok: false, reason: "too_large" };

	// The hash is computed here from the body that is stored — there is no
	// caller-supplied hash to disagree with it. `hash_mismatch` is reserved for
	// slice 1's hash-then-hand-off patch path and cannot occur on this one.
	const bodyHash = hashArtifactBody(params.body);

	return db.transaction((tx) => {
		const current = tx
			.select({
				contentText: artifacts.contentText,
				metadataJson: artifacts.metadataJson,
			})
			.from(artifacts)
			.where(eq(artifacts.id, row.id))
			.get();
		if (!current) return { ok: false as const, reason: "not_found" as const };

		const newest = newestVersion(tx, row.id);
		if (
			params.baseHash !== undefined &&
			params.baseHash !== currentBodyHash(current, newest)
		) {
			return { ok: false as const, reason: "stale" as const };
		}
		const currentVersionNumber = newest?.versionNumber ?? 0;
		if (
			params.expectVersion !== undefined &&
			params.expectVersion !== currentVersionNumber
		) {
			return { ok: false as const, reason: "version_conflict" as const };
		}

		const now = new Date();

		// Ruling 47 as amended by ruling 76 (A2): a user-authored save updates the
		// latest version IN PLACE (same version number) when that latest version is
		// also the user's, was last saved less than ARTIFACT_USER_VERSION_COALESCE_MS
		// ago, has no name the reader gave it, and its burst began less than
		// ARTIFACT_USER_BURST_MAX_MS ago. Every Alfy change, restore and creation
		// still always appends — this is the coalescing path's only entry, and it
		// never applies to them.
		//
		// "Also the user's" is not enough on its own: a restore is authored
		// `user`, and so is a document the user created ("Save as new"), and the
		// ruling says those are never merged. A burst is consecutive saves of
		// the SAME kind, so the latest version must also carry this save's own
		// summary — a restore ("restored …") or a creation's summary never
		// matches the editor's "Edited", and the first save after either one
		// starts a version of its own (RV-1A).
		const summary = clampChars(
			params.summary,
			ARTIFACT_VERSION_SUMMARY_MAX_CHARS,
		);
		const latestVersionRow = newest
			? tx
					.select({
						id: artifactVersions.id,
						author: artifactVersions.author,
						summary: artifactVersions.summary,
						createdAt: artifactVersions.createdAt,
						startedAt: artifactVersions.startedAt,
						label: artifactVersions.label,
					})
					.from(artifactVersions)
					.where(
						and(
							eq(artifactVersions.artifactId, row.id),
							eq(artifactVersions.versionNumber, newest.versionNumber),
						),
					)
					.get()
			: undefined;
		const canCoalesce =
			params.coalesceUserEdits === true &&
			params.author === "user" &&
			latestVersionRow?.author === "user" &&
			latestVersionRow.summary === summary &&
			// A name is the reader's claim about those exact words: typing on
			// starts a version of its own, and the named one stays as it was.
			latestVersionRow.label === null &&
			now.getTime() - latestVersionRow.createdAt.getTime() <
				ARTIFACT_USER_VERSION_COALESCE_MS &&
			// A row from before `started_at` existed has no burst start to measure.
			(latestVersionRow.startedAt === null ||
				now.getTime() - latestVersionRow.startedAt.getTime() <
					ARTIFACT_USER_BURST_MAX_MS);

		let versionId: string;
		let versionNumber: number;
		if (canCoalesce && latestVersionRow) {
			tx.update(artifactVersions)
				.set({
					body: params.body,
					bodyHash,
					createdAt: now,
					summary,
				})
				.where(eq(artifactVersions.id, latestVersionRow.id))
				.run();
			versionId = latestVersionRow.id;
			versionNumber = newest?.versionNumber ?? currentVersionNumber;
		} else {
			versionNumber = currentVersionNumber + 1;
			versionId = insertVersionRow(tx, {
				artifactId: row.id,
				userId: params.userId,
				versionNumber,
				author: params.author,
				summary: params.summary,
				body: params.body,
				bodyHash,
				createdAt: now,
			});
		}

		const metadataJson = params.metadataPatch
			? JSON.stringify({
					...(parseJsonRecord(current.metadataJson) ?? {}),
					...params.metadataPatch,
				})
			: undefined;
		tx.update(artifacts)
			.set({
				contentText: params.body,
				updatedAt: now,
				...(metadataJson !== undefined ? { metadataJson } : {}),
			})
			.where(eq(artifacts.id, row.id))
			.run();

		if (params.snapshot) {
			writeArtifactKvInTx(
				tx,
				row.id,
				ALFY_SNAPSHOT_KV_KEY,
				JSON.stringify({ ...params.snapshot, docVersion: versionNumber }),
			);
		}

		return { ok: true as const, versionId, bodyHash, versionNumber };
	});
}

/**
 * Takes back a version a caller has just appended and nothing points at yet:
 * the video runner writes the take's version before `ctx.succeed`, and a Stop
 * in that window refuses the settle while the clip file is discarded. Leaving
 * the version would make it the item's current body and the panel would show a
 * dead clip. Only the NEWEST version may go (an older one is History a reader
 * may be looking at), and the artifact row's own content goes back to the
 * version before it. Scoped like every other artifact write.
 */
export async function discardArtifactVersion(
	params: {
		userId: string;
		artifactId: string;
		/** The `versionId` `updateArtifactBody` returned for the save to take back. */
		versionId: string;
	} & ArtifactScopeOptions,
): Promise<boolean> {
	const row = await readScopedArtifactRow(params);
	if (!row || !isEditableArtifactRow(row)) return false;
	return db.transaction((tx) => {
		const target = tx
			.select({
				versionNumber: artifactVersions.versionNumber,
			})
			.from(artifactVersions)
			.where(
				and(
					eq(artifactVersions.id, params.versionId),
					eq(artifactVersions.artifactId, row.id),
				),
			)
			.get();
		if (!target) return false;
		const newest = newestVersion(tx, row.id);
		if (!newest || newest.versionNumber !== target.versionNumber) return false;
		const previous = tx
			.select({ body: artifactVersions.body })
			.from(artifactVersions)
			.where(
				and(
					eq(artifactVersions.artifactId, row.id),
					lt(artifactVersions.versionNumber, target.versionNumber),
				),
			)
			.orderBy(desc(artifactVersions.versionNumber))
			.limit(1)
			.get();
		const removed = tx
			.delete(artifactVersions)
			.where(eq(artifactVersions.id, params.versionId))
			.run().changes;
		if (removed === 0) return false;
		tx.update(artifacts)
			.set({ contentText: previous?.body ?? null, updatedAt: new Date() })
			.where(eq(artifacts.id, row.id))
			.run();
		return true;
	});
}

/**
 * The chat files a produced-file artifact stands for — the one it was made
 * from and, for a source-first document, every file the source was rendered
 * to — deleted through the chat-file store (row and bytes; the job-file link
 * goes with the row). The file-production JOB stays: it is the record of what
 * was asked for, and what Regenerate makes the file again from.
 */
async function deleteProducedFileBytes(row: ArtifactRow): Promise<void> {
	if (!row.conversationId) return;
	const metadata = parseJsonRecord(row.metadataJson);
	const chatFileIds = new Set<string>();
	if (typeof metadata?.originalChatFileId === "string") {
		chatFileIds.add(metadata.originalChatFileId);
	}
	const rendered = metadata?.[GENERATED_DOCUMENT_RENDERED_CHAT_FILE_IDS_KEY];
	if (Array.isArray(rendered)) {
		for (const id of rendered) if (typeof id === "string") chatFileIds.add(id);
	}
	for (const chatFileId of chatFileIds) {
		await deleteChatFile(row.conversationId, chatFileId);
	}
}

/**
 * What a deleted board leaves outside the database, for every delete of a
 * family row to take: its posters, the chat files a block's still image is
 * kept in (`canvas-posters.ts` owns the rule and what stays). Called with the
 * row as it was BEFORE it went (once it is gone nothing says whose board it was
 * or which chat it was made in) by the panel's Delete (`deleteArtifact`) and
 * by Knowledge -> Documents' (`deleteLibraryArtifact`), so the two take exactly
 * the same files. Like the embedding, never allowed to undo the delete: a
 * failure leaves files that go with the chat.
 */
export async function deleteFilesOfDeletedBoard(
	row: ArtifactRow,
): Promise<void> {
	if (!row.conversationId || kindForArtifactRow(row) !== "canvas") return;
	try {
		await deleteBoardPosters({
			userId: row.userId,
			conversationId: row.conversationId,
			boardId: row.id,
		});
	} catch (error) {
		console.warn("[ARTIFACTS] Deleted a board but not its poster files", {
			artifactId: row.id,
			error,
		});
	}
}

/**
 * The pictures of a deleted Image item leave the disk with it; the other
 * pictures of its chat stay. Like the poster files, never allowed to undo the
 * delete: a failure leaves files that go with the chat.
 */
export async function deletePicturesOfDeletedImage(
	row: ArtifactRow,
	pictureIds: readonly string[],
): Promise<void> {
	if (pictureIds.length === 0) return;
	try {
		await deleteImageFilesById(pictureIds);
	} catch (error) {
		console.warn(
			"[ARTIFACTS] Deleted an image item but not its picture files",
			{
				artifactId: row.id,
				error,
			},
		);
	}
}

/**
 * A deleted Video item's clip leaves the disk with it — its mp4, its poster,
 * its thumbnail and any GIF made beside it by a download (the clip's own store
 * owns those derived paths); the other clips of its chat stay. Like the
 * pictures and the poster files, never allowed to undo the delete: a failure
 * leaves files that go with the chat.
 */
export async function deleteVideoFilesOfDeletedVideo(
	row: ArtifactRow,
	videoFileIds: readonly string[],
): Promise<void> {
	if (videoFileIds.length === 0) return;
	try {
		await deleteVideoFilesById(videoFileIds);
	} catch (error) {
		console.warn("[ARTIFACTS] Deleted a video item but not its clip files", {
			artifactId: row.id,
			error,
		});
	}
}

type DeleteArtifactResult =
	| { ok: true }
	| {
			ok: false;
			/**
			 * `not_found`: no such item within the caller's scope — a missing id,
			 * someone else's, an incognito chat's own from another chat, or one
			 * already deleted all answer alike. `not_made_here`: the item is the
			 * caller's and reachable, but the chat that asked did not make it.
			 */
			reason: "not_found" | "not_made_here";
	  };

/**
 * A real delete: the row goes, and the `artifact_id` foreign keys take its
 * versions, comments, key-value rows (Alfy's snapshot and an App's stored
 * values), chunks, links in both directions and working-set items with it (the
 * connection runs with `foreign_keys = ON`; tests/integration/artifact-spine
 * .test.ts asserts it). The one thing no key reaches is the artifact's semantic
 * embedding, which names its subject by a plain id, so it is removed here —
 * after the row, and never allowed to undo the delete: a failure leaves a
 * stray vector the maintenance sweep already collects.
 *
 * A delete that names the served conversation (`conversationId` — a chat
 * panel's) acts only on what THAT conversation made. A fork copies its
 * parent's tool calls and not its items, so the fork's card can name — and its
 * panel open — the parent's Document, which any other non-incognito chat of the
 * same user can read; the tools are already pinned to the item's own
 * conversation (ruling 53), and so is this. That check comes after the scoped
 * read, so a row the caller cannot reach still answers the one `not_found`.
 */
export async function deleteArtifact(
	params: { userId: string; artifactId: string } & ArtifactScopeOptions,
): Promise<DeleteArtifactResult> {
	const row = await readScopedArtifactRow(params);
	if (!row) return { ok: false, reason: "not_found" };
	if (params.conversationId && row.conversationId !== params.conversationId) {
		return { ok: false, reason: "not_made_here" };
	}
	if (row.type === "generated_output") {
		// A produced file: delete what it stands for first, so the chat is never
		// left offering a file the library no longer has.
		await deleteProducedFileBytes(row);
	} else if (!isEditableArtifactRow(row)) {
		return { ok: false, reason: "not_found" };
	}
	// An Image item's pictures: named now, because the row's delete clears
	// their `artifact_id`. They go once the row is really gone.
	const pictureIds =
		kindForArtifactRow(row) === "image"
			? await listImageFileIdsForArtifact(row.id)
			: [];
	// A Video item's clip is a row of the same `image_files` table, linked the
	// same way; its own store knows the mp4, poster, thumbnail and GIF paths.
	const videoFileIds =
		kindForArtifactRow(row) === "video"
			? await listImageFileIdsForArtifact(row.id)
			: [];
	const removed = db.transaction(
		(tx) =>
			tx.delete(artifacts).where(eq(artifacts.id, row.id)).run().changes > 0,
	);
	if (!removed) return { ok: false, reason: "not_found" };
	await deleteFilesOfDeletedBoard(row);
	await deletePicturesOfDeletedImage(row, pictureIds);
	await deleteVideoFilesOfDeletedVideo(row, videoFileIds);
	try {
		await deleteSemanticEmbeddingsForSubjects({
			userId: row.userId,
			subjectType: "artifact",
			subjectIds: [row.id],
		});
	} catch (error) {
		console.warn("[ARTIFACTS] Deleted an artifact but not its embedding", {
			artifactId: row.id,
			error,
		});
	}
	return { ok: true };
}
