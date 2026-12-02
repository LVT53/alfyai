<script lang="ts">
import {
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Maximize2,
	X,
} from "@lucide/svelte";
import { fly } from "svelte/transition";
import {
	INTERNAL_ACTION_PREFIX,
	isAllowedActionDestination,
} from "$lib/campaign-action-destinations";
import type {
	Campaign,
	CampaignLocale,
	CampaignSetupControl,
	CampaignSlide,
} from "$lib/client/api/campaigns";
import {
	type ImageLightboxComponent,
	loadImageLightbox,
} from "$lib/components/chat/image-lightbox-loader";
import type { LightboxImage } from "$lib/components/chat/ImageLightbox.svelte";
import {
	deregisterDialog,
	isTopmostDialog,
	registerDialog,
} from "$lib/components/ui/DialogShell.svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import type { ModelId, UserModelPreference } from "$lib/model-types";
import { replayEarlyImageEvent } from "$lib/utils/early-image-event";
import { focusTrap } from "$lib/utils/focus-trap";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
} from "$lib/utils/motion";
import {
	getPersonalityProfileDisplayDescription,
	getPersonalityProfileDisplayName,
	type PersonalityProfileLabelSource,
} from "$lib/utils/personality-profile-labels";

type Theme = "system" | "light" | "dark";
type UiLanguage = "en" | "hu";
const slideFly = reducedMotionAware(fly);

type SetupPreferences = {
	availableModels: Array<{ id: ModelId; displayName: string }>;
	effectiveModel: ModelId;
	systemDefaultModel?: ModelId;
	selectedModel: UserModelPreference;
	selectedTheme: Theme;
	selectedUiLanguage: UiLanguage;
	personalityProfiles?: Array<PersonalityProfileLabelSource & { id: string }>;
	selectedPersonalityId?: string | null;
	onChangeUiLanguage: (language: UiLanguage) => void | Promise<void>;
	onChangeTheme: (theme: Theme) => void | Promise<void>;
	onChangeModel: (model: UserModelPreference) => void | Promise<void>;
	onChangePersonality?: (id: string | null) => void | Promise<void>;
};

let {
	campaign = null,
	locale = "en",
	preview = false,
	inline = false,
	slideIndex = 0,
	previewVariant = null,
	setupPreferences = undefined,
	onSlideChange,
	onSlideView,
	onClose,
	onFinish,
	onInternalAction,
}: {
	campaign?: Campaign | null;
	locale?: CampaignLocale;
	preview?: boolean;
	inline?: boolean;
	slideIndex?: number;
	/**
	 * Forces one screenshot variant instead of letting the viewport pick it.
	 * The admin editor's device toggle narrows a column inside a desktop
	 * window, which the `<source media>` below cannot see — without this the
	 * mobile crop is unpreviewable. Left null everywhere else.
	 */
	previewVariant?: "desktop" | "mobile" | null;
	setupPreferences?: SetupPreferences;
	onSlideChange?: (index: number) => void;
	onSlideView?: (slide: CampaignSlide, index: number) => void;
	onClose?: () => void;
	onFinish?: () => void;
	onInternalAction?: (action: string) => void;
} = $props();

let localSlideIndex = $state(0);
let direction = $state(1);
let slidePane = $state<HTMLDivElement | null>(null);
let picture = $state<HTMLImageElement | null>(null);
let enlargeButton = $state<HTMLButtonElement | null>(null);
let Lightbox = $state<ImageLightboxComponent | null>(null);
let lightboxImage = $state<LightboxImage | null>(null);
let openingKey = $state<string | null>(null);
let styleMenuOpen = $state(false);
let styleMenuTrigger = $state<HTMLButtonElement | null>(null);
let selectedStyle = $derived(
	setupPreferences?.personalityProfiles?.find(
		(profile) => profile.id === setupPreferences?.selectedPersonalityId,
	),
);
let touchOrigin: { x: number; y: number } | null = null;
const setupId = $props.id();

let initialFocusRef = $state<HTMLButtonElement | null>(null);
const dialogId = Symbol("campaign-modal");

$effect(() => {
	localSlideIndex = slideIndex;
});

let slides = $derived(
	[...(campaign?.slides ?? [])].sort(
		(a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
	),
);
let safeSlideIndex = $derived(
	Math.min(Math.max(localSlideIndex, 0), Math.max(slides.length - 1, 0)),
);
let currentSlide = $derived(slides[safeSlideIndex] ?? null);
let isFinalSlide = $derived(safeSlideIndex >= slides.length - 1);
let isSetupSlide = $derived(
	Boolean(
		currentSlide &&
			campaign?.type === "first_run_onboarding" &&
			(currentSlide.layoutType ?? currentSlide.kind ?? currentSlide.type) ===
				"setup",
	),
);
let enabledSetupControls = $derived<CampaignSetupControl[]>(
	currentSlide?.setupControls ?? [],
);
let showSetupControls = $derived(
	Boolean(isSetupSlide && setupPreferences && enabledSetupControls.length > 0),
);
let systemDefaultModel = $derived(
	setupPreferences?.systemDefaultModel ?? setupPreferences?.effectiveModel,
);
let systemDefaultModelDisplayName = $derived(
	setupPreferences?.availableModels.find(
		(model) => model.id === systemDefaultModel,
	)?.displayName ??
		systemDefaultModel ??
		"",
);
let explicitModelOptions = $derived(
	setupPreferences?.availableModels.filter(
		(model) => model.id !== systemDefaultModel,
	) ?? [],
);
let storedActionDestination = $derived(
	currentSlide?.actionDestination || currentSlide?.actionUrl || "",
);
/**
 * The destination is admin-authored data that becomes a navigation target for
 * every user, so it is checked against the shared allow-list here as well as
 * at publish time. A row that is not on the list — an older campaign, a value
 * written straight into the database — renders the action button inert rather
 * than putting the raw string into an `href`.
 */
let currentActionDestination = $derived(
	isAllowedActionDestination(storedActionDestination)
		? storedActionDestination
		: "",
);
let isInternalAction = $derived(
	currentActionDestination.startsWith(INTERNAL_ACTION_PREFIX),
);
let currentDesktopImageUrl = $derived(assetUrl(currentSlide, "desktop"));
let currentMobileImageUrl = $derived(assetUrl(currentSlide, "mobile"));
let forcedImageUrl = $derived(
	previewVariant === "mobile"
		? currentMobileImageUrl || currentDesktopImageUrl
		: previewVariant === "desktop"
			? currentDesktopImageUrl || currentMobileImageUrl
			: "",
);
let currentImageKey = $derived(
	currentSlide
		? `${currentSlide.id ?? safeSlideIndex}:${previewVariant ?? "auto"}:${currentDesktopImageUrl}:${currentMobileImageUrl}`
		: "",
);
let settledImageKey = $state("");
let failedImageKey = $state("");
let trackedImageKey = $state("");
const preloadedImageUrls = new Set<string>();
const preloadedImages: HTMLImageElement[] = [];

$effect(() => {
	if (!currentSlide || preview) return;
	onSlideView?.(currentSlide, safeSlideIndex);
});

$effect(() => {
	if (currentImageKey === trackedImageKey) return;
	trackedImageKey = currentImageKey;
	settledImageKey = "";
	failedImageKey = "";
});

$effect(() => {
	const nextSlide = slides[safeSlideIndex + 1] ?? null;
	preloadCampaignImage(assetUrl(nextSlide, "desktop"));
	preloadCampaignImage(assetUrl(nextSlide, "mobile"));
});

function localized(
	slide: CampaignSlide | null,
	field: "title" | "body" | "alt" | "actionLabel",
) {
	if (!slide) return "";
	const suffix = locale === "hu" ? "Hu" : "En";
	const fallbackSuffix = locale === "hu" ? "En" : "Hu";
	const objectField = field === "alt" ? "altText" : field;
	const localizedObject = slide[objectField as keyof CampaignSlide] as
		| Partial<Record<CampaignLocale, string | null>>
		| null
		| undefined;
	return (
		localizedObject?.[locale] ??
		localizedObject?.[locale === "hu" ? "en" : "hu"] ??
		(slide[`${field}${suffix}` as keyof CampaignSlide] as
			| string
			| null
			| undefined) ??
		(slide[`${field}${fallbackSuffix}` as keyof CampaignSlide] as
			| string
			| null
			| undefined) ??
		""
	);
}

function assetUrl(
	slide: CampaignSlide | null,
	preferredVariant: "desktop" | "mobile" = "desktop",
) {
	if (!slide) return "";
	const primary =
		preferredVariant === "desktop" ? slide.desktopAsset : slide.mobileAsset;
	const fallback =
		preferredVariant === "desktop" ? slide.mobileAsset : slide.desktopAsset;
	const asset =
		primary?.url ??
		fallback?.url ??
		slide.assets?.find((candidate) => candidate.variant === preferredVariant)
			?.url ??
		slide.assets?.[0]?.url;
	if (asset) return asset;
	const assetId =
		(preferredVariant === "desktop"
			? (slide.desktopCropAssetId ??
				slide.desktopAssetId ??
				slide.desktopAsset?.id)
			: (slide.mobileCropAssetId ??
				slide.mobileAssetId ??
				slide.mobileAsset?.id)) ??
		(preferredVariant === "desktop"
			? (slide.mobileCropAssetId ??
				slide.mobileAssetId ??
				slide.mobileAsset?.id)
			: (slide.desktopCropAssetId ??
				slide.desktopAssetId ??
				slide.desktopAsset?.id)) ??
		slide.assets?.find((candidate) => candidate.variant === preferredVariant)
			?.id ??
		slide.assets?.[0]?.id;
	return assetId
		? `/api/campaign-assets/${encodeURIComponent(assetId)}/content`
		: "";
}

function markImageSettled(key: string, failed = false) {
	if (key !== currentImageKey) return;
	settledImageKey = key;
	failedImageKey = failed ? key : "";
}

function preloadCampaignImage(url: string) {
	if (!url || preloadedImageUrls.has(url) || typeof Image === "undefined")
		return;
	preloadedImageUrls.add(url);
	const image = new Image();
	image.src = url;
	preloadedImages.push(image);
}

function goTo(index: number) {
	const next = Math.min(Math.max(index, 0), slides.length - 1);
	if (next < 0 || next === safeSlideIndex) return;
	direction = Math.sign(next - safeSlideIndex);
	localSlideIndex = next;
	slidePane?.scrollTo?.({ top: 0 });
	onSlideChange?.(next);
}

function handleKeydown(event: KeyboardEvent) {
	if (
		inline ||
		!isTopmostDialog(dialogId) ||
		event.defaultPrevented ||
		event.altKey ||
		event.ctrlKey ||
		event.metaKey ||
		(event.target instanceof HTMLElement &&
			event.target.closest(
				"select, input, textarea, [contenteditable], [role=menu]",
			))
	)
		return;
	if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
	event.preventDefault();
	goTo(safeSlideIndex + (event.key === "ArrowRight" ? 1 : -1));
}

function startSwipe(event: PointerEvent) {
	if (event.pointerType !== "touch") return;
	touchOrigin = event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
}

function trackSwipe(node: HTMLElement) {
	if (inline) return;
	const cancel = () => (touchOrigin = null);
	node.addEventListener("pointerdown", startSwipe);
	node.addEventListener("pointerup", endSwipe);
	node.addEventListener("pointercancel", cancel);
	return () => {
		node.removeEventListener("pointerdown", startSwipe);
		node.removeEventListener("pointerup", endSwipe);
		node.removeEventListener("pointercancel", cancel);
	};
}

function endSwipe(event: PointerEvent) {
	const origin = touchOrigin;
	touchOrigin = null;
	if (!origin || event.pointerType !== "touch") return;
	const x = event.clientX - origin.x;
	const y = event.clientY - origin.y;
	if (Math.abs(x) >= 55 && Math.abs(x) > Math.abs(y) * 1.4) {
		goTo(safeSlideIndex + (x < 0 ? 1 : -1));
	}
}

async function enlargePicture() {
	const image = picture;
	const src = image?.currentSrc || image?.src;
	const key = currentImageKey;
	if (!image || !src || !image.naturalWidth || openingKey === key) return;
	openingKey = key;
	try {
		const Viewer = await loadImageLightbox();
		if (currentImageKey !== key || picture !== image || !image.isConnected)
			return;
		enlargeButton?.focus({ preventScroll: true });
		Lightbox = Viewer;
		lightboxImage = {
			src,
			alt: image.alt,
			caption: localized(currentSlide, "title"),
			width: image.naturalWidth,
			height: image.naturalHeight,
		};
	} catch {
		// If a deployment replaced the chunk, the shared loader can retry.
	} finally {
		if (openingKey === key) openingKey = null;
	}
}

function hasSetupControl(control: CampaignSetupControl) {
	return enabledSetupControls.includes(control);
}

function selectPersonality(id: string | null) {
	styleMenuOpen = false;
	void setupPreferences?.onChangePersonality?.(id);
}

function handleModelSelect(event: Event) {
	const value = (event.currentTarget as HTMLSelectElement).value;
	void setupPreferences?.onChangeModel(
		value ? (value as UserModelPreference) : null,
	);
}

// A slide's internal action opens a dialog of its own on top of this one (the
// ChatGPT import modal). This modal is not a DialogShell, but it joins the same
// open-dialog stack, so Escape and the Tab trap belong to whichever layer is on
// top. Without the gate an Escape meant for the dialog above would also close
// the campaign underneath it. The inline preview is not a dialog and stays off
// the stack.
$effect(() => {
	if (inline) return;
	registerDialog(dialogId);
	return () => deregisterDialog(dialogId);
});

// Tab/Shift+Tab wrapping, the pull-back of focus that has left the dialog and
// the topmost-only gate are the shared utility's (src/lib/utils/focus-trap.ts).
// Only what belongs to this modal stays here: Escape dismisses the campaign, the
// close button takes the first focus, and focus goes back to whatever opened
// the announcement once it is removed.
const campaignFocusTrap = focusTrap({
	isTopmost: () => isTopmostDialog(dialogId),
	onEscape: (event) => {
		event.preventDefault();
		onClose?.();
	},
	focus: { target: () => initialFocusRef },
	restoreFocusOnCleanup: true,
});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class:layer={!inline} class:campaign-inline={inline}>
	<div class:layer-stage={!inline}>
		{#if !inline}<div class="scrim"></div>{/if}
		<section
			class="dialog dialog--flush campaign-dialog"
			class:preview-mobile={inline && previewVariant === 'mobile'}
			role={!inline ? 'dialog' : undefined}
			aria-modal={!inline ? 'true' : undefined}
			inert={lightboxImage !== null}
			aria-label={preview ? $t('campaignModal.previewLabel') : $t('campaignModal.label')}
			{@attach inline ? undefined : campaignFocusTrap}
		>
			<header class="dialog-head">
				<h2 class="campaign-name">{campaign?.name || $t('campaignModal.untitled')}</h2>
				{#if !inline}
					<button
						bind:this={initialFocusRef}
						type="button"
						class="btn-icon"
						aria-label={$t('common.close')}
						title={$t('common.close')}
						onclick={() => onClose?.()}
					>
						<X size={20} aria-hidden="true" />
					</button>
				{/if}
			</header>

			{#if currentSlide}
				<p class="sr-only" aria-live="polite">
					{$t('campaignModal.progressSlide', { current: safeSlideIndex + 1, total: slides.length })}: {localized(currentSlide, 'title')}
				</p>
				<div
					class="campaign-pane"
					bind:this={slidePane}
					{@attach trackSwipe}
				>
					{#key safeSlideIndex}
						<article in:slideFly={{ x: direction * 18, duration: MOTION_DURATION.standard, easing: MOTION_EASE.out }}>
							{#if currentDesktopImageUrl || currentMobileImageUrl}
								<div class="campaign-image-frame" aria-busy={settledImageKey !== currentImageKey}>
									{#key currentImageKey}
										{@const imageKey = currentImageKey}
										<picture class:loaded={settledImageKey === imageKey}>
											{#if currentMobileImageUrl && !previewVariant}
												<source media="(max-width: 640px)" srcset={currentMobileImageUrl} />
											{/if}
											<img
												bind:this={picture}
												use:replayEarlyImageEvent
												src={forcedImageUrl || currentDesktopImageUrl || currentMobileImageUrl}
												alt={localized(currentSlide, 'alt')}
												draggable="false"
												onload={() => markImageSettled(imageKey)}
												onerror={() => markImageSettled(imageKey, true)}
											/>
										</picture>
									{/key}
									<button
										bind:this={enlargeButton}
										type="button"
										class="campaign-enlarge"
										aria-label={$t('campaignModal.enlarge')}
										title={$t('campaignModal.enlarge')}
										disabled={settledImageKey !== currentImageKey || failedImageKey === currentImageKey}
										onclick={enlargePicture}
									>
										<span><Maximize2 size={18} aria-hidden="true" /></span>
									</button>
								</div>
							{/if}

							<div class="campaign-copy">
								<h3 class="campaign-slide-title">{localized(currentSlide, 'title')}</h3>
								<p>{localized(currentSlide, 'body')}</p>
								{#if localized(currentSlide, 'actionLabel')}
									{#if isInternalAction}
										<button
											type="button"
											class="btn-secondary campaign-action-link"
											disabled={preview}
											onclick={() => {
												if (preview) return;
												onInternalAction?.(currentActionDestination.slice(INTERNAL_ACTION_PREFIX.length));
											}}
										>{localized(currentSlide, 'actionLabel')}</button>
									{:else}
										<a
											class="btn-secondary campaign-action-link"
											href={currentActionDestination || '#'}
											aria-disabled={preview || !currentActionDestination}
											onclick={(event) => {
												if (preview || !currentActionDestination) event.preventDefault();
											}}
										>{localized(currentSlide, 'actionLabel')}</a>
									{/if}
								{/if}

								{#if showSetupControls && setupPreferences}
									{@render setupRows(setupPreferences)}
								{/if}
							</div>
						</article>
					{/key}
				</div>

				<footer class="campaign-footer">
					<button
						type="button"
						class="btn-ghost campaign-back"
						disabled={safeSlideIndex === 0}
						onclick={() => goTo(safeSlideIndex - 1)}
					>
						<ChevronLeft size={16} aria-hidden="true" />
						{$t('campaignModal.back')}
					</button>
					<nav class="step-dots" aria-label={$t('campaignModal.progressLabel')}>
						{#each slides as slide, index (slide.id)}
							<button
								type="button"
								class="step-dot"
								aria-label={$t('campaignModal.progressSlide', { current: index + 1, total: slides.length })}
								aria-current={index === safeSlideIndex ? 'true' : undefined}
								onclick={() => goTo(index)}
							></button>
						{/each}
					</nav>
					<button
						type="button"
						class="btn-primary campaign-next"
						onclick={() => isFinalSlide ? onFinish?.() : goTo(safeSlideIndex + 1)}
					>
						{isFinalSlide ? $t('campaignModal.finish') : $t('campaignModal.next')}
						{#if !isFinalSlide}<ChevronRight size={16} aria-hidden="true" />{/if}
					</button>
				</footer>
			{:else}
				<div class="px-lg py-xl text-sm text-text-muted">
					{$t('campaignModal.empty')}
				</div>
			{/if}
		</section>
	</div>
</div>

{#if Lightbox}
	<Lightbox
		images={lightboxImage ? [lightboxImage] : []}
		index={lightboxImage ? 0 : null}
		origin={picture}
		presentation="slide"
		onClose={() => (lightboxImage = null)}
	/>
{/if}

{#snippet setupRows(preferences: SetupPreferences)}
	<div class="campaign-setup" role="group" aria-label={$t('campaignModal.setup.label')}>
		{#if hasSetupControl('ui_language')}
			<div class="setting setting--center setting--stack">
				<div class="setting-text">
					<div class="setting-label" id={setupId + '-language'}>{$t('campaignModal.setup.language')}</div>
					<div class="setting-help">{$t('campaignModal.setup.languageHelp')}</div>
				</div>
				<div class="setting-control">
					<div class="seg" role="group" aria-labelledby={setupId + '-language'}>
						{#each [{ value: 'en' as const, label: $t('english') }, { value: 'hu' as const, label: $t('hungarian') }] as language (language.value)}
							<button
								type="button"
								class="seg-option"
								aria-pressed={preferences.selectedUiLanguage === language.value}
								onclick={() => preferences.onChangeUiLanguage(language.value)}
							>{language.label}</button>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		{#if hasSetupControl('theme')}
			<div class="setting setting--center setting--stack">
				<div class="setting-text">
					<div class="setting-label" id={setupId + '-theme'}>{$t('settings_appearance')}</div>
					<div class="setting-help">{$t('campaignModal.setup.appearanceHelp')}</div>
				</div>
				<div class="setting-control">
					<div class="seg" role="group" aria-labelledby={setupId + '-theme'}>
						{#each [
							{ value: 'system' as const, label: $t('settings_system') },
							{ value: 'light' as const, label: $t('settings_light') },
							{ value: 'dark' as const, label: $t('settings_dark') },
						] as theme (theme.value)}
							<button
								type="button"
								class="seg-option"
								aria-pressed={preferences.selectedTheme === theme.value}
								onclick={() => preferences.onChangeTheme(theme.value)}
							>{theme.label}</button>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		{#if hasSetupControl('model_default')}
			<label class="setting setting--center setting--stack">
				<span class="setting-label">{$t('settings_defaultModel')}</span>
				<span class="setting-control">
					<span class="select">
						<select
							value={preferences.selectedModel ?? ''}
							onchange={handleModelSelect}
							title={$t('settings.systemDefaultModelResolved', { model: systemDefaultModelDisplayName })}
						>
							<option value="">{$t('settings.systemDefaultModel')} · {systemDefaultModelDisplayName}</option>
							{#each explicitModelOptions as model (model.id)}
								<option value={model.id}>{model.displayName}</option>
							{/each}
						</select>
						<ChevronDown size={16} aria-hidden="true" />
					</span>
				</span>
			</label>
		{/if}

		{#if hasSetupControl('ai_style')}
			<div class="setting setting--center setting--stack">
				<div class="setting-text">
					<div class="setting-label" id={setupId + '-style'}>{$t('settings_conversationStyle')}</div>
					<div class="setting-help">{$t('campaignModal.setup.styleHelp')}</div>
				</div>
				<div class="setting-control">
					<button
						bind:this={styleMenuTrigger}
						type="button"
						class="input campaign-style-trigger"
						aria-haspopup="menu"
						aria-expanded={styleMenuOpen}
						aria-labelledby={setupId + '-style ' + setupId + '-style-value'}
						onclick={() => (styleMenuOpen = !styleMenuOpen)}
					>
						<span class="btn-label" id={setupId + '-style-value'}>
							{selectedStyle ? getPersonalityProfileDisplayName(selectedStyle, $t) : $t('composerTools.defaultStyle')}
						</span>
						<ChevronDown size={16} aria-hidden="true" />
					</button>
					<Menu
						open={styleMenuOpen}
						trigger={styleMenuTrigger}
						label={$t('settings_conversationStyle')}
						align="end"
						onClose={() => (styleMenuOpen = false)}
					>
						<button
							type="button"
							role="menuitemradio"
							class="menu-item"
							aria-checked={!selectedStyle}
							onclick={() => selectPersonality(null)}
						><span class="menu-text">{$t('composerTools.defaultStyle')}</span></button>
						{#each preferences.personalityProfiles ?? [] as profile (profile.id)}
							<button
								type="button"
								role="menuitemradio"
								class="menu-item"
								aria-checked={selectedStyle?.id === profile.id}
								onclick={() => selectPersonality(profile.id)}
							>
								<span class="campaign-style-option">
									<span>{getPersonalityProfileDisplayName(profile, $t)}</span>
									<span class="setting-help">{getPersonalityProfileDisplayDescription(profile, $t)}</span>
								</span>
							</button>
						{/each}
					</Menu>
				</div>
			</div>
		{/if}
	</div>
{/snippet}

<style>
	.campaign-dialog {
		--dialog-w: 760px;
		max-height: none;
	}

	.campaign-inline .campaign-dialog {
		max-width: none;
		container-type: inline-size;
	}

	.preview-mobile .campaign-image-frame {
		aspect-ratio: 9 / 16;
	}

	@container (max-width: 470px) {
		.campaign-pane {
			padding-inline: var(--space-md);
		}

		.campaign-footer {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
		}

		.campaign-back {
			display: none;
		}

		.campaign-next {
			justify-self: stretch;
		}
	}

	.campaign-name {
		margin: 0;
		color: var(--text-secondary);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.campaign-pane {
		min-height: 0;
		padding: 0 var(--space-lg);
		touch-action: pan-y;
	}

	.campaign-image-frame {
		position: relative;
		overflow: hidden;
		aspect-ratio: 16 / 10;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		background: var(--surface-elevated);
	}

	picture,
	img {
		display: block;
		width: 100%;
		height: 100%;
	}

	picture {
		opacity: 0;
		transition: opacity var(--duration-standard) var(--ease-out);
	}

	picture.loaded {
		opacity: 1;
	}

	img {
		object-fit: cover;
		object-position: top center;
		user-select: none;
	}

	.campaign-enlarge {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: end;
		justify-content: end;
		padding: 10px;
		cursor: zoom-in;
	}

	.campaign-enlarge:disabled {
		visibility: hidden;
	}

	.campaign-enlarge:focus-visible {
		outline-offset: -3px;
	}

	.campaign-enlarge span {
		display: grid;
		width: 32px;
		height: 32px;
		place-items: center;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-full);
		background-color: color-mix(in srgb, var(--surface-page) 88%, transparent);
		box-shadow: var(--shadow-sm);
		color: var(--icon-primary);
	}

	.campaign-enlarge:is(:hover, :focus-visible) span {
		background: var(--surface-page);
	}

	.campaign-copy {
		padding: var(--space-md) 0;
	}

	.campaign-slide-title {
		margin: 0 0 var(--space-sm);
		font-size: 1.25rem;
		font-weight: 700;
	}

	.campaign-copy p {
		margin: 0;
		color: var(--text-secondary);
		font-size: var(--chat-font);
		line-height: 1.55;
		white-space: pre-line;
	}

	.campaign-action-link {
		margin-top: var(--space-md);
	}

	.campaign-action-link[aria-disabled='true'] {
		opacity: 0.62;
	}

	.campaign-setup {
		--control-w: 232px;
		margin-top: var(--space-md);
	}

	.campaign-style-trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-sm);
		text-align: start;
	}

	.campaign-style-option {
		display: grid;
	}

	.campaign-footer {
		display: grid;
		grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
		align-items: center;
		gap: var(--space-sm);
		padding: var(--space-sm) var(--space-md) 12px;
		border-top: 1px solid var(--border-subtle);
	}

	.campaign-back {
		justify-self: start;
	}

	.campaign-next {
		justify-self: end;
	}

	@media (max-width: 640px) {
		.layer:has(.campaign-dialog) {
			overflow: hidden;
		}

		.layer-stage:has(.campaign-dialog) {
			height: 100%;
			min-height: 0;
			align-items: end;
			padding: 0;
		}

		.layer .campaign-dialog {
			height: calc(100dvh - max(30px, env(safe-area-inset-top)));
			max-width: none;
			padding-bottom: env(safe-area-inset-bottom);
			border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
		}

		.campaign-pane {
			flex: 1;
			overflow: hidden auto;
			overscroll-behavior: contain;
			padding: 0 var(--space-md);
		}

		.campaign-image-frame {
			aspect-ratio: auto;
			height: min(300px, 42dvh);
		}

		.campaign-setup {
			--control-w: 100%;
		}

		.campaign-footer {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
			padding: 4px var(--space-md) var(--space-md);
		}

		.campaign-back {
			display: none;
		}

		.campaign-next {
			justify-self: stretch;
		}
	}
</style>
