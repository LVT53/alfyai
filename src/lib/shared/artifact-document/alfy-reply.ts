/** Markers stored in earlier Alfy replies, decoded when a note is shown. */
export const ALFY_REFUSED_MARKER = "[[alfy:refused]]";
export const ALFY_EMPTY_REPLY_MARKER = "[[alfy:done]]";
export const ALFY_PARTIAL_REFUSAL_SUFFIX = "\n\n[[alfy:partial-refusal]]";

type AlfySkippedOp = { target: string; reason: string };

const SKIPPED_OPEN = "\n\n[[alfy:skipped:";
const SKIPPED_CLOSE = "]]";

function isSkippedOp(value: unknown): value is AlfySkippedOp {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.target === "string" && typeof candidate.reason === "string"
	);
}

/** The note without its marker, and the ops the marker names. A body with no readable marker is returned whole. */
export function splitSkippedOps(body: string): {
	text: string;
	skipped: AlfySkippedOp[];
} {
	const at = body.lastIndexOf(SKIPPED_OPEN);
	if (at === -1 || !body.endsWith(SKIPPED_CLOSE)) {
		return { text: body, skipped: [] };
	}
	try {
		const parsed: unknown = JSON.parse(
			body.slice(at + SKIPPED_OPEN.length, -SKIPPED_CLOSE.length),
		);
		return {
			text: body.slice(0, at),
			skipped: Array.isArray(parsed) ? parsed.filter(isSkippedOp) : [],
		};
	} catch {
		return { text: body.slice(0, at), skipped: [] };
	}
}
