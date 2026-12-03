/**
 * The per-kind preview registry of History mode (ruling 76, versioning.md §5.4,
 * §10). History's shell (rail, toolbar, layouts, restore, naming) is the same for
 * every kind; what differs is how one stored version is shown read-only, with
 * its changes marked: a Document's words, a board, an App. A kind adds ONE entry
 * here and a component that takes `HistoryPreviewProps`: the Document's is
 * `DocumentVersionPreview.svelte`; the Canvas's is the lazy entry
 * `canvas/history-parts.ts`, reached through the editor module (it draws a board
 * with the editor's own board); the App's is `AppVersionPreview.svelte`; the
 * Image's is `image/ImageVersionPreview.svelte` (the picture, and a wipe to compare).
 *
 * Loaders, never static imports: a preview carries what only History needs (a
 * Markdown renderer, a board, a sandbox frame), and must never enter the chat
 * page's first load or an editor's.
 */

import type { Component } from "svelte";
import type { PanelMarks } from "$lib/components/artifacts/artifact-bodies";
import type { MomentAuthor } from "$lib/shared/artifacts/history";
import type { ImageMarksRequest } from "$lib/shared/artifacts/image-body";
import type { ArtifactKind } from "$lib/shared/artifacts/kinds";

/** Which comparison the preview's marks show: what the selected version did to its parent, or what Restore would change. */
export type HistoryCompare = "step" | "now";

/** What a preview tells the shell once it has loaded the versions it needs. */
export interface HistoryPreviewState {
	status: "loading" | "ready" | "error" | "large";
	/** How many separate changes the preview marked (the stepper's total); 0 when nothing is marked. */
	changeCount: number;
	/**
	 * The version cannot run any more (an App version the current contract audit
	 * forbids, ruling 58): it is shown as Code only, and the shell offers no Restore
	 * on it, because a restore would make it the live App.
	 */
	codeOnly?: boolean;
	/**
	 * The preview has not yet found out whether the version can run (an App's
	 * runnable check is still out). Until it answers the shell does not offer
	 * Restore, so a question never opens on a version that turns out Code only.
	 * Absent for a kind with nothing to check.
	 */
	checking?: boolean;
}

export interface HistoryPreviewProps {
	artifactId: string;
	/** The conversation the panel shows, so an incognito chat's item stays in scope. */
	conversationId: string | null;
	/** The item's name, for a kind that offers to attach a version's picture to the chat (the Image, plan 2b T5). */
	title?: string;
	/** Puts the shown version's picture in the chat's composer. Absent where the host has none, and the preview draws no Attach. */
	onAttachPicture?: (picture: {
		imageFileId: string;
		name: string;
		at?: number;
	}) => void;
	/** A selected version the reader may work from: not the newest, and not the same as it (the Image's Edit this version). */
	canEdit?: boolean;
	/** The marks the page holds; a preview shows them only on their own file. */
	marks?: PanelMarks | null;
	/** Marks drawn on the shown version. Absent where the host has no chat: no Edit this version. */
	onMarksChange?: ((marks: ImageMarksRequest | null) => void) | undefined;
	/** From History back to the composer, where the marks are sent. */
	onMarksContinue?: (() => void) | undefined;
	/** The version to show. */
	versionId: string;
	/** When that version was made (ms), handed on with an attached picture. */
	at?: number;
	/** What its changes are measured against, or `null` when there is nothing to compare (a first version). */
	baseVersionId: string | null;
	compare: HistoryCompare;
	/** Who made the change: the marks of Alfy's changes wear its colour, the reader's the neutral ink. */
	author: MomentAuthor;
	/** The newest version, and its hash: a body fetched for "compared with now" is fetched again when the hash moved (a typing burst saves into one version). */
	nowVersionId: string;
	nowHash: string;
	/** The preview region's accessible name: the version in words. */
	label: string;
	/** Step to a change: the stepper moves `index` through `0..changeCount-1`; `nonce` makes the same index scroll and flash again. */
	changeCursor: { index: number; nonce: number };
	onState: (state: HistoryPreviewState) => void;
}

export type HistoryPreviewLoader = () => Promise<{
	default: Component<HistoryPreviewProps>;
}>;

export const HISTORY_PREVIEWS: Partial<
	Record<ArtifactKind, HistoryPreviewLoader>
> = {
	document: () => import("./DocumentVersionPreview.svelte"),
	app: () => import("../app/AppVersionPreview.svelte"),
	// Through the editor module, which imports the preview (see `loadHistoryPreview`).
	canvas: () =>
		import("../canvas/CanvasEditor.svelte").then((editor) =>
			editor.loadHistoryPreview(),
		),
	video: () => import("../video/VideoVersionPreview.svelte"),
	image: () => import("../image/ImageVersionPreview.svelte"),
};

/**
 * Whether a kind's panel has a History mode. Reads the registry's own keys, so a
 * kind is added in one place: the panel shell asks this (it holds only this
 * module, whose loaders are dynamic imports) to decide whether its header button
 * opens History or the kind's own sheet, without loading any preview.
 */
export function kindHasHistory(kind: ArtifactKind | null | undefined): boolean {
	return kind != null && Object.hasOwn(HISTORY_PREVIEWS, kind);
}
