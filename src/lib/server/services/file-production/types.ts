// The file-production job contract projected to clients (conversation
// detail, FileProductionCard.svelte), plus the legacy ChatGeneratedFile
// shape file-production/read-model.ts backfills into it. Relocated out of
// the former src/lib/types.ts god-module (architecture-deepening T1); this
// file carries no behavior change, only a new home. ChatGeneratedFile is
// deliberately kept HERE rather than in chat-files.ts — the "obsolete
// surfaces" architecture-boundary test forbids read-model.ts from eagerly
// importing chat-files.ts (which pulls in document-extraction), so
// chat-files.ts imports this pure, dependency-light type back from here.
import type { WorkingDocumentFamilyStatus } from "$lib/server/services/knowledge/types";

/**
 * Where a SUCCEEDED attempt keeps its warnings: a key in
 * `file_production_job_attempts.diagnostics_json`, written by the ledger when
 * the attempt completes and read back by the read model as the job's
 * `warnings`. Kept here, in the dependency-free contract module, so the
 * writer and the reader cannot drift apart.
 */
export const FILE_PRODUCTION_ATTEMPT_WARNINGS_KEY = "warnings";

export function parseFileProductionAttemptWarnings(
	diagnosticsJson: string | null | undefined,
): string[] {
	if (!diagnosticsJson) return [];
	try {
		const parsed = JSON.parse(diagnosticsJson) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return [];
		}
		const warnings = (parsed as Record<string, unknown>)[
			FILE_PRODUCTION_ATTEMPT_WARNINGS_KEY
		];
		return Array.isArray(warnings)
			? warnings.filter(
					(warning): warning is string =>
						typeof warning === "string" && warning.trim().length > 0,
				)
			: [];
	} catch {
		return [];
	}
}

// Generated file from chat (AI-generated files)
export interface ChatGeneratedFile {
	id: string;
	conversationId: string;
	assistantMessageId?: string | null;
	artifactId?: string | null;
	documentFamilyId?: string | null;
	documentFamilyStatus?: WorkingDocumentFamilyStatus | null;
	documentLabel?: string | null;
	documentRole?: string | null;
	versionNumber?: number | null;
	originConversationId?: string | null;
	originAssistantMessageId?: string | null;
	sourceChatFileId?: string | null;
	filename: string;
	mimeType: string | null;
	sizeBytes: number;
	createdAt: number;
}

/**
 * Phase 6 D8 — the `inline_text` production mode.
 *
 * Bytes we already hold, written straight to storage: no Docker container, no
 * renderer, no sandbox timeout. Restricted at intake to outputs whose registry
 * entry is text-validated and is not a document source (`isInlineTextOutputType`),
 * which is precisely the set `buildTextFileProgram` was being used for. A
 * PDF/DOCX/HTML request still goes to the report renderers; an XLSX/PPTX/ZIP
 * request still goes to the sandbox.
 *
 * It travels the SAME durable job ledger as every other mode — same storage
 * adapter, same `validateGeneratedOutputFile`, same limits, same idempotency,
 * same memory sync — so the card, retry/cancel/dismiss, download/preview and
 * readback behave identically.
 *
 * `content` is one string shared by every entry in `files`: a request may ask
 * for the same text as both `.md` and `.txt`.
 */
export interface FileProductionInlineTextFile {
	readonly filename: string;
	readonly outputType: string;
}

export interface FileProductionInlineTextRequest {
	readonly sourceMode: "inline_text";
	/** Verbatim. The tool has already trimmed it; nothing else rewrites it. */
	readonly content: string;
	readonly files: readonly FileProductionInlineTextFile[];
}

/**
 * The value `file_production_jobs.source_mode` carries for an inline_text job.
 * The column is a plain `text` with no CHECK constraint and no enum, so the new
 * mode needs no migration; `read-model.ts` reads it as `string | null` and the
 * only consumer that branches on its value is
 * `generated-file-serving.resolvePreviewProfile`, which asks about
 * `document_source` for `text/html` previews only — an output type inline_text
 * can never produce.
 */
export const FILE_PRODUCTION_INLINE_TEXT_SOURCE_MODE = "inline_text" as const;

/**
 * The `file_production_jobs.origin` of a file the reader asked for from a panel's
 * Download (a Document's PDF, Word or Markdown, an App's `.html`), never one a
 * reply made. The panel follows the job itself and starts the download when it has
 * finished, so the job belongs to no reply: no list of a conversation's jobs
 * carries it (`read-model.ts`), which is what keeps the chat from stamping it on
 * the next reply as a card the reply never made (friction audit F1). The column is
 * plain text, so the value needs no migration.
 */
export const ARTIFACT_EXPORT_JOB_ORIGIN = "artifact_export" as const;

export type FileProductionJobStatus =
	| "queued"
	| "running"
	| "succeeded"
	| "failed"
	| "cancelled";

export interface FileProductionJobFile {
	id: string;
	filename: string;
	mimeType: string | null;
	sizeBytes: number;
	downloadUrl: string;
	previewUrl: string | null;
	artifactId?: string | null;
	documentFamilyId?: string | null;
	documentFamilyStatus?: WorkingDocumentFamilyStatus | null;
	documentLabel?: string | null;
	documentRole?: string | null;
	versionNumber?: number | null;
	originConversationId?: string | null;
	originAssistantMessageId?: string | null;
	sourceChatFileId?: string | null;
}

export interface FileProductionJob {
	id: string;
	conversationId: string;
	assistantMessageId?: string | null;
	title: string;
	status: FileProductionJobStatus;
	stage?: string | null;
	createdAt: number;
	updatedAt: number;
	attemptStartedAt?: number;
	lastHeartbeatAt?: number;
	files: FileProductionJobFile[];
	warnings: string[];
	dismissed: boolean;
	error?: {
		code: string;
		message: string;
		retryable: boolean;
	} | null;
	/**
	 * `file_production_jobs.source_mode` verbatim: `"program"`,
	 * `"document_source"`, `"inline_text"`, or `null` for a job the column
	 * predates — every legacy-synthesised job (`ensureLegacyJobs`) included,
	 * since it never wrote the column at all.
	 */
	sourceMode: string | null;
	/**
	 * Set on a succeeded job whose files were all deleted (the panel's Delete of
	 * a File): the chat says "The file has been deleted" instead of showing an
	 * empty card. `canRegenerate`: the job kept the request it was made from, so
	 * the same job can make the file again. A job that lost only some of its
	 * files is not marked — its remaining files show as ever.
	 */
	filesDeleted?: { canRegenerate: boolean };
	/**
	 * Set on a succeeded job that kept the request it was made from: the same
	 * job can make its files again, which is what lets the delete confirm say
	 * "you can regenerate it from the chat" and not "it can't be undone".
	 * Absent for a legacy job with no request and for any job that has not
	 * succeeded.
	 */
	canRegenerate?: true;
}
