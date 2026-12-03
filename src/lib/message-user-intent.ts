// What the USER chose for one turn, recorded with the assistant message that
// answered it.
//
// The composer's chips are destroyed on send, and nothing else on a message
// distinguishes "the user asked for this" from "the model decided to": a
// `use_skill` or `research_web` tool call looks the same whichever of them
// wanted it. The assistant turn's provenance line (see
// components/chat/message-provenance.ts) shows only the user's own choices,
// so those have to be written down at the moment they are still known.
//
// The record is minimal and additive. It rides `messages.metadataJson.userIntent`
// on the ASSISTANT message (no migration — metadataJson is already a JSON
// column), and the terminal `data-stream-metadata` frame for the live
// session. A key is present only when the user made that choice; a turn where
// they chose nothing has no record at all. A message persisted before this
// existed has no record either, and reads as "chose nothing".
//
// Shared by server and client, so it lives outside `$lib/server`.

import type { CanvasSelection } from "$lib/shared/artifacts/canvas";
import { parseCanvasSelection } from "$lib/shared/artifacts/canvas-selection";

export interface MessageUserIntentSkill {
	id: string;
	displayName: string;
}

export interface MessageUserIntent {
	selection?: CanvasSelection;
	// The skill the user applied to this message from the composer — picked
	// from the plus menu or force-applied with `$name` (request field
	// `pendingSkill`). Never a skill the model loaded on its own.
	skill?: MessageUserIntentSkill;
	// The user forced web search for this message with `/web` (request field
	// `forceWebSearch`). Never a search the model ran on its own.
	webSearch?: true;
}

// The display name goes straight onto a chip in the message stream, and a
// skill's name is the user's own text. It is already capped where it is
// WRITTEN — every skill-definition write runs it through
// `cleanRequiredText(..., 120)` (services/skills/user-skills.ts) — so a name
// longer than that never came from this app's own skill table, and an id
// longer than a UUID never came from its own primary keys. Both are refused
// here rather than truncated: a truncated label would still draw whatever
// text was smuggled in, and this record is read back out of two places
// (persisted `metadataJson`, a stream frame) that a chip must be able to
// trust. Enforced in the BUILDER, so the optimistic client stamp and the
// parsed server record agree on exactly the same bound and a chip cannot
// appear at send only to vanish on the terminal frame.
const MAX_SKILL_ID_LENGTH = 200;
const MAX_SKILL_DISPLAY_NAME_LENGTH = 120;

/** A trimmed string, or "" for anything that is not a string within `max`. */
function boundedText(value: unknown, max: number): string {
	if (typeof value !== "string" || value.length > max) return "";
	return value.trim();
}

/**
 * Build the record for a turn, or `undefined` when the user chose nothing —
 * callers spread it conditionally so an empty `{}` is never persisted.
 *
 * Every field is re-checked here rather than trusted from the parameter type:
 * the client builds this from a `pendingSkill` that arrived as JSON from the
 * skills API, so a shape TypeScript believes in can still be wrong at
 * runtime, and a throw here would take the whole send with it.
 */
export function buildMessageUserIntent(params: {
	skill?: { id: string; displayName: string } | null | undefined;
	forceWebSearch?: boolean | undefined;
	selection?: unknown;
}): MessageUserIntent | undefined {
	const intent: MessageUserIntent = {};
	const id = boundedText(params.skill?.id, MAX_SKILL_ID_LENGTH);
	const displayName = boundedText(
		params.skill?.displayName,
		MAX_SKILL_DISPLAY_NAME_LENGTH,
	);
	if (id && displayName) {
		intent.skill = { id, displayName };
	}
	if (params.forceWebSearch === true) {
		intent.webSearch = true;
	}
	const selection = parseCanvasSelection(params.selection);
	if (selection) intent.selection = selection;
	return intent.skill || intent.webSearch || intent.selection
		? intent
		: undefined;
}

/**
 * Read the record back from untrusted JSON (persisted metadata, or a stream
 * frame). Anything malformed degrades to "chose nothing" for that key, and a
 * record with no valid key is `undefined` — never `{}`. Recognized choices
 * are copied onto a fresh object literal, so no other key of the
 * parsed JSON (`__proto__` included) reaches the result; the length bounds
 * are the builder's.
 */
export function parseMessageUserIntent(
	value: unknown,
): MessageUserIntent | undefined {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return undefined;
	}
	const candidate = value as {
		skill?: unknown;
		webSearch?: unknown;
		selection?: unknown;
	};
	const skill =
		candidate.skill && typeof candidate.skill === "object"
			? (candidate.skill as { id?: unknown; displayName?: unknown })
			: null;
	return buildMessageUserIntent({
		skill:
			skill &&
			typeof skill.id === "string" &&
			typeof skill.displayName === "string"
				? { id: skill.id, displayName: skill.displayName }
				: null,
		forceWebSearch: candidate.webSearch === true,
		selection: candidate.selection,
	});
}
