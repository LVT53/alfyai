<script lang="ts">
// THE chip (chips redesign, owner-approved boards 2026-09-15). One pill for
// everything the composer and the stream have to name:
//
//   [14px stroke icon] · label · optional muted meta · 20px ×
//
// 999px radius, 28px tall in the composer and 22px inside a message. Kind is
// carried by the icon and — for a skill or Atlas only — a 7% tint; never by
// the shape and never by an uppercase eyebrow. The label is sentence case in
// the user's own words (a skill name, a filename, the first clause of a
// quote), ellipsised and never wrapped; the meta sits after a middle dot and
// is dropped (ellipsised) BEFORE the label when the row runs out of room,
// which is what the lopsided `flex` shrink factors below buy.
//
// There is exactly one control inside a chip: the remove ×. Anything else a
// chip used to carry (the Atlas notify bell) is a disclosure BESIDE it — see
// ComposerChipRow's `after` snippet and MessageInput's Atlas chip.
import {
	MARK_COLOURS,
	type MarkLetter,
} from "$lib/shared/artifacts/image-body";
import {
	Clock,
	FileText,
	Globe,
	Image as ImageIcon,
	Library,
	Orbit,
	Quote,
	Sparkles,
	X,
} from "@lucide/svelte";
import { getContext, tick } from "svelte";
import { t } from "$lib/i18n";
import Spinner from "../ui/Spinner.svelte";
import { replayEarlyImageEvent } from "$lib/utils/early-image-event";
import {
	COMPOSER_CHIP_ROW_CONTEXT,
	type ComposerChipKind,
	type ComposerChipRowContext,
	composerChipTint,
	composerChipUsesThumbnail,
} from "./composer-chip-kinds";

let {
	kind,
	label,
	meta = null,
	thumbnailUrl = null,
	size = "composer",
	removable = false,
	removeLabel = "",
	onRemove,
	onActivate,
	activateLabel = "",
	status = null,
	disabled = false,
	dashed = false,
	busy = false,
	busyLabel = "",
	detailsId,
	testId,
	number = null,
	tile = false,
	markLetters = null,
}: {
	kind: ComposerChipKind;
	label: string;
	/** Muted clause after the middle dot. Truncated before the label. */
	meta?: string | null;
	/** Object URL / preview endpoint for an image attachment's 18px crop. */
	thumbnailUrl?: string | null;
	size?: "composer" | "message";
	removable?: boolean;
	removeLabel?: string;
	onRemove?: (() => void) | undefined;
	/** Makes the chip's body a button (an attachment opens its workspace). */
	onActivate?: (() => void) | undefined;
	activateLabel?: string;
	/** A short danger clause (e.g. "Unavailable") shown after the meta. */
	status?: string | null;
	disabled?: boolean;
	/** The queued chip's dashed edge — "waiting", not "attached". */
	dashed?: boolean;
	/**
	 * The file is still on its way (uploading, or its read is pending). The
	 * control slot wears a spinner instead of the ×, and the chip is a
	 * programmatic focus stop so a control that vanishes cannot strand focus
	 * on <body>. `busyLabel` is the sentence a screen reader gets in place of
	 * the removed button.
	 */
	busy?: boolean;
	busyLabel?: string;
	/**
	 * The details popover the × describes, while it is open. The × is the
	 * chip's only focus stop, so this is what a screen reader reads beside
	 * "Remove …" instead of losing the failure explanation to the mouse.
	 */
	detailsId?: string | undefined;
	testId?: string | undefined;
	/**
	 * A picture's place in the message ("Picture 2"): uploaded photos and card
	 * pictures share one sequence, in the order they were added. The numeral
	 * rides on the leading mark; the chip is named "Picture 2: rug.jpg".
	 */
	number?: number | null;
	/**
	 * A photo: the picture alone, large, with its name only on hover or focus
	 * (the owner's exception to one pill, 2026-10-31). The number stays for a
	 * screen reader; a person goes by the picture.
	 */
	tile?: boolean;
	/** The letters of the marks on this photo: a coloured edge and the first letter. */
	markLetters?: readonly MarkLetter[] | null;
} = $props();

let tint = $derived(composerChipTint(kind));
let showThumbnail = $derived(composerChipUsesThumbnail(kind, thumbnailUrl));
// An image whose thumbnail fails to load (revoked object URL, 404 preview)
// must not leave a broken-image box in the pill: it falls back to the same
// stroke-icon mark every other kind uses.
let thumbnailBroken = $state(false);
// A new source is a new chance: the flag belongs to the URL that failed,
// not to the chip.
$effect(() => {
	void thumbnailUrl;
	thumbnailBroken = false;
});
let thumbnailVisible = $derived(showThumbnail && !thumbnailBroken);
let iconSize = $derived(size === "message" ? 12 : 14);
let isInteractive = $derived(Boolean(onActivate) && !disabled);
let numberName = $derived(
	number != null
		? $t("composerChips.pictureNumberA11y", { number, name: label })
		: undefined,
);

const rowContext = getContext<ComposerChipRowContext | undefined>(
	COMPOSER_CHIP_ROW_CONTEXT,
);
let removeButton = $state<HTMLButtonElement | null>(null);

function handleRemove(event: MouseEvent) {
	event.stopPropagation();
	removeWithFocusHandoff();
}

// The element under the caret — or under the click — is about to leave the
// DOM, so focus is handed on first: to the next chip's × (or the previous
// one's), and when this was the last chip, to wherever the row says (the
// composer's textarea). Otherwise focus would land on <body>.
//
// Delete/Backspace on a focused × and a keyboard-activation click
// (Enter/Space, which browsers deliver as a click with no pointer detail)
// both come through here. A pointer click hands off too: the clicked button
// is focused in most browsers, so removing it would otherwise strand the
// caret on <body> for a switch user driving the pointer.
function removeWithFocusHandoff() {
	if (disabled || !onRemove) return;
	const successor = nextRemoveControl();
	onRemove();
	void tick().then(() => {
		if (successor?.isConnected) {
			successor.focus();
		} else {
			rowContext?.focusFallback();
		}
	});
}

// Keyboard removal: with the chip's × focused — the chip's own focus stop —
// Delete or Backspace removes it, so a chip row is navigable end to end
// without reaching for the mouse.
function handleKeydown(event: KeyboardEvent) {
	if (!removable || disabled || !onRemove) return;
	if (event.key !== "Delete" && event.key !== "Backspace") return;
	event.preventDefault();
	event.stopPropagation();
	removeWithFocusHandoff();
}

function nextRemoveControl(): HTMLElement | null {
	const item = removeButton?.closest("li") ?? removeButton?.parentElement;
	if (!item) return null;
	const sibling = item.nextElementSibling ?? item.previousElementSibling;
	return sibling?.querySelector<HTMLElement>(".composer-chip__remove") ?? null;
}

function handleActivate() {
	if (!isInteractive) return;
	onActivate?.();
}

function handleBodyKeydown(event: KeyboardEvent) {
	if (!isInteractive) return;
	if (event.key !== "Enter" && event.key !== " ") return;
	event.preventDefault();
	onActivate?.();
}
// Preserve a file extension when the name has to fit a narrow chip.
let extensionStart = $derived(
	!tile && (kind === "file" || kind === "queued") ? label.lastIndexOf(".") : -1,
);
let extension = $derived(extensionStart > 0 ? label.slice(extensionStart) : "");
</script>

<span
	class="composer-chip"
	class:composer-chip--accent={tint === 'accent'}
	class:composer-chip--warning={tint === 'warning'}
	class:composer-chip--message={size === 'message'}
	class:composer-chip--quote={kind === 'quote'}
	class:composer-chip--dashed={dashed}
	class:composer-chip--disabled={disabled}
	class:composer-chip--interactive={isInteractive}
	class:composer-chip--tile={tile}
	class:composer-chip--marked={tile && Boolean(markLetters?.length)}
	style:--chip-mark-colour={tile && markLetters?.length ? MARK_COLOURS[markLetters[0]] : undefined}
	data-chip-kind={kind}
	data-chip-tint={tint}
	data-chip-size={size}
	data-testid={testId}
	role={numberName ? "group" : undefined}
	aria-label={numberName}
	aria-busy={busy ? "true" : undefined}
	tabindex="-1"
>
	<svelte:element
		this={isInteractive ? 'button' : 'span'}
		class="composer-chip__body"
		type={isInteractive ? 'button' : undefined}
		role={isInteractive ? undefined : 'presentation'}
		tabindex={isInteractive ? 0 : undefined}
		aria-label={isInteractive ? (activateLabel || label) : undefined}
		onclick={isInteractive ? handleActivate : undefined}
		onkeydown={isInteractive ? handleBodyKeydown : undefined}
	>
		<span class="composer-chip__mark" class:composer-chip__mark--numbered={number != null}>
		{#if thumbnailVisible}
			<img
				class="composer-chip__thumb"
				src={thumbnailUrl}
				alt=""
				aria-hidden="true"
				use:replayEarlyImageEvent
				onerror={() => (thumbnailBroken = true)}
			/>
		{:else}
			<span class="composer-chip__icon" aria-hidden="true">
				{#if kind === 'skill'}
					<Sparkles size={iconSize} strokeWidth={2} />
				{:else if kind === 'web'}
					<Globe size={iconSize} strokeWidth={2} />
				{:else if kind === 'atlas'}
					<Orbit size={iconSize} strokeWidth={2} />
				{:else if kind === 'quote'}
					<Quote size={iconSize} strokeWidth={2} />
				{:else if kind === 'library'}
					<Library size={iconSize} strokeWidth={2} />
				{:else if kind === 'queued'}
					<Clock size={iconSize} strokeWidth={2} />
				{:else if kind === 'image'}
					<ImageIcon size={iconSize} strokeWidth={2} />
				{:else}
					<FileText size={iconSize} strokeWidth={2} />
				{/if}
			</span>
		{/if}
		{#if number != null && !tile}
			<span class="composer-chip__number" data-testid="composer-chip-number" aria-hidden="true">{number}</span>
		{/if}
		</span>
		{#if tile}
			<span class="composer-chip__name" data-testid="composer-chip-name">{label}</span>
			<!-- Out of sight, in the DOM: the picture speaks for a person, these for a screen reader. -->
			{#if number != null}
				<span class="composer-chip__sr-only" data-testid="composer-chip-number">{number}</span>
			{/if}
			{#if meta}
				<span class="composer-chip__sr-only" data-testid="composer-chip-meta">{meta}</span>
			{/if}
			{#if markLetters?.length}
				<span class="composer-chip__mark-letter" data-testid="composer-chip-mark-letter" aria-hidden="true">{markLetters[0]}</span>
			{/if}
			{#if status}
				<span class="composer-chip__tile-status">{status}</span>
			{/if}
		{:else}
			<span class="composer-chip__filename" title={extension ? label : undefined}>
				<span class="composer-chip__label">{extension ? label.slice(0, extensionStart) : label}</span>{#if extension}<span class="composer-chip__extension">{extension}</span>{/if}
			</span>
			{#if meta}
				<span class="composer-chip__meta" data-testid="composer-chip-meta">· {meta}</span>
			{/if}
			{#if status}
				<span class="composer-chip__status">{status}</span>
			{/if}
		{/if}
	</svelte:element>
	{#if busy}
		<!-- The control slot where the × will be. There is deliberately no ×
		     here: a file that has not landed yet cannot be "removed" from the
		     turn, and offering the control would invite the user to dismiss
		     the one thing that is still happening. -->
		<span class="composer-chip__busy" data-testid="composer-chip-busy" aria-hidden="true">
			<Spinner size={13} />
		</span>
		{#if busyLabel}
			<span class="composer-chip__sr-only">{busyLabel}</span>
		{/if}
	{:else if removable && onRemove}
		<button
			bind:this={removeButton}
			type="button"
			class="composer-chip__remove"
			aria-label={removeLabel || label}
			aria-describedby={detailsId}
			disabled={disabled}
			onclick={handleRemove}
			onkeydown={handleKeydown}
		>
			<X size={13} strokeWidth={2} aria-hidden="true" />
		</button>
	{/if}
</span>

<style lang="postcss">
	/* The recipe is the board's, expressed against the app's own tokens: the
	   border and fill are one `color-mix` off a single `--chip-ink`, so a
	   tinted chip and a neutral chip are literally the same rule. */
	.composer-chip {
		--chip-ink: var(--text-muted);
		display: inline-flex;
		align-items: center;
		gap: 2px;
		box-sizing: border-box;
		min-width: 0;
		max-width: 280px;
		height: 28px;
		padding: 0 4px 0 9px;
		border: 1px solid color-mix(in srgb, var(--chip-ink) 26%, var(--border-default) 74%);
		border-radius: var(--radius-full);
		background: var(--soft-track);
		color: var(--text-primary);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		line-height: 1;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			border-color var(--duration-standard) var(--ease-out),
			opacity var(--duration-standard) var(--ease-out);
	}

	.composer-chip--accent {
		--chip-ink: var(--accent);
		background: var(--accent-tint);
	}

	.composer-chip--warning {
		--chip-ink: var(--warning);
	}

	.composer-chip--dashed {
		border-style: dashed;
		background: transparent;
	}

	.composer-chip--disabled {
		opacity: 0.45;
	}

	.composer-chip:hover {
		background: color-mix(in srgb, var(--chip-ink) 13%, var(--surface-page) 87%);
		border-radius: var(--radius-full);
	}

	.composer-chip--dashed:hover {
		background: color-mix(in srgb, var(--chip-ink) 8%, transparent);
	}

	.composer-chip--disabled:hover {
		background: var(--soft-track);
	}

	/* The body holds the mark, the label and the meta. It is a <span> for a
	   plain chip and a <button> for an attachment that opens its workspace —
	   either way it never contains the ×, so a chip has exactly one control
	   even when its body is clickable. */
	.composer-chip__body {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		height: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: left;
	}

	.composer-chip__body:is(button) {
		cursor: pointer;
	}

	.composer-chip__body:focus-visible {
		outline: none;
		border-radius: var(--radius-full);
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.composer-chip__icon {
		display: inline-flex;
		flex: 0 0 auto;
		color: var(--chip-ink);
	}

	/* An image attachment's real crop — the only colour a neutral chip has. */
	.composer-chip__thumb {
		width: 18px;
		height: 18px;
		flex: 0 0 auto;
		border-radius: 4px;
		object-fit: cover;
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-primary) 12%, transparent);
	}

	.composer-chip__mark {
		position: relative;
		display: inline-flex;
		flex: 0 0 auto;
	}

	/* The numeral sits on the mark's corner (the card's "Made from" numbers
	   wear the same dot), so the chip is no wider for being numbered. */
	.composer-chip__number {
		position: absolute;
		right: -5px;
		bottom: -5px;
		display: grid;
		place-items: center;
		min-width: 13px;
		height: 13px;
		padding: 0 3px;
		box-sizing: border-box;
		border-radius: var(--radius-full);
		background: var(--text-primary);
		color: var(--surface-page);
		font-size: 9px;
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}

	.composer-chip--message .composer-chip__number {
		right: -4px;
		bottom: -4px;
		min-width: 12px;
		height: 12px;
		font-size: 8px;
	}

	.composer-chip__filename {
		display: inline-flex;
		min-width: 0;
		max-width: 100%;
	}

	.composer-chip__extension {
		flex: none;
		font-weight: 600;
	}

	.composer-chip__label {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-weight: 600;
	}

	/* `flex-shrink: 20` against the label's 1: the meta gives up its width
	   first, so "Overview · ~2-5 min" degrades to "Overview · ~2…" long
	   before the skill's own name starts disappearing. */
	.composer-chip__meta {
		flex: 0 20 auto;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		color: var(--text-muted);
		font-size: var(--text-2xs);
		font-weight: 400;
	}

	.composer-chip__status {
		flex: 0 0 auto;
		color: var(--danger);
		font-size: var(--text-2xs);
		font-weight: 600;
	}

	/* The 20px control slot while the file is on its way. It is the exact
	   footprint the × takes, so the pill does not change width when the read
	   settles — the spinner simply becomes the control.
	   The motion is the shared Spinner's `animate-spin`, which the global
	   reduced-motion reset in app.css reaches. Nothing in this file declares a
	   CSS animation of its own: the chip's motion guard
	   (reduced-motion-transitions.regression.test.ts) exists to keep it that
	   way. */
	.composer-chip__busy {
		display: inline-grid;
		place-items: center;
		flex: 0 0 auto;
		width: 20px;
		height: 20px;
		color: var(--text-muted);
	}

	/* The removed ×'s accessible replacement. Visually hidden, still part of
	   the chip's text for assistive technology. */
	.composer-chip__sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.composer-chip__remove {
		display: inline-grid;
		place-items: center;
		position: relative;
		flex: 0 0 auto;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-full);
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			color var(--duration-standard) var(--ease-out),
			transform var(--duration-standard) var(--ease-out);
	}

	/* The drawn size stays 20px; the TOUCH target is 44px, painted by a
	   pseudo-element so it cannot change the pill's geometry. */
	.composer-chip__remove::after {
		content: "";
		position: absolute;
		top: 50%;
		left: 50%;
		width: 44px;
		height: 44px;
		transform: translate(-50%, -50%);
	}

	@media (pointer: fine) {
		.composer-chip__remove::after {
			width: 20px;
			height: 20px;
		}
	}

	.composer-chip__remove:hover,
	.composer-chip__remove:focus-visible {
		background: color-mix(in srgb, var(--chip-ink) 16%, transparent);
		border-radius: var(--radius-full);
		color: var(--chip-ink);
	}

	.composer-chip__remove:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.composer-chip__remove:active {
		transform: scale(0.94);
	}

	.composer-chip__remove:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}

	/* In a message: the same pill six pixels shorter and one type step down.
	   Nothing else is redrawn — and it is never removable, because it is a
	   record of what happened rather than a promise about the next turn. */
	.composer-chip--message {
		height: 22px;
		padding: 0 8px;
		gap: 5px;
		font-size: var(--text-2xs);
	}

	.composer-chip--message .composer-chip__body {
		gap: 5px;
	}

	.composer-chip--message .composer-chip__meta {
		font-size: 0.68rem;
	}

	.composer-chip--message .composer-chip__thumb {
		width: 14px;
		height: 14px;
		border-radius: 3px;
	}

	/* A photo is its picture: no pill, no line of text. */
	.composer-chip--tile {
		position: relative;
		width: 56px;
		max-width: 56px;
		height: 56px;
		padding: 0;
		border-radius: var(--radius-md);
		background: var(--surface-elevated);
	}

	.composer-chip--tile.composer-chip--message {
		width: 48px;
		max-width: 48px;
		height: 48px;
	}

	.composer-chip--tile.composer-chip--marked {
		border: 2px solid var(--chip-mark-colour);
	}

	.composer-chip--tile .composer-chip__body {
		position: static;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		padding: 0;
		border-radius: inherit;
		overflow: visible;
	}

	.composer-chip--tile .composer-chip__mark {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.composer-chip--tile .composer-chip__thumb {
		width: 100%;
		height: 100%;
		border-radius: calc(var(--radius-md) - 1px);
	}

	/* The name on hover or focus only: a small pill over the picture's own foot,
	   inside the rail, which clips anything outside it on a phone. */
	.composer-chip__name {
		position: absolute;
		bottom: 2px;
		left: 2px;
		max-width: calc(100% - 4px);
		padding: 0 4px;
		overflow: hidden;
		border-radius: var(--radius-full);
		background: var(--surface-overlay);
		box-shadow: var(--shadow-sm);
		color: var(--text-primary);
		font-size: 0.625rem;
		line-height: 1.4;
		text-overflow: ellipsis;
		white-space: nowrap;
		pointer-events: none;
		opacity: 0;
		transition: opacity var(--duration-fast, 120ms) var(--ease-out);
	}

	.composer-chip--tile:hover .composer-chip__name,
	.composer-chip--tile:focus-within .composer-chip__name {
		opacity: 1;
	}

	.composer-chip__mark-letter {
		position: absolute;
		top: 0;
		left: 0;
		padding: 0 5px;
		border-radius: 0 0 var(--radius-sm) 0;
		background: var(--chip-mark-colour);
		color: var(--on-accent);
		font-size: 0.6875rem;
		font-weight: 700;
		line-height: 1.4;
	}

	.composer-chip__tile-status {
		position: absolute;
		right: 2px;
		bottom: 2px;
		left: 2px;
		overflow: hidden;
		border-radius: var(--radius-sm);
		background: var(--surface-overlay);
		color: var(--danger);
		font-size: 0.625rem;
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.composer-chip--tile .composer-chip__remove,
	.composer-chip--tile .composer-chip__busy {
		position: absolute;
		top: -6px;
		right: -6px;
		z-index: 1;
		width: 20px;
		height: 20px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		background: var(--surface-overlay);
		box-shadow: var(--shadow-sm);
	}

	/* A quoted passage is words from the message, not a name or a command, so
	   its label stays at regular weight where the other chips are heavier. */
	.composer-chip--quote .composer-chip__label {
		font-weight: 400;
	}

	/* On the user bubble the surface is already elevated, so a neutral chip
	   needs two more points of tint to separate from it. */
	:global(.composer-chip-on-bubble) .composer-chip {
		background: color-mix(in srgb, var(--chip-ink) 9%, var(--surface-page) 91%);
	}
</style>
