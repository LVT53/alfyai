<script lang="ts">
// The one video player (video plan, slice 3): the card's ready stage and the
// panel's body, so the keyboard map, the loop default and the one-clip rule
// live once.
//
// It starts on the poster (no autoplay). The player is ONE Tab stop with its sliders and buttons inside it; a click on the clip
// focuses the player, so the keyboard map works after a click (the group is not
// a trap: Tab still leaves it). Leaving the page pauses the clip (the unmount
// teardown) and a fresh mount starts on the poster again.
//
// Keys: Space play/pause, ←/→ seek 1 s (Shift 5 s), ↑/↓ volume, M mute,
// L loop, F fullscreen (the same toggle as its button). A click toggles play; a
// double click toggles fullscreen. Nothing here animates a size or a position;
// the one fade is a control's opacity, gone under `prefers-reduced-motion`.
import Gauge from "@lucide/svelte/icons/gauge";
import { tick } from "svelte";
import { uiLanguage } from "$lib/stores/settings";
import Maximize2 from "@lucide/svelte/icons/maximize-2";
import Minimize2 from "@lucide/svelte/icons/minimize-2";
import Pause from "@lucide/svelte/icons/pause";
import Play from "@lucide/svelte/icons/play";
import Repeat from "@lucide/svelte/icons/repeat";
import RepeatOff from "@lucide/svelte/icons/repeat-off";
import Volume2 from "@lucide/svelte/icons/volume-2";
import VolumeX from "@lucide/svelte/icons/volume-x";
import { t } from "$lib/i18n";
import { videoDurationLabel, videoFileUrl } from "./video-card-view";
import {
	claimPlayback,
	type ClipPlayback,
	releasePlayback,
} from "./video-player-registry";

let {
	fileId,
	posterFileId,
	title,
	conversationId = null,
	testId = "video-player",
	onMediaReady,
	onMediaError,
}: {
	fileId: string;
	posterFileId: string;
	title: string;
	conversationId?: string | null;
	testId?: string;
	onMediaReady?: () => void;
	onMediaError?: () => void;
} = $props();

const helpId = $props.id();

let playerEl = $state<HTMLElement | null>(null);
let videoEl = $state<HTMLVideoElement | null>(null);
let playing = $state(false);
let loop = $state(true);
let muted = $state(false);
const settings = ["speed", "volume"] as const;
const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
let speed = $state(1);
const speedLabel = $derived(`${speed.toLocaleString($uiLanguage)}×`);
let volume = $state(1);
let lastAudibleVolume = 1;
type PlayerSetting = "speed" | "volume";
let setting = $state<PlayerSetting>("speed");
let popupOpen = $state(false);
let popupTrigger: HTMLButtonElement | undefined;
let popupAnchor = $state(0);
let popup = $state<HTMLElement>();
const volumePercent = $derived(Math.round((muted ? 0 : volume) * 100));
let controlsHidden = $state(false);
let hovering = $state(false);
let keyboardControl = $state(false);
let adjusting = $state(false);
let revealOnly = false;
let hideTimer: number | undefined;

function showControls() {
	window.clearTimeout(hideTimer);
	controlsHidden = false;
	if (
		playing &&
		!keyboardControl &&
		!adjusting &&
		!popupOpen &&
		(isFullscreen || !hovering)
	) {
		hideTimer = window.setTimeout(() => {
			controlsHidden = true;
		}, 3000);
	}
}

$effect(() => {
	showControls();
	return () => window.clearTimeout(hideTimer);
});

function onPointerMove(event: PointerEvent) {
	hovering = event.pointerType !== "touch";
	showControls();
}

function onPlayerPointerDown(event: PointerEvent) {
	keyboardControl = false;
	adjusting = event.target instanceof HTMLInputElement;
	revealOnly =
		event.pointerType === "touch" && event.target === videoEl && controlsHidden;
	showControls();
}

async function toggleSetting(next: PlayerSetting, trigger: HTMLButtonElement) {
	if (popupOpen && setting === next) {
		popupOpen = false;
		return;
	}
	setting = next;
	popupTrigger = trigger;
	popupAnchor = trigger.offsetLeft + trigger.offsetWidth / 2;
	popupOpen = true;
	await tick();
	popup?.querySelector("input")?.focus();
}

function dismissSetting(event: PointerEvent | FocusEvent) {
	const target = event.target;
	if (
		popupOpen &&
		target instanceof Node &&
		!popupTrigger?.contains(target) &&
		!popup?.contains(target)
	) {
		popupOpen = false;
	}
}

function syncVolume() {
	if (!videoEl) return;
	volume = videoEl.volume;
	muted = videoEl.muted;
	if (volume > 0) lastAudibleVolume = volume;
}

function setVolume(value: number) {
	if (!videoEl) return;
	videoEl.volume = Math.min(1, Math.max(0, value));
	videoEl.muted = videoEl.volume === 0;
	syncVolume();
}
/** This player is the document's fullscreen element, kept true by `fullscreenchange`. */
let isFullscreen = $state(false);
/** The clip's clock, its length and how far the browser has buffered, in ms. */
let positionMs = $state(0);
let durationMs = $state(0);
let bufferedMs = $state(0);
/**
 * The last loop/mute change, said once through the sr-only live region below:
 * both keys change something a sighted reader sees and a screen reader cannot.
 */
let announcement = $state("");

/** This player's own handle in the one-clip registry. */
const self: ClipPlayback = {
	pause() {
		videoEl?.pause();
		playing = false;
		releasePlayback(self);
	},
};

const currentSeconds = $derived(positionMs / 1000);
const durationSeconds = $derived(durationMs / 1000);
const playedPercent = $derived(
	durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0,
);
const bufferedPercent = $derived(
	durationMs > 0 ? Math.min(100, (bufferedMs / durationMs) * 100) : 0,
);
/** The slider's spoken value: "N of M seconds", never a bare number. */
const positionText = $derived(
	$t("artifacts.video.player.positionAt", {
		current: Math.round(currentSeconds),
		duration: Math.round(durationSeconds),
	}),
);
const positionLabel = $derived(videoDurationLabel(Math.round(positionMs)));
const durationLabel = $derived(videoDurationLabel(Math.round(durationMs)));

/**
 * Reads the clip's clock into the scrubber's state. Two guards keep the thumb
 * from snapping backwards on the transient clock changes the media fires around
 * seeking and looping: a known duration never goes back to 0 (a NaN or 0
 * `durationchange` is ignored), and a position behind the last one is ignored
 * unless this is a real seek or a loop wrap at the clip's end.
 */
function syncTime(
	options: { force?: boolean; fromClock?: boolean } = {},
): void {
	const el = videoEl;
	if (!el) return;
	if (Number.isFinite(el.duration) && el.duration > 0) {
		durationMs = el.duration * 1000;
	}
	const next = Number.isFinite(el.currentTime)
		? Math.max(0, el.currentTime * 1000)
		: 0;
	const atEnd = durationMs > 0 && positionMs >= durationMs - 150;
	const wrapped = atEnd && next <= 500;
	if (options.force || options.fromClock || next >= positionMs || wrapped) {
		positionMs = next;
	}
	// The buffered range only grows, and never ends before the playhead.
	let nextBuffered = 0;
	try {
		nextBuffered =
			el.buffered.length > 0
				? el.buffered.end(el.buffered.length - 1) * 1000
				: 0;
	} catch {
		nextBuffered = 0;
	}
	if (nextBuffered > 0) bufferedMs = Math.max(bufferedMs, nextBuffered);
	bufferedMs = Math.max(bufferedMs, positionMs);
}

/**
 * The element is the truth for whether the clip plays. A busy browser runs a
 * press before the media tasks of the press before it, so a `play` event or a
 * play() answer can land after the clip was paused again (and a `pause` event
 * after it was played again): each of them reads the element instead of
 * trusting its own news.
 */
function followMedia(): void {
	playing = videoEl !== null && !videoEl.paused;
	if (playing) claimPlayback(self);
	else releasePlayback(self);
}

async function togglePlay(): Promise<void> {
	const el = videoEl;
	if (!el) return;
	// The element decides, never `playing`: the state can lag the media, or run
	// ahead of it while a late `play` event lands, and a press must still do
	// the opposite of what the clip is doing.
	if (!el.paused) {
		el.pause();
		followMedia();
		return;
	}
	try {
		await el.play();
	} catch {
		// A browser can refuse (no user gesture, no codec): stay on the poster.
	}
	followMedia();
}

function handlePlay(): void {
	followMedia();
	syncTime({ force: true });
}

function handlePause(): void {
	followMedia();
	// The thumb holds the position the clip actually stopped at; the pause
	// event's transient report cannot reset it.
	syncTime({ force: true });
}

function handleEnded(): void {
	syncTime({ force: true });
	if (loop) return;
	playing = false;
	releasePlayback(self);
}

/** A press on the clip makes the player the keyboard surface; a button keeps its focus. */
function focusPlayer(): void {
	playerEl?.focus();
}

/**
 * A press on the clip toggles play at once: no timer decides whether the press
 * was a click or half of a double click. The second click of a double click
 * toggles it back, and the `dblclick` itself only enters fullscreen, so a double
 * click ends where it started and in fullscreen.
 */
function handleClick(): void {
	if (revealOnly) {
		revealOnly = false;
		return;
	}
	void togglePlay();
}

function handleDoubleClick(): void {
	void toggleFullscreen();
}

/**
 * Enter fullscreen, or leave it. The button says which it will do, and the
 * `fullscreenchange` listener below keeps that true when the person leaves with
 * Escape instead.
 */
async function toggleFullscreen(): Promise<void> {
	try {
		if (document.fullscreenElement) {
			await document.exitFullscreen?.();
			return;
		}
		const el = playerEl;
		if (!el?.requestFullscreen) return;
		await el.requestFullscreen();
	} catch {
		// The browser refused (an iframe's policy): the player stays as it is.
	}
}

function seek(deltaSeconds: number): void {
	const el = videoEl;
	if (!el) return;
	const current = Number.isFinite(el.currentTime) ? el.currentTime : 0;
	const duration = Number.isFinite(el.duration) ? el.duration : null;
	const next = Math.max(0, current + deltaSeconds);
	el.currentTime = duration === null ? next : Math.min(next, duration);
	syncTime({ force: true });
}

/** The scrubber's own drag/click/keyboard value: the browser handles the pointer. */
function handleScrub(event: Event): void {
	const el = videoEl;
	if (!el) return;
	const value = Number((event.currentTarget as HTMLInputElement).value);
	if (!Number.isFinite(value)) return;
	const max = Number.isFinite(el.duration) ? el.duration : value;
	el.currentTime = Math.min(Math.max(0, value), max);
	syncTime({ force: true });
}

function changeVolume(delta: number): void {
	const el = videoEl;
	if (!el) return;
	setVolume((el.muted ? 0 : el.volume) + delta);
}

function toggleMute(): void {
	const el = videoEl;
	if (!el) return;
	if (el.muted && el.volume === 0) el.volume = lastAudibleVolume;
	el.muted = !el.muted;
	syncVolume();
	announcement = muted
		? $t("artifacts.video.player.muted")
		: $t("artifacts.video.player.unmuted");
}

function toggleLoop(): void {
	const el = videoEl;
	loop = !loop;
	if (el) el.loop = loop;
	announcement = loop
		? $t("artifacts.video.player.loopOn")
		: $t("artifacts.video.player.loopOff");
}

function handleKeydown(event: KeyboardEvent): void {
	keyboardControl = event.target !== playerEl;
	showControls();
	if (event.key === "Escape" && popupOpen) {
		event.preventDefault();
		event.stopPropagation();
		popupOpen = false;
		popupTrigger?.focus();
		return;
	}
	if (
		event.target instanceof HTMLInputElement &&
		event.target.classList.contains("range") &&
		[
			"ArrowLeft",
			"ArrowRight",
			"ArrowUp",
			"ArrowDown",
			"Home",
			"End",
			"PageUp",
			"PageDown",
		].includes(event.key)
	)
		return;
	// A focused control keeps its own activation keys: Enter AND Space. Eating
	// Space here used to press Fullscreen and play the clip at once, because
	// `preventDefault()` stops the button's own activation but not ours.
	if (
		event.target instanceof HTMLElement &&
		event.target.tagName === "BUTTON" &&
		(event.key === "Enter" || event.key === " " || event.key === "Spacebar")
	) {
		return;
	}
	const key = event.key;
	const handled = () => event.preventDefault();
	switch (key) {
		case " ":
		case "Spacebar":
			handled();
			void togglePlay();
			return;
		case "ArrowLeft":
			handled();
			seek(event.shiftKey ? -5 : -1);
			return;
		case "ArrowRight":
			handled();
			seek(event.shiftKey ? 5 : 1);
			return;
		case "ArrowUp":
			handled();
			changeVolume(0.1);
			return;
		case "ArrowDown":
			handled();
			changeVolume(-0.1);
			return;
		default:
			break;
	}
	switch (key.toLowerCase()) {
		case "m":
			handled();
			toggleMute();
			return;
		case "l":
			handled();
			toggleLoop();
			return;
		case "f":
			handled();
			void toggleFullscreen();
			return;
		default:
			return;
	}
}

// Another clip (Another, a restore): the old one is not playing any more, and
// the new one starts on its poster and at 0:00.
$effect(() => {
	void fileId;
	playing = false;
	positionMs = 0;
	durationMs = 0;
	bufferedMs = 0;
	releasePlayback(self);
});

// While the clip plays, its own clock drives the bar every frame: the thumb
// never waits for the next `timeupdate` or a re-render ordering, and it cannot
// be left behind by a transient event.
$effect(() => {
	if (!playing) return;
	let frame = requestAnimationFrame(function tick() {
		syncTime({ fromClock: true });
		frame = requestAnimationFrame(tick);
	});
	return () => cancelAnimationFrame(frame);
});

// The document's fullscreen element can change behind the button's back (Escape,
// another element): the button's word and icon follow it.
$effect(() => {
	const el = playerEl;
	const sync = () => {
		isFullscreen = el !== null && document.fullscreenElement === el;
	};
	document.addEventListener("fullscreenchange", sync);
	sync();
	return () => document.removeEventListener("fullscreenchange", sync);
});

// Leaving the chat (the card's page or the panel unmounts): stop the clip and
// let go of playback. A fresh mount starts on its poster, never looping by
// itself.
$effect(() => {
	return () => {
		videoEl?.pause();
		releasePlayback(self);
	};
});

const src = $derived(videoFileUrl(fileId, { conversationId }));
const poster = $derived(
	videoFileUrl(posterFileId, { variant: "poster", conversationId }),
);
</script>

<svelte:window onpointerup={() => adjusting = false} onpointercancel={() => adjusting = false}
	onpointerdown={dismissSetting} onfocusin={dismissSetting} />

<!-- The player is one labelled group and one Tab stop: a press on the clip
     focuses it, so the keyboard map works straight after a click, while a button
     inside it keeps its own focus and its own Enter/Space. Tab still leaves it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<div
	bind:this={playerEl}
	class="video-player"
	class:is-playing={playing}
	data-testid={testId}
	role="group"
	tabindex="0"
	aria-label={$t('artifacts.video.player.label', { title })}
	aria-describedby={helpId}
	onkeydown={handleKeydown}
	onpointerdowncapture={onPlayerPointerDown}
	onpointermove={onPointerMove}
	onpointerleave={() => { hovering = false; showControls(); }}
	onfocusin={(event) => {
		keyboardControl = event.target instanceof HTMLElement && event.target !== playerEl && event.target.matches(':focus-visible') && !adjusting;
		showControls();
	}}
	onfocusout={() => keyboardControl = false}
>
	<video
		bind:this={videoEl}
		class="video-player-media"
		data-testid="video-player-media"
		{src}
		{poster}
		loop={loop}
		muted={muted}
		playsinline
		preload="metadata"
		aria-label={title}
		onpointerdown={focusPlayer}
		onvolumechange={syncVolume}
		onplay={handlePlay}
		onpause={handlePause}
		onended={handleEnded}
		onloadedmetadata={() => { if (videoEl) videoEl.playbackRate = speed; syncTime({ force: true }); onMediaReady?.(); }}
		onerror={onMediaError}
		ondurationchange={() => syncTime()}
		ontimeupdate={() => syncTime()}
		onprogress={() => syncTime()}
		onseeked={() => syncTime({ force: true })}
		onclick={handleClick}
		ondblclick={handleDoubleClick}
	></video>
	<div class="video-player-controls" class:controls-hidden={controlsHidden}>
		<!-- With the controls visible, a click or a drag seeks, the browser's
		     own range input carries the touch/keyboard behaviour, and the track
		     under it shows the position and the buffered range. -->
		<div
			class="video-player-scrubber"
			data-testid="video-player-scrubber-row"
			style:--played="{playedPercent}%"
			style:--buffered="{bufferedPercent}%"
		>
			<div class="video-player-slider">
				<div class="video-player-track" aria-hidden="true">
					<span class="video-player-buffered" data-testid="video-player-buffered"
					></span>
					<span class="video-player-played" data-testid="video-player-played"
					></span>
				</div>
				<span class="video-player-thumb" aria-hidden="true"></span>
				<input
					class="video-player-range"
					type="range"
					min="0"
					max={durationSeconds}
					step="0.01"
					value={currentSeconds}
					disabled={durationMs <= 0}
					aria-label={$t('artifacts.video.player.position')}
					aria-valuetext={positionText}
					data-testid="video-player-scrubber"
					oninput={handleScrub}
				/>
			</div>
			<span class="video-player-time" data-testid="video-player-time" aria-hidden="true"
				>{positionLabel} / {durationLabel}</span
			>
		</div>
		<div class="video-player-buttons">
			<button
				type="button"
				class="btn-icon btn-touch"
				data-testid="video-player-toggle"
				aria-label={playing
					? $t('artifacts.video.player.pause')
					: $t('artifacts.video.player.play')}
				onclick={() => void togglePlay()}
			>
				{#if playing}
					<Pause size={16} strokeWidth={2} aria-hidden="true" />
				{:else}
					<Play size={16} strokeWidth={2} aria-hidden="true" />
				{/if}
			</button>
			<button
				type="button"
				class="btn-icon btn-touch"
				class:is-on={loop}
				data-testid="video-player-loop"
				aria-label={$t('artifacts.video.player.loop')}
				aria-pressed={loop}
				onclick={() => toggleLoop()}
			>
				{#if loop}
					<Repeat size={16} strokeWidth={2} aria-hidden="true" />
				{:else}
					<RepeatOff size={16} strokeWidth={2} aria-hidden="true" />
				{/if}
			</button>
			{#each settings as kind (kind)}
				<button type="button" class="btn-icon btn-touch" data-testid={'video-player-' + kind + '-button'}
					aria-label={$t(kind === 'speed' ? 'artifacts.video.player.speed' : 'artifacts.video.player.volume')}
					aria-expanded={popupOpen && setting === kind} aria-controls={helpId + '-settings'}
					onclick={(event) => toggleSetting(kind, event.currentTarget)}>
					{#if kind === 'speed'}
						<Gauge size={16} aria-hidden="true" />
					{:else if muted}
						<VolumeX size={16} aria-hidden="true" />
					{:else}
						<Volume2 size={16} aria-hidden="true" />
					{/if}
				</button>
			{/each}
			<div bind:this={popup} class="popover-surface video-setting-popup" id={helpId + '-settings'}
				role="group" aria-label={$t(setting === 'speed' ? 'artifacts.video.player.speed' : 'artifacts.video.player.volume')}
				hidden={!popupOpen} inert={!popupOpen} aria-hidden={!popupOpen}
				style:--trigger-x={popupAnchor + 'px'}>
				{#if setting === 'speed'}
					<span >{$t('artifacts.video.player.speed')}</span>
					<span aria-hidden="true">{speedLabel}</span>
					<input type="range" class="range range--touch" min="0" max={rates.length - 1} step="1"
						value={rates.indexOf(speed)} aria-label={$t('artifacts.video.player.speed')} aria-valuetext={speedLabel}
						oninput={(event) => {
							speed = rates[event.currentTarget.valueAsNumber];
							if (videoEl) videoEl.playbackRate = speed;
						}} />
				{:else}
					<span >{$t('artifacts.video.player.volume')}</span>
					<span aria-hidden="true">{volumePercent}%</span>
					<div class="video-volume-level">
						<button class="btn-icon btn-touch" type="button" class:is-on={muted}
							data-testid="video-player-mute" aria-label={$t('artifacts.video.player.mute')}
							aria-pressed={muted} onclick={toggleMute}><VolumeX size={16} aria-hidden="true" /></button>
						<input type="range" class="range range--touch min-w-0 flex-1" min="0" max="100" step="5"
							value={volumePercent} aria-label={$t('artifacts.video.player.volume')} aria-valuetext={volumePercent + '%'}
							oninput={(event) => setVolume(event.currentTarget.valueAsNumber / 100)} />
					</div>
				{/if}
			</div>
			<span class="video-player-grow"></span>
			<button
				type="button"
				class="btn-icon btn-touch"
				data-testid="video-player-fullscreen"
				aria-label={isFullscreen
					? $t('artifacts.video.player.exitFullscreen')
					: $t('artifacts.video.player.fullscreen')}
				onclick={() => void toggleFullscreen()}
			>
				{#if isFullscreen}
					<Minimize2 size={16} strokeWidth={2} aria-hidden="true" />
				{:else}
					<Maximize2 size={16} strokeWidth={2} aria-hidden="true" />
				{/if}
			</button>
		</div>
	</div>
	<span class="sr-only" role="status" aria-atomic="true" data-testid="video-player-status"
		>{announcement}</span
	>
	<span class="sr-only" id={helpId}>{$t('artifacts.video.player.keys')}</span>
</div>

<style>
	.video-player {
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: inherit;
		background: var(--surface-elevated);
	}

	/* The focus ring is the player's, shown while the player itself or one of its
	   controls has the keyboard; Tab still leaves it. */
	.video-player:focus-visible {
		outline: none;
	}

	.video-player:focus-within {
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.video-player-media {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: var(--surface-elevated);
		cursor: pointer;
	}

	.video-player-controls {
		position: absolute;
		inset: auto 0 0 0;
		display: flex;
		flex-direction: column;
		gap: 0;
		padding: var(--space-xs) var(--space-sm);
		background: var(--surface-elevated);
		border-top: 1px solid var(--border-default);
	}

	.controls-hidden {
		opacity: 0;
		pointer-events: none;
	}

	.controls-hidden .video-player-range {
		pointer-events: none;
	}

	/* The fullscreen element owns the flyout, so its controls stay in the top layer. */
	.video-setting-popup {
		--popup-width: min(13rem, calc(100% - 8px));
		position: absolute;
		z-index: 1;
		inset-block-end: calc(100% + var(--space-xs));
		left: clamp(4px, calc(var(--trigger-x) - var(--popup-width) / 2), calc(100% - var(--popup-width) - 4px));
		width: var(--popup-width);
		display: grid;
		grid-template-columns: minmax(0, 1fr) max-content;
		align-items: center;
		padding: var(--space-xs) var(--space-sm);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
		transition: opacity var(--duration-micro) var(--ease-out),
			transform var(--duration-micro) var(--ease-out),
			display var(--duration-micro) allow-discrete;
	}

	.video-setting-popup[hidden] {
		display: none;
		opacity: 0;
		transform: translateY(3px);
	}

	@starting-style {
		.video-setting-popup:not([hidden]) {
			opacity: 0;
			transform: translateY(3px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.video-setting-popup {
			transition: none;
		}
	}

	.video-setting-popup > input,
	.video-volume-level {
		grid-column: 1 / -1;
	}

	.video-volume-level {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
	}


	.video-player-scrubber {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
	}

	.video-player-slider {
		position: relative;
		display: flex;
		align-items: center;
		flex: 1 1 auto;
		min-width: 0;
		height: 1.5rem;
	}

	/* The seek bar. The buffered stretch is the quiet layer under the
	   played one; the thumb sits on the playhead. */
	.video-player-track {
		position: relative;
		width: 100%;
		height: 4px;
		overflow: hidden;
		border-radius: var(--radius-full);
		background: color-mix(in srgb, var(--text-muted) 30%, transparent);
		box-shadow: 0 0 0 1px color-mix(in srgb, var(--surface-page) 55%, transparent);
	}

	.video-player-buffered,
	.video-player-played {
		position: absolute;
		inset-block: 0;
		left: 0;
	}

	.video-player-buffered {
		width: var(--buffered, 0%);
		background: color-mix(in srgb, var(--text-muted) 55%, transparent);
	}

	.video-player-played {
		width: var(--played, 0%);
		background: var(--accent);
	}

	.video-player-thumb {
		position: absolute;
		top: 50%;
		left: var(--played, 0%);
		width: 0.625rem;
		height: 0.625rem;
		border-radius: var(--radius-full);
		background: var(--accent);
		box-shadow: var(--shadow-sm);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	/* The browser's range input is the hit area: 44 px tall on every pointer so a
	   phone gets a real target, transparent so the track above draws. Its own
	   arrows/Home/End work natively; the player's map intercepts ←/→ first. */
	.video-player-range {
		position: absolute;
		top: 50%;
		right: 0;
		left: 0;
		width: 100%;
		height: 44px;
		margin: 0;
		padding: 0;
		background: transparent;
		opacity: 0;
		appearance: none;
		cursor: pointer;
		pointer-events: auto;
		touch-action: none;
		transform: translateY(-50%);
	}

	.video-player-range:disabled {
		cursor: default;
	}

	.video-player-slider:has(.video-player-range:focus-visible) .video-player-track {
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.video-player-time {
		flex: 0 0 auto;
		padding-inline: var(--space-xs);
		color: var(--text-primary);
		font-family: var(--font-sans);
		font-size: 0.6875rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.video-player-buttons {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.375rem;
		min-width: 0;
	}

	.video-player-grow {
		flex: 1 1 auto;
	}

	/* Preserve the full touch targets in narrow portrait cards. */
	@media (max-width: 767px), (pointer: coarse) {
		.video-player-controls {
			padding-inline: 0;
		}

		.video-player-buttons {
			gap: 0;
		}
	}
</style>
