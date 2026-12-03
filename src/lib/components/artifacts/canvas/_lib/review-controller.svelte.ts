/**
 * Alfy's change to a board, from the moment the call starts to the moment the
 * reader has decided (Feature 2 · Artifacts, Slice 3, T6's client half and ruling
 * 63). One object, made by the editor when a change first arrives or is found
 * waiting, so a board nobody changes never loads any of it.
 *
 * It holds what the reader sees of the change and the actions on it:
 *
 *   arranging   the dashed frame and "Alfy is arranging…", from the call starting
 *               until the change has landed (never less than 600 ms);
 *   landing     the board the server holds, drawn in the spec's order
 *               (`alfy-landing.ts`), one landing at a time;
 *   the change  what waits for the reader: the touched blocks, ringed strongly for
 *               3.2 s and then resting, the pill at their corner, the bar below the
 *               board with the stepper, Keep and Undo for the whole change;
 *   the notices what Alfy skipped (the shared `RefusalNotice`), and Undo refused.
 *
 * What is true about a change (which blocks wait, whether Undo is still possible)
 * is the server's (`fetchCanvasReviewState`); this only holds the last answer and
 * the parts of the moment that are not saved anywhere (the strong ring, the
 * refusal notice, which comment reply made the change). It does not draw and it
 * does not save: the editor gives it the board's own surface and the one way to
 * write a board as the reader's own (Undo and Redo).
 */
import { get } from "svelte/store";
import {
	type ArtifactDetailResponse,
	acknowledgeCanvasReview,
	fetchArtifact,
	fetchArtifactVersionBody,
	fetchArtifactVersions,
	fetchCanvasReviewState,
	saveArtifactBody,
} from "$lib/client/api/artifacts";
import { alfyChangeShortcutFor } from "$lib/components/artifacts/document/keyboard-shortcuts";
import { type I18nKey, t } from "$lib/i18n";
import {
	BOARD_REFUSAL_REASONS,
	type BoardRefusalReason,
	refusalLabelKey,
} from "$lib/shared/artifacts/board-refusals";
import type { CanvasBody } from "$lib/shared/artifacts/canvas";
import {
	boardJson,
	normalizeCanvasBody,
} from "$lib/shared/artifacts/canvas-body";
import type { CanvasReviewState } from "$lib/shared/artifacts/canvas-review";
import { prefersReducedMotion } from "$lib/utils/motion";
import type {
	AlfyRawBoardOp,
	DocumentAlfyActivity,
} from "../../document/alfy-activity";
import {
	acceptedCanvasOps,
	canvasOpTargets,
	highlightedByOps,
} from "../canvas-alfy-activity";
import {
	ARRANGING_MIN_MS,
	HIGHLIGHT_MS,
	type LandingPort,
	planLanding,
	runLanding,
} from "./alfy-landing";
import type { BoardRevision } from "./board-history-replay";
import type { BoardLayerApi } from "./board-layers";
import { nodeWords } from "./comments";

import {
	type ReviewTarget,
	reviewTargetReverted,
	reviewTargets,
	undoReviewTargets,
} from "./review-targets";

/** The board component's own surface: what a landing draws on, and what it compares against. */
export type LandingBoard = LandingPort & { current: () => CanvasBody };

type WriteResult =
	| { ok: true; board: CanvasBody }
	| { ok: false; reason: "conflict" | "failed" | "too_large" };

/** What a write of the reader's own is checked against: the version and body hash the editor last saw. */
export type WriteGuard = { version: number | null; bodyHash: string | null };

export type AdoptedBoard = { body: CanvasBody; revision: BoardRevision };

export interface ReviewHost {
	artifactId: string;
	conversationId: string | null;
	/** The board that is mounted now, or null while none is (a load is under way). */
	board: () => LandingBoard | null;
	/** Saves the reader's last step and waits for the answer. */
	saveNow: () => Promise<void>;
	/** The version and hash the editor last saw. */
	guard: () => WriteGuard;
	/** A board of the reader's own (Undo, Redo) was saved: the editor takes it, and the version and hash that came with it, as its own. */
	saved: (saved: {
		board: CanvasBody;
		json: string;
		version: number;
		bodyHash: string | null;
	}) => void;
	/**
	 * A read of the artifact: the editor compares versions, takes the version and
	 * hash as its own, and answers the board to draw, or null when there is
	 * nothing to draw (the reader's own save seen early, or a conflict it has said so about).
	 */
	adopt: (detail: ArtifactDetailResponse) => AdoptedBoard | null;
	/** Opens History on the board: where the notice for an Undo that cannot be done points. */
	openHistory: () => void;
	/** The number the chat's card, the list row and the count button show. */
	reportCount: (count: number) => void;
}

/** What waits for the reader: the display model of the last state the server gave. */
interface ChangeView {
	touched: string[];
	removedCount: number;
	/** The newest change's own summary ("Planned Sunday"), as Alfy wrote it. */
	summary: string;
	/** The newest version of Alfy's it covers: what Keep moves the marker to. */
	through: number;
}

interface RefusalView {
	message: string;
	items: { id?: string; label: string; reason: string }[];
}

function viewOf(state: CanvasReviewState): ChangeView | null {
	if (state.count === 0) return null;
	const newest = state.changes[state.changes.length - 1];
	return {
		touched: state.touchedIds,
		removedCount: state.removedCount,
		summary: newest?.summary ?? "",
		through: state.latestAlfyVersion,
	};
}

function say(key: I18nKey, params?: Record<string, string | number>): string {
	return get(t)(key, params);
}

export class CanvasReviewController {
	arranging = $state.raw<{ label: string; ids: string[] } | null>(null);
	change = $state.raw<ChangeView | null>(null);
	/** Blocks ringed strongly for a moment: a change just landed, or a `highlight` pointed at them. */
	pulseIds = $state.raw<string[]>([]);
	targets = $state.raw<ReviewTarget[]>([]);
	currentBoard = $state.raw<CanvasBody | null>(null);
	undoResult = $state("");
	refusedShown = $state(false);
	opened = $state.raw<{ id: string; anchor: HTMLElement } | null>(null);
	index = $state(0);
	/** One-shot "show this block": the layer centres the camera on it. */
	goto = $state.raw<{ id: string; token: number } | null>(null);
	refusal = $state.raw<RefusalView | null>(null);
	/** Undo was not done: the reader changed the board since (`user_edited`, so History is the way back) or it could not be (`failed`). */
	undoRefused = $state<"user_edited" | "failed" | null>(null);
	busy = $state(false);
	/** What a screen reader is told happened. */
	announcement = $state("");
	/** The comment replies of Alfy's that made a change, each with the state its change is in: what their cards wear as a chip. */
	/** A landing is running or queued. */
	landing = $state(0);
	/** How many landings have settled: the layer looks for the change on screen once for each (RV-3 Minor 2). */
	landed = $state(0);

	#host: ReviewHost;
	#chain: Promise<void> = Promise.resolve();
	#token = 0;
	#arrangedAt = 0;
	#pulseTimer: ReturnType<typeof setTimeout> | null = null;
	#arrangeTimer: ReturnType<typeof setTimeout> | null = null;
	#request = 0;
	#dismissedThrough = 0;
	#seenThrough = 0;
	#disposed = false;
	/** The call being shown, and the last one drawn: each is handled once. */
	#arrangingKey = "";
	#handled = "";

	constructor(host: ReviewHost) {
		this.#host = host;
	}

	// ---- What the parts read -------------------------------------------------

	/** Alfy is at work on the board (arranging, or a landing is still drawing): the toolbar's Ask waits. */
	get working(): boolean {
		return this.arranging !== null || this.landing > 0;
	}

	get count(): number {
		return this.targets.length;
	}

	get activeId(): string | null {
		return this.goto?.id ?? null;
	}

	get summaryText(): string {
		return say(
			this.count === 1
				? "artifacts.canvas.changes.titleOne"
				: "artifacts.canvas.changes.title",
			{ count: this.count },
		);
	}

	get currentTarget(): ReviewTarget | undefined {
		return this.targets[this.index];
	}

	open(id: string, anchor: HTMLElement): void {
		if (!this.targets.some((target) => target.id === id)) return;
		this.opened = { id, anchor };
	}

	showRefused(): void {
		this.refusedShown = !this.refusedShown;
		if (this.refusedShown && this.refusalTarget) this.#goTo(this.refusalTarget);
	}

	get refusalTarget(): string | undefined {
		return this.refusal?.items.find((item) => item.id)?.id;
	}

	recheck(board: CanvasBody): void {
		this.currentBoard = board;
	}

	canUndo(target: ReviewTarget): boolean {
		return (
			this.currentBoard !== null &&
			undoReviewTargets(this.currentBoard, [target]).left === 0
		);
	}

	/** Each comment reply that made a change wears its change's state as a chip. */

	/** There is a block to show ("See what Alfy did"). */
	get canSeeChange(): boolean {
		return (this.change?.touched.length ?? 0) > 0;
	}

	// ---- Arranging -----------------------------------------------------------

	beginArranging(activity: {
		label: string | null;
		ops?: readonly AlfyRawBoardOp[];
	}): void {
		if (this.#arrangeTimer) clearTimeout(this.#arrangeTimer);
		this.#arrangeTimer = null;
		this.#arrangedAt = Date.now();
		this.arranging = {
			label: activity.label ?? "",
			ids: canvasOpTargets(activity.ops ?? []),
		};
	}

	/** Alfy is done: the state is seen for at least `ARRANGING_MIN_MS`, even when the call was faster. */
	endArranging(): Promise<void> {
		if (this.arranging === null) return Promise.resolve();
		const remaining = ARRANGING_MIN_MS - (Date.now() - this.#arrangedAt);
		if (remaining <= 0) {
			this.arranging = null;
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			this.#arrangeTimer = setTimeout(() => {
				this.#arrangeTimer = null;
				this.arranging = null;
				resolve();
			}, remaining);
		});
	}

	// ---- Landing -------------------------------------------------------------

	/** Runs one drawing job after the ones already running: a second landing waits and never interleaves with the first. */
	#enqueue(run: () => Promise<void>): Promise<void> {
		this.landing += 1;
		const job = this.#chain.then(run, run);
		this.#chain = job.finally(() => {
			this.landing -= 1;
		});
		return job;
	}

	/** Draws the board the server holds and shows what is waiting. */
	landChange(
		next: CanvasBody,
		options: { highlight?: readonly string[]; revision?: BoardRevision } = {},
	): Promise<void> {
		return this.#enqueue(() =>
			this.#landChange(next, options.highlight ?? [], options.revision),
		);
	}

	async #landChange(
		next: CanvasBody,
		highlight: readonly string[],
		revision?: BoardRevision,
	): Promise<void> {
		const board = this.#host.board();
		if (!board) return;
		const plan = planLanding(board.current(), next, highlight);
		await runLanding(board, plan, {
			revision,
			reducedMotion: prefersReducedMotion(),
			aborted: () => this.#host.board() !== board,
		});
		if (this.#host.board() !== board) return;
		this.#ring(plan.touched);
		await this.refresh({ announce: true });
		this.landed += 1;
	}

	/**
	 * A call of the chat turn has settled. `next` is the board the server holds
	 * after it, or null when the call changed nothing on the board (a highlight
	 * only, or every op refused): then only the rings are drawn.
	 */
	async settleActivity(
		activity: DocumentAlfyActivity,
		next: CanvasBody | null,
		revision?: BoardRevision,
	): Promise<void> {
		const highlight = highlightedByOps(acceptedCanvasOps(activity));
		this.#showRefusal(activity, this.#host.board()?.current() ?? null);
		if (next) await this.landChange(next, { highlight, revision });
		else if (highlight.length > 0) this.#ring(highlight);
		await this.endArranging();
	}

	/** What Alfy skipped, by its block's own words (as the board was before the change) and the reason in the reader's language. */
	#showRefusal(
		activity: DocumentAlfyActivity,
		before: CanvasBody | null,
	): void {
		if (activity.refusedBlocks.length === 0) {
			this.refusal = null;
			this.refusedShown = false;
			return;
		}
		const items = activity.refusedBlocks.map((item) => {
			const node = before?.nodes.find(
				(candidate) => candidate.id === item.blockId,
			);
			const reason = (BOARD_REFUSAL_REASONS as readonly string[]).includes(
				item.reason,
			)
				? say(refusalLabelKey(item.reason as BoardRefusalReason) as I18nKey)
				: say("artifacts.canvas.changes.refusedGeneric");
			return {
				id: node?.id,
				label:
					(node && nodeWords(node)) ||
					say(
						node
							? "artifacts.canvas.changes.block"
							: "artifacts.canvas.changes.newBlock",
					),
				reason,
			};
		});
		this.refusal = {
			message: say("artifacts.canvas.review.refused", { count: items.length }),
			items,
		};
	}

	/** Rings these blocks strongly for 3.2 s, then lets the ring rest (or go, when nothing waits on them). */
	#ring(ids: readonly string[]): void {
		if (this.#pulseTimer) clearTimeout(this.#pulseTimer);
		this.pulseIds = [...ids];
		this.#pulseTimer = setTimeout(() => {
			this.pulseIds = [];
			this.#pulseTimer = null;
		}, HIGHLIGHT_MS);
	}

	// ---- What waits ----------------------------------------------------------

	/** Reads what waits from the server and shows it. A failed read keeps what is shown. */
	async refresh(options: { announce?: boolean } = {}): Promise<void> {
		let state: CanvasReviewState;
		try {
			state = await fetchCanvasReviewState(
				this.#host.artifactId,
				this.#host.conversationId,
			);
		} catch {
			return;
		}
		await this.#show(state, options.announce === true);
	}

	/**
	 * A board found with a change waiting (a reload, the panel opened later): shown
	 * as it is, with no landing and no strong ring. A board found with nothing
	 * waiting clears what an earlier state showed, and says nothing to the count: an
	 * unedited board's count is not this panel's to decide.
	 */
	async restore(state: CanvasReviewState): Promise<void> {
		await this.#show(state, false);
	}

	async #show(state: CanvasReviewState, announce: boolean): Promise<void> {
		if (this.#disposed) return;
		this.#seenThrough = Math.max(this.#seenThrough, state.latestAlfyVersion);
		const request = ++this.#request;
		const revisions = state.changes.filter(
			({ versionNumber }) => versionNumber > this.#dismissedThrough,
		);
		if (revisions.length === 0) {
			this.targets = [];
			this.opened = null;
			this.change = null;
			return;
		}
		const first = revisions[0].versionNumber - 1;
		const artifactId = this.#host.artifactId;
		const chat = this.#host.conversationId;
		try {
			const versions = await fetchArtifactVersions(artifactId, chat);
			let oldest = versions.at(-1)?.versionNumber;
			while (oldest !== undefined && oldest > first) {
				const older = await fetchArtifactVersions(
					artifactId,
					chat,
					undefined,
					oldest,
				);
				const cursor = older.at(-1)?.versionNumber;
				if (cursor === undefined || cursor >= oldest) break;
				versions.push(...older);
				oldest = cursor;
			}
			const byNumber = new Map(
				versions.map((version) => [version.versionNumber, version.id]),
			);
			const bodies = new Map<number, Promise<CanvasBody>>();
			const load = (number: number) => {
				const id = byNumber.get(number);
				if (!id)
					return Promise.reject(new Error("Board review version missing"));
				let body = bodies.get(number);
				if (!body) {
					body = fetchArtifactVersionBody(artifactId, id, chat).then(
						(json) => normalizeCanvasBody(JSON.parse(json)).body,
					);
					bodies.set(number, body);
				}
				return body;
			};
			const pairs = await Promise.all(
				revisions.map(async (version) => {
					const [before, after] = await Promise.all([
						load(version.versionNumber - 1),
						load(version.versionNumber),
					]);
					return reviewTargets(before, after, version.summary);
				}),
			);
			if (request !== this.#request) return;
			const board = this.#host.board()?.current() ?? null;
			this.currentBoard = board;
			const unique = new Map(pairs.flat().map((target) => [target.id, target]));
			this.targets = [...unique.values()].filter(
				(target) => !board || !reviewTargetReverted(board, target),
			);
			this.change = viewOf(state);
			this.index = 0;
			this.goto = null;
			this.undoResult = "";
			if (announce) this.announcement = this.summaryText;
			this.#host.reportCount(this.count);
		} catch {
			// A temporary version lookup failure keeps the last board state shown.
		}
	}

	async done(): Promise<void> {
		const through = Math.max(this.change?.through ?? 0, this.#seenThrough);
		this.#seenThrough = 0;
		this.#request += 1;
		this.change = null;
		this.targets = [];
		this.refusal = null;
		this.refusedShown = false;
		this.opened = null;
		this.undoResult = "";
		this.goto = null;
		this.pulseIds = [];
		this.#host.reportCount(0);
		if (!through) return;
		this.#dismissedThrough = Math.max(this.#dismissedThrough, through);
		await acknowledgeCanvasReview(
			this.#host.artifactId,
			through,
			this.#host.conversationId,
		).catch(() => undefined);
	}

	async undo(id?: string): Promise<void> {
		if (!this.change || this.busy) return;
		this.busy = true;
		this.undoRefused = null;
		try {
			const requested =
				id === undefined
					? this.targets
					: this.targets.filter((target) => target.id === id);
			await this.#host.saveNow();
			const current = this.#host.board()?.current();
			if (!current) return;
			const result = undoReviewTargets(current, requested);
			this.currentBoard = current;
			if (result.put.size > 0) {
				const written = await this.#write(result.board, this.#host.guard());
				if (!written.ok) {
					this.#refuseUndo(
						written.reason === "conflict" ? "user_edited" : "failed",
					);
					return;
				}
				this.opened = null;
				this.currentBoard = written.board;
				this.targets = this.targets.filter(
					(target) =>
						!result.put.has(target.id) &&
						!reviewTargetReverted(written.board, target),
				);
				this.index = Math.min(this.index, Math.max(0, this.count - 1));
				this.pulseIds = [];
				await this.#drawWritten(written.board);
			}
			if (id === undefined) {
				this.undoResult = say(
					result.left === 1
						? result.put.size === 1
							? "artifacts.canvas.changes.undoAllOneEach"
							: "artifacts.canvas.changes.undoAllLeftOne"
						: "artifacts.canvas.changes.undoAllLeft",
					{
						put: result.put.size,
						left: result.left,
					},
				);
				this.announcement = this.undoResult;
			} else if (result.left > 0) this.#refuseUndo("user_edited");
			else this.announcement = say("artifacts.document.change.undoneNotice");
			if (this.count === 0 && result.left === 0) await this.done();
		} finally {
			this.busy = false;
		}
	}

	/** Draws a board the reader's own write produced (Undo, Redo): the same glide, with no ring. */
	#drawWritten(next: CanvasBody): Promise<void> {
		return this.#enqueue(async () => {
			const board = this.#host.board();
			if (!board) return;
			await runLanding(board, planLanding(board.current(), next), {
				reducedMotion: prefersReducedMotion(),
				aborted: () => this.#host.board() !== board,
			});
		});
	}

	#refuseUndo(reason: "user_edited" | "failed"): void {
		this.undoRefused = reason;
		this.announcement = say(
			reason === "user_edited"
				? "artifacts.canvas.review.undoRefused"
				: "artifacts.canvas.review.undoFailed",
		);
	}

	dismissUndoRefused(): void {
		this.undoRefused = null;
	}

	dismissRefusal(): void {
		this.refusal = null;
	}

	openHistory(): void {
		this.#host.openHistory();
	}

	// ---- The stepper ---------------------------------------------------------

	step(delta: 1 | -1): void {
		const touched = this.targets.map((target) => target.id);
		if (touched.length === 0) return;
		this.index = (this.index + delta + touched.length) % touched.length;
		this.#goTo(touched[this.index]);
	}

	#goTo(id: string): void {
		this.#token += 1;
		this.goto = { id, token: this.#token };
	}

	/** A separate user save, guarded against every edit since we chose the eligible blocks. */
	async #write(parsed: CanvasBody, guard: WriteGuard): Promise<WriteResult> {
		const json = boardJson(parsed);
		const result = await saveArtifactBody(
			this.#host.artifactId,
			json,
			guard.version ?? undefined,
			this.#host.conversationId,
			undefined,
			{
				baseHash: guard.bodyHash ?? undefined,
				coalesce: false,
			},
		).catch(() => null);
		if (!result) return { ok: false, reason: "failed" };
		if (!result.ok) {
			return {
				ok: false,
				reason:
					result.reason === "too_large"
						? "too_large"
						: result.reason === "not_found" || result.reason === "invalid_patch"
							? "failed"
							: "conflict",
			};
		}
		this.#host.saved({
			board: parsed,
			json,
			version: result.version,
			bodyHash: result.bodyHash ?? null,
		});
		return { ok: true, board: parsed };
	}

	// ---- A call of Alfy's on this board --------------------------------------

	/**
	 * The chat page's latest artifact tool call, when it is on this board. A running
	 * call frames what it addresses; a settled one is read back and drawn, once (the
	 * editor hands over `settledAtMount`, the call that had already settled when it
	 * was built: the server's review state holds that one, `restore`). `ready` is
	 * whether the board is on screen: a call that settles before it is waits and is
	 * handed over again when it is.
	 */
	onActivity(
		activity: DocumentAlfyActivity,
		options: { settledAtMount: string | null; ready: boolean },
	): void {
		if (activity.status === "running") {
			if (activity.key === this.#arrangingKey) return;
			this.#arrangingKey = activity.key;
			this.beginArranging(activity);
			return;
		}
		if (activity.key === options.settledAtMount) return;
		const key = `${activity.key}:${activity.status}`;
		if (key === this.#handled || !options.ready) return;
		this.#handled = key;
		void this.#landActivity(activity);
	}

	/**
	 * A call has settled: the board is read again and drawn (only when the call
	 * changed it: a highlight writes no version, and a call that changed nothing has
	 * nothing to draw), what Alfy skipped is named, and the arranging frame goes.
	 */
	async #landActivity(activity: DocumentAlfyActivity): Promise<void> {
		// A call fast enough that its running state never reached a render (a tool
		// that answers in a few milliseconds) still shows "Alfy is arranging…" while
		// it lands: the state is seen for a moment even when the call was faster.
		if (this.#arrangingKey !== activity.key && activity.status !== "failed") {
			this.#arrangingKey = activity.key;
			this.beginArranging(activity);
		}
		if (activity.status === "failed") {
			await this.endArranging();
			return;
		}
		let next: AdoptedBoard | null = null;
		if (activity.appliedCount > 0) {
			try {
				next = this.#host.adopt(
					await fetchArtifact(this.#host.artifactId, this.#host.conversationId),
				);
			} catch {
				// Not read: it is drawn by the next read of the artifact.
			}
		}
		await this.settleActivity(activity, next?.body ?? null, next?.revision);
	}

	/** Ctrl/Cmd+Alt+Z takes Alfy's change back, and +Shift puts it back: the Document's chord, and never the reader's own undo. */
	handleKey(event: KeyboardEvent): void {
		const chord = alfyChangeShortcutFor(event);
		if (chord === "undo" && this.count > 0) {
			event.preventDefault();
			void this.undo();
		}
	}

	// ---- Comment replies -----------------------------------------------------

	destroy(): void {
		this.#disposed = true;
		void this.done();
		if (this.#pulseTimer) clearTimeout(this.#pulseTimer);
		if (this.#arrangeTimer) clearTimeout(this.#arrangeTimer);
	}
}

/** What `AlfyChangeLayer` draws and reports, from the controller's state and the board's own (`BoardLayerApi`). */
export function changeLayerProps(
	controller: CanvasReviewController,
	api: BoardLayerApi,
) {
	return {
		nodes: api.nodes,
		viewport: api.viewport,
		arrangingIds: controller.arranging?.ids ?? null,
		targets: controller.targets,
		refusedIds:
			controller.refusal?.items.flatMap((item) => (item.id ? [item.id] : [])) ??
			[],
		pulseIds: controller.pulseIds,
		activeId: controller.activeId,
		goto: controller.goto,
		paneSize: api.size,
		landed: controller.landed,
		opened: controller.opened,
		onopen: (id: string, anchor: HTMLElement) => controller.open(id, anchor),
		onclose: () => {
			controller.opened = null;
		},
		oncenter: api.centerOn,
		canUndo: (target: ReviewTarget) => controller.canUndo(target),
		onundo: (id: string) => void controller.undo(id),
	};
}

// ---- What the editor asks of it --------------------------------------------
//
// The editor holds the controller in a state variable it may not have yet, and
// reaches it through these, the way the comments' `toggleComments` and
// `pinsProps` reach theirs: one function for each thing the editor does, named
// for it, so the class's own surface stays what the parts read.

/** Whether Alfy is at work on the board. */
export function reviewSummary(controller: CanvasReviewController | null): {
	working: boolean;
} {
	return { working: controller?.working ?? false };
}

/** The chat page's latest artifact call, when it is on this board. */
export function reviewActivity(
	controller: CanvasReviewController,
	activity: DocumentAlfyActivity,
	options: { settledAtMount: string | null; ready: boolean },
): void {
	controller.onActivity(activity, options);
}

/** A board found with a change waiting: shown as it is. */
export function reviewRestore(
	controller: CanvasReviewController,
	state: CanvasReviewState,
): void {
	void controller.restore(state);
}

/** A key pressed on the board: Alfy's change chords are the controller's. */
export function reviewKey(
	controller: CanvasReviewController,
	event: KeyboardEvent,
): void {
	controller.handleKey(event);
}

/** The panel closed or another board opened: no timer may outlive it. */
export function reviewEnd(controller: CanvasReviewController | null): void {
	controller?.destroy();
}
