<script lang="ts">
// Everyday redesign — the "+" menu.
//
// The old menu was four rows: model, style, Atlas, web search, attach. Every
// other thing the composer could do was a lit icon on the bar, and the bar
// had five of them plus a bare "0". The redesign moves the rarely-reached
// controls in here (the board's Direction A menu) and leaves three on the bar
// (Direction B), so one menu now holds everything the composer can do, in the
// order it is reached for:
//
//   THIS MESSAGE   Attach file · Skills · Atlas report
//   (switches)     Thinking
//   (conversation) Model · Style
//
// Incognito used to be a third switch here (and a second copy of the same
// switch in the face's own popover). Neither exists any more: incognito
// redesign (one-way) moved arming it to a single mask button on the landing
// page, before a conversation exists, because the flag can never be turned
// back off once a conversation has it — a switch in this menu would have
// kept implying it could be.
//
// Web search used to be a fourth switch and is not one any more: the owner's
// word for it was "confusing", and the confusion was structural — a switch
// implies the thing is off, while the model grounds itself whenever a
// question needs it. Forcing a search is still one `/web` away, and the chip
// above the composer is where you see and cancel it.
//
import { onMount, type Snippet, tick } from "svelte";
import {
	Brain,
	ChevronRight,
	Cpu,
	Library,
	Orbit,
	Paperclip,
	Sparkles,
	WandSparkles,
} from "@lucide/svelte";
import ComposerSubmenu from "./ComposerSubmenu.svelte";
import ComposerSubmenuOption from "./ComposerSubmenuOption.svelte";
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import {
	buildComposerMenuRows,
	type ComposerMenuSectionId,
	groupComposerMenuRows,
	nextMenuIndex,
} from "./composer-bar";
import { spotlightTarget } from "$lib/actions/spotlight";
import Menu from "$lib/components/ui/Menu.svelte";
import { t, type I18nKey } from "$lib/i18n";
import { maxFileUploadSizeMb } from "$lib/stores/upload-limits";
import {
	getPersonalityProfileDisplayDescription,
	getPersonalityProfileDisplayName,
} from "$lib/utils/personality-profile-labels";
import {
	isPhoneViewport,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import type {
	AtlasAvailability,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";

let {
	// The "+" that opened this menu. On a desktop the menu is portalled to
	// <body> and positioned by the shared Menu. Without a trigger it opens in place,
	// which is what a bare render in a test gets.
	//
	// Named `triggerElement` rather than `anchor` because `anchor` is one of
	// Svelte's own mount options, and a prop that shadows one cannot be
	// passed by name.
	triggerElement = null,
	draftChips,
	canAttach = false,
	attachmentsEnabled = false,
	// Defaults to the server-reported limit rather than a hardcoded 100 (spec
	// section 4.3). An explicit prop still wins, which is what the tests use.
	maxUploadMb = undefined,
	onClose,
	onAttach,
	onOpenLibrary,
	personalityProfiles = [],
	selectedPersonalityId = null,
	onPersonalityChange = undefined,
	onOpenModelGuide = undefined,
	modelGuideOpen = false,
	modelName = null,
	modelIconUrl = null,
	initialOpen = null,
	atlasAvailability = null,
	atlasProfile = null,
	onAtlasProfileChange = undefined,
	// Moved in from the bar (Direction B keeps three icons out there;
	// everything else lives here).
	thinkingAvailable = false,
	thinkingOn = false,
	onToggleThinking = undefined,
	// Skills used to be reachable only by typing "$". The row says how many
	// are active so the menu is also where you find out that you have any.
	skillCount = null,
	pendingSkillName = null,
	onOpenSkills = undefined,
}: {
	triggerElement?: HTMLElement | null;
	canAttach?: boolean;
	attachmentsEnabled?: boolean;
	maxUploadMb?: number;
	draftChips?: Snippet | undefined;
	onClose?: () => void;
	onAttach?: () => void;
	onOpenLibrary?: () => void;
	personalityProfiles?: Array<{
		id: string;
		name: string;
		description: string;
	}>;
	selectedPersonalityId?: string | null;
	onPersonalityChange?: ((id: string | null) => void) | undefined;
	onOpenModelGuide?: () => void;
	modelGuideOpen?: boolean;
	modelName?: string | null;
	modelIconUrl?: string | null;
	initialOpen?: "style" | null;
	atlasAvailability?: AtlasAvailability | null;
	atlasProfile?: AtlasProfile | null;
	onAtlasProfileChange?: ((profile: AtlasProfile) => void) | undefined;
	thinkingAvailable?: boolean;
	thinkingOn?: boolean;
	onToggleThinking?: (() => void) | undefined;
	skillCount?: number | null;
	pendingSkillName?: string | null;
	onOpenSkills?: (() => void) | undefined;
} = $props();

let root = $state<HTMLDivElement | undefined>(undefined);
let activeDropdown = $state<"style" | "atlas" | null>(null);
const componentId = $props.id();
const thinkingReasonId = `${componentId}-thinking-unavailable`;
let appliedInitialOpen = $state<"style" | null>(null);
let focusedIndex = $state(-1);
let isPhone = $state(isPhoneViewport());
const rowElements = new Map<string, HTMLButtonElement>();

let styleOpen = $derived(activeDropdown === "style");
let atlasOpen = $derived(activeDropdown === "atlas");
let atlasAvailable = $derived(
	Boolean(atlasAvailability?.enabled && atlasAvailability.configured),
);
let atlasUnavailableReason = $derived(
	atlasAvailability?.reasonCode === "disabled"
		? $t("composerTools.atlasUnavailableDisabled")
		: atlasAvailability?.reasonCode === "missing_parallel"
			? $t("composerTools.atlasUnavailableParallel")
			: $t("composerTools.atlasUnavailableReason"),
);

let selectedProfile = $derived(
	personalityProfiles.find((p) => p.id === selectedPersonalityId) ?? null,
);
let rows = $derived(
	buildComposerMenuRows({
		canAttach,
		skillsEnabled: true,
		atlasVisible: Boolean(atlasAvailability),
		atlasAvailable,
		thinkingAvailable,
		personalityCount: personalityProfiles.length,
	}),
);

let sections = $derived(groupComposerMenuRows(rows));

const ATLAS_PROFILE_OPTIONS = [
	"overview",
	"in-depth",
	"exhaustive",
] as const satisfies readonly AtlasProfile[];

$effect(() => {
	if (initialOpen === appliedInitialOpen) return;
	activeDropdown = initialOpen;
	appliedInitialOpen = initialOpen;
});

function closeMenu() {
	activeDropdown = null;
	onClose?.();
}

function handleAttach() {
	onAttach?.();
	onClose?.();
}

function atlasProfileLabel(profile: AtlasProfile): string {
	if (profile === "exhaustive") return $t("composerTools.atlasExhaustive");
	if (profile === "in-depth") return $t("composerTools.atlasInDepth");
	return $t("composerTools.atlasOverview");
}

function atlasProfileDescriptionKey(profile: AtlasProfile): I18nKey {
	if (profile === "exhaustive")
		return "composerTools.atlasExhaustiveDescription";
	if (profile === "in-depth") return "composerTools.atlasInDepthDescription";
	return "composerTools.atlasOverviewDescription";
}

function atlasProfileTimeKey(profile: AtlasProfile): I18nKey {
	if (profile === "exhaustive") return "composerTools.atlasExhaustiveTime";
	if (profile === "in-depth") return "composerTools.atlasInDepthTime";
	return "composerTools.atlasOverviewTime";
}

function selectAtlasProfile(profile: AtlasProfile) {
	onAtlasProfileChange?.(profile);
	closeMenu();
}

function selectPersonality(id: string | null) {
	onPersonalityChange?.(id);
	closeMenu();
}

// Escape or a sheet's grabber: the picker goes, the menu stays, and focus is
// back on the row that opened it so the arrow keys carry on from there.
function closeSubmenu(rowId: "style" | "atlas") {
	activeDropdown = null;
	void focusRow(rowIndex(rowId));
}

// A picker is portalled beside the menu. A press on its options stays in this branch.
function isPickerTarget(target: EventTarget | null): boolean {
	return (
		target instanceof Element && Boolean(target.closest(".composer-submenu"))
	);
}

function registerRow(node: HTMLButtonElement, id: string) {
	rowElements.set(id, node);
	return {
		destroy() {
			if (rowElements.get(id) === node) rowElements.delete(id);
		},
	};
}

async function focusRow(index: number) {
	focusedIndex = index;
	await tick();
	rowElements.get(rows[index]?.id ?? "")?.focus();
}

// Roving focus: the menu owns the arrow keys, Home/End and Escape; anything
// else (Tab, typing) is left alone so the browser's own behaviour survives.
function handleMenuKeydown(event: KeyboardEvent) {
	if (event.key === "Escape") {
		// A sub-picker eats the first Escape, so the menu does not vanish out
		// from under a list you were only backing out of.
		if (activeDropdown) {
			event.preventDefault();
			event.stopPropagation();
			closeSubmenu(activeDropdown);
			return;
		}
		return; // Menu closes the main panel and restores focus
	}
	if (
		activeDropdown ||
		!(event.target instanceof Node) ||
		!root?.contains(event.target)
	)
		return;
	const next = nextMenuIndex(rows, focusedIndex, event.key, !isPhone);
	if (next === null) return;
	event.preventDefault();
	void focusRow(next);
}

function rowIndex(id: string): number {
	return rows.findIndex((row) => row.id === id);
}

onMount(() => {
	const stop = watchPhoneViewport((phone) => (isPhone = phone));
	void focusRow(0);
	return stop;
});
</script>

{#snippet switchFace(on: boolean)}
	<!-- The same 44x24 face as ui/Toggle, drawn as a span: the row itself is
	     the menuitemcheckbox, and a button inside a button is invalid. -->
	<span class="switch switch--visual" data-on={on || undefined} aria-hidden="true"></span>
{/snippet}

{#snippet sectionHeading(section: ComposerMenuSectionId)}
	<div class="menu-label" role="presentation">
		<span class="menu-heading-text">
			{#if section === 'message'}
				{$t('composerMenu.sectionMessage')}
			{:else if section === 'switches'}
				{$t('composerMenu.sectionSwitches')}
			{:else}
				{$t('composerMenu.sectionConversation')}
			{/if}
		</span>
	</div>
{/snippet}

<Menu
	open
	trigger={triggerElement}
	embedded={!isPhone && !triggerElement}
	bind:panel={root}
	label={$t('composerMenu.label')}
	onClose={closeMenu}
	onNavigate={handleMenuKeydown}
	keepOpenOnTarget={isPickerTarget}
	dismissOnPress
	covered={modelGuideOpen}
	side="above"
	class="menu--cols tools-menu"
	testId="composer-tools-menu"
	scrimTestId="composer-tools-menu-scrim"
	grabberTestId="composer-tools-menu-grabber"
>
	<div class="tools-menu__rows">
		{@render draftChips?.()}
	{#each sections as group (group.section)}
		{@render sectionHeading(group.section)}

		<div class:menu-actions-grid={group.section === 'message'} role="presentation">
		{#each group.entries as { row, index } (row.id)}
		{#if row.id === 'attach'}
			<button
				type="button"
				class="menu-item menu-item--detail"
				role="menuitem"
				tabindex={focusedIndex === index ? 0 : -1}
				use:registerRow={row.id}
				data-testid="composer-menu-attach"
				disabled={!canAttach}
				title={attachmentsEnabled ? $t('composerTools.attachFileMaxSize', { max: maxUploadMb ?? $maxFileUploadSizeMb }) : $t('composerTools.uploadsUnavailable')}
				onfocus={() => (focusedIndex = index)}
				onclick={handleAttach}
			>
				<span class="menu-icon" aria-hidden="true"><Paperclip size={16} strokeWidth={2} /></span>
				<span class="menu-text">{$t('composerTools.attachFile')}</span>
				<span class="menu-value">{$t('composerMenu.attachHint', { max: maxUploadMb ?? $maxFileUploadSizeMb })}</span>
			</button>

		{:else if row.id === 'library'}
			<button
				type="button"
				class="menu-item menu-item--detail"
				role="menuitem"
				tabindex={focusedIndex === index ? 0 : -1}
				use:registerRow={row.id}
				use:spotlightTarget={"composer.library"}
				data-testid="composer-menu-library"
				onfocus={() => (focusedIndex = index)}
				onclick={() => {
					onClose?.();
					onOpenLibrary?.();
				}}
			>
				<span class="menu-icon" aria-hidden="true"><Library size={16} strokeWidth={2} /></span>
				<span class="menu-text">{$t('composerTools.fromLibrary')}</span>
			</button>

		{:else if row.id === 'skills'}
			<button
				type="button"
				class="menu-item menu-item--detail"
				role="menuitem"
				aria-haspopup="dialog"
				tabindex={focusedIndex === index ? 0 : -1}
				use:registerRow={row.id}
				data-testid="composer-menu-skills"
				onfocus={() => (focusedIndex = index)}
				onclick={() => { onOpenSkills?.(); }}
			>
				<span class="menu-icon" aria-hidden="true"><Sparkles size={16} strokeWidth={2} /></span>
				<span class="menu-text">{$t('composerMenu.skills')}</span>
				<span class="menu-value">
					{pendingSkillName
						?? (skillCount === null
							? ''
							: skillCount === 0
								? $t('composerMenu.skillsNone')
								: $t('composerMenu.skillsAvailable', { count: skillCount }))}
				</span>
				<span class="menu-chevron" aria-hidden="true"><ChevronRight size={15} strokeWidth={2} /></span>
			</button>

		{:else if row.id === 'atlas'}
			<div class="tools-picker-anchor">
				<button
					type="button"
					class="menu-item menu-item--detail"
					class:is-selected={Boolean(atlasProfile)}
					role="menuitem"
					aria-haspopup="listbox"
					aria-expanded={atlasOpen}
					aria-label={atlasAvailable
						? $t('composerMenu.atlasReport')
						: $t('composerTools.atlasUnavailable')}
					aria-describedby={row.disabled ? 'atlas-unavailable-reason' : undefined}
					tabindex={focusedIndex === index ? 0 : -1}
					use:registerRow={row.id}
					use:spotlightTarget={"composer.atlas"}
					data-testid="composer-menu-atlas"
					disabled={row.disabled}
					title={atlasAvailable ? $t('composerTools.atlasDescription') : atlasUnavailableReason}
					onfocus={() => (focusedIndex = index)}
					onclick={() => { activeDropdown = atlasOpen ? null : 'atlas'; }}
				>
					<span class="menu-icon" aria-hidden="true"><Orbit size={16} strokeWidth={2} /></span>
					<span class="menu-text">{$t('composerMenu.atlasReport')}</span>
					<span class="menu-value">
						{atlasProfile ? atlasProfileLabel(atlasProfile) : $t('composerMenu.atlasOff')}
					</span>
					<span class="menu-chevron" aria-hidden="true"><ChevronRight size={15} strokeWidth={2} /></span>
				</button>
				{#if atlasOpen}
					<ComposerSubmenu
						title={$t('composerTools.atlasProfileTitle')}
						subtitle={$t('composerTools.atlasProfileSubtitle')}
						listLabel={$t('composerTools.atlasProfile')}
						sheet={isPhone}
						rowElement={rowElements.get('atlas') ?? null}
						surfaceElement={root ?? null}
						onDismiss={() => closeSubmenu('atlas')}
						testId="composer-submenu-atlas"
					>
						{#each ATLAS_PROFILE_OPTIONS as profile (profile)}
							<ComposerSubmenuOption
								label={atlasProfileLabel(profile)}
								meta={$t(atlasProfileTimeKey(profile))}
								description={$t(atlasProfileDescriptionKey(profile))}
								selected={atlasProfile === profile}
								onSelect={() => selectAtlasProfile(profile)}
								optionId={profile}
							/>
						{/each}
					</ComposerSubmenu>
				{/if}
				{#if row.disabled}
					<p id="atlas-unavailable-reason" class="menu-hint">{atlasUnavailableReason}</p>
				{/if}
			</div>

		{:else if row.id === 'thinking'}
			<div>
			<button
				type="button"
				class="menu-item menu-item--detail"
				role="menuitemcheckbox"
				aria-checked={!row.disabled && thinkingOn}
				aria-disabled={row.disabled}
				aria-describedby={row.disabled ? thinkingReasonId : undefined}
				tabindex={focusedIndex === index ? 0 : -1}
				use:registerRow={row.id}
				use:spotlightTarget={"composer.thinking"}
				data-testid="thinking-toggle"
				onfocus={() => (focusedIndex = index)}
				onclick={() => { if (!row.disabled) onToggleThinking?.(); }}
			>
				<span class="menu-icon" aria-hidden="true"><Brain size={16} strokeWidth={2} /></span>
				<span class="menu-text">{$t('composerMenu.thinking')}</span>
				{@render switchFace(!row.disabled && thinkingOn)}
			</button>
			{#if row.disabled}
				<p id={thinkingReasonId} class="menu-hint">{$t('composerMenu.thinkingUnavailable')}</p>
			{/if}
			</div>

		{:else if row.id === 'model'}
			<button
				type="button"
				role="menuitem"
				class="menu-item menu-item--detail"
				tabindex={focusedIndex === index ? 0 : -1}
				use:registerRow={row.id}
				use:spotlightTarget={"composer.model"}
				data-testid="model-selector-trigger"
				aria-haspopup="dialog"
				aria-expanded={modelGuideOpen}
				onfocus={() => (focusedIndex = index)}
				onclick={onOpenModelGuide}
			>
				<span class="menu-icon"><Cpu size={16} strokeWidth={2} aria-hidden="true" /></span>
				<span class="menu-text">{$t("composerTools.model")}</span>
				{#if modelName}
					<span class="menu-value model-hint" title={modelName}>
						<ModelIcon iconUrl={modelIconUrl} displayName={modelName} size={16} />
						<span>{modelName}</span>
					</span>
				{/if}
				<span class="menu-chevron"><ChevronRight size={14} strokeWidth={2} aria-hidden="true" /></span>
			</button>

		{:else if row.id === 'style'}
			<div class="tools-picker-anchor">
				<button
					type="button"
					role="menuitem"
					class="menu-item menu-item--detail"
					class:is-selected={styleOpen}
					tabindex={focusedIndex === index ? 0 : -1}
					data-testid="composer-menu-style"
					use:registerRow={row.id}
					onfocus={() => (focusedIndex = index)}
					onclick={() => activeDropdown = styleOpen ? null : 'style'}
					aria-haspopup="listbox"
					aria-expanded={styleOpen}
				>
					<span class="menu-icon" aria-hidden="true"><WandSparkles size={16} strokeWidth={2} /></span>
					<span class="menu-text">{$t('composerTools.style')}</span>
					<span class="menu-value">
						{selectedProfile
							? getPersonalityProfileDisplayName(selectedProfile, $t)
							: $t('composerTools.defaultStyle')}
					</span>
					<span class="menu-chevron" aria-hidden="true"><ChevronRight size={14} strokeWidth={2} /></span>
				</button>
				{#if styleOpen}
					<ComposerSubmenu
						title={$t('composerTools.styleTitle')}
						subtitle={$t('composerTools.styleSubtitle')}
						listLabel={$t('composerTools.style')}
						sheet={isPhone}
						rowElement={rowElements.get('style') ?? null}
						surfaceElement={root ?? null}
						onDismiss={() => closeSubmenu('style')}
						testId="composer-submenu-style"
					>
						<!-- What a style does is said on its row: a tooltip
						     never reaches a phone, and the names alone
						     ("Warm", "Technical") leave the user guessing. -->
						<ComposerSubmenuOption
							label={$t('composerTools.defaultStyle')}
							description={$t('personalityProfile.default.description')}
							selected={!selectedPersonalityId}
							onSelect={() => selectPersonality(null)}
						/>
						{#each personalityProfiles as profile (profile.id)}
							<ComposerSubmenuOption
								label={getPersonalityProfileDisplayName(profile, $t)}
								description={getPersonalityProfileDisplayDescription(profile, $t) || null}
								selected={selectedPersonalityId === profile.id}
								onSelect={() => selectPersonality(profile.id)}
								optionId={profile.id}
							/>
						{/each}
					</ComposerSubmenu>
				{/if}
			</div>
		{/if}
		{/each}
		</div>
	{/each}
	</div>
</Menu>

<style>
	.model-hint {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		min-width: 0;
	}

	.model-hint > span {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.tools-picker-anchor {
		position: relative;
		min-width: 0;
	}
</style>
