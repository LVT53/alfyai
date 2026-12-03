/** Board changes after the acknowledged version. Undo is planned against the stored versions in the browser. */
import { diffBoards } from "./board-diff";
import type { CanvasBody } from "./canvas";
import { emptyCanvasBody, normalizeCanvasBody } from "./canvas-body";

export interface CanvasReviewVersion {
	/** The version row's own id: what a client asks the versions route for. */
	id: string;
	versionNumber: number;
	author: "user" | "alfy" | "system";
	summary: string;
	body: string;
}

/** One Alfy version's part of what waits: the blocks it was the last to touch, and the ones it took away. */
export interface CanvasReviewChange {
	versionNumber: number;
	/** The version's own summary ("Planned Sunday"), as Alfy wrote it. */
	summary: string;
	touchedIds: string[];
	removedCount: number;
}

export interface CanvasReviewState {
	/** Alfy's versions that still have something waiting, oldest first. */
	changes: CanvasReviewChange[];
	/** Every block waiting, in the board's own order: what the review bar steps through. */
	touchedIds: string[];
	/** Blocks Alfy took away that are still gone. */
	removedCount: number;
	/** The number the chat card, the list row and the count button show: the blocks waiting, or 1 for a change that only removed some. */
	count: number;
	/** The newest version of Alfy's: what Keep moves the marker to. 0 when there is none after the marker. */
	latestAlfyVersion: number;
}

export const EMPTY_CANVAS_REVIEW: CanvasReviewState = {
	changes: [],
	touchedIds: [],
	removedCount: 0,
	count: 0,
	latestAlfyVersion: 0,
};

function readBoard(body: string | undefined): CanvasBody {
	if (body === undefined) return emptyCanvasBody();
	try {
		return normalizeCanvasBody(body.trim() ? JSON.parse(body) : {}).body;
	} catch {
		return emptyCanvasBody();
	}
}

/**
 * `versions` must hold the marker's own version (the parent of the first one
 * after it) and everything newer; older ones are never read. A version whose
 * body is not a board reads as an empty one, so a bad row cannot make the
 * review fail.
 */
export function computeCanvasReview(input: {
	throughVersion: number;
	versions: readonly CanvasReviewVersion[];
}): CanvasReviewState {
	const { throughVersion } = input;
	if (throughVersion <= 0 || input.versions.length === 0) {
		return EMPTY_CANVAS_REVIEW;
	}
	const byNumber = new Map(
		input.versions.map((version) => [version.versionNumber, version]),
	);
	const newer = input.versions
		.filter((version) => version.versionNumber > throughVersion)
		.sort((a, b) => a.versionNumber - b.versionNumber);
	if (newer.length === 0) return EMPTY_CANVAS_REVIEW;

	const boards = new Map<number, CanvasBody>();
	const boardOf = (versionNumber: number): CanvasBody => {
		let board = boards.get(versionNumber);
		if (!board) {
			board = readBoard(byNumber.get(versionNumber)?.body);
			boards.set(versionNumber, board);
		}
		return board;
	};

	const changes: CanvasReviewChange[] = [];
	const targets = new Map<string, boolean>();
	let latestAlfyVersion = 0;
	for (const version of newer) {
		if (version.author !== "alfy") continue;
		latestAlfyVersion = version.versionNumber;
		const delta = diffBoards(
			boardOf(version.versionNumber - 1),
			boardOf(version.versionNumber),
		);
		const replaced = new Set(delta.replacedNodes.map(({ from }) => from));
		const removed = delta.removedNodes.filter((id) => !replaced.has(id));
		for (const id of delta.touched) targets.set(id, false);
		for (const id of removed) targets.set(id, true);
		if (delta.touched.length || removed.length)
			changes.push({
				versionNumber: version.versionNumber,
				summary: version.summary,
				touchedIds: delta.touched,
				removedCount: removed.length,
			});
	}
	const touchedIds = [...targets]
		.filter(([, removed]) => !removed)
		.map(([id]) => id);
	return {
		changes,
		touchedIds,
		removedCount: targets.size - touchedIds.length,
		count: targets.size,
		latestAlfyVersion,
	};
}
