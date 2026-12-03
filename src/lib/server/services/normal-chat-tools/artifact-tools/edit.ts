// edit_artifact: patch a Document/Slides item by block/field, apply a Canvas
// diff, or rebuild an App from an instruction. A refusal is the feature, not the
// failure: the user's own concurrent edit wins, and the model is told why so it
// can act rather than retry blind. See docs/plans/claude-at-home-2/slice-5.md
// §The three tools and decisions.md ruling 43 (the App's rebuild: ruling 77, F2).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
	applyArtifactOps,
	applyDocumentPatch,
	getArtifact,
	getVersionBody,
	listArtifactCatalogueEntries,
	listVersions,
	type OpsEnvelopeResult,
} from "$lib/server/services/artifacts";
import {
	type RegenerateAppResult,
	regenerateApp,
} from "$lib/server/services/artifacts/app/regenerate";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import { parseDocument } from "$lib/shared/artifact-document/blocks";
import {
	type RefusalReason as DocumentRefusalReason,
	PATCH_OP_KINDS,
	type PatchOp,
	type PatchOpInput,
	type PatchSet,
	patchOpInputSchema,
} from "$lib/shared/artifact-document/patch";
import {
	type BoardRefusalReason,
	boardOpsArraySchema,
	type PlacedNote,
} from "$lib/shared/artifacts/board-ops";
import { VERSION_SUMMARY } from "$lib/shared/artifacts/version-summaries";
import type { ToolReasonCode } from "$lib/shared/tool-reasons";
import { reasonMetadata, truncateText } from "../shared";
import {
	canvasEditFailureMessage,
	canvasEditOutcome,
	canvasOpsRequiredMessage,
	type KnownBoards,
	lastKnownBoardVersion,
} from "./canvas-model";
import {
	editArtifactInstructionFieldDescription,
	editArtifactOpsFieldDescription,
	editArtifactPatchesFieldDescription,
} from "./kind-prose";
import {
	advertisedArtifactKinds,
	type CreatableArtifactKind,
} from "./kind-registry";
import { appInstructionSchema, jsonArrayArg } from "./tool-args";

/**
 * `patches`'s real, executed shape (Document's five ops — `patchOpInputSchema`
 * in `$lib/shared/artifact-document/patch.ts`, the SAME schema
 * `EDIT_ARTIFACT_HANDLERS.document` validates every call against below). One
 * array-level cap here (min 1, max 40) shared by both the advertised and the
 * executed schema, so neither can drift from the other on op count either.
 * Exported so a test can parse the description's own worked example
 * (kind-prose.ts's `EDIT_ARTIFACT_DOCUMENT_EXAMPLE`) through the exact schema
 * a real call is validated against, rather than a schema built to match it.
 */
export const documentPatchesArraySchema = z
	.array(patchOpInputSchema)
	.min(1)
	.max(40);

/**
 * An App is changed by an instruction, and the whole App is rebuilt from the
 * current one (F2, ruling 77). A rebuild is a model call of tens of seconds, so a
 * turn gets this many (an attempt counts, a failed one cost the call too): the
 * same reason `create_artifact` is capped per turn (ruling 53).
 */
export const MAX_APP_REBUILDS_PER_TURN = 2;

/**
 * Advertised to the model, and — via `compactToolInputSchema`'s `shown`
 * parameter at this tool's registration (`normal-chat-tools/index.ts`) —
 * ALSO what is validated: `patches` carries the real Document op union the
 * moment Document is advertised (kind-registry.ts's advertisedArtifactKinds()),
 * never a generic `z.unknown()` the model has to guess the shape of from
 * prose alone. Slides would join the same union here once it has a create
 * handler and its own op schema; Canvas's `ops` stays a generic array (its
 * own JSON-diff shape, not this engine's). Built fresh from `kinds` for the
 * same reason buildCreateArtifactModelInputSchema (create.ts) is: a newly
 * registered handler must be reflected the next time this is called, not
 * frozen at module load.
 */
export function buildEditArtifactModelInputSchema(
	kinds: readonly CreatableArtifactKind[] = advertisedArtifactKinds(),
) {
	const patches = (
		kinds.includes("document")
			? documentPatchesArraySchema
			: z.array(z.unknown())
	).optional();
	const patchesDescription = editArtifactPatchesFieldDescription(kinds);
	// Canvas: the board vocabulary's own array schema (`board-ops.ts`) — the SAME
	// object EDIT_ARTIFACT_HANDLERS.canvas hands `applyArtifactOps`, which reads a
	// diff with it (ruling 62). Never a hand-written twin.
	const ops = (
		kinds.includes("canvas") ? boardOpsArraySchema : z.array(z.unknown())
	).optional();
	const opsDescription = editArtifactOpsFieldDescription(kinds);
	// An App: the instruction schema the handler's own call is validated with
	// (below), described once an App can be made.
	const instruction = appInstructionSchema.optional();
	const instructionDescription = editArtifactInstructionFieldDescription(kinds);
	return z.object({
		artifactId: z
			.string()
			.min(1)
			.describe(
				"The id from create_artifact, read_artifact or the artifact catalogue.",
			),
		patches: patchesDescription
			? patches.describe(patchesDescription)
			: patches,
		ops: opsDescription ? ops.describe(opsDescription) : ops,
		instruction: instructionDescription
			? instruction.describe(instructionDescription)
			: instruction,
		summary: z
			.string()
			.min(1)
			.max(200)
			.optional()
			.describe(
				"What you changed, in the conversation's language: one short past-tense line with no subject and never in the first person; shown next to Keep/Undo and in History.",
			),
	});
}

/** Executed against: the caps are the server's, and they are enforced here. */
export const editArtifactInputSchema = z.object({
	artifactId: z.string().min(1),
	patches: jsonArrayArg("patches").min(1).max(40).optional(),
	ops: jsonArrayArg("ops").min(1).max(40).optional(),
	instruction: appInstructionSchema.optional(),
	summary: z.string().min(1).max(200).optional(),
});

export type EditArtifactToolInput = z.infer<typeof editArtifactInputSchema>;

/**
 * Composed from each type's own refusal vocabulary, not invented here
 * (ruling 43): Document's `RefusalReason`
 * (`services/artifacts/serialize/document.ts`, slice 1), Canvas's
 * `BoardRefusalReason` (`serialize/canvas.ts`, slice 3), Slides's
 * `SlideRefusalReason` (`serialize/slides.ts`, slice 4). None of those
 * modules exist in this worktree yet — Slice 5a lands right after Slice 0,
 * ahead of every type slice — so this union carries only 5a's OWN member,
 * `unsupported_kind` (no edit handler is registered for this artifact's kind
 * yet). Each type slice widens this union with `|` when it appends its
 * handler below; nobody redeclares it.
 */
// Slice 1 is the first type slice to land: the union now carries 5a's own
// member plus the Document engine's ten reasons
// ($lib/shared/artifact-document/patch's RefusalReason). Each later type
// slice widens this with `|` when it appends its handler below.
export type ArtifactRefusalReason =
	| "unsupported_kind"
	| DocumentRefusalReason
	| BoardRefusalReason;

export interface ArtifactRefusal {
	/** Document: blockId. Canvas: the op's target id. Slides: slideId. Unset for a whole-artifact refusal (e.g. `unsupported_kind`). */
	target?: string;
	/** Document: blockLabel. Slides: the SlideTarget. */
	label?: string;
	reason: ArtifactRefusalReason;
	/**
	 * Document: the refused op's index in this call's `patches`. Two ops can
	 * target one block with different outcomes, so a block id alone cannot
	 * say which one was refused (RV-1A).
	 */
	opIndex?: number;
	/**
	 * Canvas: what would have worked, in the model's own language — the ids that
	 * exist, the six blocks it may add, the fields of the kind (ruling 62).
	 * Document refusals carry a reason code only.
	 */
	detail?: string;
}

export type EditArtifactModelPayload =
	| {
			success: true;
			artifactId: string;
			versionId: string;
			applied: number;
			refused: ArtifactRefusal[];
			/** Canvas: where the app put what was added, when it had a hand in it (ruling 74): the block's own place, and what became of its frame. */
			placed?: PlacedNote[];
			/** What the model should know about the outcome beyond the numbers: an App's rebuild is finished when this call returns (F2). */
			note?: string;
	  }
	| {
			success: false;
			error: string;
			refused?: ArtifactRefusal[];
			/**
			 * Widened beyond slice-5.md's literal sketch: an unknown id is exactly
			 * the read_generated_file-style ambiguity read_artifact already answers
			 * with candidates, and the same courtesy belongs here — the model
			 * should not have to call read_artifact with a guessed id just to
			 * discover what IS in this conversation.
			 */
			candidates?: Array<{ artifactId: string; title: string }>;
	  };

export interface EditArtifactHandlerParams {
	userId: string;
	conversationId: string;
	turnId: string;
	artifactId: string;
	title: string;
	patches?: unknown[];
	ops?: unknown[];
	/** An App: what to change (F2, ruling 77). */
	instruction?: string;
	summary?: string;
	/**
	 * What this turn has already done, for a kind that judges an edit against what
	 * the model last read (Canvas, ruling 67): the recorder's entries, the same
	 * seam a create handler is handed, and the words of each board the turn read
	 * (`knownBoards`, in memory, never on a record). Optional: without it every op
	 * is judged against the item as it is now. An App's rebuild counts against this
	 * turn's `appRebuildBudget`, when the turn keeps one.
	 */
	turnContext?: {
		sources: readonly ToolCallEntry[];
		knownBoards?: KnownBoards;
		appRebuildBudget?: { used: number };
	};
	/**
	 * Fires on the tool's own timeout (20s, TOOL_TIMEOUTS_MS.edit_artifact) or
	 * the turn's own stop/disconnect. A handler MUST check
	 * `abortSignal.aborted` before any write (the model was already told the
	 * call failed once either fires, so a write after that point is an
	 * orphan version the user never asked for and a duplicate when the model
	 * retries), and pass it to any model call it makes so that call is
	 * cancelled too rather than left running unattended.
	 */
	abortSignal: AbortSignal;
}

export interface EditArtifactHandlerSuccess {
	changedBlocks?: number;
	versionId: string;
	applied: number;
	refused: ArtifactRefusal[];
	/**
	 * Canvas: the version this edit landed on top of. With `versionId` it goes on
	 * the tool call's record, so a later edit in the same turn knows whether the
	 * model's own change is all that happened since it read (ruling 67).
	 */
	baseVersionId?: string;
	/** Canvas: where the app put what was added (ruling 74). */
	placed?: PlacedNote[];
	/** An App's rebuild is done when the call returns: the model is told so (F2), or it says the new version is still on its way. */
	note?: string;
}

/**
 * A registered handler dispatches into the SAME validator the type's ops
 * route uses (`applyDocumentPatch`, `validateBoardDiff`, `validateSlidePatch`)
 * — this tool owns only the payload envelope, never a second validator — then
 * writes the result through `updateArtifactBody`
 * (`$lib/server/services/artifacts`) with `author: "alfy"`.
 */
export type EditArtifactHandler = (
	params: EditArtifactHandlerParams,
) => Promise<
	| { ok: true; value: EditArtifactHandlerSuccess }
	// `code` is the refusal's name on the chat row (the tool's closed list of
	// reasons), given for a refusal the row can word and left out for any other.
	// It rides beside `error`, never in it.
	| {
			ok: false;
			error: string;
			refused?: ArtifactRefusal[];
			code?: ToolReasonCode<"edit_artifact">;
	  }
>;

/**
 * The per-kind dispatch seam (rulings 43/44). Empty in Slice 5a: every kind
 * refuses with `unsupported_kind` until its type slice appends ONE entry
 * here — and only here. No type slice edits `normal-chat-tools/index.ts` or
 * `shared.ts`.
 */
// The wire shape for one Document patch op is `patchOpInputSchema`
// ($lib/shared/artifact-document/patch.ts) — the SAME schema
// buildEditArtifactModelInputSchema advertises to the model above, so a
// shape the model was shown can never be refused here as malformed, and one
// it was not shown can never silently be accepted either. Each variant
// carries only the fields its `op` reads; the engine still refuses an op
// whose semantic preconditions fail (`not_a_text_block`, `find_not_found`,
// …) — this schema only guards the WIRE shape.
const documentPatchOpsSchema = documentPatchesArraySchema;

/**
 * `PatchOpInput`'s per-variant fields narrow on `op` (a `toggleTask` input
 * has no `text`, for instance), so building the engine's flat `PatchOp`
 * needs one branch per kind rather than a uniform field copy — the
 * discriminated union is exactly the fields-per-op payoff this schema
 * exists for; a single spread would erase it.
 */
function toPatchOp(input: PatchOpInput, blockLabel: string): PatchOp {
	const common = {
		opId: `alfy-${randomUUID()}`,
		blockId: input.blockId,
		baseHash: input.baseHash,
		blockLabel,
	};
	switch (input.op) {
		case "replaceBlock":
			return { ...common, kind: input.op, text: input.text };
		case "insertText":
			return { ...common, kind: input.op, text: input.text, at: input.at };
		case "replaceRange":
			return { ...common, kind: input.op, find: input.find, text: input.text };
		case "toggleTask":
			return { ...common, kind: input.op, checked: input.checked };
		case "addTableRow":
			return { ...common, kind: input.op, cells: input.cells };
	}
}

export const EDIT_ARTIFACT_HANDLERS: Partial<
	Record<CreatableArtifactKind, EditArtifactHandler>
> = {
	document: async (params) => {
		if (params.abortSignal.aborted) {
			return {
				ok: false,
				error: "The request was cancelled.",
				code: "stopped",
			};
		}
		if (params.ops) {
			return {
				ok: false,
				error: "Documents use patches, not ops.",
				code: "request_adjusted",
			};
		}
		const parsed = documentPatchOpsSchema.safeParse(params.patches ?? []);
		if (!parsed.success) {
			return {
				ok: false,
				error: `One or more patch ops were malformed. Documents use patches (not ops); each op's "op" must be one of: ${PATCH_OP_KINDS.join(", ")}. Re-read the document and try again with the exact shape edit_artifact's schema shows.`,
				code: "request_adjusted",
			};
		}

		// Labels for the refusal notice, read WITHOUT touching the snapshot
		// (readDocumentForAlfy would refresh it to the CURRENT state and erase
		// the very evidence "your words win" depends on for this same call).
		const artifact = await getArtifact({
			userId: params.userId,
			artifactId: params.artifactId,
			conversationId: params.conversationId,
		});
		const labelByBlockId = new Map<string, string>();
		if (artifact?.body) {
			for (const block of parseDocument(artifact.body, { mint: false })
				.blocks) {
				labelByBlockId.set(block.id, block.label);
			}
		}

		const ops: PatchOp[] = parsed.data.map((op) =>
			toPatchOp(op, labelByBlockId.get(op.blockId) ?? op.blockId),
		);

		const patch: PatchSet = {
			patchId: `alfy-${params.turnId}`,
			label: params.summary ?? VERSION_SUMMARY.alfyEdit,
			ops,
		};

		if (params.abortSignal.aborted) {
			return {
				ok: false,
				error: "The request was cancelled.",
				code: "stopped",
			};
		}

		const result = await applyDocumentPatch({
			userId: params.userId,
			artifactId: params.artifactId,
			conversationId: params.conversationId,
			patch,
		});
		if (!result.ok) {
			const error =
				result.reason === "not_a_document"
					? "This item is not a document."
					: "This document could not be found.";
			return { ok: false, error };
		}

		// One outcome per op, in the order of `patches` — so an outcome's
		// position is the op's index.
		const refused: ArtifactRefusal[] = result.result.outcomes.flatMap(
			(outcome, opIndex) =>
				outcome.status === "refused"
					? [
							{
								target: outcome.blockId,
								label: outcome.blockLabel,
								reason: (outcome.code ??
									"block_missing") as ArtifactRefusalReason,
								opIndex,
							},
						]
					: [],
		);

		return {
			ok: true,
			value: {
				// versionId is only ever null for a document with no version row at
				// all, which createDocumentArtifact never leaves behind — the
				// artifactId is a safe, always-valid fallback string for that
				// theoretical case, never actually read as a real version id.
				versionId: result.versionId ?? params.artifactId,
				applied: result.result.applied,
				refused,
			},
		};
	},
	canvas: async (params) => {
		if (params.abortSignal.aborted) {
			return {
				ok: false,
				error: "The request was cancelled.",
				code: "stopped",
			};
		}
		if (params.patches) {
			return {
				ok: false,
				error: canvasOpsRequiredMessage(true),
				code: "request_adjusted",
			};
		}
		if (!params.ops) {
			return {
				ok: false,
				error: canvasOpsRequiredMessage(false),
				code: "request_adjusted",
			};
		}
		const summary = (params.summary ?? "").trim() || VERSION_SUMMARY.alfyEdit;
		const diff = { id: randomUUID(), summary, ops: params.ops };

		// The model addresses ids, never versions: a diff is made against the
		// newest one, and every op is judged against the board as it is NOW. A
		// user's save landing between the read of the newest version and the write
		// is a conflict the envelope reports — one more try, since the ops are
		// re-judged against whatever the board became.
		// The signal is checked before each try, right before the write (ruling
		// 53): once it fires the model was already told the call failed.
		// Ruling 67: what the reader changed after the model last read this board is
		// refused, not overwritten. The read is the turn's own (its earlier
		// `read_artifact`, moved forward by its own edits); with none, the edit
		// applies to the board as it is and the one-change review is the safeguard.
		// The read is the WORDS the model was shown when the turn holds them: the
		// reader's saves within ten minutes are written into their newest version
		// (ruling 47), so the version the model read can hold newer words under the
		// same id. The version it read is the fallback, for a board whose words the
		// turn no longer holds.
		const knownBoards = params.turnContext?.knownBoards;
		const read = {
			versionId: lastKnownBoardVersion(
				params.turnContext?.sources ?? [],
				params.artifactId,
			),
			body: knownBoards?.get(params.artifactId),
		};
		const attempt = () =>
			params.abortSignal.aborted ? null : applyBoardOps(params, diff, read);
		let tried = await attempt();
		if (
			tried &&
			!tried.outcome.ok &&
			tried.outcome.reason === "version_conflict"
		) {
			tried = await attempt();
		}
		if (!tried) {
			return {
				ok: false,
				error: "The request was cancelled.",
				code: "stopped",
			};
		}
		const { outcome, baseVersionId } = tried;
		if (!outcome.ok) {
			// The board moved on under the edit (and again under its one retry), or
			// the ops could not be read: the first protects what the reader wrote, the
			// second is a request the model sent wrongly.
			const code =
				outcome.reason === "version_conflict"
					? ("changed_since_read" as const)
					: outcome.reason === "invalid_diff"
						? ("request_adjusted" as const)
						: undefined;
			return {
				ok: false,
				error: canvasEditFailureMessage(outcome),
				...(code ? { code } : {}),
			};
		}

		const judged = canvasEditOutcome(outcome);
		if (!judged.ok) {
			return { ok: false, error: judged.error, refused: judged.refused };
		}
		// A call the envelope has already told the model failed (its timeout, the
		// turn's stop) is one it does not know the result of.
		if (
			knownBoards &&
			read.body !== undefined &&
			outcome.changed &&
			baseVersionId !== undefined &&
			!params.abortSignal.aborted
		) {
			await moveKnownBoardForward(params, knownBoards, {
				read: read.body,
				baseVersionId,
				landedVersionId: outcome.versionId,
			});
		}
		return {
			ok: true,
			value: {
				versionId: outcome.versionId,
				...(outcome.changedBlocks !== undefined
					? { changedBlocks: outcome.changedBlocks }
					: {}),
				applied: judged.applied,
				refused: judged.refused,
				...(baseVersionId === undefined ? {} : { baseVersionId }),
				...(outcome.placed ? { placed: outcome.placed } : {}),
			},
		};
	},
	/**
	 * An App is changed by rebuilding it (F2, ruling 77): `regenerateApp`, the one
	 * function the panel's own "Change this app" runs, so a request made in the
	 * chat and one made in the panel go through the same pipeline. The generator is
	 * handed the App as it is and the instruction (`generateApp`), the document it
	 * writes is audited against the sandbox contract and a violation is retried
	 * once, then refused (`generateApp`'s `auditAppHtml`, ruling 58), the fact
	 * verifier's repair is audited again before it can become the body
	 * (`generateAndVerifyApp`'s `appViolations`, rulings 52 and 58), and one new
	 * Alfy version is written on top of the version the call started from
	 * (`updateArtifactBody` with `expectVersion`), which History shows as a rebuild.
	 * A call that was cancelled or failed writes nothing (ruling 53), and the App is
	 * never made again as a second one.
	 */
	app: async (params) => {
		if (params.abortSignal.aborted) {
			return {
				ok: false,
				error: "The request was cancelled.",
				code: "stopped",
			};
		}
		const instruction = params.instruction?.trim();
		if (params.patches || params.ops || !instruction) {
			return {
				ok: false,
				error: APP_NEEDS_INSTRUCTION_MESSAGE,
				code: "request_adjusted",
			};
		}
		const budget = params.turnContext?.appRebuildBudget;
		if (budget) {
			if (budget.used >= MAX_APP_REBUILDS_PER_TURN) {
				return {
					ok: false,
					error: `This turn has already rebuilt an App ${budget.used} times, which is the limit. Stop rebuilding: tell the user what you changed and what is still open.`,
					code: "rebuild_limit_reached",
				};
			}
			// An attempt counts whether or not it lands: the model call was made.
			budget.used += 1;
		}
		const result = await regenerateApp({
			userId: params.userId,
			artifactId: params.artifactId,
			conversationId: params.conversationId,
			prompt: instruction,
			abortSignal: params.abortSignal,
		});
		if (!result.ok) {
			const code = appRebuildFailureCode(result);
			return {
				ok: false,
				error: appRebuildFailureMessage(result),
				...(code ? { code } : {}),
			};
		}
		return {
			ok: true,
			value: {
				versionId: result.versionId,
				applied: 1,
				refused: [],
				note: APP_REBUILT_NOTE,
			},
		};
	},
};

/** The rebuild has finished when the call returns, and the open panel already shows it: said, so the model does not tell the user it is still on its way. */
const APP_REBUILT_NOTE =
	"The App has been rebuilt and the new version is open now. Tell the user what changed, as the change they asked for; nothing is still pending.";

const APP_NEEDS_INSTRUCTION_MESSAGE =
	"An App is changed with `instruction`: say what should change, in the user's words (patches and ops are for a Document and a board). The whole App is rebuilt from the current one.";

/** What the model is told when a rebuild did not land: what happened, that nothing changed, and that the answer is never a second App. */
function appRebuildFailureMessage(
	result: Exclude<RegenerateAppResult, { ok: true }>,
): string {
	switch (result.reason) {
		case "not_found":
			return "This App could not be found.";
		case "aborted":
			return "The request was cancelled.";
		case "version_conflict":
			return `The App changed while it was being rebuilt (it is at version ${result.version} now). Nothing was written. Tell the user, or call edit_artifact once more to rebuild from the current version.`;
		default:
			return `The App could not be rebuilt (${result.detail}). The current version is unchanged. Tell the user, and do not make a new App instead.`;
	}
}

/**
 * What a rebuild that did not land is called on its row: a cancelled one is a
 * stop, and one the person's own change got in the way of (they saved while it
 * was being built, nothing was written) is the conflict that protects their
 * words. Any other failure names none.
 */
function appRebuildFailureCode(
	result: Exclude<RegenerateAppResult, { ok: true }>,
): ToolReasonCode<"edit_artifact"> | undefined {
	switch (result.reason) {
		case "aborted":
			return "stopped";
		case "version_conflict":
			return "changed_since_read";
		default:
			return undefined;
	}
}

/**
 * An edit landed as a version on top of another. When the board its ops were
 * applied to is exactly the board the model knew, the model knows the result of
 * its own edit, and the new version's words become what it knows. When the
 * reader had written something in between it does not, and the words it read
 * stay: what they wrote is still unseen, and the model's own change reads as
 * changed since, so it reads the board again before it touches that block.
 *
 * Read after the write, from the two versions: Alfy's is the newest now, so the
 * reader's next save is a version of its own and the base's words are final (the
 * write itself was refused had they moved since the envelope read them, `baseHash`).
 */
async function moveKnownBoardForward(
	params: EditArtifactHandlerParams,
	knownBoards: KnownBoards,
	landed: { read: string; baseVersionId: string; landedVersionId: string },
): Promise<void> {
	const scope = {
		userId: params.userId,
		artifactId: params.artifactId,
		conversationId: params.conversationId,
	};
	const [base, now] = await Promise.all([
		getVersionBody({ ...scope, versionId: landed.baseVersionId }),
		getVersionBody({ ...scope, versionId: landed.landedVersionId }),
	]);
	if (base === landed.read && now !== null) {
		knownBoards.remember(params.artifactId, now);
	}
}

/**
 * One try at applying a diff to a board, as a new Alfy version, against the
 * board's newest version (`baseVersionId`: what the write lands on top of), and
 * judged against what the model last read of it (`read`): the words when it
 * holds them, else the version, if any.
 */
async function applyBoardOps(
	params: EditArtifactHandlerParams,
	diff: { id: string; summary: string; ops: unknown[] },
	read: { versionId: string | undefined; body: string | undefined },
): Promise<{ outcome: OpsEnvelopeResult; baseVersionId?: string }> {
	const [newest] = await listVersions({
		userId: params.userId,
		artifactId: params.artifactId,
		conversationId: params.conversationId,
		limit: 1,
	});
	if (!newest) {
		return { outcome: { ok: false, status: 404, reason: "not_found" } };
	}
	const outcome = await applyArtifactOps({
		userId: params.userId,
		artifactId: params.artifactId,
		conversationId: params.conversationId,
		payload: { baseVersionId: newest.id, diff },
		readVersionId: read.versionId,
		readBody: read.body,
	});
	return { outcome, baseVersionId: newest.id };
}

/** What an operation is refused for when the person's own words moved on after Alfy read them: a Document's block changed, a board's block was rewritten. */
const STALE_REFUSAL_REASONS: ReadonlySet<string> = new Set([
	"block_changed",
	"stale",
]);

/**
 * Whether an edit that changed nothing was turned back for the person's own
 * changes: it applied nothing, and every operation it carried was refused as
 * stale. One refused for any other reason, or one that applied, is not.
 */
function turnedBackForStaleness(
	applied: number,
	refused: readonly ArtifactRefusal[],
): boolean {
	return (
		applied === 0 &&
		refused.length > 0 &&
		refused.every((item) => STALE_REFUSAL_REASONS.has(item.reason))
	);
}

function unsupportedKindMessage(): string {
	return "This item's edits are not supported yet. Say so, and offer the closest alternative you can actually do.";
}

export interface EditArtifactRunResult {
	modelPayload: EditArtifactModelPayload;
	outputSummary: string;
	metadata: Record<string, string | number | boolean | null>;
}

async function buildNotFoundResult(params: {
	userId: string;
	conversationId: string;
}): Promise<EditArtifactRunResult> {
	const entries = await listArtifactCatalogueEntries(params).catch(() => []);
	const error =
		"No item with that id exists in this conversation. Read it first, or use one of the candidates below.";
	return {
		modelPayload: {
			success: false,
			error,
			candidates: entries.map((entry) => ({
				artifactId: entry.artifactId,
				title: entry.title,
			})),
		},
		outputSummary: "Not found",
		metadata: {
			ok: false,
			found: false,
			...reasonMetadata("edit_artifact", "item_not_found"),
		},
	};
}

/**
 * The tool's whole domain logic, independent of the AI SDK execution
 * envelope so it can be unit-tested directly.
 */
export async function runEditArtifactTool(params: {
	userId: string;
	conversationId: string;
	turnId: string;
	artifactId: string;
	patches?: unknown[];
	ops?: unknown[];
	instruction?: string;
	summary?: string;
	turnContext?: EditArtifactHandlerParams["turnContext"];
	abortSignal: AbortSignal;
}): Promise<EditArtifactRunResult> {
	if (params.patches && params.ops) {
		const error = "Send patches or ops, never both in the same call.";
		return {
			modelPayload: { success: false, error },
			outputSummary: error,
			metadata: {
				ok: false,
				...reasonMetadata("edit_artifact", "request_adjusted"),
			},
		};
	}
	if (params.instruction && (params.patches || params.ops)) {
		const error =
			"Send instruction (an App) or patches/ops (a Document, a board), never both in the same call.";
		return {
			modelPayload: { success: false, error },
			outputSummary: error,
			metadata: {
				ok: false,
				...reasonMetadata("edit_artifact", "request_adjusted"),
			},
		};
	}
	if (!params.patches && !params.ops && !params.instruction) {
		const error =
			"Send patches (Document/Slides), ops (Canvas) or instruction (App) — this call had none of them.";
		return {
			modelPayload: { success: false, error },
			outputSummary: error,
			metadata: {
				ok: false,
				...reasonMetadata("edit_artifact", "request_adjusted"),
			},
		};
	}

	const record = await getArtifact({
		userId: params.userId,
		artifactId: params.artifactId,
		conversationId: params.conversationId,
	});
	// getArtifact/readScopedArtifactRow is scoped to "any conversation this
	// user can currently reach" (deliberately wide for its other caller,
	// GET /api/artifacts/[id]) — NOT to this one conversation. The catalogue
	// that hands the model ids is scoped to exactly this conversation, so
	// without this check the model could edit another of the user's own,
	// non-incognito conversations' artifacts just by naming its id. Treat
	// that exactly like the id does not exist, the same as read_artifact.
	if (!record || record.conversationId !== params.conversationId) {
		return buildNotFoundResult(params);
	}

	if (record.kind === "file") {
		const error =
			"Files are produced, not edited — produce_file makes a new one with the changes.";
		const refusal: ArtifactRefusal = {
			target: record.id,
			reason: "unsupported_kind",
		};
		return {
			modelPayload: { success: false, error, refused: [refusal] },
			outputSummary: truncateText(error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: "file",
				artifactTitle: record.title,
				...reasonMetadata("edit_artifact", "not_editable_as_text"),
			},
		};
	}

	if (record.kind === "image") {
		const error = `Pictures are not edited as text. Change it with make_image (pictures: ["${record.id}"]).`;
		const refusal: ArtifactRefusal = {
			target: record.id,
			reason: "unsupported_kind",
		};
		return {
			modelPayload: { success: false, error, refused: [refusal] },
			outputSummary: truncateText(error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: "image",
				artifactTitle: record.title,
				...reasonMetadata("edit_artifact", "not_editable_as_text"),
			},
		};
	}

	if (record.kind === "video") {
		// A video is a rendered clip, not text: there is no body an edit could
		// address, and no way to re-render one from here. The model is told what
		// the person can actually do instead of being left to retry.
		const error =
			"Videos are not edited as text. A video is made by asking for one.";
		const refusal: ArtifactRefusal = {
			target: record.id,
			reason: "unsupported_kind",
		};
		return {
			modelPayload: { success: false, error, refused: [refusal] },
			outputSummary: truncateText(error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: "video",
				artifactTitle: record.title,
				...reasonMetadata("edit_artifact", "not_editable_as_text"),
			},
		};
	}

	if (params.instruction && record.kind !== "app") {
		const field = record.kind === "canvas" ? "ops" : "patches";
		const error = `instruction is for Apps only. This item is a ${record.kind}: send ${field}.`;
		const refusal: ArtifactRefusal = {
			target: record.id,
			reason: "unsupported_kind",
		};
		return {
			modelPayload: { success: false, error, refused: [refusal] },
			outputSummary: truncateText(error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: record.kind,
				artifactTitle: record.title,
				...reasonMetadata("edit_artifact", "request_adjusted"),
			},
		};
	}

	const handler = EDIT_ARTIFACT_HANDLERS[record.kind];
	if (!handler) {
		const error = unsupportedKindMessage();
		const refusal: ArtifactRefusal = {
			target: record.id,
			reason: "unsupported_kind",
		};
		return {
			modelPayload: { success: false, error, refused: [refusal] },
			outputSummary: truncateText(error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: record.kind,
				artifactTitle: record.title,
				...reasonMetadata("edit_artifact", "kind_not_editable"),
			},
		};
	}

	const result = await handler({
		userId: params.userId,
		conversationId: params.conversationId,
		turnId: params.turnId,
		artifactId: record.id,
		title: record.title,
		patches: params.patches,
		ops: params.ops,
		instruction: params.instruction,
		summary: params.summary,
		turnContext: params.turnContext,
		abortSignal: params.abortSignal,
	});
	if (!result.ok) {
		// An edit in which every op was refused changed nothing, but the panel can still
		// name what was left alone and why: the refusals that belong to an op of the call
		// (never the ones about the call as a whole) travel op by op, as a partial edit's do.
		const perOp = (result.refused ?? []).filter(
			(item) => item.opIndex !== undefined,
		);
		// The code the handler gave, else the one a stale edit earns: every op of
		// the call was turned back because what it was made from had moved on.
		const code =
			result.code ??
			(turnedBackForStaleness(0, result.refused ?? [])
				? ("changed_since_read" as const)
				: undefined);
		return {
			modelPayload: {
				success: false,
				error: result.error,
				refused: result.refused,
			},
			outputSummary: truncateText(result.error, 200),
			metadata: {
				ok: false,
				artifactId: record.id,
				artifactKind: record.kind,
				// The chat's row for a refused edit names the item by it (RC-A #2).
				artifactTitle: record.title,
				...(perOp.length > 0
					? {
							refusedBlocksJson: JSON.stringify(
								perOp.map((item) => ({
									blockId: item.target ?? "",
									reason: item.reason,
									opIndex: item.opIndex,
								})),
							),
						}
					: {}),
				...(code ? reasonMetadata("edit_artifact", code) : {}),
			},
		};
	}

	const refusedCount = result.value.refused.length;
	const outputSummary =
		record.kind === "app"
			? `Rebuilt app "${record.title}"`
			: `Edited ${record.kind} "${record.title}" (${result.value.applied} applied${
					refusedCount > 0 ? `, ${refusedCount} refused` : ""
				})`;
	return {
		modelPayload: {
			success: true,
			artifactId: record.id,
			versionId: result.value.versionId,
			applied: result.value.applied,
			refused: result.value.refused,
			...(result.value.placed ? { placed: result.value.placed } : {}),
			...(result.value.note ? { note: result.value.note } : {}),
		},
		outputSummary,
		metadata: {
			ok: true,
			artifactId: record.id,
			artifactKind: record.kind,
			artifactTitle: record.title,
			// Feature 2 · Artifacts, Slice 1, "T8 live": the live tool-call stream
			// never carries the server's full PatchResult (no inverses, no
			// per-op outcomes) — only this flat metadata bag reaches the
			// browser. `appliedCount` and `refusedBlocksJson` (an already-scoped
			// JSON array, since `metadata` values must stay flat scalars) are
			// exactly what an open Document panel needs to reconstruct its own
			// change marks and refusal notice client-side; see
			// `document/alfy-activity.ts`'s `reconstructDocumentPatch`. Kept
			// deliberately minimal: no `blockLabel` (the panel already has its
			// own pre-edit blocks to label from) and no reason text (the panel
			// localises the `code` itself, the same way the model-facing
			// `refused` array above only ever carried a code).
			appliedCount: result.value.applied,
			...(result.value.changedBlocks !== undefined
				? { changedBlocks: result.value.changedBlocks }
				: {}),
			// An edit that applied nothing because every op was stale left the
			// person's words as they were: the row says so, beside `ok`.
			...(turnedBackForStaleness(result.value.applied, result.value.refused)
				? reasonMetadata("edit_artifact", "changed_since_read")
				: {}),
			// The version this edit wrote (ruling 76): History's "From the chat" finds
			// the message behind an Alfy moment through it. A board's edit also says
			// which version it landed on, so a later edit in the turn can tell its own
			// change from the reader's.
			versionId: result.value.versionId,
			...(result.value.baseVersionId === undefined
				? {}
				: { parentVersionId: result.value.baseVersionId }),
			...(refusedCount > 0
				? {
						refusedBlocksJson: JSON.stringify(
							result.value.refused.map((item) => ({
								blockId: item.target ?? "",
								reason: item.reason,
								// Which op, not just which block: one block can carry an
								// applied op and a refused one in the same call (RV-1A).
								...(item.opIndex !== undefined
									? { opIndex: item.opIndex }
									: {}),
							})),
						),
					}
				: {}),
		},
	};
}
