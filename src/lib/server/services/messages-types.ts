import type { NormalChatOutputEvent } from "$lib/shared/normal-chat-output";
export type NormalChatOutputMetadata = {
	version: 1;
	events: NormalChatOutputEvent[];
};

// The persisted/streamed chat message contract: `ChatMessage` and the
// smaller shapes it aggregates directly (role, tool-call entries, thinking
// segments, completion-warning codes, runtime phase, chat attachments).
// Owned by messages.ts (persisted assistant-message metadata) — relocated
// out of the former src/lib/types.ts god-module (architecture-deepening
// T1); this file carries no behavior change, only a new home. Sibling
// concerns (evidence, web-citation audit, fork provenance, skill control,
// depth/response-activity metadata) live in their own owning modules and
// are imported here, not duplicated.

import type { MessageUserIntent } from "$lib/message-user-intent";
import type { ModelId } from "$lib/model-types";
import type {
	InterimThoughtStep,
	ResponseActivityEntry,
	ResponseActivityStatus,
} from "$lib/response-activity-types";
import type { DepthMetadata } from "$lib/server/services/chat-turn/depth-metadata-types";
import type {
	ForkCopyMetadata,
	MessageSourceForks,
} from "$lib/server/services/conversation-forks";
import type {
	ArtifactType,
	DocumentOutlineEntry,
} from "$lib/server/services/knowledge/types";
import type {
	ForkEvidenceSnapshot,
	MessageEvidenceSummary,
} from "$lib/server/services/message-evidence";
import type { SkillControlMessageMetadata } from "$lib/server/services/skills/types";
import type {
	WebCitationAudit,
	WebCitationRepairSummary,
} from "$lib/server/services/web-citation-audit";
import type { UserPicturesMetadata } from "$lib/shared/artifacts/image-body";
import type {
	InstructionScopeApplication,
	InstructionSuggestion,
} from "$lib/shared/instructions";
import type { PageCountKind } from "$lib/shared/page-count";
import type {
	EvidenceSourceType,
	ToolEvidenceCandidate,
} from "./message-evidence";

// MessageRole type: 'user' | 'assistant'
// Stored telemetry only; never projected into ChatMessage or browser metadata.
export type TurnCompletionRecord = {
	end: "stopped" | "paused" | "no_final_answer" | "recovered" | "answered";
	finish: string | null;
	steps: number | null;
	lastStepOutputTokens: number | null;
	charsAfterLastToolCall: number;
	strippedChars: number;
	recovery: "none" | "answered" | "failed";
	droppedToolCalls: number | null;
};

export type MessageRole = "user" | "assistant";

// Inline map card data (map_route and future geography tools). Deliberately
// separate from `metadata` (which is scalar-only, ADR-shaped for the evidence
// pipeline): this carries the small structured geometry an inline map card
// needs to render — a simplified route line, marker points, an optional
// isochrone polygon set, and the summary line — WITHOUT going anywhere near
// the model's context (it never appears in `modelPayload`). Producers must
// keep the whole object well under 8 KB (simplify polylines/polygons) since
// it rides the same JSON blob persisted per tool call.
export type ToolCallMapMarker = {
	lat: number;
	lng: number;
	label?: string;
	kind?: "origin" | "destination" | "waypoint" | "point";
};

export type ToolCallMapPolygon = {
	// Outer ring only, simplified: [lat, lng] pairs.
	points: [number, number][];
	rangeS?: number;
};

// The manoeuvre vocabulary the route card draws an icon for. Mapped from
// ORS's numeric instruction type in routing/directions.ts; "other" is the
// honest catch-all for a code with no icon of its own.
export type ToolCallMapManeuver =
	| "depart"
	| "straight"
	| "left"
	| "slight-left"
	| "sharp-left"
	| "right"
	| "slight-right"
	| "sharp-right"
	| "u-turn"
	| "roundabout"
	| "exit-roundabout"
	| "keep-left"
	| "keep-right"
	| "merge"
	| "arrive"
	| "other";

// One turn of a road (drive/walk/bike) route, as the Directions list draws it.
export type ToolCallMapStep = {
	instruction: string;
	maneuver: ToolCallMapManeuver;
	distanceM: number;
	durationS: number;
	// The road/path the step follows — the list's subtext.
	name?: string;
	// [firstIndex, lastIndex] into `ToolCallMapData.polyline`, so hovering the
	// step can highlight exactly its stretch of the drawn line.
	wayPointRange?: [number, number];
};

// One leg of a public-transport itinerary, as the chat card draws it. Times
// are already LOCAL "HH:MM" strings for the region the journey is in — the
// client never has to know a timezone.
//
// A `journey` (mixed modes) reuses this shape: its self-powered legs carry
// type "drive" | "walk" | "bike" alongside the transit ones, so one timeline
// draws the whole trip.
export type ToolCallMapTransitLeg = {
	type: "walk" | "pt" | "drive" | "bike";
	// Line label ("39A") and where the vehicle is headed.
	line?: string;
	headsign?: string;
	from?: string;
	to?: string;
	depart?: string;
	arrive?: string;
	stops?: number;
	minutes: number;
	// Plain word for the vehicle ("bus", "tram", …), from GTFS route_type.
	vehicle?: string;
	// Boarding platform, when the feed publishes one.
	platform?: string;
	// Ground covered — drawn for the self-powered legs, where "2 min" alone
	// says too little.
	distanceM?: number;
	// The feed's own line colour ("#1f4e9c"), when it has one. Absent => the
	// card derives a stable colour from the mode and the line name.
	color?: string;
	// Turn-by-turn directions for a self-powered leg of a journey.
	steps?: ToolCallMapStep[];
	// [firstIndex, lastIndex] into `ToolCallMapData.polyline` for this leg.
	pointRange?: [number, number];
};

// One row of a "next departures" card.
export type ToolCallMapDeparture = {
	depart?: string;
	arrive?: string;
	minutes: number;
	transfers: number;
	line?: string;
};

export interface ToolCallMapData {
	bounds: { minLat: number; minLng: number; maxLat: number; maxLng: number };
	markers?: ToolCallMapMarker[];
	// Simplified route geometry as [lat, lng] pairs (already decoded from
	// whatever the provider returned — never a re-encoded polyline string, so
	// the client never needs a polyline decoder).
	polyline?: [number, number][];
	polygons?: ToolCallMapPolygon[];
	distanceM?: number;
	durationS?: number;
	mode?: "drive" | "walk" | "bike" | "transit" | "journey";
	originLabel?: string;
	destinationLabel?: string;
	// Public transport only: the itinerary's legs (transit action) or the next
	// departures (timetable action), plus the journey's transfer count.
	transitLegs?: ToolCallMapTransitLeg[];
	departures?: ToolCallMapDeparture[];
	transfers?: number;
	// Road modes: the turn-by-turn Directions list under the map.
	steps?: ToolCallMapStep[];
	// Climb/drop in metres, when the profile reported elevation (walk/bike).
	ascentM?: number;
	descentM?: number;
	// The road the route mostly follows ("R600") — the summary's "via".
	via?: string;
	// Local clock times and calendar date for a timed journey ("07:22",
	// "10:54", "2026-09-09"), so the card can print "07:22 → 10:54 · Tue 9 Sep"
	// without knowing a timezone.
	departAt?: string;
	arriveAt?: string;
	departDate?: string;
	// Set when the journey was planned backwards from an arrive-by time.
	arriveBy?: string;
	attribution: string;
}

// One file the `files` tool found, as the reply's card draws it. The server
// builds it (it owns the connection and the preview route), the client only
// draws: no URL is assembled in the browser.
export interface ToolCallFileCard {
	/** Authenticated app download for a Teams channel item, revalidated on click. */
	downloadUrl?: string;
	provider?: "onedrive" | "google";
	name: string;
	path: string;
	size: number;
	mtime: string | null;
	contentType: string | null;
	// The app-relative preview route URL, or null when this file has no
	// preview (not an image, or the provider cannot serve one) — the card then
	// draws the file-type glyph.
	previewUrl: string | null;
	// The same picture at the preview route's viewer size, for the image the
	// strip opens. Optional because it arrived with the viewer: cards stored
	// before it have none, and every reader falls back to previewUrl. Null
	// when the file has no preview at all.
	viewUrl?: string | null;
	// The Files-app (or OneDrive) link that opens the file itself.
	webUrl: string;
}

// The `files` tool's card payload. Assembly (`capFileCards`) keeps one row per
// call and sets `total` to the cards that row kept, so no surface reads it as a
// remainder count: the strip's count tile counts the pictures it leaves out.
export interface ToolCallFilesData {
	connectionId: string;
	cards: ToolCallFileCard[];
	total: number;
}

// "failed" (E1) is a genuine terminal outcome distinct from "done" — a tool
// call that errored is finished (not running) but did not succeed. Before
// E1, failed calls were reported as "done" with only `metadata.ok === false`
// hinting at the failure, so callers keying off status alone could not tell
// a failed call from a successful one.
export interface ToolCallEntry {
	callId?: string;
	name: string;
	input: Record<string, unknown>;
	status: "running" | "done" | "failed";
	outputSummary?: string | null;
	// Compact excerpt (≤ 1,500 chars) of what the model actually received from
	// the tool, so later turns can replay the call as a native tool result
	// instead of a one-line summary. Never rendered to the user.
	resultDigest?: string | null;
	sourceType?: EvidenceSourceType | null;
	candidates?: ToolEvidenceCandidate[];
	// A tool that hands the model a stored file's content records which
	// artifacts it read here, through `toolReadArtifactIdsMetadata`
	// (message-evidence.ts) — the only writer — so the "project files read"
	// count can credit them. Ids only, never content, names or paths.
	metadata?: Record<string, string | number | boolean | null>;
	// Inline map card data (map_route only, today). See ToolCallMapData.
	map?: ToolCallMapData | null;
	// Inline file cards (files only). Like `map`, turn-local state that is not
	// rendered from the thinking segment.
	files?: ToolCallFilesData | null;
	// The instruction the model offered to write this turn (suggest_instruction
	// only). The assistant message does not exist while the tool runs, so the
	// offer rides the tool call and is projected onto the turn's
	// `instructionSuggestions` metadata at finalize; `null` records a refusal
	// that offered nothing. Like `map`, this is turn-local state — it is not
	// rendered from the thinking segment.
	instructionSuggestion?: InstructionSuggestion | null;
}

export type ThinkingSegment =
	| { type: "text"; content: string }
	| {
			type: "status";
			id: string;
			label: string;
			status: ResponseActivityStatus;
	  }
	| {
			type: "tool_call";
			callId?: string;
			name: string;
			input: Record<string, unknown>;
			status: "running" | "done" | "failed";
			outputSummary?: string | null;
			resultDigest?: string | null;
			sourceType?: EvidenceSourceType | null;
			candidates?: ToolEvidenceCandidate[];
			metadata?: Record<string, string | number | boolean | null>;
			map?: ToolCallMapData | null;
			files?: ToolCallFilesData | null;
	  };

// E1 — stable codes for a chat turn that completed with a caveat. Before E1
// these were English sentences ("Note: The model reached its output
// limit...") concatenated directly into the persisted assistant message
// body. They now ride as `completionWarningCodes` on the turn's
// `data-stream-metadata` payload instead; localized copy for each code is
// an E2 (client) concern, matching the WebCitationAuditStatus precedent
// just below (structured status, no baked prose).
//
// `no_final_answer`: the model stopped before it wrote the words that answer
// the person (the turn has no visible text after the last tool call that needs
// words after it, `chat-turn/AGENTS.md`, "A Turn's Final Answer"), and the one
// repair that exists did not produce them either. The turn is saved as it is,
// the words it wrote stay, and this code is what tells the person.
export type ChatTurnCompletionWarningCode =
	| "output_truncated"
	| "content_filtered"
	| "provider_error"
	| "non_standard_finish"
	| "stream_closed_without_finish"
	| "file_production_failed"
	| "no_final_answer";

export type NormalChatRuntimePhase =
	| "idle"
	| "preparing"
	| "generating"
	| "finalizing"
	| "polling"
	// The server is being updated (a deploy) and this turn waits for it: its
	// request was turned away, or the reply it was reading was cut off. The bubble
	// says so (`chat.awaitingUpdate`) and Stop ends the wait.
	| "awaiting_update";

export interface ChatMessage {
	personalDataWithheld?: boolean;
	normalChatFinalization?: import("$lib/shared/normal-chat-completion").NormalChatFinalizationFailure;
	normalChatOutput?: NormalChatOutputMetadata;
	id: string;
	// Stable client-side identity used for keyed rendering so stream finalization
	// can swap in persisted IDs without remounting the message bubble.
	renderKey?: string;
	role: MessageRole;
	content: string;
	timestamp: number;
	attachments?: ChatAttachment[];
	isStreaming?: boolean;
	runtimePhase?: NormalChatRuntimePhase;
	thinking?: string;
	isThinkingStreaming?: boolean;
	thinkingTokenCount?: number;
	responseTokenCount?: number;
	totalTokenCount?: number;
	// Interleaved thinking text + tool call segments, built during streaming.
	// Not persisted to DB — falls back to flat `thinking` string on page reload.
	thinkingSegments?: ThinkingSegment[];
	// Display name of the model used for the response (assistant messages only)
	modelId?: ModelId;
	modelDisplayName?: string;
	providerDisplayName?: string;
	providerIconUrl?: string;
	// Total generation duration in milliseconds (assistant messages only)
	generationDurationMs?: number;
	// Estimated cost in USD for this response (from usage_events, assistant messages only)
	costUsd?: number;
	evidenceSummary?: MessageEvidenceSummary;
	webCitationAudit?: WebCitationAudit;
	// Summary of the citation auto-repair pass (web-citation-audit.ts):
	// markdown links rewritten to a same-domain retrieved source, or stripped
	// (text kept) when no retrieved source backed them. Present only when a
	// web-grounding tool ran this turn.
	citationAudit?: WebCitationRepairSummary;
	evidencePending?: boolean;
	wasStopped?: boolean;
	// E2 — client-side projection of E1's completionWarningCodes (see the
	// ChatTurnCompletionWarningCode comment above). Carried on the message so
	// a turn that completed with a caveat (e.g. output_truncated, where the
	// body may be empty) still has something to show the user, even when
	// `content` alone is blank.
	completionWarningCodes?: ChatTurnCompletionWarningCode[];
	depthMetadata?: DepthMetadata;
	responseActivity?: ResponseActivityEntry[];
	// P3b (ADR-0056) — the durable, persisted Interim Thought Step rail for
	// this completed turn (deterministic + event-derived + classified steps,
	// in emission order), projected from `messages.metadataJson.thoughtSteps`
	// by the ADR-0022 read model (see `parseThoughtSteps` in
	// src/lib/server/services/chat-turn/thought-steps.ts, and its call site
	// in messages.ts's `projectMessageMetadata`). `undefined` — never `[]` —
	// when the turn has no persisted steps, mirroring every other optional
	// projection on this type.
	thoughtSteps?: InterimThoughtStep[];
	// A1 (owner idea) — a short, glanceable headline of THIS assistant turn,
	// generated by the local control model in the background after the turn
	// finalizes and persisted additively in `messages.metadataJson.railSummary`
	// (same paved road as `thoughtSteps`; no migration). Projected here by the
	// ADR-0022 read model (see `projectMessageMetadata` in messages.ts).
	// `undefined` — never `""` — when the turn has no persisted summary (short
	// reply, still pending, or the generation degraded), in which case the
	// jump-rail falls back to the verbatim truncated reply start
	// (`railEntryText` in src/lib/components/chat/jump-rail.ts). Assistant
	// turns only (owner decision O-3).
	railSummary?: string;
	// Owner idea (variant A) — up to two short follow-up questions for this
	// assistant turn, generated by the local control model in the stream's
	// synchronous completion path (so they ride the terminal
	// data-stream-metadata frame live) and persisted additively into
	// `messages.metadataJson.followUps` (same paved road as `railSummary`,
	// no migration). Projected here by the ADR-0022 read model. `undefined`
	// — never `[]` — when the turn has no suggestions (skipped or the
	// control model failed). Assistant turns only.
	followUps?: string[];
	// What the USER chose for this turn — a skill applied from the composer,
	// web search forced with `/web` — as opposed to what the model decided to
	// do on its own (see $lib/message-user-intent.ts). Persisted additively
	// into `messages.metadataJson.userIntent` at finalize (no migration),
	// projected here by the ADR-0022 read model, and carried live on the
	// terminal data-stream-metadata frame. `undefined` — never `{}` — when the
	// user chose nothing, and on every message persisted before the record
	// existed. Assistant turns only; read by the provenance line.
	userIntent?: MessageUserIntent;
	// On a user message: the pictures it carried beside its uploads (card
	// pictures attached under their numbers, the picture open in the panel and
	// the letters marked on a picture). Ids and names, never pixels; absent when
	// the message carried none.
	pictures?: UserPicturesMetadata;
	// Which instruction scopes shaped this assistant turn — personal, and
	// (once Slice D lands) the project whose project instructions applied.
	// Scopes only, never the text: the Info popover says *which* instructions
	// were in play, and the instruction text itself must not reach a surface
	// that can be shown on a shared screen. Persisted additively into
	// `messages.metadataJson.instructionsApplied` (same paved road as
	// `followUps`, no migration), projected here by the ADR-0022 read model.
	// `undefined` — never `{ personal: false }` — when nothing applied, and on
	// every message persisted before the record existed. Assistant turns only.
	instructionsApplied?: InstructionScopeApplication;
	// Slice F — the standing instructions the model offered to write this
	// turn, each with the text it offered and the scope it would go into,
	// projected from `messages.metadataJson.instructionSuggestions` (same
	// paved road as `skillDrafts`; no migration). `pending` entries are what
	// the suggestion row renders; `reviewed`/`dismissed` ones are kept in the
	// record so the row stays gone after a reload. `undefined` — never `[]` —
	// when the turn offered nothing. Assistant turns only.
	instructionSuggestions?: InstructionSuggestion[];
	// Workspaces Slice E — how many of the conversation's project files this
	// turn actually read, projected from `messages.metadataJson.projectFilesRead`
	// (same paved road as `followUps`; no migration). A count, never a list: the
	// Info popover is a glance and file names belong in Sources, where the user
	// can open them. `undefined` — never 0 — when the turn read none, and on
	// every message persisted before the record existed. Assistant turns only.
	projectFilesRead?: number;
	skillDrafts?: SkillControlMessageMetadata["skillDrafts"];
	skillControl?: SkillControlMessageMetadata["skillControl"];
	forkCopy?: ForkCopyMetadata;
	forkEvidenceSnapshot?: ForkEvidenceSnapshot;
	sourceForks?: MessageSourceForks;
	importSource?: string;
	/**
	 * The id of the Document this message was kept as ("Open as document",
	 * projected from `messages.metadataJson.documentArtifactId`; the message
	 * links it once and never to two). `undefined` when it never was. Whether
	 * that Document still exists is the artifact service's to say.
	 */
	documentArtifactId?: string;
	/**
	 * The assistant row this one continues. A reply that paused to ask the person
	 * is stored as segments: consecutive assistant rows, each an ordinary turn,
	 * and every segment after the first names the one it carries on from here
	 * (projected from `messages.metadataJson.continuesMessageId`; no column).
	 * `undefined` on the first segment of a reply and on every ordinary message.
	 * The page draws a row and the one it continues as one reply.
	 */
	continuesMessageId?: string;
}

export interface ChatAttachment {
	id: string;
	artifactId: string;
	name: string;
	type: ArtifactType;
	mimeType: string | null;
	sizeBytes: number | null;
	conversationId: string | null;
	messageId?: string | null;
	createdAt: number;
	// Long-document comfort fields (2026-09-06) — omitted when never
	// computed at ingestion (older attachments, or extraction failures).
	tokenEstimate?: number;
	pageCount?: number;
	/** What `pageCount` counts. See `ArtifactSummary.pageCountKind`. */
	pageCountKind?: PageCountKind;
	outline?: DocumentOutlineEntry[];
}
