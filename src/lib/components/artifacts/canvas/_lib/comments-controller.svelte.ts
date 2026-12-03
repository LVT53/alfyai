import { get } from "svelte/store";
import {
	createArtifactComment,
	deleteNote,
	updateNote,
} from "$lib/client/api/artifacts";
import { runUndoable } from "$lib/client/undoable";
import { type I18nKey, t } from "$lib/i18n";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import type { Anchor } from "$lib/shared/artifacts/anchor";
import type { CanvasNode } from "$lib/shared/artifacts/canvas";
import { showToast } from "$lib/stores/toast";
import type { BoardLayerApi } from "./board-layers";

export type CommentsDeps = {
	artifactId: string;
	conversationId: string | null;
	/** The threads as the editor loaded them. */
	threads: ArtifactComment[];
	beforePost: () => Promise<void>;
};

/** A one-shot request to a view: the same thread asked for twice is two requests. */
type Request = { commentId: string; token: number };

export class CanvasCommentsController {
	threads = $state.raw<ArtifactComment[]>([]);
	pendingDeletes = $state.raw(new Set<string>());
	visibleNotes = $derived(
		this.threads.filter((note) => !this.pendingDeletes.has(note.id)),
	);
	/** The blocks as last saved: what the list resolves a thread's block against. */
	nodes = $state.raw<CanvasNode[]>([]);
	/** The list is showing: the column beside the board, the drawer, or the phone sheet. */
	open = $state(false);
	/** A comment that has been placed on the board and not written yet. */
	draft = $state.raw<Anchor | null>(null);
	/** A newly placed note gets its own fresh composer. */
	draftToken = $state(0);
	selectedId = $state<string | null>(null);
	hoverId = $state<string | null>(null);
	/** The list scrolls to this thread's card and focuses it. */
	focus = $state.raw<Request | null>(null);
	/** The board centres on this thread's pin and rings it. */
	goto = $state.raw<Request | null>(null);
	/** What a screen reader is told happened. */
	orphanedOpen = $state(false);
	status = $state("");

	#deps: CommentsDeps;
	#token = 0;

	constructor(deps: CommentsDeps) {
		this.#deps = deps;
		this.threads = deps.threads;
	}

	get openCount(): number {
		return this.visibleNotes.length;
	}

	/** What the pins draw as on: the thread under the pointer, else the one that was picked. */
	get activeId(): string | null {
		return this.hoverId ?? this.selectedId;
	}

	#say(key: I18nKey): void {
		this.status = get(t)(key);
	}

	#next(commentId: string): Request {
		this.#token += 1;
		return { commentId, token: this.#token };
	}

	show(): void {
		this.open = true;
	}

	hide(): void {
		this.open = false;
		this.draft = null;
		this.selectedId = null;
	}

	setNodes(nodes: CanvasNode[]): void {
		this.nodes = nodes;
	}

	hover(commentId: string | null): void {
		this.hoverId = commentId;
	}

	/** A pin, or a card, was picked: the list opens on it. */
	select(commentId: string): void {
		this.selectedId = commentId;
		this.open = true;
		this.focus = this.#next(commentId);
	}

	goToThread(commentId: string): void {
		this.goto = this.#next(commentId);
	}

	place(anchor: Anchor): void {
		this.draft = anchor;
		this.draftToken += 1;
		this.selectedId = null;
		this.open = true;
	}

	/** A note on a selection is anchored to its first remaining block. */
	placeOnBlocks(ids: readonly string[]): void {
		const first = ids.find((id) => this.nodes.some((node) => node.id === id));
		if (first) this.place({ kind: "node", nodeId: first });
	}

	cancelDraft(): void {
		this.draft = null;
	}

	/** Posts a new thread on `anchor`. A failure throws and leaves the comment placed, so what was typed is not lost. */
	async post(anchor: Anchor, body: string): Promise<void> {
		const draftToken = this.draftToken;
		await this.#deps.beforePost();
		const created = await createArtifactComment(
			this.#deps.artifactId,
			anchor,
			body,
			this.#deps.conversationId,
		);
		this.threads = [...this.threads, created];
		this.#say("artifacts.note.added");
		if (this.open && draftToken === this.draftToken) {
			this.draft = null;
			this.select(created.id);
		}
	}

	async edit(commentId: string, body: string): Promise<void> {
		await updateNote(
			this.#deps.artifactId,
			commentId,
			body,
			this.#deps.conversationId,
		);
		this.threads = this.threads.map((note) =>
			note.id === commentId ? { ...note, body } : note,
		);
	}

	remove(commentId: string): void {
		if (this.pendingDeletes.has(commentId)) return;
		this.pendingDeletes = new Set(this.pendingDeletes).add(commentId);
		const restoreVisibility = () => {
			const pending = new Set(this.pendingDeletes);
			pending.delete(commentId);
			this.pendingDeletes = pending;
		};
		runUndoable({
			message: get(t)("artifacts.note.deleted"),
			commit: async ({ keepalive }) => {
				await deleteNote(
					this.#deps.artifactId,
					commentId,
					this.#deps.conversationId,
					keepalive,
				);
				this.threads = this.threads.filter((note) => note.id !== commentId);
				restoreVisibility();
			},
			onUndo: restoreVisibility,
			onError: () => {
				restoreVisibility();
				showToast({
					type: "error",
					message: get(t)("artifacts.note.deleteFailed"),
				});
			},
		});
	}
}

/** The header's Comments button. Closing throws away a comment that was started: no pin may outlive its composer. */
export function toggleComments(controller: CanvasCommentsController): void {
	if (controller.open) controller.hide();
	else controller.show();
}

/** What `CommentPins` draws and reports, from the controller's state and the board's own (`BoardLayerApi`). */
export function pinsProps(
	controller: CanvasCommentsController,
	api: BoardLayerApi,
) {
	return {
		threads: controller.visibleNotes,
		nodes: api.nodes,
		viewport: api.viewport,
		activeId: controller.activeId,
		draft: controller.draft,
		goto: controller.goto,
		oncenter: api.centerOn,
		onselect: (commentId: string) => controller.select(commentId),
		// The column takes room from the pane when it opens.
		open: controller.open,
		size: api.size,
	};
}

/** What `CanvasSelectionPill` draws and reports: it raises a request or a comment on the selected blocks, and waits its turn while Alfy arranges. */
export function selectionPillProps(
	controller: CanvasCommentsController,
	api: BoardLayerApi,
	askBusy: boolean,
	onask?: (ids: string[]) => void,
) {
	return {
		nodes: api.nodes,
		viewport: api.viewport,
		size: api.size,
		// Where the picked block's own toolbar is: below the block, this one hangs under it (CV-B2).
		toolbar: api.toolbarBox,
		tool: api.tool,
		readonly: api.readonly,
		// The composer the pill opened is open: the pill has done its part.
		hidden: controller.draft !== null,
		askBusy,
		onask,
		oncomment: (ids: string[]) => controller.placeOnBlocks(ids),
	};
}

/** What `CommentCatcher` needs to place a comment where the reader clicks. */
export function catcherProps(
	controller: CanvasCommentsController,
	api: BoardLayerApi,
) {
	return {
		nodes: api.nodes,
		tool: api.tool,
		toBoard: api.toBoard,
		ondraft: (anchor: Anchor) => controller.place(anchor),
		ontoolchange: api.setTool,
		onannounce: api.announce,
	};
}
