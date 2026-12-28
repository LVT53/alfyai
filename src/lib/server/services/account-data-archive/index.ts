import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import JSZip from "jszip";
import { type DatabaseInstance, db as defaultDb } from "$lib/server/db";
import {
	analyticsConversations,
	artifactComments,
	artifactKv,
	artifacts,
	artifactTourStates,
	artifactVersions,
	chatGeneratedFiles,
	conversations,
	conversationTaskStates,
	imageFiles,
	importJobs,
	memoryAccounts,
	memoryBanks,
	memoryEvents,
	messages,
	projectKnowledgeLinks,
	projects,
	readAloudVoices,
	usageEvents,
	userConnections,
	userSkillDefinitions,
	users,
} from "$lib/server/db/schema";
import { checkCurrentPassword } from "$lib/server/services/auth";
import {
	type PersonalVoice,
	readingSpeedOf,
	resolveChoice,
	toPersonalVoice,
} from "$lib/server/services/read-aloud/personal-voices";
import { builtInVoice } from "$lib/server/services/read-aloud/voices";
import { parseJsonRecord } from "$lib/server/utils/json";
import {
	isShippedArtifactTourType,
	type ShippedArtifactTourType,
} from "$lib/shared/artifacts/tours";
import { verifiedMemoryHistory } from "../memory-profile/native-read";
import { readPublishedMemory } from "../memory-profile/publication";
import { escapeHtml, renderArchiveEntryPage, renderArchivePage } from "./html";

export type AccountDataArchiveResult =
	| {
			status: "ok";
			filename: string;
			zipStream: ReadableStream<Uint8Array>;
	  }
	| { status: "not_found" }
	| { status: "incorrect_password" }
	/** Wrong answers have used up the account's budget (`checkCurrentPassword`). */
	| { status: "throttled"; retryAfterSeconds: number };

export type AccountDataArchiveInput = {
	password: string;
	db?: DatabaseInstance;
	rootDir?: string;
	now?: Date;
};

type ArchiveDb = DatabaseInstance;

const ENTRY_FILE = "Open AlfyAI Data Archive.html";

/**
 * Directories under `data/knowledge/<userId>/` that are DELIBERATELY left out
 * of the archive.
 *
 * The archive is built from database rows, not from a walk of the user's
 * knowledge tree, so nothing here is "skipped" by code — it is excluded by
 * construction. Naming the directories anyway, with a test that holds the
 * exclusion, is what makes it a decision rather than an accident of how
 * `addFilesSection` happens to be written:
 *
 *   - `.parse` — a MinerU parse bundle: `normalized.md`,
 *     `structured_content.json`, `pages.json` and the extracted `images/`.
 *     Every byte of it is DERIVED from the source file, which IS archived, and
 *     the readable text is archived a second time under `Files/Readable/`. A
 *     user who re-uploads their file gets an identical bundle back; shipping
 *     megabytes of parser intermediates would make the archive bigger and no
 *     more informative.
 *   - `.incoming` — a half-written upload. It is not the user's data yet, and
 *     by the time an archive is built it is either a finished artifact or
 *     rubbish awaiting the temp sweep.
 *
 * `EXCLUSION_NOTES` already tells the user "parser internals … are not
 * included"; this is what that sentence means on disk.
 */
export const ARCHIVE_EXCLUDED_DERIVED_DIRECTORIES = [
	".parse",
	".incoming",
] as const;
/** Waiting does not open a closed bank, so this never says "later". */
const MEMORIES_LEFT_OUT_NOTICE = `<div class="notice">Some of your memories are not in this archive. AlfyAI has closed a part of your Memory because a change or a deletion there could not be finished safely, so nothing in that part can be read. Waiting does not open it again: please ask your administrator.</div>`;

const EXCLUSION_NOTES = [
	"Passwords, password hashes, active logins, sessions, cookies, service assertions, and API keys are not included.",
	"Two-step sign-in factors, their secrets, the one-time backup codes and pending sign-in attempts are account security state, not your data, and are not included.",
	"Private server settings, provider secrets, storage paths, server logs, local process logs, hidden prompt context, assistant thinking traces, raw tool JSON, provider payloads, retry/debug fields, diagnostics, embeddings, and embedding hashes are not included.",
	"Outside AI provider logs that are outside AlfyAI control are not included.",
	"Raw ChatGPT import ZIP files, parser internals, summarizer state, and raw database dumps are not included.",
];

export async function createAccountDataArchive(
	userId: string,
	input: AccountDataArchiveInput,
): Promise<AccountDataArchiveResult> {
	const database = input.db ?? defaultDb;
	const rootDir = input.rootDir ?? process.cwd();
	const now = input.now ?? new Date();

	const [user] = await database
		.select()
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);
	if (!user) return { status: "not_found" };

	// The archive is every word the person has written, so the password is asked
	// for like the email change's: through the one check that shares the
	// account's budget of wrong answers (a stolen session cannot guess it here
	// at bcrypt speed and then use it there).
	const check = await checkCurrentPassword(userId, input.password, database);
	if (check.outcome === "no_user") return { status: "not_found" };
	if (check.outcome === "throttled") {
		return { status: "throttled", retryAfterSeconds: check.retryAfterSeconds };
	}
	if (check.outcome === "wrong") return { status: "incorrect_password" };

	const zip = new JSZip();
	zip.file(ENTRY_FILE, "");
	const archive = new ArchiveBuilder(zip);
	const filename = `AlfyAI Data Archive ${formatDateForFilename(now)}.zip`;

	const [
		conversationRows,
		messageRows,
		artifactRows,
		generatedFileRows,
		taskStateRows,
		memoryEventRows,
		artifactTourStateRows,
		skillRows,
		importJobRows,
		usageRows,
		analyticsConversationRows,
		projectRows,
		projectFileRows,
		artifactVersionRows,
		artifactCommentRows,
		artifactStoredDataRows,
		readAloudVoiceRows,
		mediaRows,
		connectionRows,
	] = await Promise.all([
		listConversations(database, userId),
		listMessages(database, userId),
		listArtifacts(database, userId),
		listGeneratedFiles(database, userId),
		listTaskStates(database, userId),
		listMemoryBehaviorEvents(database, userId),
		listArtifactTourStates(database, userId),
		listUserSkills(database, userId),
		listImportJobs(database, userId),
		listUsageEvents(database, userId),
		listAnalyticsConversations(database, userId),
		listProjects(database, userId),
		listProjectFiles(database, userId),
		listArtifactVersions(database, userId),
		listArtifactComments(database, userId),
		listArtifactStoredData(database, userId),
		listReadAloudVoices(database, userId),
		listMedia(database, userId),
		listAccountConnections(database, userId),
	]);

	const artifactHistory = groupArtifactHistory({
		versions: artifactVersionRows,
		comments: artifactCommentRows,
		storedData: artifactStoredDataRows,
	});
	const uploadedArtifacts = artifactRows.filter(
		(row) => row.type === "source_document",
	);
	const readableArtifacts = artifactRows.filter(
		(row) =>
			(row.contentText &&
				(row.type === "source_document" ||
					row.type === "normalized_document" ||
					row.type === "generated_output" ||
					row.type === "artifact")) ||
			// A Document, App, Canvas or Slides made empty can still carry
			// history, threads or stored data of its own; it gets a page too.
			((row.type === "artifact" || row.type === "generated_output") &&
				artifactHistory.has(row.id)),
	);
	const skillNoteArtifacts = artifactRows.filter(
		(row) => row.type === "skill_note",
	);

	await addProfileSection(archive, {
		user,
		rootDir,
		tourStates: artifactTourStateRows,
	});
	addProjectsSection(archive, {
		projectRows,
		filesByProjectId: groupProjectFileNames(projectFileRows),
	});
	await addFilesSection(archive, {
		rootDir,
		uploadedArtifacts,
		readableArtifacts,
		artifactHistory,
		generatedFiles: generatedFileRows,
	});
	addMediaSection(archive, rootDir, mediaRows);
	addConnectionsSection(archive, connectionRows);
	addChatsSection(archive, {
		conversations: conversationRows,
		messages: messageRows,
		importJobs: importJobRows,
		generatedFiles: generatedFileRows,
	});
	const nativeAccount = database
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, userId))
		.get();
	const nativeBanks =
		nativeAccount?.authority === "hindsight"
			? database
					.select()
					.from(memoryBanks)
					.where(
						and(
							eq(memoryBanks.userId, userId),
							eq(memoryBanks.epoch, nativeAccount.epoch),
						),
					)
					.all()
			: [];
	const ownBanks = nativeBanks.filter(
		(bank) =>
			bank.status !== "retired" &&
			(bank.scopeKey === "personal" ||
				database
					.select({ id: projects.id })
					.from(projects)
					.where(
						and(
							eq(projects.id, bank.scopeKey.slice(8)),
							eq(projects.userId, userId),
						),
					)
					.get()),
	);
	// A closed bank cannot be read: it may still hold what the person deleted. The
	// rest of their data is theirs all the same, so the archive leaves only those
	// memories out and says so. Any other failure still fails the whole archive.
	const readableBanks = ownBanks.filter(
		(bank) =>
			nativeAccount?.lifecycleState === "active" &&
			bank.status !== "repair_blocked",
	);
	// A bank that never published anything has nothing to leave out.
	const memoriesLeftOut = ownBanks.some(
		(bank) => bank.generation && !readableBanks.includes(bank),
	);
	const nativeRows = readableBanks.flatMap((bank) =>
		readPublishedMemory(userId, bank.id, undefined, database, "owner-export"),
	);
	const explicitEdits = nativeRows.flatMap((row) =>
		verifiedMemoryHistory(userId, row.bankId, row.epoch, row.nativeId, database)
			.filter((action) => action.kind === "edit")
			.map((action) => ({ text: action.text, changedAt: action.createdAt })),
	);

	addMemorySection(archive, {
		tasks: taskStateRows,
		events: memoryEventRows,
		nativeRows,
		explicitEdits,
		memoriesLeftOut,
	});
	addSkillsSection(archive, {
		skills: skillRows,
		notes: skillNoteArtifacts,
	});
	addReadAloudSection(archive, { user, voices: readAloudVoiceRows });
	addUsageSection(archive, {
		usageRows,
		analyticsConversationRows,
	});
	addExclusionsPage(archive);
	addEntryPage(archive, {
		now,
		userDisplayName: user.name ?? user.email,
		conversationCount: conversationRows.length,
		projectCount: projectRows.length,
		uploadedFileCount: uploadedArtifacts.length,
		generatedFileCount: generatedFileRows.length,
		mediaCount: mediaRows.length,
		connectionCount: connectionRows.length,
		memoryCount:
			taskStateRows.length + memoryEventRows.length + nativeRows.length,
		memoriesLeftOut,
		skillCount: skillRows.length,
		noteCount: skillNoteArtifacts.length,
		readAloudVoiceCount: readAloudVoiceRows.length,
		usageEventCount: usageRows.length,
	});

	const nodeStream = zip.generateNodeStream({
		type: "nodebuffer",
		streamFiles: true,
		compression: "DEFLATE",
		compressionOptions: { level: 6 },
	});
	nodeStream.on("error", (error) => {
		console.error("[ACCOUNT_DATA_ARCHIVE] Stream error:", error);
	});
	const zipStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
	return { status: "ok", filename, zipStream };
}

class ArchiveBuilder {
	private readonly usedNames = new Map<string, number>();

	constructor(private readonly zip: JSZip) {}

	addHtml(path: string, html: string): string {
		const uniquePath = this.uniquePath(path);
		this.zip.file(uniquePath, html);
		return uniquePath;
	}

	addBinary(
		path: string,
		content: Buffer | Uint8Array | string | Readable,
	): string {
		const uniquePath = this.uniquePath(path);
		this.zip.file(uniquePath, content);
		return uniquePath;
	}

	private uniquePath(path: string): string {
		const cleanPath = path
			.split("/")
			.map((segment) => sanitizePathSegment(segment))
			.join("/");
		const count = this.usedNames.get(cleanPath) ?? 0;
		this.usedNames.set(cleanPath, count + 1);
		if (count === 0) return cleanPath;

		const dot = cleanPath.lastIndexOf(".");
		if (dot <= cleanPath.lastIndexOf("/")) {
			return `${cleanPath} ${count + 1}`;
		}
		return `${cleanPath.slice(0, dot)} ${count + 1}${cleanPath.slice(dot)}`;
	}
}

async function addProfileSection(
	archive: ArchiveBuilder,
	params: {
		user: typeof users.$inferSelect;
		rootDir: string;
		tourStates: Array<typeof artifactTourStates.$inferSelect>;
	},
) {
	let avatarMarkup = "";
	if (params.user.profilePicture) {
		const avatar = await readRequiredFile(
			params.rootDir,
			`data/avatars/${params.user.id}.webp`,
			"profile avatar",
		);
		archive.addBinary("Profile/avatar.webp", avatar);
		avatarMarkup = `<p><img class="avatar" src="avatar.webp" alt="Profile avatar"></p>`;
	}

	const profileRows = [
		["Display name", params.user.name ?? ""],
		["Email", params.user.email],
		["Role", params.user.role],
		["Preferred model", params.user.preferredModel],
		["Model preference mode", params.user.modelPreferenceMode ?? "Default"],
		// The user's own words about how the assistant should behave. Included
		// whole and unedited: it is their text, it is why answers come out the
		// way they do, and no other part of this archive can reconstruct it.
		["Personal instructions", params.user.personalInstructions ?? ""],
		["Theme", params.user.theme],
		["Title language", params.user.titleLanguage],
		["UI language", params.user.uiLanguage],
		["Translation enabled", params.user.translationEnabled ? "Yes" : "No"],
		[
			"Sidebar projects expanded",
			params.user.sidebarProjectsExpanded ? "Yes" : "No",
		],
		["Sidebar chats expanded", params.user.sidebarChatsExpanded ? "Yes" : "No"],
		[
			"Pictures and videos",
			params.user.picturesAndVideosEnabled === false ? "Off" : "On",
		],
		["Send with Enter", params.user.sendWithEnter ? "On" : "Off"],
		["Created", formatDateTime(params.user.createdAt)],
		["Updated", formatDateTime(params.user.updatedAt)],
	];

	archive.addHtml(
		"Profile/Profile.html",
		renderArchivePage({
			title: "Profile",
			subtitle: "Account facts and preferences included in this archive.",
			// The introductions the user has seen are a fact about the account, so
			// they sit with it and not with what the app remembers.
			body: `${avatarMarkup}${renderTable(profileRows)}${renderArtifactTourStates(params.tourStates)}`,
		}),
	);
}

/**
 * Every project the user made, with the standing guidance they wrote for it and
 * the library files the project knows.
 *
 * A project is a home for chats, and its instructions are the user's own text
 * about their own work — the same kind of thing as the personal instructions
 * on the profile page, one level down. Its file list is the same kind of
 * statement again: "this document belongs to this project". Names only — the
 * documents themselves are archived whole under `Files/`, and a name is what
 * makes the list readable.
 *
 * A project with neither is still listed: the page is the archive's only record
 * that the project exists at all, and a folder silently missing from an export
 * would read as data loss.
 */
function addProjectsSection(
	archive: ArchiveBuilder,
	params: {
		projectRows: Array<typeof projects.$inferSelect>;
		filesByProjectId: Map<string, string[]>;
	},
) {
	// Oldest first, the order the query already returns: a project's position
	// on the page is a fact about the account, not a preference.
	const body = params.projectRows.length
		? params.projectRows
				.map((project) => {
					const instructionBlock = project.instructions
						? `<pre>${escapeHtml(project.instructions)}</pre>`
						: `<p class="empty">No instructions.</p>`;
					const fileNames = params.filesByProjectId.get(project.id) ?? [];
					const filesBlock = fileNames.length
						? `<h3>Files</h3><ul>${fileNames
								.map((name) => `<li>${escapeHtml(name)}</li>`)
								.join("")}</ul>`
						: `<h3>Files</h3><p class="empty">No files linked to this project.</p>`;
					return `<section>
						<h2>${escapeHtml(project.name)}</h2>
						<p class="meta">Created ${escapeHtml(formatDateTime(project.createdAt))} · Updated ${escapeHtml(formatDateTime(project.updatedAt))}</p>
						${instructionBlock}
						${filesBlock}
					</section>`;
				})
				.join("")
		: `<p class="empty">No projects were found.</p>`;

	archive.addHtml(
		"Projects/Projects.html",
		renderArchivePage({
			title: "Projects",
			subtitle:
				"Your projects, the standing instructions set for each one, and the files each one knows.",
			body,
		}),
	);
}

/**
 * Group the user's project-file links by project, as names.
 *
 * Read here rather than through `project-knowledge.ts` on purpose: this is the
 * export path, and the export deliberately does not go through the ownership
 * scope for the same reason the artifact reads above it do not — everything
 * keyed to this user is the point of the archive. The `user_id` filter is what
 * keeps another user's links out, and it is the only thing that has to.
 *
 * Names come from the artifact row, joined on the link: the link says "which
 * id", and the file the user recognises is the one with the name on it. A link
 * whose artifact is gone cannot exist — the FK cascades — so there is no
 * dangling-name case to render.
 */
async function listProjectFiles(database: ArchiveDb, userId: string) {
	return database
		.select({
			projectId: projectKnowledgeLinks.projectId,
			name: artifacts.name,
			createdAt: projectKnowledgeLinks.createdAt,
		})
		.from(projectKnowledgeLinks)
		.innerJoin(artifacts, eq(projectKnowledgeLinks.artifactId, artifacts.id))
		.where(eq(projectKnowledgeLinks.userId, userId))
		.orderBy(
			asc(projectKnowledgeLinks.projectId),
			asc(projectKnowledgeLinks.createdAt),
			asc(artifacts.name),
		);
}

function groupProjectFileNames(
	rows: Array<{ projectId: string; name: string }>,
): Map<string, string[]> {
	const byProject = new Map<string, string[]>();
	for (const row of rows) {
		const names = byProject.get(row.projectId) ?? [];
		names.push(row.name);
		byProject.set(row.projectId, names);
	}
	return byProject;
}

type ArtifactHistory = {
	versions: Array<typeof artifactVersions.$inferSelect>;
	comments: Array<typeof artifactComments.$inferSelect>;
	storedData: Array<{ key: string; valueJson: string; updatedAt: Date }>;
};

function groupArtifactHistory(rows: {
	versions: Array<typeof artifactVersions.$inferSelect>;
	comments: Array<typeof artifactComments.$inferSelect>;
	storedData: Array<{
		artifactId: string;
		key: string;
		valueJson: string;
		updatedAt: Date;
	}>;
}): Map<string, ArtifactHistory> {
	const byArtifact = new Map<string, ArtifactHistory>();
	const historyOf = (artifactId: string) => {
		const existing = byArtifact.get(artifactId);
		if (existing) return existing;
		const created: ArtifactHistory = {
			versions: [],
			comments: [],
			storedData: [],
		};
		byArtifact.set(artifactId, created);
		return created;
	};
	for (const version of rows.versions) {
		historyOf(version.artifactId).versions.push(version);
	}
	for (const comment of rows.comments) {
		historyOf(comment.artifactId).comments.push(comment);
	}
	for (const entry of rows.storedData) {
		historyOf(entry.artifactId).storedData.push(entry);
	}
	return byArtifact;
}

function authorLabel(author: string): string {
	return author === "alfy" ? "AlfyAI" : "You";
}

/**
 * What the family keeps beside an artifact's current content, as readable
 * HTML: every saved version with its own text (newest first, each folded
 * away), the comment threads, and an App's stored data — its keys and values,
 * the things the user typed into it. User content, so it is archived whole
 * (ruling 24), and scoped to its artifact rather than dumped as a table.
 */
function renderArtifactHistory(history: ArtifactHistory | undefined): string {
	if (!history) return "";
	const sections: string[] = [];

	if (history.versions.length > 0) {
		sections.push(
			`<section><h2>Versions</h2>${history.versions
				.map(
					(version) =>
						`<details><summary>v${escapeHtml(version.versionNumber)} · ${escapeHtml(authorLabel(version.author))} · ${escapeHtml(version.summary)}${version.label ? ` · Name: ${escapeHtml(version.label)}` : ""} · ${escapeHtml(formatDateTime(version.createdAt))}</summary><pre>${escapeHtml(version.body)}</pre></details>`,
				)
				.join("")}</section>`,
		);
	}

	if (history.comments.length > 0) {
		const replies = groupBy(
			history.comments.filter((comment) => comment.parentId),
			(comment) => comment.parentId ?? "",
		);
		const renderComment = (comment: typeof artifactComments.$inferSelect) =>
			`<p class="meta">${escapeHtml(authorLabel(comment.author))} · ${escapeHtml(formatDateTime(comment.createdAt))}${comment.status === "resolved" ? " · Resolved" : ""}</p><pre>${escapeHtml(comment.body)}</pre>`;
		sections.push(
			`<section><h2>Comments</h2><ul>${history.comments
				.filter((comment) => !comment.parentId)
				.map((root) => {
					const thread = replies.get(root.id) ?? [];
					return `<li>${renderComment(root)}${
						thread.length > 0
							? `<ul>${thread.map((reply) => `<li>${renderComment(reply)}</li>`).join("")}</ul>`
							: ""
					}</li>`;
				})
				.join("")}</ul></section>`,
		);
	}

	if (history.storedData.length > 0) {
		sections.push(
			`<section><h2>Stored data</h2>${renderTable(
				history.storedData.map((entry) => [
					entry.key,
					formatStoredValue(entry.valueJson),
					formatDateTime(entry.updatedAt),
				]),
			)}</section>`,
		);
	}

	return sections.join("");
}

function formatStoredValue(valueJson: string): string {
	try {
		return JSON.stringify(JSON.parse(valueJson), null, 2);
	} catch {
		return valueJson;
	}
}

async function addFilesSection(
	archive: ArchiveBuilder,
	params: {
		rootDir: string;
		uploadedArtifacts: Array<typeof artifacts.$inferSelect>;
		readableArtifacts: Array<typeof artifacts.$inferSelect>;
		artifactHistory: Map<string, ArtifactHistory>;
		generatedFiles: Array<typeof chatGeneratedFiles.$inferSelect>;
	},
) {
	for (const artifact of params.uploadedArtifacts) {
		if (!artifact.storagePath) {
			throw new Error(`Uploaded file ${artifact.name} has no storage path`);
		}
		const content = await readRequiredFile(
			params.rootDir,
			artifact.storagePath,
			`uploaded file ${artifact.name}`,
		);
		archive.addBinary(
			`Files/Uploaded/${displayFileName(artifact.name, artifact.extension)}`,
			content,
		);
	}

	for (const file of params.generatedFiles) {
		const content = await readRequiredFile(
			params.rootDir,
			`data/chat-files/${file.storagePath}`,
			`generated file ${file.filename}`,
		);
		archive.addBinary(`Files/Generated/${file.filename}`, content);
	}

	for (const artifact of params.readableArtifacts) {
		const filename = `${displayFileName(artifact.name, artifact.extension)}.html`;
		archive.addHtml(
			`Files/Readable/${filename}`,
			renderArchivePage({
				title: artifact.name,
				subtitle: readableArtifactSubtitle(artifact),
				body: `<pre>${escapeHtml(artifact.contentText ?? "")}</pre>${renderArtifactHistory(
					params.artifactHistory.get(artifact.id),
				)}`,
			}),
		);
	}
}

function addMediaSection(
	archive: ArchiveBuilder,
	rootDir: string,
	rows: Awaited<ReturnType<typeof listMedia>>,
) {
	const links = rows.map((row) => {
		const clip = extname(row.storagePath) === ".mp4";
		const filename = `${row.id}.${clip ? "mp4" : "png"}`;
		const expectedPath = `data/image-files/${row.conversationId}/${filename}`;
		if (row.storagePath !== expectedPath)
			throw new Error("Refusing to archive unsafe media path");
		const path = archiveFilePath(rootDir, row.storagePath, "media file");
		// Create and open each input stream only when the ZIP advances to it.
		// A large account can have hundreds of clips and pictures.
		const binary = Readable.from(
			(async function* () {
				yield* createReadStream(path);
			})(),
		);
		const directory = clip ? "Videos" : "Pictures";
		const written = archive.addBinary(`Media/${directory}/${filename}`, binary);
		return `<li><a href="${escapeHtml(written.slice("Media/".length))}">${escapeHtml(filename)}</a> · ${escapeHtml(formatDateTime(row.createdAt))}</li>`;
	});
	archive.addHtml(
		"Media/Pictures and videos.html",
		renderArchivePage({
			title: "Pictures and videos",
			subtitle: "Original pictures and videos saved in your chats.",
			body: links.length
				? `<ul>${links.join("")}</ul>`
				: '<p class="empty">No saved pictures or videos.</p>',
		}),
	);
}

function addConnectionsSection(
	archive: ArchiveBuilder,
	rows: Awaited<ReturnType<typeof listAccountConnections>>,
) {
	archive.addHtml(
		"Connections/Connections.html",
		renderArchivePage({
			title: "Connections",
			subtitle:
				"Your connected account list. Passwords, keys and tokens are excluded.",
			body: renderTable(
				rows.map((row) => [
					row.label,
					row.provider,
					row.accountIdentifier,
					row.status,
				]),
			),
		}),
	);
}

function addChatsSection(
	archive: ArchiveBuilder,
	params: {
		conversations: Array<typeof conversations.$inferSelect>;
		messages: Array<
			typeof messages.$inferSelect & { conversationUserId: string }
		>;
		importJobs: Array<typeof importJobs.$inferSelect>;
		generatedFiles: Array<typeof chatGeneratedFiles.$inferSelect>;
	},
) {
	const messagesByConversation = groupBy(
		params.messages,
		(row) => row.conversationId,
	);
	const generatedByConversation = groupBy(
		params.generatedFiles,
		(row) => row.conversationId,
	);
	const importSummary =
		params.importJobs.length > 0
			? `ChatGPT import jobs found for this account: ${params.importJobs
					.map(
						(job) =>
							`${job.status} (${job.processedConversations}/${job.totalConversations}) on ${formatDateTime(job.createdAt)}`,
					)
					.join("; ")}.`
			: "";

	const chatLinks: Array<[string, string]> = [];
	for (const conversation of params.conversations) {
		const chatMessages = messagesByConversation.get(conversation.id) ?? [];
		const chatFiles = generatedByConversation.get(conversation.id) ?? [];
		const pagePath = `Chats/${conversation.title || "Untitled Chat"}.html`;
		const writtenPath = archive.addHtml(
			pagePath,
			renderChatPage({
				conversation,
				messages: chatMessages,
				generatedFiles: chatFiles,
				importSummary,
			}),
		);
		chatLinks.push([conversation.title, writtenPath]);
	}

	archive.addHtml(
		"Chats/Chats.html",
		renderArchivePage({
			title: "Chats",
			body: chatLinks.length
				? `<ul>${chatLinks
						.map(
							([title, path]) =>
								`<li><a href="${escapeHtml(relativeLink("Chats/Chats.html", path))}">${escapeHtml(title)}</a></li>`,
						)
						.join("")}</ul>`
				: `<p class="empty">No chats were found for this account.</p>`,
		}),
	);
}

/** The words the archive uses for the answer a user gave an offer. */
const INSTRUCTION_OFFER_STATUS_LABELS: Record<string, string> = {
	pending: "Pending",
	reviewed: "Reviewed",
	dismissed: "Dismissed",
};

/**
 * The instruction offers one message carries, read out of its metadata bag.
 *
 * Only this one field is read, never the bag itself: the metadata also holds
 * diagnostics and raw tool bookkeeping that the archive is deliberately
 * without (the transcript test asserts as much). Degrades to "no offers" on
 * anything malformed — an export must not fail over a field it can skip — and
 * keeps only what the page needs to show, escaped at render time.
 */
function readInstructionOffers(
	metadataJson: string | null,
): Array<{ status: string; scope: string; text: string }> {
	if (!metadataJson) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(metadataJson);
	} catch {
		return [];
	}
	const suggestions = (parsed as { instructionSuggestions?: unknown })
		?.instructionSuggestions;
	if (!Array.isArray(suggestions)) return [];
	return suggestions.flatMap((entry) => {
		const suggestion = entry as {
			status?: unknown;
			text?: unknown;
			scope?: { kind?: unknown; name?: unknown };
		};
		if (typeof suggestion?.text !== "string" || !suggestion.text) return [];
		const isProject = suggestion.scope?.kind === "project";
		const projectName =
			isProject && typeof suggestion.scope?.name === "string"
				? suggestion.scope.name
				: null;
		return [
			{
				status:
					typeof suggestion.status === "string"
						? (INSTRUCTION_OFFER_STATUS_LABELS[suggestion.status] ??
							suggestion.status)
						: "Pending",
				scope: projectName ?? (isProject ? "Project" : "Personal"),
				text: suggestion.text,
			},
		];
	});
}

function renderInstructionOffers(metadataJson: string | null): string {
	const offers = readInstructionOffers(metadataJson);
	if (offers.length === 0) return "";
	return `<section><h3>Instruction offers</h3><ul>${offers
		.map(
			(offer) =>
				`<li><p class="meta">${escapeHtml(offer.status)} · ${escapeHtml(offer.scope)}</p><pre>${escapeHtml(offer.text)}</pre></li>`,
		)
		.join("")}</ul></section>`;
}

function renderChatPage(params: {
	conversation: typeof conversations.$inferSelect;
	messages: Array<
		typeof messages.$inferSelect & { conversationUserId: string }
	>;
	generatedFiles: Array<typeof chatGeneratedFiles.$inferSelect>;
	importSummary: string;
}): string {
	const visibleMessages = params.messages.filter(
		(message) => message.role === "user" || message.role === "assistant",
	);
	const hasImportedMessages = visibleMessages.some((message) =>
		Boolean(message.importSource),
	);
	const fileLinks = params.generatedFiles.length
		? `<section><h2>Files used in this chat</h2><ul>${params.generatedFiles
				.map(
					(file) =>
						`<li><a href="../Files/Generated/${escapeHtml(sanitizePathSegment(file.filename))}">${escapeHtml(file.filename)}</a></li>`,
				)
				.join("")}</ul></section>`
		: "";
	const provenance =
		hasImportedMessages || params.importSummary
			? `<section><h2>Import provenance</h2><p>${hasImportedMessages ? "Imported from ChatGPT." : ""} ${escapeHtml(params.importSummary)}</p></section>`
			: "";

	const body = [
		`<section><h2>Conversation facts</h2>${renderTable([
			["Title", params.conversation.title],
			["Created", formatDateTime(params.conversation.createdAt)],
			["Updated", formatDateTime(params.conversation.updatedAt)],
			["Status", params.conversation.status],
		])}</section>`,
		fileLinks,
		provenance,
		`<section><h2>Transcript</h2>${
			visibleMessages.length
				? visibleMessages
						.map(
							(message) =>
								`<article class="message ${message.role}"><h3>${escapeHtml(capitalize(message.role))}</h3><p class="meta">${escapeHtml(formatDateTime(message.createdAt))}</p><pre>${escapeHtml(message.content)}</pre>${renderInstructionOffers(message.metadataJson)}</article>`,
						)
						.join("")
				: `<p class="empty">No user or assistant messages were found in this conversation.</p>`
		}</section>`,
	].join("");

	return renderArchivePage({
		title: params.conversation.title,
		subtitle:
			"Readable chat transcript with user messages and assistant responses only.",
		body,
	});
}

function addMemorySection(
	archive: ArchiveBuilder,
	params: {
		tasks: Array<typeof conversationTaskStates.$inferSelect>;
		events: Array<typeof memoryEvents.$inferSelect>;
		nativeRows: Array<{ text: string; updatedAt: Date }>;
		explicitEdits: Array<{ text: string | null; changedAt: Date }>;
		memoriesLeftOut: boolean;
	},
) {
	const sections = [
		params.memoriesLeftOut ? MEMORIES_LEFT_OUT_NOTICE : "",
		renderTaskStates(params.tasks),
		renderMemoryEvents(params.events),
		params.nativeRows.length
			? `<h2>Remembered information</h2>${params.nativeRows.map((row) => `<article><p>${escapeHtml(row.text)}</p><p>${escapeHtml(formatDateTime(row.updatedAt))}</p></article>`).join("")}`
			: "",
		params.explicitEdits.length
			? `<h2>Your edits</h2>${params.explicitEdits.map((action) => `<article><p>${escapeHtml(action.text ?? "")}</p><p>${escapeHtml(formatDateTime(action.changedAt))}</p></article>`).join("")}`
			: "",
	].join("");
	archive.addHtml(
		"Memory/Memory.html",
		renderArchivePage({
			title: "Memory",
			subtitle: "Readable app-controlled memory and continuity records.",
			body: sections || `<p class="empty">No memory records were found.</p>`,
		}),
	);

	for (const task of params.tasks) {
		archive.addHtml(
			`Memory/Details/${task.objective || task.taskId}.html`,
			renderArchivePage({
				title: task.objective || "Memory Detail",
				body: renderTable([
					["Status", task.status],
					["Created", formatDateTime(task.createdAt)],
					["Updated", formatDateTime(task.updatedAt)],
					["Decisions", formatJsonList(task.decisionsJson)],
					["Next steps", formatJsonList(task.nextStepsJson)],
					["Open questions", formatJsonList(task.openQuestionsJson)],
					["Facts to preserve", formatJsonList(task.factsToPreserveJson)],
				]),
			}),
		);
	}
}

function addSkillsSection(
	archive: ArchiveBuilder,
	params: {
		skills: Array<typeof userSkillDefinitions.$inferSelect>;
		notes: Array<typeof artifacts.$inferSelect>;
	},
) {
	for (const skill of params.skills) {
		archive.addHtml(
			`Skills/${skill.displayName || skill.id}.html`,
			renderArchivePage({
				title: skill.displayName,
				subtitle: "User-created Skill definition.",
				body: renderTable([
					["Description", skill.description],
					["Instructions", skill.instructions],
					["Enabled", skill.enabled ? "Yes" : "No"],
					["Duration policy", skill.durationPolicy],
					["Question policy", skill.questionPolicy],
					["Notes policy", skill.notesPolicy],
					["Source scope", skill.sourceScope],
					["Version", skill.version],
					["Created", formatDateTime(skill.createdAt)],
					["Updated", formatDateTime(skill.updatedAt)],
				]),
			}),
		);
	}

	for (const note of params.notes) {
		archive.addHtml(
			`Skills/Notes/${note.name || note.id}.html`,
			renderArchivePage({
				title: note.name,
				subtitle: "Skill Note.",
				body: `<pre>${escapeHtml(note.contentText ?? note.summary ?? "")}</pre>`,
			}),
		);
	}

	const skillLinks = params.skills
		.map(
			(skill) =>
				`<li><a href="${escapeHtml(sanitizePathSegment(skill.displayName || skill.id))}.html">${escapeHtml(skill.displayName)}</a></li>`,
		)
		.join("");
	const noteLinks = params.notes
		.map(
			(note) =>
				`<li><a href="Notes/${escapeHtml(sanitizePathSegment(note.name || note.id))}.html">${escapeHtml(note.name)}</a></li>`,
		)
		.join("");
	archive.addHtml(
		"Skills/Skills.html",
		renderArchivePage({
			title: "Skills and Notes",
			body: `<section><h2>User Skills</h2>${skillLinks ? `<ul>${skillLinks}</ul>` : `<p class="empty">No user Skills were found.</p>`}</section><section><h2>Skill Notes</h2>${noteLinks ? `<ul>${noteLinks}</ul>` : `<p class="empty">No Skill Notes were found.</p>`}</section>`,
		}),
	);
}

/** A knob value as a slider holds it: a plain number, 0 for normal. */
const formatKnob = (value: number): string => String(value);

/**
 * The person's read-aloud settings and voices (Plan 3): the voice each
 * language reads with and the speed a reading starts at, as they see them in
 * Settings, and every voice of their own with its base voice and five values.
 * A choice that points nowhere (another person's id, a deleted voice) shows
 * as the default, as a reading would use it. In English, like the rest.
 */
function addReadAloudSection(
	archive: ArchiveBuilder,
	params: {
		user: typeof users.$inferSelect;
		voices: Array<typeof readAloudVoices.$inferSelect>;
	},
) {
	const voices = params.voices.map(toPersonalVoice);
	const choice = resolveChoice(
		{ en: params.user.readAloudEnVoice, hu: params.user.readAloudHuVoice },
		voices,
	);
	const describeChoice = (key: string): string => {
		const own = voices.find((voice) => voice.id === key);
		if (own) return `${own.name} (made from ${own.baseName})`;
		return builtInVoice(key)?.name ?? key;
	};

	const voiceSections = voices
		.map((voice: PersonalVoice, index) => {
			const row = params.voices[index];
			return `<section><h2>${escapeHtml(voice.name)}</h2>${renderTable([
				["Based on", voice.baseName],
				["Language", voice.language === "hu" ? "Hungarian" : "English"],
				["Pace", formatKnob(voice.knobs.pace)],
				["Pitch", formatKnob(voice.knobs.pitch)],
				["Depth", formatKnob(voice.knobs.depth)],
				["Energy", formatKnob(voice.knobs.energy)],
				["Projection", formatKnob(voice.knobs.projection)],
				["Created", formatDateTime(row?.createdAt ?? null)],
				["Updated", formatDateTime(row?.updatedAt ?? null)],
			])}</section>`;
		})
		.join("");

	archive.addHtml(
		"Read aloud/Read aloud.html",
		renderArchivePage({
			title: "Read aloud",
			subtitle:
				"The voices that read replies aloud for you, and the voices you made.",
			body: `<section><h2>Your choices</h2>${renderTable([
				["English voice", describeChoice(choice.en)],
				["Hungarian voice", describeChoice(choice.hu)],
				["Default speed", `${readingSpeedOf(params.user.readAloudSpeed)}×`],
			])}</section><section><h2>Your voices</h2>${
				voices.length === 0
					? `<p class="empty">No voices of your own were found.</p>`
					: `<p>Each value is a slider position, 0 being normal: Pace and Pitch run from -2 to 2, Depth from 0 to 4, Energy from -4 to 4, Projection from -1.5 to 2.</p>`
			}</section>${voiceSections}`,
		}),
	);
}

function addUsageSection(
	archive: ArchiveBuilder,
	params: {
		usageRows: Array<typeof usageEvents.$inferSelect>;
		analyticsConversationRows: Array<
			typeof analyticsConversations.$inferSelect
		>;
	},
) {
	const summary = summarizeUsage(params.usageRows);
	const monthlyRows = Array.from(summary.months.entries()).map(
		([month, value]) => [
			month,
			value.messages,
			value.tokens,
			formatUsdMicros(value.costUsdMicros),
		],
	);
	const modelRows = Array.from(summary.models.entries()).map(
		([model, value]) => [
			model,
			value.messages,
			value.tokens,
			formatUsdMicros(value.costUsdMicros),
		],
	);
	const conversationMonths = summarizeAnalyticsConversations(
		params.analyticsConversationRows,
	);

	archive.addHtml(
		"Usage/Usage Summary.html",
		renderArchivePage({
			title: "Usage Summary",
			subtitle: "Personal usage summaries, not raw analytics event payloads.",
			body: [
				`<section><h2>Totals</h2>${renderTable([
					["Messages with usage", summary.messages],
					["Total tokens", summary.tokens],
					["Estimated cost", formatUsdMicros(summary.costUsdMicros)],
				])}</section>`,
				`<section><h2>By month</h2>${monthlyRows.length ? renderTable(monthlyRows) : `<p class="empty">No usage rows were found.</p>`}</section>`,
				`<section><h2>By model</h2>${modelRows.length ? renderTable(modelRows) : `<p class="empty">No usage rows were found.</p>`}</section>`,
				`<section><h2>Conversation summaries</h2>${
					conversationMonths.length
						? renderTable(conversationMonths)
						: `<p class="empty">No conversation analytics summaries were found.</p>`
				}</section>`,
			].join(""),
		}),
	);
}

function addExclusionsPage(archive: ArchiveBuilder) {
	archive.addHtml(
		"What is not included.html",
		renderArchivePage({
			title: "What is not included",
			body: `<ul>${EXCLUSION_NOTES.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>`,
		}),
	);
}

function addEntryPage(
	archive: ArchiveBuilder,
	params: {
		now: Date;
		userDisplayName: string;
		conversationCount: number;
		projectCount: number;
		uploadedFileCount: number;
		generatedFileCount: number;
		mediaCount: number;
		connectionCount: number;
		memoryCount: number;
		memoriesLeftOut: boolean;
		skillCount: number;
		noteCount: number;
		readAloudVoiceCount: number;
		usageEventCount: number;
	},
) {
	const nav = [
		{
			id: "profile",
			title: "Profile",
			subtitle: "Your account details and selected preferences.",
			open: true,
			body: `<div class="profile-grid">
				<a class="field" href="Profile/Profile.html">
					<div class="field-label">Profile page</div>
					<div class="field-value">Open profile and preferences</div>
				</a>
				<a class="field" href="Read aloud/Read aloud.html">
					<div class="field-label">Read aloud</div>
					<div class="field-value">${escapeHtml(params.readAloudVoiceCount)} ${params.readAloudVoiceCount === 1 ? "voice" : "voices"} of your own, and which voices read for you</div>
				</a>
				<div class="field">
					<div class="field-label">Prepared for</div>
					<div class="field-value">${escapeHtml(params.userDisplayName)}</div>
				</div>
				<div class="field">
					<div class="field-label">Format</div>
					<div class="field-value">Human-readable ZIP</div>
				</div>
			</div>`,
		},
		{
			id: "chats",
			title: "Chats",
			subtitle:
				"Readable transcripts with user messages and assistant replies.",
			body: `<div class="chat-list">
				<a class="chat-row" href="Chats/Chats.html">
					<div>
						<p class="chat-title">Chat transcripts</p>
						<p class="chat-preview">Open the chat index and individual conversation pages.</p>
					</div>
					<div class="chat-meta">${escapeHtml(params.conversationCount)} conversations</div>
				</a>
			</div>`,
		},
		{
			id: "projects",
			title: "Projects",
			subtitle:
				"Your projects, the standing instructions set for each one, and the files each one knows.",
			body: `<div class="chat-list">
				<a class="chat-row" href="Projects/Projects.html">
					<div>
						<p class="chat-title">Projects, their instructions, and their files</p>
						<p class="chat-preview">Open the page listing every project you made, with the guidance you set for it and the names of the library files it knows.</p>
					</div>
					<div class="chat-meta">${escapeHtml(params.projectCount)} projects</div>
				</a>
			</div>`,
		},
		{
			id: "files",
			title: "Files",
			subtitle:
				"Uploaded files and generated files, with readable previews when available.",
			body: `<div class="file-grid">
				<a class="file-tile" href="Files/Uploaded">
					<div class="file-kind">Uploaded</div>
					<div class="file-name">${escapeHtml(params.uploadedFileCount)} original files</div>
					<div class="file-meta">Knowledge Base originals</div>
				</a>
				<a class="file-tile" href="Files/Generated">
					<div class="file-kind">Generated</div>
					<div class="file-name">${escapeHtml(params.generatedFileCount)} generated files</div>
					<div class="file-meta">Files created from chats</div>
				</a>
				<a class="file-tile" href="Files/Readable">
					<div class="file-kind">Readable</div>
					<div class="file-name">Readable previews</div>
					<div class="file-meta">Existing extracted text only</div>
				</a>
			</div>`,
		},
		{
			id: "media",
			title: "Pictures and videos",
			subtitle: "Original pictures and videos saved in your chats.",
			body: `<p><a href="Media/Pictures and videos.html">Open ${escapeHtml(params.mediaCount)} pictures and videos</a></p>`,
		},
		{
			id: "connections",
			title: "Connections",
			subtitle:
				"Your connected accounts and their status. Passwords, keys and tokens are excluded.",
			body: `<p><a href="Connections/Connections.html">Open ${escapeHtml(params.connectionCount)} connections</a></p>`,
		},
		{
			id: "memory",
			title: "Memory",
			subtitle:
				"App-controlled memory and continuity records in readable language.",
			body: `${params.memoriesLeftOut ? MEMORIES_LEFT_OUT_NOTICE : ""}<div class="memory-grid">
				<a class="memory-item" href="Memory/Memory.html">
					<div class="memory-source">Memory records</div>
					<div class="memory-text">${escapeHtml(params.memoryCount)} remembered items and continuity records</div>
					<div class="memory-meta">Detailed pages are linked from the memory index.</div>
				</a>
				<a class="memory-item" href="Skills/Skills.html">
					<div class="memory-source">Skills and notes</div>
					<div class="memory-text">${escapeHtml(params.skillCount)} user Skills and ${escapeHtml(params.noteCount)} Skill Notes</div>
					<div class="memory-meta">User-created Skill material only.</div>
				</a>
			</div>`,
		},
		{
			id: "usage",
			title: "Usage",
			subtitle:
				"Simple personal usage summaries instead of raw analytics events.",
			body: `<div class="analytics-layout">
				<table aria-label="Usage summary">
					<tbody>
						<tr><th>Usage rows summarized</th><td>${escapeHtml(params.usageEventCount)}</td></tr>
						<tr><th>Summary page</th><td><a href="Usage/Usage Summary.html">Usage/Usage Summary.html</a></td></tr>
					</tbody>
				</table>
			</div>`,
		},
		{
			id: "excluded",
			title: "Not included",
			subtitle: "A short list of data that is not part of this archive.",
			body: `<div class="notice">${EXCLUSION_NOTES.map(escapeHtml).join(" ")}</div><p><a href="What is not included.html">Open the full exclusion notes</a></p>`,
		},
	];
	archive.addHtml(
		ENTRY_FILE,
		renderArchiveEntryPage({
			title: "Account Data Archive",
			heroCopy:
				"A readable copy of the AlfyAI data stored for this account when the archive was created. Use the sections below to review your profile, chats, files, pictures and videos, connections, memory, skills, read-aloud voices, and usage.",
			preparedFor: params.userDisplayName,
			created: formatDateTime(params.now),
			metrics: [
				{ value: params.conversationCount, label: "Chats" },
				{
					value: params.uploadedFileCount + params.generatedFileCount,
					label: "Original files",
				},
				{ value: params.memoryCount, label: "Memory records" },
				{ value: params.usageEventCount, label: "Usage rows" },
			],
			sections: nav,
		}),
	);
}

async function listConversations(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(conversations)
		.where(eq(conversations.userId, userId))
		.orderBy(asc(conversations.createdAt));
}

async function listMessages(database: ArchiveDb, userId: string) {
	return database
		.select({
			id: messages.id,
			conversationId: messages.conversationId,
			messageSequence: messages.messageSequence,
			role: messages.role,
			content: messages.content,
			thinking: messages.thinking,
			toolCalls: messages.toolCalls,
			metadataJson: messages.metadataJson,
			importSource: messages.importSource,
			createdAt: messages.createdAt,
			conversationUserId: conversations.userId,
		})
		.from(messages)
		.innerJoin(conversations, eq(messages.conversationId, conversations.id))
		.where(eq(conversations.userId, userId))
		.orderBy(
			asc(messages.conversationId),
			asc(messages.messageSequence),
			asc(messages.createdAt),
		);
}

/**
 * The user's own projects, with their instructions.
 *
 * Deliberately its own read rather than `projects.ts`'s `listProjects`: that
 * one is the shell payload's service and strips the text on purpose, which is
 * exactly what this export must not do.
 */
async function listProjects(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(projects)
		.where(eq(projects.userId, userId))
		.orderBy(asc(projects.createdAt));
}

async function listArtifacts(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(artifacts)
		.where(eq(artifacts.userId, userId))
		.orderBy(asc(artifacts.createdAt));
}

/**
 * The artifact family's history, threads and stored App data (Feature 2).
 *
 * Read directly, bypassing the ownership scope for the same reason
 * `listArtifacts` above does: everything keyed to this user is the point of
 * the export, incognito conversations included. The user filter is the only
 * guard between this user and another, so every one of the three keeps it —
 * versions and comments by their own `user_id`, and key-value rows, which have
 * no user column, through the artifact that owns them.
 */
async function listArtifactVersions(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(artifactVersions)
		.where(eq(artifactVersions.userId, userId))
		.orderBy(
			asc(artifactVersions.artifactId),
			desc(artifactVersions.versionNumber),
		);
}

async function listArtifactComments(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(artifactComments)
		.where(eq(artifactComments.userId, userId))
		.orderBy(
			asc(artifactComments.artifactId),
			asc(artifactComments.createdAt),
			sql`${artifactComments}.rowid`,
		);
}

async function listArtifactStoredData(database: ArchiveDb, userId: string) {
	return database
		.select({
			artifactId: artifactKv.artifactId,
			key: artifactKv.key,
			valueJson: artifactKv.valueJson,
			updatedAt: artifactKv.updatedAt,
		})
		.from(artifactKv)
		.innerJoin(artifacts, eq(artifactKv.artifactId, artifacts.id))
		.where(eq(artifacts.userId, userId))
		.orderBy(asc(artifactKv.artifactId), asc(artifactKv.key));
}

async function listGeneratedFiles(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(chatGeneratedFiles)
		.where(eq(chatGeneratedFiles.userId, userId))
		.orderBy(asc(chatGeneratedFiles.createdAt));
}

async function listMedia(database: ArchiveDb, userId: string) {
	return database
		.select({
			id: imageFiles.id,
			conversationId: imageFiles.conversationId,
			storagePath: imageFiles.storagePath,
			createdAt: imageFiles.createdAt,
		})
		.from(imageFiles)
		.innerJoin(conversations, eq(conversations.id, imageFiles.conversationId))
		.where(and(eq(imageFiles.userId, userId), eq(conversations.userId, userId)))
		.orderBy(asc(imageFiles.createdAt), asc(imageFiles.id));
}

async function listAccountConnections(database: ArchiveDb, userId: string) {
	// Explicit allowlist. Connection configs and credential columns never enter the archive.
	return database
		.select({
			provider: userConnections.provider,
			label: userConnections.label,
			accountIdentifier: userConnections.accountIdentifier,
			status: userConnections.status,
		})
		.from(userConnections)
		.where(eq(userConnections.userId, userId))
		.orderBy(asc(userConnections.provider), asc(userConnections.label));
}

async function listTaskStates(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(conversationTaskStates)
		.where(eq(conversationTaskStates.userId, userId))
		.orderBy(asc(conversationTaskStates.createdAt));
}

async function listMemoryBehaviorEvents(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(memoryEvents)
		.where(eq(memoryEvents.userId, userId))
		.orderBy(asc(memoryEvents.observedAt));
}

async function listArtifactTourStates(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(artifactTourStates)
		.where(eq(artifactTourStates.userId, userId))
		.orderBy(desc(artifactTourStates.updatedAt));
}

async function listReadAloudVoices(database: ArchiveDb, userId: string) {
	return (
		database
			.select()
			.from(readAloudVoices)
			.where(eq(readAloudVoices.userId, userId))
			// `created_at` has a second's grain: the row id breaks the tie in making order.
			.orderBy(asc(readAloudVoices.createdAt), sql`rowid`)
	);
}

async function listUserSkills(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(userSkillDefinitions)
		.where(
			and(
				eq(userSkillDefinitions.userId, userId),
				eq(userSkillDefinitions.ownership, "user"),
				eq(userSkillDefinitions.skillKind, "user_skill"),
			),
		)
		.orderBy(asc(userSkillDefinitions.createdAt));
}

async function listImportJobs(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(importJobs)
		.where(eq(importJobs.userId, userId))
		.orderBy(asc(importJobs.createdAt));
}

async function listUsageEvents(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(usageEvents)
		.where(eq(usageEvents.userId, userId))
		.orderBy(asc(usageEvents.billingMonth), asc(usageEvents.createdAt));
}

async function listAnalyticsConversations(database: ArchiveDb, userId: string) {
	return database
		.select()
		.from(analyticsConversations)
		.where(eq(analyticsConversations.userId, userId))
		.orderBy(asc(analyticsConversations.billingMonth));
}

function archiveFilePath(
	rootDir: string,
	storagePath: string,
	description: string,
) {
	const root = resolve(rootDir);
	const fullPath = resolve(root, storagePath);
	if (fullPath !== root && !fullPath.startsWith(`${root}${sep}`)) {
		throw new Error(`Refusing to archive unsafe ${description}`);
	}
	return fullPath;
}

async function readRequiredFile(
	rootDir: string,
	storagePath: string,
	description: string,
): Promise<Buffer> {
	const fullPath = archiveFilePath(rootDir, storagePath, description);
	try {
		return await readFile(fullPath);
	} catch (error) {
		throw new Error(`Failed to read ${description}`, { cause: error });
	}
}

function renderTaskStates(
	rows: Array<typeof conversationTaskStates.$inferSelect>,
) {
	if (rows.length === 0) return "";
	return `<section><h2>Continuity</h2>${renderTable(
		rows.map((row) => [
			row.objective,
			row.status,
			formatJsonList(row.decisionsJson),
			formatJsonList(row.nextStepsJson),
			formatDateTime(row.updatedAt),
		]),
	)}</section>`;
}

function renderMemoryEvents(rows: Array<typeof memoryEvents.$inferSelect>) {
	if (rows.length === 0) return "";
	return `<section><h2>Memory events</h2>${renderTable(
		rows.map((row) => [
			row.domain,
			row.eventType,
			memoryEventSummary(row),
			formatDateTime(row.observedAt),
		]),
	)}</section>`;
}

/** Kind labels for the first-open tour, in the same words the app itself
 *  uses (`artifacts.type.*`, Slice 0) — never "artifact" (ADR-0066). Keyed by
 *  the kinds whose tour ships (ruling 69): a row for any other kind cannot be
 *  written, and if one ever turned up it reads as the stored word, so the
 *  archive never names a kind the product does not offer. */
const ARTIFACT_TOUR_KIND_LABELS: Record<ShippedArtifactTourType, string> = {
	document: "Document",
	app: "App",
	canvas: "Canvas",
	image: "Image",
};

/**
 * Feature introductions the user has already seen. The row names only a
 * kind and a completed/dismissed status — no conversation id, no artifact
 * id, and the raw `content_key` is deliberately left off this page, since it
 * identifies a campaign snapshot rather than anything the user wrote or read
 * (decisions.md ruling 33).
 */
function renderArtifactTourStates(
	rows: Array<typeof artifactTourStates.$inferSelect>,
) {
	if (rows.length === 0) return "";
	return `<section><h2>Feature introductions seen</h2>${renderTable(
		rows.map((row) => [
			isShippedArtifactTourType(row.artifactType)
				? ARTIFACT_TOUR_KIND_LABELS[row.artifactType]
				: row.artifactType,
			row.status,
			formatDateTime(row.completedAt ?? row.dismissedAt),
		]),
	)}</section>`;
}

function memoryEventSummary(row: typeof memoryEvents.$inferSelect): string {
	const payload = parseJsonRecord(row.payloadJson);
	if (typeof payload?.summary === "string") return payload.summary;
	if (typeof payload?.content === "string") return payload.content;
	if (typeof payload?.text === "string") return payload.text;
	return row.subjectId ?? row.relatedId ?? "";
}

function summarizeUsage(rows: Array<typeof usageEvents.$inferSelect>) {
	const summary = {
		messages: 0,
		tokens: 0,
		costUsdMicros: 0,
		months: new Map<
			string,
			{ messages: number; tokens: number; costUsdMicros: number }
		>(),
		models: new Map<
			string,
			{ messages: number; tokens: number; costUsdMicros: number }
		>(),
	};

	for (const row of rows) {
		summary.messages += 1;
		summary.tokens += row.totalTokens;
		summary.costUsdMicros += row.costUsdMicros;

		const month = getUsageBucket(summary.months, row.billingMonth);
		month.messages += 1;
		month.tokens += row.totalTokens;
		month.costUsdMicros += row.costUsdMicros;

		const modelName =
			row.modelDisplayName ?? row.providerDisplayName ?? "Unknown model";
		const model = getUsageBucket(summary.models, modelName);
		model.messages += 1;
		model.tokens += row.totalTokens;
		model.costUsdMicros += row.costUsdMicros;
	}

	return summary;
}

function getUsageBucket(
	map: Map<string, { messages: number; tokens: number; costUsdMicros: number }>,
	key: string,
) {
	const existing = map.get(key);
	if (existing) return existing;
	const created = { messages: 0, tokens: 0, costUsdMicros: 0 };
	map.set(key, created);
	return created;
}

function summarizeAnalyticsConversations(
	rows: Array<typeof analyticsConversations.$inferSelect>,
) {
	const months = new Map<string, number>();
	for (const row of rows) {
		months.set(row.billingMonth, (months.get(row.billingMonth) ?? 0) + 1);
	}
	return Array.from(months.entries()).map(([month, count]) => [
		month,
		`${count} conversation${count === 1 ? "" : "s"}`,
	]);
}

function renderTable(rows: Array<Array<unknown>>): string {
	if (rows.length === 0) return `<p class="empty">No rows.</p>`;
	return `<table><tbody>${rows
		.map(
			(row) =>
				`<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`,
		)
		.join("")}</tbody></table>`;
}

function formatJsonList(value: string | null): string {
	if (!value) return "";
	try {
		const parsed = JSON.parse(value);
		if (Array.isArray(parsed)) {
			return parsed.map((item) => String(item)).join("; ");
		}
		return String(parsed);
	} catch {
		return value;
	}
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
	const grouped = new Map<string, T[]>();
	for (const row of rows) {
		const value = key(row);
		const group = grouped.get(value) ?? [];
		group.push(row);
		grouped.set(value, group);
	}
	return grouped;
}

function formatDateForFilename(date: Date): string {
	return date.toISOString().slice(0, 10);
}

function formatDateTime(value: Date | number | null): string {
	if (!value) return "";
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function formatUsdMicros(value: number): string {
	return `$${(value / 1_000_000).toFixed(6)}`;
}

function displayFileName(name: string, extension: string | null): string {
	if (extname(name) || !extension) return basename(name);
	return `${basename(name)}.${extension}`;
}

function readableArtifactSubtitle(
	artifact: typeof artifacts.$inferSelect,
): string {
	switch (artifact.type) {
		case "source_document":
			return "Readable text already stored for an uploaded file.";
		case "normalized_document":
			return "Readable normalized document text already stored by AlfyAI.";
		case "generated_output":
			return "Readable generated file content already stored by AlfyAI.";
		case "artifact":
			return "Something AlfyAI made in a chat: its current content, its saved versions, its comments and anything stored in it.";
		default:
			return "Readable stored content.";
	}
}

function sanitizePathSegment(value: string): string {
	const safe = Array.from(basename(String(value || "Untitled")))
		.map((char) =>
			char.charCodeAt(0) < 32 || '<>:"\\|?*'.includes(char) ? "-" : char,
		)
		.join("")
		.replaceAll(/\s+/g, " ")
		.trim();
	return safe || "Untitled";
}

function relativeLink(_from: string, to: string): string {
	return to.startsWith("Chats/") ? to.slice("Chats/".length) : to;
}

function capitalize(value: string): string {
	return value ? `${value[0].toUpperCase()}${value.slice(1)}` : value;
}
