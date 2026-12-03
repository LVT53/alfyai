// The one comment layer the whole family shares (ruling 11): threads, replies,
// resolve and delete over the single `artifact_comments` table, with an
// opaque, validated anchor. Where an anchor lands in a Document or on a Canvas
// is each kind's own resolver's business (slices 1 and 3); this module only
// stores it, and reads back `null` — an orphan — for one that no longer
// parses, never a crash.
//
// Every function resolves the artifact through `readScopedArtifactRow` first:
// a comment is exactly as private as the artifact it is on.
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import { artifactComments } from "$lib/server/db/schema";
import type { Anchor } from "$lib/shared/artifacts/anchor";
import { canvasAnchorResolver } from "$lib/shared/artifacts/comments";
import { runCanvasAlfyReply } from "./canvas-comments";
import { ARTIFACT_COMMENT_BODY_MAX_CHARS } from "./limits";
import { kindForArtifactRow, readScopedArtifactRow } from "./record";
import type {
	AlfyCommentReplyResult,
	AlfyThreadContext,
	ArtifactAuthor,
	ArtifactComment,
	ArtifactCommentStatus,
	ArtifactScopeOptions,
} from "./types";

type CommentTarget = {
	userId: string;
	artifactId: string;
} & ArtifactScopeOptions;

function isNonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value.length > 0;
}

function toAnchor(value: unknown): Anchor | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const candidate = value as Record<string, unknown>;
	switch (candidate.kind) {
		case "text": {
			const { blockId, quote, prefix, suffix } = candidate;
			// The context may be EMPTY: the editor captures it inside the
			// block, so a selection at a block's start has no prefix and one at
			// its end has no suffix — a whole heading, a first word, a whole
			// task line. Requiring both non-empty refused every such comment
			// with a 400 (RV-1A). An empty context is still a valid anchor: the
			// quote and its block carry it.
			if (
				!isNonEmptyString(blockId) ||
				!isNonEmptyString(quote) ||
				typeof prefix !== "string" ||
				typeof suffix !== "string"
			) {
				return null;
			}
			return { kind: "text", blockId, quote, prefix, suffix };
		}
		case "node":
			return isNonEmptyString(candidate.nodeId)
				? { kind: "node", nodeId: candidate.nodeId }
				: null;
		case "point": {
			const { x, y } = candidate;
			return typeof x === "number" &&
				Number.isFinite(x) &&
				typeof y === "number" &&
				Number.isFinite(y)
				? { kind: "point", x, y }
				: null;
		}
		default:
			return null;
	}
}

/**
 * The only anchor parser. Validates rather than trusts: `null` input,
 * malformed JSON, an unknown `kind`, a missing or wrong-typed field — each is
 * `null`, which the UI renders as an orphaned comment. Fields beyond the shape
 * are dropped, not carried.
 */
export function parseArtifactAnchor(json: string | null): Anchor | null {
	if (!json) return null;
	try {
		return toAnchor(JSON.parse(json));
	} catch {
		return null;
	}
}

type CommentRow = typeof artifactComments.$inferSelect;

function mapComment(row: CommentRow): ArtifactComment {
	return {
		id: row.id,
		artifactId: row.artifactId,
		parentId: row.parentId ?? null,
		// A reply's column is NULL: it is anchored to its parent.
		anchor: row.parentId ? null : parseArtifactAnchor(row.anchorJson),
		author: row.author as ArtifactAuthor,
		body: row.body,
		status: row.status as ArtifactCommentStatus,
		createdAt: row.createdAt.getTime(),
		replies: [],
	};
}

/**
 * A root comment needs a valid anchor; a reply needs a root parent on the same
 * artifact and is stored with a NULL anchor whatever it was handed. Refusals —
 * an over-long body, a root with no anchor, a reply to a reply, an unreachable
 * artifact — are `null`, never a throw.
 */
export async function createComment(
	params: CommentTarget & {
		anchor: Anchor | null;
		author: ArtifactAuthor;
		body: string;
		parentId?: string | null;
	},
): Promise<ArtifactComment | null> {
	const artifact = await readScopedArtifactRow(params);
	if (!artifact) return null;
	if (Array.from(params.body).length > ARTIFACT_COMMENT_BODY_MAX_CHARS) {
		return null;
	}

	// Normalised once, so the root-vs-reply choice below and the stored value
	// can never disagree: an empty string is falsy, chooses the root path the
	// same as omitting parentId, and must not reach the database as the
	// literal string "" — no comment id is ever equal to it, so inserting it
	// verbatim (the previous `params.parentId ?? null`, which only replaces
	// null/undefined) threw a FOREIGN KEY error instead of refusing cleanly.
	const parentId = params.parentId ? params.parentId : null;

	let anchorJson: string | null = null;
	if (parentId) {
		const [parent] = await db
			.select({ parentId: artifactComments.parentId })
			.from(artifactComments)
			.where(
				and(
					eq(artifactComments.id, parentId),
					eq(artifactComments.artifactId, artifact.id),
					eq(artifactComments.userId, params.userId),
				),
			)
			.limit(1);
		// One level of threading: a reply's parent is a root.
		if (!parent || parent.parentId) return null;
	} else {
		const anchor = toAnchor(params.anchor);
		if (!anchor) return null;
		// A board places node and point anchors only: a Document's text anchor
		// would be an orphan the moment it was stored, so it is refused here
		// rather than shown as one (ruling 11: the resolver's `kinds`).
		if (
			kindForArtifactRow(artifact) === "canvas" &&
			!canvasAnchorResolver.kinds.includes(anchor.kind)
		) {
			return null;
		}
		anchorJson = JSON.stringify(anchor);
	}

	const [row] = await db
		.insert(artifactComments)
		.values({
			id: randomUUID(),
			artifactId: artifact.id,
			userId: params.userId,
			parentId,
			anchorJson,
			author: params.author,
			body: params.body,
			status: "open",
			createdAt: new Date(),
		})
		.returning();
	return row ? mapComment(row) : null;
}

/** Root threads oldest first, each with its replies nested oldest first. */
export async function listComments(
	params: CommentTarget,
): Promise<ArtifactComment[]> {
	const artifact = await readScopedArtifactRow(params);
	if (!artifact) return [];
	const rows = await db
		.select()
		.from(artifactComments)
		.where(
			and(
				eq(artifactComments.artifactId, artifact.id),
				eq(artifactComments.userId, params.userId),
			),
		)
		// `created_at` is second-resolution; insertion order breaks the tie.
		.orderBy(asc(artifactComments.createdAt), sql`rowid`);

	const roots: ArtifactComment[] = [];
	const rootsById = new Map<string, ArtifactComment>();
	for (const row of rows) {
		if (row.parentId) continue;
		const root = mapComment(row);
		roots.push(root);
		rootsById.set(root.id, root);
	}
	for (const row of rows) {
		if (!row.parentId) continue;
		rootsById.get(row.parentId)?.replies.push(mapComment(row));
	}
	return roots;
}

export async function resolveComment(
	params: CommentTarget & {
		commentId: string;
		resolved: boolean;
		canvasOnly?: boolean;
	},
): Promise<boolean> {
	const artifact = await readScopedArtifactRow(params);
	if (
		!artifact ||
		(params.canvasOnly && kindForArtifactRow(artifact) !== "canvas")
	)
		return false;
	const result = db
		.update(artifactComments)
		.set({ status: params.resolved ? "resolved" : "open" })
		.where(
			and(
				eq(artifactComments.id, params.commentId),
				eq(artifactComments.artifactId, artifact.id),
				eq(artifactComments.userId, params.userId),
			),
		)
		.run();
	return result.changes > 0;
}

/** A note edits only its owner's root text, preserving the anchor and history. */
export async function updateComment(
	params: CommentTarget & { commentId: string; body: string },
): Promise<boolean> {
	const body = params.body.trim();
	if (!body || Array.from(body).length > ARTIFACT_COMMENT_BODY_MAX_CHARS)
		return false;
	const artifact = await readScopedArtifactRow(params);
	if (!artifact || kindForArtifactRow(artifact) !== "document") return false;
	const result = db
		.update(artifactComments)
		.set({ body })
		.where(
			and(
				eq(artifactComments.id, params.commentId),
				eq(artifactComments.artifactId, artifact.id),
				eq(artifactComments.userId, params.userId),
				eq(artifactComments.author, "user"),
				isNull(artifactComments.parentId),
			),
		)
		.run();
	return result.changes > 0;
}

/** Deleting a root deletes its replies: `parent_id` cascades. */
export async function deleteComment(
	params: CommentTarget & { commentId: string; documentNoteOnly?: boolean },
): Promise<boolean> {
	const artifact = await readScopedArtifactRow(params);
	if (
		!artifact ||
		(params.documentNoteOnly && kindForArtifactRow(artifact) !== "document")
	)
		return false;
	const result = db
		.delete(artifactComments)
		.where(
			and(
				eq(artifactComments.id, params.commentId),
				eq(artifactComments.artifactId, artifact.id),
				eq(artifactComments.userId, params.userId),
				params.documentNoteOnly
					? eq(artifactComments.author, "user")
					: undefined,
				params.documentNoteOnly ? isNull(artifactComments.parentId) : undefined,
			),
		)
		.run();
	return result.changes > 0;
}

/** One comment, scoped exactly like every read above — the `/alfy` and future single-comment routes' own lookup. */
export async function getComment(
	params: CommentTarget & { commentId: string },
): Promise<ArtifactComment | null> {
	const artifact = await readScopedArtifactRow(params);
	if (!artifact) return null;
	const [row] = await db
		.select()
		.from(artifactComments)
		.where(
			and(
				eq(artifactComments.id, params.commentId),
				eq(artifactComments.artifactId, artifact.id),
				eq(artifactComments.userId, params.userId),
			),
		)
		.limit(1);
	return row ? mapComment(row) : null;
}

export type { AlfyCommentOutcome, AlfyCommentReplyResult } from "./types";

/**
 * The thread an `@Alfy` request sits in, for a kind's branch of the hook: the
 * comment that asked, its root with the replies under it, the root's anchor, and
 * the one place Alfy's answer is written. Null when the comment is not one this
 * artifact's owner can reach.
 */
async function loadAlfyThread(
	params: CommentTarget & { commentId: string },
): Promise<AlfyThreadContext | null> {
	const target = await getComment(params);
	if (!target) return null;
	const rootId = target.parentId ?? target.id;
	const root = (await listComments(params)).find(
		(candidate) => candidate.id === rootId,
	);
	if (!root) return null;
	return {
		target,
		rootId,
		anchor: root.anchor,
		thread: root,
		async reply(body) {
			const created = await createComment({
				userId: params.userId,
				artifactId: params.artifactId,
				conversationId: params.conversationId,
				includeIncognito: params.includeIncognito,
				anchor: null,
				author: "alfy",
				body,
				parentId: rootId,
			});
			if (!created) {
				throw new Error("alfy's own reply to a valid thread was refused");
			}
			return created;
		},
		async reanchor(anchor) {
			db.update(artifactComments)
				.set({ anchorJson: JSON.stringify(anchor) })
				.where(
					and(
						eq(artifactComments.id, rootId),
						eq(artifactComments.artifactId, params.artifactId),
						eq(artifactComments.userId, params.userId),
					),
				)
				.run();
		},
	};
}

/** Canvas comments still use the existing scoped thread and reply path. */
export async function runAlfyCommentReply(
	params: CommentTarget & { commentId: string; abortSignal: AbortSignal },
): Promise<
	| { ok: true; value: AlfyCommentReplyResult }
	| {
			ok: false;
			reason: "not_found" | "notes_do_not_support_replies" | "aborted";
	  }
> {
	if (params.abortSignal.aborted) return { ok: false, reason: "aborted" };
	const row = await readScopedArtifactRow(params);
	if (!row) return { ok: false, reason: "not_found" };
	const kind = kindForArtifactRow(row);
	if (kind === "document")
		return { ok: false, reason: "notes_do_not_support_replies" };
	if (kind !== "canvas") return { ok: false, reason: "not_found" };
	const context = await loadAlfyThread(params);
	if (!context) return { ok: false, reason: "not_found" };
	return runCanvasAlfyReply({ ...params, context });
}
