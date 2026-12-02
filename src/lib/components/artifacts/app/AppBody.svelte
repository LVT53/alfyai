<script lang="ts">
// The App's panel body (Feature 2 · Artifacts, Slice 2; redesigned Wave 2.5
// Step 13): a status row (fact-check line, Alfy's note, glitches), a
// segmented Preview/Code control beside "Change this app…", the running
// frame or the read-only code view, and the regenerate popover. This is the
// whole App surface (Owner decision 8) —
// no debug gallery, no attempt history, no "show the prompt". Download lives
// in the shared panel header now (`registerPanelActions`), never here.
//
// `ArtifactBodyProps.body` is always null at this call site
// (`DocumentWorkspace.svelte` never passes a body today), so this component
// fetches its own detail — the same pattern any other kind's body will need
// once it, too, wants more than the id/kind/title the registry hands it.
import {
	Check,
	ChevronDown,
	CodeXml,
	Copy,
	Eye,
	Info,
	Shield,
	ShieldAlert,
	ShieldCheck,
	Sparkles,
	TriangleAlert,
	X,
} from "@lucide/svelte";
import { untrack } from "svelte";
import { cubicIn, cubicOut } from "svelte/easing";
import { scale } from "svelte/transition";
import DialogShell, {
	deregisterDialog,
	isTopmostDialog,
	registerDialog,
} from "$lib/components/ui/DialogShell.svelte";
import type { ArtifactPanelBodyActions } from "$lib/components/artifacts/artifact-bodies";
import type { DocumentAlfyActivity } from "$lib/components/artifacts/document/alfy-activity";
import { emptyStateLine } from "$lib/components/artifacts/empty-state";
import DownloadSheet from "$lib/components/artifacts/document/DownloadSheet.svelte";
import EmptyState from "$lib/components/artifacts/EmptyState.svelte";
import { t, type I18nKey } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { isDark } from "$lib/stores/theme";
import { showToast } from "$lib/stores/toast";
import { focusTrap } from "$lib/utils/focus-trap";
import { MOTION_DURATION, reducedMotionAware } from "$lib/utils/motion";
import { portalToBody } from "$lib/utils/portal";
import {
	isPhoneViewport,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import {
	fetchArtifact,
	regenerateApp,
	restoreArtifactVersion,
	type ArtifactDetailResponse,
} from "$lib/client/api/artifacts";
import type { AppContractRuleId } from "$lib/server/services/artifacts/app/contract";
import type { AppVerificationVerdict } from "$lib/server/services/artifacts/app/verify";
import { APP_VERIFY_LINE_KEYS } from "$lib/shared/artifacts/app-verify-labels";
import type { LocalizedText } from "$lib/shared/artifacts/tours";
import { renderHighlightedText } from "$lib/services/markdown";
import AppFrame from "./AppFrame.svelte";

interface Props {
	artifactId: string;
	kind: string;
	title: string;
	body: string | null;
	/** The conversation the PANEL is showing (ruling 51) — passed to fetchArtifact and every artifact route this body calls, so an incognito conversation's own App resolves. Distinct from the artifact's OWN conversationId (below), which is a fact about the artifact, not about where it is being viewed from. */
	conversationId?: string | null;
	/** Wave 2.5 Step 13: hands the panel header a direct download trigger, and History (ruling 76) what it needs of a body: `reload`, to load the stored App after a restore. See `ArtifactBodyProps`'s own doc comment. */
	registerPanelActions?: (actions: ArtifactPanelBodyActions) => void;
	/** What a chat turn is doing to an item (`ArtifactBodyProps.alfyActivity`): here, a rebuild of THIS App (F2, ruling 77), which veils the frame while it runs and loads the new version when it lands. */
	alfyActivity?: DocumentAlfyActivity | null;
	/** The App tour's summary (`ArtifactBodyProps.tourSummary`): what an App with nothing in it says. */
	tourSummary?: LocalizedText | null;
	/** Shows the App tour again (`ArtifactBodyProps.onReplayTour`): the empty state's link, only when the panel supplies it. */
	onReplayTour?: () => void;
}

let {
	artifactId,
	title,
	conversationId = null,
	registerPanelActions,
	alfyActivity = null,
	tourSummary = null,
	onReplayTour,
}: Props = $props();

let detail = $state<ArtifactDetailResponse | null>(null);
let loadFailed = $state(false);
let activeTab = $state<"preview" | "code">("preview");
let highlightedCode = $state<string | null>(null);
let copyLabel = $state<"copy" | "copied">("copy");
let noteOpen = $state(false);

/** The header's Download: the same popover the Document's offers (`DownloadSheet`), with the App's one file. */
let downloadSheetOpen = $state(false);

let regeneratePopoverOpen = $state(false);
let regeneratePromptText = $state("");
let regenerateBusy = $state(false);
// A chat turn rebuilding THIS App (F2, ruling 77): `edit_artifact` with an
// `instruction`. The frame is veiled the way the panel's own rebuild veils it, and
// the stored App is loaded when the rebuild lands (the frame reloads on its new
// version), so the reader sees the change in the panel they already have open.
let chatRebuildRunning = $derived(
	alfyActivity !== null &&
		alfyActivity.artifactId === artifactId &&
		alfyActivity.toolName === "edit_artifact" &&
		alfyActivity.status === "running",
);
/** Either rebuild is running: the veil, the inert frame and the disabled trigger follow it. */
let rebuilding = $derived(regenerateBusy || chatRebuildRunning);
let regenerateError = $state<string | null>(null);
let regenerateTriggerEl = $state<HTMLButtonElement | null>(null);
let regenerateTextareaEl = $state<HTMLTextAreaElement | null>(null);
let regeneratePopoverStyle = $state<string | undefined>(undefined);
let isPhone = $state(isPhoneViewport());

// The panel reuses this body when its rail switches from one App to another,
// so `artifactId` can change under a live component. Another App's detail is
// dropped at once (the card shows the loading state, never the last App's
// verification line or code under the next App's frame), and an answer that
// arrives for an App the card has already left is discarded. A reload of the
// SAME App (after a regenerate) keeps the old detail until the new one lands.
// The read of `detail` is untracked: `load` runs inside the effect below, and
// a tracked read would re-run that effect on every detail it writes.
async function load(id: string): Promise<void> {
	loadFailed = false;
	const shown = untrack(() => detail);
	if (shown && shown.artifact.id !== id) {
		detail = null;
		// Wave 2.5 Step 13: transient UI state belongs to whichever App is on
		// screen, not to this component instance across a switch — a note left
		// open, or a regenerate error/veil for the app just left, must not
		// bleed onto the next one.
		noteOpen = false;
		activeTab = "preview";
		downloadSheetOpen = false;
		regeneratePopoverOpen = false;
		regenerateError = null;
		regenerateBusy = false;
	}
	try {
		const next = await fetchArtifact(id, conversationId);
		if (id !== artifactId) return;
		detail = next;
	} catch {
		if (id !== artifactId) return;
		loadFailed = true;
	}
}

$effect(() => {
	void load(artifactId);
});

// The settled call is loaded once, however often the page hands it down again.
let loadedForCallKey: string | null = null;
$effect(() => {
	const activity = alfyActivity;
	if (
		!activity ||
		activity.artifactId !== artifactId ||
		activity.toolName !== "edit_artifact" ||
		activity.status !== "applied" ||
		loadedForCallKey === activity.key
	) {
		return;
	}
	loadedForCallKey = activity.key;
	untrack(() => void load(artifactId));
});

let htmlBody = $derived(detail?.artifact.body ?? "");
/** An App with no source has nothing to run: the Preview says so (and what the tour says) where a blank frame would be. */
let appEmpty = $derived(detail !== null && htmlBody.trim() === "");
let emptyLine = $derived(emptyStateLine(tourSummary, $uiLanguage, $t, "app"));
let versionNumber = $derived(detail?.artifact.versionNumber ?? 0);
/** Whether the App is linked to ANY conversation at all (spec §4: a project-linked App has none) — the domain fact that gates download, independent of which conversation the panel happens to be showing it from. */
let artifactConversationId = $derived(detail?.artifact.conversationId ?? null);
let metadata = $derived(
	(detail?.artifact.metadata ?? {}) as Record<string, unknown>,
);
let glitchRuleIds = $derived(
	Array.isArray(metadata.glitchRuleIds)
		? (metadata.glitchRuleIds as AppContractRuleId[])
		: [],
);
let verification = $derived(
	metadata.verification as
		| {
				checked: boolean;
				verdict: AppVerificationVerdict;
				reason: string | null;
		  }
		| undefined,
);
let verificationNote = $derived(
	detail?.comments.find(
		(comment) => comment.author === "alfy" && comment.parentId === null,
	) ?? null,
);

const GLITCH_MESSAGE_KEYS: Partial<Record<AppContractRuleId, I18nKey>> = {
	"no-network-api": "artifacts.app.glitch.network",
	"no-web-storage": "artifacts.app.glitch.storage",
	"no-script-src": "artifacts.app.glitch.external",
	"no-link-href": "artifacts.app.glitch.external",
	"no-remote-img": "artifacts.app.glitch.external",
};
let glitchMessageKeys = $derived(
	// The five glitch rules collapse into three user-visible sentences
	// (Contracts) — de-duplicated, in a stable order.
	[...new Set(glitchRuleIds.map((rule) => GLITCH_MESSAGE_KEYS[rule]))].filter(
		(key): key is I18nKey => Boolean(key),
	),
);

/** Redesign §6.2: ShieldCheck for clean/repaired, ShieldAlert for uncertain, a muted Shield for unavailable. */
const VERIFY_ICONS: Record<AppVerificationVerdict, typeof ShieldCheck> = {
	clean: ShieldCheck,
	repaired: ShieldCheck,
	uncertain: ShieldAlert,
	unavailable: Shield,
};
let VerifyIcon = $derived(
	verification ? VERIFY_ICONS[verification.verdict] : ShieldCheck,
);

/**
 * Ruling 58 (RV-2A open question 10): loads the highlighter — and the "html"
 * grammar — ON DEMAND when the Code tab opens, through the existing async
 * Shiki path, rather than relying on the chat surface having already called
 * `initHighlighter()` for its own markdown rendering. Without this,
 * `renderCodeBlock`'s own synchronous fallback (safe, but unhighlighted
 * escaped plain text) is what a card shows whenever nothing else in the app
 * happened to initialise Shiki first.
 */
async function ensureCodeHighlighted(): Promise<void> {
	if (!htmlBody) return;
	highlightedCode = await renderHighlightedText(htmlBody, "html", $isDark);
}

$effect(() => {
	if (activeTab === "code") void ensureCodeHighlighted();
});

async function copyCode(): Promise<void> {
	try {
		await navigator.clipboard.writeText(htmlBody);
		copyLabel = "copied";
		setTimeout(() => {
			copyLabel = "copy";
		}, 1500);
	} catch {
		// Clipboard access can be refused by the browser; there is nothing
		// actionable beyond leaving the button in its normal state.
	}
}

/**
 * Wave 2.5 Step 13: hands the panel header a download trigger whenever the
 * App actually has one to save (registered `undefined` otherwise, so the
 * header shows no button at all rather than one that would silently no-op —
 * `DocumentWorkspace.svelte`'s own header only renders the action when
 * `bodyPanelActions?.openDownload` is truthy). Re-registers whenever this
 * changes, an `$effect` rather than a one-time call for the same reason
 * `DocumentBody.svelte`'s own version does (see `registerPanelActions`'s doc
 * comment in artifact-bodies.ts).
 */
$effect(() => {
	registerPanelActions?.({
		openDownload: artifactConversationId
			? () => (downloadSheetOpen = true)
			: undefined,
		// After a restore in History the stored App is another one: load it, so the
		// frame runs it and the next rebuild is checked against its version.
		reload: () => void load(artifactId),
	});
});

const REGENERATE_FAILURE_KEYS: Record<string, I18nKey> = {
	empty_content: "artifacts.app.failed.emptyContent",
	no_fence: "artifacts.app.failed.noFence",
	tool_call: "artifacts.app.failed.toolCall",
	too_long: "artifacts.app.failed.tooLong",
};

/** The main "Change this app…" button — starts clean (empty prompt, no stale error from a previous attempt). */
function openRegeneratePopoverFresh(): void {
	regenerateError = null;
	regeneratePromptText = "";
	regeneratePopoverOpen = true;
}

/** The failed status row's "Try again" — reopens WITHOUT discarding the prompt the user already wrote (redesign §6.3's own "failed" state, same spirit as the old dialog's 409 handling). */
function retryRegenerate(): void {
	regeneratePopoverOpen = true;
}

function closeRegeneratePopover(): void {
	regeneratePopoverOpen = false;
}

async function submitRegenerate(): Promise<void> {
	if (!regeneratePromptText.trim() || rebuilding) return;
	// Snapshotted so a switch to a DIFFERENT App while this call is still in
	// flight can never write this call's result onto the wrong App's UI —
	// `load()`'s own id check already guards its half; every write below is
	// guarded the same way.
	const id = artifactId;
	const promptText = regeneratePromptText.trim();
	const expectVersion = versionNumber;
	const scopedConversationId = conversationId;
	// Wave 2.5 Step 13: the CURRENT version's own id, captured before the
	// call below writes a new one — this is what the rebuilt toast's Undo restores
	// through `restoreArtifactVersion` (a real, already-existing mechanism:
	// versions.ts's `restoreVersion`, the same one History's Restore uses), never
	// a fabricated affordance with nothing behind it.
	const restoreVersionId = untrack(() => detail)?.versions[0]?.id ?? null;
	regeneratePopoverOpen = false;
	regenerateError = null;
	regenerateBusy = true;
	try {
		const result = await regenerateApp(
			id,
			promptText,
			expectVersion,
			scopedConversationId,
		);
		if (id !== artifactId) return;
		if (result.ok) {
			await load(id);
			showToast({
				type: "success",
				message: $t("artifacts.app.toast.rebuilt"),
				duration: 5200,
				...(restoreVersionId
					? {
							actionLabel: $t("artifacts.app.toast.undo"),
							onAction: () =>
								handleUndoRegenerate(id, restoreVersionId, result.version),
						}
					: {}),
			});
			return;
		}
		regenerateError =
			result.reason === "version_conflict" ? "version_conflict" : result.reason;
	} catch {
		if (id !== artifactId) return;
		regenerateError = "provider_error";
	} finally {
		if (id === artifactId) regenerateBusy = false;
	}
}

/**
 * The rebuilt toast's Undo — a real restore, not a fabricated one (see
 * `submitRegenerate`'s own note). It names the rebuild it takes back (`undoOf`, and
 * `expectVersion`: nothing may have been written since), so History shows the two
 * as one quiet moment instead of an App rebuilt and then a restore of what it was.
 */
async function handleUndoRegenerate(
	id: string,
	versionId: string,
	rebuiltVersion: number,
): Promise<void> {
	try {
		await restoreArtifactVersion(id, versionId, conversationId, undefined, {
			expectVersion: rebuiltVersion,
			undoOf: rebuiltVersion,
		});
		if (id !== artifactId) return;
		await load(id);
	} catch {
		if (id !== artifactId) return;
		showToast({ type: "error", message: $t("artifacts.app.toast.undoFailed") });
	}
}

// ---- Wave 2.5 Step 13: the regenerate popover — anchored to its button on
// desktop, a DialogShell sheet on phones. Joins DialogShell's own topmost
// stack (registerDialog/isTopmostDialog/deregisterDialog, exported from its
// module context for exactly this — see that file's own comment) so Escape
// here does not also reach some OTHER dialog open at the same time, and vice
// versa.
const regeneratePopoverId = Symbol("app-regenerate-popover");
const popoverScale = reducedMotionAware(scale);

function measureRegeneratePopover(): void {
	if (typeof window === "undefined" || !regenerateTriggerEl) return;
	const rect = regenerateTriggerEl.getBoundingClientRect();
	const right = Math.max(12, window.innerWidth - rect.right);
	// W7: the family shell caps the menu's height, so keep the whole shell in
	// the window: prefer the space below the trigger, flip above it when that
	// space is too small, and let the body scroll inside what is left.
	const menu = document.querySelector<HTMLElement>(
		'[data-testid="app-regenerate-popover"]',
	);
	const gap = 8;
	const margin = 12;
	const wanted = Math.min(menu?.scrollHeight ?? 480, 480);
	const below = window.innerHeight - margin - (rect.bottom + gap);
	const above = rect.top - gap - margin;
	const opensBelow = below >= Math.min(wanted, 160) || below >= above;
	const maxHeight = Math.max(60, Math.min(480, opensBelow ? below : above));
	const top = opensBelow
		? rect.bottom + gap
		: Math.max(margin, rect.top - gap - maxHeight);
	regeneratePopoverStyle = `top: ${top}px; right: ${right}px; max-height: ${maxHeight}px;`;
}

$effect(() => {
	const stopWatchingViewport = watchPhoneViewport((phone) => {
		isPhone = phone;
	});
	return stopWatchingViewport;
});

$effect(() => {
	if (!regeneratePopoverOpen || isPhone) return;
	registerDialog(regeneratePopoverId);
	measureRegeneratePopover();
	const handleReflow = () => measureRegeneratePopover();
	const handlePointerDown = (event: MouseEvent | TouchEvent) => {
		const target = event.target as Node;
		if (regenerateTriggerEl?.contains(target)) return;
		const popover = document.querySelector(
			'[data-testid="app-regenerate-popover"]',
		);
		if (popover && !popover.contains(target)) closeRegeneratePopover();
	};
	window.addEventListener("resize", handleReflow);
	window.addEventListener("scroll", handleReflow, true);
	document.addEventListener("mousedown", handlePointerDown);
	document.addEventListener("touchstart", handlePointerDown, { passive: true });
	return () => {
		deregisterDialog(regeneratePopoverId);
		window.removeEventListener("resize", handleReflow);
		window.removeEventListener("scroll", handleReflow, true);
		document.removeEventListener("mousedown", handlePointerDown);
		document.removeEventListener("touchstart", handlePointerDown);
	};
});

const regeneratePopoverFocusTrap = focusTrap({
	isTopmost: () => isTopmostDialog(regeneratePopoverId),
	onEscape: (event) => {
		event.preventDefault();
		event.stopImmediatePropagation();
		closeRegeneratePopover();
	},
	focus: { target: () => regenerateTextareaEl, defer: true },
	restoreFocusOnCleanup: true,
});
</script>

{#snippet regenerateFormContent()}
	<label class="app-regen-label" for="app-regen-input-{artifactId}">
		{$t('artifacts.app.regenerate.prompt')}
	</label>
	<textarea
		id="app-regen-input-{artifactId}"
		bind:this={regenerateTextareaEl}
		class="app-regen-textarea"
		bind:value={regeneratePromptText}
		disabled={regenerateBusy}
	></textarea>
	{#if regenerateError}
		<p class="app-regen-error">
			{regenerateError === 'version_conflict'
				? $t('artifacts.error.load')
				: $t(REGENERATE_FAILURE_KEYS[regenerateError] ?? 'artifacts.app.serve.failed')}
		</p>
	{/if}
	<div class="app-regen-footer">
		<span class="app-regen-grow"></span>
		<button type="button" class="btn-ghost btn-sm" onclick={closeRegeneratePopover}>
			{$t('artifacts.app.regenerate.cancel')}
		</button>
		<button
			type="button"
			class="btn-primary btn-sm"
			disabled={!regeneratePromptText.trim() || regenerateBusy}
			onclick={submitRegenerate}
		>
			<Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
			{$t('artifacts.app.regenerate.rebuild')}
		</button>
	</div>
	<div class="app-regen-effect">
		<Info size={13} strokeWidth={1.75} aria-hidden="true" />
		<span>{$t('artifacts.app.regenerate.effect')}</span>
	</div>
{/snippet}

<div class="app-body">
	{#if loadFailed}
		<div class="app-body-state app-body-error" role="alert">
			<p>{$t('artifacts.app.serve.failed')}</p>
			<button type="button" class="app-body-retry" onclick={() => load(artifactId)}>
				{$t('artifacts.action.retry')}
			</button>
		</div>
	{:else if !detail}
		<div class="app-body-state app-body-loading" aria-busy="true">
			<p>{$t('artifacts.app.generating')}</p>
			<p class="app-body-hint">{$t('artifacts.app.generating.hint')}</p>
		</div>
	{:else}
		<!-- Redesign §6.2: the status row sits directly under the shared header,
		     above Preview/Code — never inside the preview tab panel, so it stays
		     visible (and meaningful) on the Code tab too. -->
		<div class="app-status" data-testid="app-status-row">
			{#if rebuilding}
				<div class="app-status-row" role="status" aria-live="polite">
					<span class="app-status-spinner" aria-hidden="true"></span>
					<span>{$t('artifacts.app.verify.checking')}</span>
				</div>
			{:else if regenerateError && !regeneratePopoverOpen}
				<div class="app-status-row app-status-warning" role="alert">
					<TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
					<span>{$t('artifacts.app.regenerate.failed')}</span>
					<span class="app-status-grow"></span>
					<button type="button" class="btn-ghost btn-sm" onclick={retryRegenerate}>
						{$t('artifacts.action.retry')}
					</button>
				</div>
			{:else if verification?.checked}
				<div
					class="app-status-row"
					class:app-status-warning={verification.verdict === 'uncertain'}
					class:app-status-muted={verification.verdict === 'unavailable'}
				>
					<VerifyIcon size={16} strokeWidth={1.75} aria-hidden="true" />
					<span>{$t(APP_VERIFY_LINE_KEYS[verification.verdict])}</span>
					<span class="app-status-grow"></span>
					{#if (verification.verdict === 'repaired' || verification.verdict === 'uncertain') && verificationNote}
						<button
							type="button"
							class="btn-ghost btn-sm"
							aria-expanded={noteOpen}
							aria-controls="app-note-{artifactId}"
							onclick={() => (noteOpen = !noteOpen)}
						>
							{$t('artifacts.app.verify.readNote')}
							<span class="app-status-note-chevron" class:app-status-note-chevron-open={noteOpen}>
								<ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
							</span>
						</button>
					{/if}
				</div>
			{/if}

			{#if verificationNote}
				<!-- Wave 2.5 review (F2): the note stays in the DOM at all times so
				     its grid-template-rows height animation has something to
				     collapse/expand (0fr <-> 1fr below) — `inert` while collapsed
				     keeps it out of the accessibility tree and tab order without
				     tearing it down, rather than the plain-visual `app-note-open`
				     class alone leaving "Alfy megjegyzése" reachable by a screen
				     reader even when visually collapsed to zero height. -->
				<div
					class="app-note-wrap"
					class:app-note-open={noteOpen}
					id="app-note-{artifactId}"
					inert={!noteOpen}
				>
					<div class="app-note-inner">
						<div class="app-note" data-testid="app-verify-note">
							<div class="app-note-title">{$t('artifacts.app.verify.noteTitle')}</div>
							<div class="app-note-body">{verificationNote.body}</div>
						</div>
					</div>
				</div>
			{/if}

			{#each glitchMessageKeys as key (key)}
				<div class="app-status-row app-status-warning">
					<TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
					<span>{$t(key)}</span>
				</div>
			{/each}
		</div>

		<div class="app-bar">
			<div class="app-seg" role="tablist" aria-label={$t('artifacts.app.tabs.a11y')}>
				<span
					class="app-seg-thumb"
					class:app-seg-thumb-code={activeTab === 'code'}
					aria-hidden="true"
				></span>
				<button
					type="button"
					role="tab"
					id="app-tab-preview-{artifactId}"
					aria-selected={activeTab === 'preview'}
					aria-controls="app-panel-preview-{artifactId}"
					class="app-seg-tab"
					onclick={() => (activeTab = 'preview')}
				>
					<Eye size={14} strokeWidth={1.75} aria-hidden="true" />
					<span class="app-seg-label">
						<span class="app-seg-label-visible">{$t('artifacts.app.tab.preview')}</span>
						<span class="app-seg-label-bold" aria-hidden="true">{$t('artifacts.app.tab.preview')}</span>
					</span>
				</button>
				<button
					type="button"
					role="tab"
					id="app-tab-code-{artifactId}"
					aria-selected={activeTab === 'code'}
					aria-controls="app-panel-code-{artifactId}"
					class="app-seg-tab"
					onclick={() => (activeTab = 'code')}
				>
					<CodeXml size={14} strokeWidth={1.75} aria-hidden="true" />
					<span class="app-seg-label">
						<span class="app-seg-label-visible">{$t('artifacts.app.tab.code')}</span>
						<span class="app-seg-label-bold" aria-hidden="true">{$t('artifacts.app.tab.code')}</span>
					</span>
				</button>
			</div>
			<span class="app-bar-grow"></span>
			<button
				type="button"
				class="app-regen-trigger btn-primary btn-sm"
				bind:this={regenerateTriggerEl}
				aria-haspopup="dialog"
				aria-expanded={regeneratePopoverOpen}
				disabled={rebuilding}
				onclick={openRegeneratePopoverFresh}
			>
				<Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
				{$t('artifacts.app.action.regenerate')}
			</button>
		</div>

		{#if !artifactConversationId}
			<p class="app-body-hint" data-testid="app-download-unavailable-hint">
				{$t('artifacts.app.download.unavailable')}
			</p>
		{/if}

		<div class="app-stage">
			{#if activeTab === 'preview'}
				<div
					id="app-panel-preview-{artifactId}"
					role="tabpanel"
					aria-labelledby="app-tab-preview-{artifactId}"
					class="app-body-frame-wrap"
					inert={rebuilding}
				>
					{#if appEmpty}
						<div class="app-body-state app-body-empty">
							<EmptyState line={emptyLine} testId="app-empty" {onReplayTour} />
						</div>
					{:else}
						<AppFrame {artifactId} version={versionNumber} {title} {conversationId} />
					{/if}
				</div>
			{:else}
				<div
					id="app-panel-code-{artifactId}"
					role="tabpanel"
					aria-labelledby="app-tab-code-{artifactId}"
					class="app-body-code"
				>
					<div class="app-body-code-actions">
						<button type="button" class="app-body-copy" onclick={copyCode}>
							{#if copyLabel === 'copied'}
								<Check size={14} strokeWidth={1.75} aria-hidden="true" />
								{$t('artifacts.app.code.copied')}
							{:else}
								<Copy size={14} strokeWidth={1.75} aria-hidden="true" />
								{$t('artifacts.app.code.copy')}
							{/if}
						</button>
					</div>
					<div class="app-body-code-block">
						{#if highlightedCode}
							{@html highlightedCode}
						{:else}
							<pre><code>{htmlBody}</code></pre>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Wave 2.5 review (F2): a persistent, always-mounted live region,
			     never removed/re-added with the veil itself — a role="status"
			     element inserted at the same moment as the text it announces
			     often goes unannounced (the region has to already exist for a
			     screen reader to notice its content changing). The visual veil
			     below stays purely presentational (its own copy of the text is
			     aria-hidden so nothing reads twice). -->
			<div
				class="sr-only"
				role="status"
				aria-live="polite"
				data-testid="app-busy-announcer"
			>
				{rebuilding ? $t('artifacts.app.regenerate.building') : ''}
			</div>

			<!-- Redesign §6.2/§6.4: non-blocking — the current version stays visible,
			     dimmed, under this veil while the new one is built; the frame itself is `inert` above so
			     keyboard users cannot type into an app about to be replaced. Never
			     traps focus (no focusTrap here on purpose). -->
			{#if rebuilding}
				<div class="app-busy-veil" data-testid="app-busy-veil">
					<div class="app-busy-card">
						<Sparkles size={20} strokeWidth={1.75} class="app-busy-spark" aria-hidden="true" />
						<p aria-hidden="true">{$t('artifacts.app.regenerate.building')}</p>
						<span class="app-busy-progress" aria-hidden="true"><i></i></span>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>

{#if downloadSheetOpen}
	<DownloadSheet
		kind="app"
		{artifactId}
		{title}
		{conversationId}
		onClose={() => (downloadSheetOpen = false)}
	/>
{/if}

{#if regeneratePopoverOpen}
	{#if isPhone}
		<DialogShell
			title={$t('artifacts.app.regenerate.prompt')}
			phonePresentation="sheet"
			onClose={closeRegeneratePopover}
			zIndexClass="z-menu"
		>
			{@render regenerateFormContent()}
		</DialogShell>
	{:else}
		<div
			class="app-regen-popover"
			style={regeneratePopoverStyle}
			role="dialog"
			aria-modal="true"
			aria-label={$t('artifacts.app.action.regenerate')}
			data-testid="app-regenerate-popover"
			use:portalToBody
			{@attach regeneratePopoverFocusTrap}
			in:popoverScale={{
				duration: MOTION_DURATION.standard,
				start: 0.98,
				easing: cubicOut,
			}}
			out:popoverScale={{
				duration: MOTION_DURATION.micro,
				start: 0.98,
				easing: cubicIn,
			}}
		>
			<div class="app-regen-pop-head">
				<h4>{$t('artifacts.app.regenerate.prompt')}</h4>
				<button
					type="button"
					class="btn-icon-bare"
					aria-label={$t('artifacts.action.dismiss')}
					onclick={closeRegeneratePopover}
				>
					<X size={16} strokeWidth={2} aria-hidden="true" />
				</button>
			</div>
			<div class="app-regen-pop-body">
				{@render regenerateFormContent()}
			</div>
		</div>
	{/if}
{/if}

<style>
	.app-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
		height: 100%;
	}

	.app-body-state {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs, 0.375rem);
		min-height: 420px;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.app-body-error {
		color: var(--danger);
	}

	.app-body-retry {
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-elevated);
		padding: 0.3rem 0.7rem;
		color: var(--text-primary);
		cursor: pointer;
	}

	.app-body-empty {
		text-align: center;
	}

	.app-body-hint {
		color: var(--text-muted);
		font-size: var(--text-xs);
	}

	/* ── Status row (redesign §6.2/§6.4) ──────────────────────────── */
	.app-status {
		display: flex;
		flex-direction: column;
		gap: 0;
		/* Aligns with the shared header's own inline padding
		   (ArtifactPanelHeader.svelte: 1.25rem) — previously flush against
		   the panel edge. */
		padding-inline: 1.25rem;
	}

	.app-status-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.4rem;
		padding: 0.3rem 0;
		color: var(--text-muted);
		font-size: var(--text-xs);
	}

	.app-status-row :global(svg) {
		flex: 0 0 auto;
		color: var(--success);
	}

	.app-status-warning :global(svg) {
		color: var(--warning-text, var(--text-muted));
	}

	.app-status-warning {
		color: var(--text-primary);
	}

	.app-status-muted :global(svg) {
		color: var(--icon-muted);
	}

	.app-status-grow {
		flex: 1;
	}

	.app-status-note-chevron {
		display: inline-flex;
		transition: transform var(--duration-standard) var(--ease-out);
	}

	.app-status-note-chevron-open {
		transform: rotate(180deg);
	}

	.app-status-spinner {
		width: 14px;
		height: 14px;
		flex: 0 0 auto;
		border: 2px solid color-mix(in srgb, var(--accent) 30%, transparent);
		border-top-color: var(--accent);
		border-radius: 50%;
		animation: app-status-spin 0.8s linear infinite;
	}

	@keyframes app-status-spin {
		to {
			transform: rotate(360deg);
		}
	}

	/* Height 0↔auto via the CSS grid trick — a plain CSS transition, so the
	   app-wide prefers-reduced-motion override (app.css) already collapses it
	   to instant, exactly like every other §7.2 height animation. */
	.app-note-wrap {
		display: grid;
		grid-template-rows: 0fr;
		transition: grid-template-rows var(--duration-emphasis) var(--ease-emphasis);
	}

	.app-note-open {
		grid-template-rows: 1fr;
	}

	.app-note-inner {
		overflow: hidden;
		min-height: 0;
	}

	.app-note {
		border: 1px solid var(--border-subtle, var(--border-default));
		border-radius: var(--radius-md);
		padding: var(--space-sm);
		margin-top: 0.25rem;
	}

	.app-note-title {
		font-weight: 600;
		font-size: var(--text-xs);
		color: var(--text-primary);
	}

	.app-note-body {
		font-size: var(--text-sm);
		color: var(--text-primary);
	}

	/* ── The segmented Preview/Code control + "Change this app…" ─── */
	.app-bar {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
		/* Matches `.app-status`'s own inline padding, above. */
		padding-inline: 1.25rem;
	}

	.app-bar-grow {
		flex: 1;
	}

	/* W11 (UI wishes, 2026-11): two equal 1fr tracks, not a flex row. "Preview"
	   is wider than "Code", so flex sized the segments to their own text while
	   the sliding thumb assumes halves — the selected Preview lost the right
	   edge of its own padding. Equal tracks give both segments one width, and
	   the thumb covers one exactly in both states. */
	.app-seg {
		position: relative;
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		border-radius: var(--radius-md);
		background: var(--surface-elevated);
		padding: 2px;
	}

	.app-seg-thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: calc(50% - 2px);
		height: calc(100% - 4px);
		border-radius: calc(var(--radius-md) - 2px);
		background: var(--surface-page);
		box-shadow: var(--shadow-sm);
		transition: transform var(--duration-standard) var(--ease-emphasis);
	}

	.app-seg-thumb-code {
		transform: translateX(100%);
	}

	.app-seg-tab {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		border: none;
		background: transparent;
		padding: 0.35rem 0.7rem;
		color: var(--text-muted);
		font-size: var(--text-sm);
		cursor: pointer;
		white-space: nowrap;
	}

	/* W11: a track must not resize with the selected weight. The visible
	   label's cell also holds a hidden bold copy, stacked in the same place,
	   so the cell is always as wide as the bold face — the selected tab stays
	   as wide as it was unselected, and the control does not shift when the
	   selection moves. */
	.app-seg-label {
		display: inline-grid;
	}

	.app-seg-label > span {
		grid-area: 1 / 1;
		white-space: nowrap;
	}

	.app-seg-label-bold {
		height: 0;
		visibility: hidden;
		font-weight: 600;
	}

	.app-seg-tab[aria-selected='true'] {
		color: var(--text-primary);
		font-weight: 600;
	}

	.app-seg-tab:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring);
		border-radius: calc(var(--radius-md) - 2px);
	}

	/* ── The stage: frame/code + the busy veil ───────────────────── */
	.app-stage {
		position: relative;
		flex: 1;
		min-height: 320px;
		display: flex;
		flex-direction: column;
		/* Matches `.app-status`'s own inline padding, above. */
		padding-inline: 1.25rem;
	}

	.app-body-frame-wrap {
		flex: 1;
		min-height: 320px;
		transition: opacity var(--duration-standard) var(--ease-out);
	}

	.app-body-frame-wrap[inert] {
		opacity: 0.55;
	}

	.app-busy-veil {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-md, 1rem);
		pointer-events: none;
	}

	.app-busy-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.375rem;
		max-width: 280px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg, 12px);
		background: var(--surface-overlay);
		box-shadow: var(--shadow-lg);
		padding: var(--space-md, 1rem) var(--space-lg, 1.25rem);
		text-align: center;
		color: var(--text-primary);
		font-size: var(--text-sm);
	}

	.app-busy-card p {
		margin: 0;
	}

	.app-busy-card :global(.app-busy-spark) {
		color: var(--accent-text);
	}

	.app-busy-progress {
		display: block;
		width: 100%;
		height: 4px;
		border-radius: var(--radius-full);
		background: var(--accent-tint);
		overflow: hidden;
	}

	.app-busy-progress i {
		display: block;
		width: 40%;
		height: 100%;
		border-radius: var(--radius-full);
		background: var(--accent);
		animation: app-busy-progress 1.2s ease-in-out infinite;
	}

	@keyframes app-busy-progress {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(250%);
		}
	}

	/* Redesign §7.3: a loop becomes a STATIC state, never an animated sweep
	   at one random frame — app.css's global override already forces one
	   0.01ms iteration (landing on the keyframe's END, fully translated
	   away), so this holds the fill at a plain resting position instead. */
	@media (prefers-reduced-motion: reduce) {
		.app-busy-progress i {
			animation: none;
			transform: none;
		}
	}

	.app-body-code {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs, 0.375rem);
		flex: 1;
		min-height: 0;
	}

	.app-body-code-actions {
		display: flex;
		justify-content: flex-end;
	}

	.app-body-copy {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-elevated);
		padding: 0.2rem 0.5rem;
		color: var(--text-primary);
		font-size: var(--text-xs);
		cursor: pointer;
	}

	.app-body-code-block {
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		overflow: auto;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}

	.app-body-code-block :global(pre) {
		margin: 0;
		padding: var(--space-sm);
	}

	/* W7 (UI wishes, 2026-11): the trigger's icon and label touched. 0.3rem
	   (4.8px at the 16px root) is the measured gap of the neighbouring
	   Preview/Code tab in this same bar, not a new guess. */
	.app-regen-trigger {
		gap: 0.3rem;
	}

	/* ── The regenerate popover (desktop) ────────────────────────── */
	/* W7: the same shell and rhythm as `AnchoredPopover.svelte` (the family's
	   Download/Versions/Delete popovers): a flex column, the family's head
	   padding and type, a body that scrolls inside a capped height, the same
	   border, radius, surface and shadow. The contents are unchanged. */
	.app-regen-popover {
		position: fixed;
		/* Above `.workspace-shell-expanded` (DocumentWorkspace.svelte: 115) —
		   plain 60 painted this popover UNDER the expanded panel. */
		z-index: var(--z-menu);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		width: min(340px, calc(100vw - 24px));
		max-height: min(480px, calc(100vh - 24px));
		border-radius: var(--radius-lg, 12px);
		background: var(--surface-overlay);
		border: 1px solid var(--border-default);
		box-shadow: var(--shadow-lg);
	}

	.app-regen-pop-head {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
		padding: 0.75rem 0.625rem 0.5rem 0.875rem;
	}

	.app-regen-pop-head h4 {
		flex: 1;
		margin: 0;
		font-size: 0.84rem;
		font-weight: 700;
		color: var(--text-primary);
		overflow-wrap: break-word;
	}

	.app-regen-pop-body {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 0.875rem 0.875rem;
	}

	.app-regen-label {
		display: block;
		font-size: var(--text-sm);
		color: var(--text-primary);
		margin-bottom: var(--space-xs, 0.375rem);
	}

	.app-regen-textarea {
		width: 100%;
		min-height: 64px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-page);
		color: var(--text-primary);
		padding: var(--space-xs, 0.375rem) 0.5rem;
		font-family: var(--font-sans);
		resize: none;
	}

	.app-regen-textarea:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.app-regen-error {
		margin: 0.375rem 0 0;
		color: var(--danger);
		font-size: var(--text-xs);
	}

	.app-regen-footer {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		margin-top: 0.625rem;
	}

	.app-regen-grow {
		flex: 1;
	}

	.app-regen-effect {
		display: flex;
		align-items: flex-start;
		gap: 0.375rem;
		margin-top: 0.625rem;
		padding-top: 0.5rem;
		border-top: 1px solid var(--border-subtle, var(--border-default));
		color: var(--text-muted);
		font-size: 0.78rem;
		line-height: 1.45;
	}

	.app-regen-effect :global(svg) {
		flex: 0 0 auto;
		margin-top: 0.1rem;
	}

	/* ── Phone: 44px touch targets (redesign §6.4), 16px inline padding ─ */
	@media (max-width: 639px) {
		.app-seg-tab,
		.app-bar > .btn-primary {
			min-height: 44px;
		}

		.app-status,
		.app-bar,
		.app-stage {
			padding-inline: 1rem;
		}
	}
</style>
