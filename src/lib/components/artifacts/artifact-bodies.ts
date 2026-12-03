/**
 * The type→body registry the panel's content area dispatches on (Slice 0
 * Task S5). A missing entry IS the File body: the panel already renders
 * produced files through its existing lazy preview stack, so "no loader"
 * means "keep doing that" — this is why the registry ships empty here and
 * every later slice adds exactly one line.
 *
 * Loader functions, never eager imports: a static import of a heavy editor
 * (Tiptap, Svelte Flow, …) would put it in every chat page's chunk, whether
 * or not that chat ever opens the type. `DocumentWorkspace.svelte` caches
 * each loader's promise the same way it already caches
 * `DocumentPreviewRenderer.svelte`'s, so a kind is imported at most once no
 * matter how many times its body is shown.
 */
import type { Component } from "svelte";
import type { DocumentReadingSource } from "$lib/client/read-aloud/controller";
import type { DocumentAlfyActivity } from "$lib/components/artifacts/document/alfy-activity";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type { ImageMarksRequest } from "$lib/shared/artifacts/image-body";
import type { ArtifactKind } from "$lib/shared/artifacts/kinds";
import type { LocalizedText } from "$lib/shared/artifacts/tours";

/**
 * The held marks as the panel gets them. `keepOnOtherFile`: they were put on an
 * older version on purpose (History's Edit this version), so a body showing a
 * newer picture leaves them alone instead of letting them go.
 */
export type PanelMarks = ImageMarksRequest & { keepOnOtherFile?: boolean };

export interface ArtifactBodyProps {
	artifactId: string;
	kind: ArtifactKind;
	title: string;
	body: string | null;
	/** The conversation the panel is showing; bodies pass it to `fetchArtifact` and any other artifact route so an incognito conversation's artifacts resolve, and it is null outside a conversation. */
	conversationId?: string | null;
	/**
	 * The open item's newest version as the page knows it (`artifact-versions.ts`:
	 * every version any response reported, the conversation poll's rows included).
	 * A body that shows what is stored and has no live call of its own to follow
	 * loads the item again when this rises (the Image: a late take, Use this or a
	 * restore lands outside the stream, F23). `null`/absent when unknown.
	 */
	versionNumber?: number | null;
	/** The Document belongs to the mounted chat composer. */
	canQuoteToComposer?: boolean;
	/**
	 * The latest Alfy tool-call activity (`create_artifact`/`edit_artifact`)
	 * the chat page knows about, derived from the stream's own tool-call
	 * parts — regardless of which artifact it targets. The Document body
	 * interprets it (T8 live: the "Alfy is writing" shimmer, change marks and
	 * refusal notice) and so does the Canvas body (Slice 3 T6: the arranging
	 * frame, the landing, the refusal notice; a board's edit carries its `ops`);
	 * every other kind ignores it. `null`/absent when nothing is happening.
	 */
	alfyActivity?: DocumentAlfyActivity | null;
	/**
	 * Opens an item in the panel's own viewer — the file a Canvas's File block
	 * names, opened the way the chat's own file cards open theirs. Absent when the
	 * host cannot open one (the Knowledge page, the project Files dialog); a body
	 * that offers such a link then shows it as plain text. Only the Canvas body
	 * reads it today.
	 */
	onOpenItem?: (item: DocumentWorkspaceItem) => void;
	/** Fires when the body's own dirty state changes, so the panel can guard closing. */
	onDirtyChange?: (dirty: boolean) => void;
	/** The body hands its serialised form back for versions/refusal. Slice 1 first. */
	onBodyChange?: (body: string) => void;
	/**
	 * Wave 2.5 Step 3: `ArtifactPanelHeader.svelte`'s Download and Comments
	 * actions open surfaces that live INSIDE the body (the Document's own
	 * `DownloadSheet`, the Canvas's picture, the comments column), and History
	 * (ruling 76) needs two things of a body: to save what it holds first and to
	 * load what is stored after a restore. A body that owns any of these calls
	 * this once its trigger functions are ready, when it mounts. The panel mounts ONE body per open item (it keys
	 * the mount on the item, so a version change never rebuilds it, and a swap
	 * to another item always builds a body of its own) and files what a body
	 * reports under that item: a registration counts only while its item is the
	 * one open, so the header can never call a closure over a body that is gone
	 * and every item's body gets its own controls; a kind with no such sheet
	 * (App has only Download, File no body at all) registers only what it has,
	 * and the header falls back to its plain-text version / the panel's own
	 * generic download link.
	 */
	registerPanelActions?: (actions: ArtifactPanelBodyActions) => void;
	/**
	 * Wave 2.5 Step 8: the live count behind the header's Comments button
	 * badge (Document only, today) — a plain reactive report, not a
	 * `registerPanelActions` field, because it changes continuously as
	 * comments load/resolve rather than being a one-time trigger a body hands
	 * up once. Fires from an `$effect` whenever the count changes; a kind
	 * with no comments (App, File) simply never calls it, and the header
	 * never shows the button at all.
	 */
	onCommentCountChange?: (openCount: number) => void;
	/**
	 * Whether the body's comments are showing right now — the inline column
	 * beside the text, or the drawer/sheet on a narrow panel or a phone —
	 * so the header's Comments button can be a pressed toggle rather than a
	 * second way in. Same reactive-report shape as `onCommentCountChange`.
	 */
	onCommentsShownChange?: (shown: boolean) => void;
	/**
	 * Wave 2.5 review (F1): the live count behind the persisted
	 * `pendingReviewCount` — same shape/trigger contract as
	 * `onCommentCountChange` above (a plain reactive report from an
	 * `$effect`, not a one-time `registerPanelActions` trigger), so the
	 * chat card, the list row and the count-button dot all update the
	 * instant Keep/Undo/Keep-all changes the count, without waiting for a
	 * full conversation-detail reload. Document only, today; a kind with no
	 * review workflow (App, File) simply never calls it.
	 */
	onPendingReviewCountChange?: (count: number) => void;
	/**
	 * What read aloud's speaker in the panel header asks its readability again on
	 * (Document only): a key that changes when the page is drawn, its tab changes,
	 * it turns empty or not, or another version is shown. Same reactive-report shape
	 * as `onCommentCountChange`; the reading itself goes through
	 * `ArtifactPanelBodyActions.readAloud`.
	 */
	onReadAloudChange?: (contentKey: string) => void;
	/**
	 * Opens History on this item (ruling 76): where a body that tells the reader to
	 * go back to an earlier version points ("Alfy's change can't be undone here
	 * because the board has changed since. Open History."). The panel supplies it;
	 * absent where there is no panel History to open. A body may name the version
	 * History opens on (the Image's strip of versions, plan 2b T3); without one it
	 * opens on the newest.
	 */
	onOpenHistory?: (versionId?: string) => void;
	/**
	 * Puts a picture of this item in the chat's composer (plan 2b T5, F12): the
	 * Image's strip of versions offers it on every frame. The panel supplies it
	 * where there is a composer to put it in; absent otherwise (the Knowledge
	 * page), and the strip then draws no Attach.
	 */
	onAttachPicture?: (picture: {
		imageFileId: string;
		name: string;
		at?: number;
	}) => void;
	/**
	 * The marks the person drew on this item's picture (plan 2b T6), with the
	 * file they were drawn on, held by the chat page (they ride the next message
	 * as one composer chip). A body shows them only on that file. Absent or
	 * null: none.
	 */
	marks?: PanelMarks | null;
	/**
	 * The Image body hands the page the marks on its picture's file, or `null`
	 * when the last one goes (or the picture under them changed). The panel
	 * supplies it where there is a composer to take them; absent otherwise (the
	 * Knowledge page), and the body then offers no Mark.
	 */
	onMarksChange?: (
		marks: ImageMarksRequest | null,
		/** Drawn in History, on a version the reader chose: the page holds them with no version, so a newer one never drops them. */
		origin?: { history: true },
	) => void;
	/** The way from the panel back to the composer, where the marks are sent. */
	onMarksContinue?: () => void;
	/**
	 * Shows this kind's first-open tour again (ruling 32: the replay lives in
	 * the panel, so a body offers it as a quiet link in its empty state and
	 * nowhere else). The panel supplies it only where a tour can show: absent
	 * for a kind that has none, and in an incognito chat, which asks for none, so
	 * a body renders the link exactly when it is given. Replaying records nothing.
	 */
	onReplayTour?: () => void;
	/**
	 * The kind's tour summary, for a body's empty-state line (`empty-state.ts`
	 * turns it into the line in the reader's language). The panel keeps what its
	 * one tour request per open answered, seen or not; `null`/absent when none
	 * was asked (an incognito chat) or none came back, and the body then says
	 * the dictionary's line, which is the same sentence.
	 */
	tourSummary?: LocalizedText | null;
	/**
	 * rd/review-2-5.md:272-275: the signed-in user's own id/name/profile
	 * picture, for a "you" row (a comment, a version) to show the real avatar
	 * instead of a placeholder "U" — the layout already resolves this
	 * (`(app)/+layout.server.ts`'s `SessionUser`); bodies with such a row
	 * (Document, today) thread it down to the leaf that renders `AvatarCircle`.
	 * `null`/absent falls back to the old placeholder.
	 */
	currentUser?: {
		id: string;
		displayName: string;
		profilePicture: string | null;
	} | null;
}

/** See `ArtifactBodyProps.registerPanelActions`. Every field is optional: a body opts in to only the actions it actually owns a sheet for. */
export interface ArtifactPanelBodyActions {
	finishLanding?: () => Promise<void>;
	openDownload?: () => void;
	/**
	 * Loads the stored item again, so the body and its version number are the
	 * server's: after a restore changed what is stored out from under it. History
	 * (ruling 76) is the panel's own mode (`history/`), which opens itself and
	 * calls this when it is left after a restore.
	 */
	reload?: () => void;
	/** Steps the body's review to the first change still waiting (History's "Review" link). */
	reviewPending?: () => void;
	/**
	 * Shows or hides the body's comments — whichever surface applies at the
	 * moment (the inline column, the narrow-panel drawer, the phone sheet).
	 * One toggle, never a second way in; `onCommentsShownChange` above reports
	 * the resulting state.
	 */
	toggleComments?: () => void;
	/**
	 * Saves what the body has not saved yet, and answers once the save has been
	 * answered (it never rejects, and it does not wait for a connection to come
	 * back). The chat page awaits it before a turn starts: a turn can make Alfy
	 * change what is open, and a step of the reader's that is still inside the
	 * body's own save delay would then be written over, or refused as stale (RV-3
	 * I2). A body with nothing of the reader's to hold back registers none; the
	 * Canvas is the one that does today.
	 */
	flush?: () => Promise<void>;
	/**
	 * Read aloud's way into the page (Document only): where its text is drawn, the
	 * version shown, the revision a reading stops on, the save before a session and
	 * the scroll that brings a sentence into view. The header's speaker and the
	 * page's Read from here hand it to the read-aloud controller.
	 */
	readAloud?: DocumentReadingSource;
}

export type ArtifactBodyLoader = () => Promise<{
	default: Component<ArtifactBodyProps>;
}>;

export const ARTIFACT_BODIES: Partial<
	Record<ArtifactKind, ArtifactBodyLoader>
> = {
	document: () => import("./document/DocumentBody.svelte"),
	app: () => import("./app/AppBody.svelte"),
	canvas: () => import("./canvas/CanvasEditor.svelte"),
	image: () => import("./image/ImageBody.svelte"),
	video: () => import("./video/VideoBody.svelte"),
};
