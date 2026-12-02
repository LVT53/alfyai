<script lang="ts">
import { ChevronDown } from "@lucide/svelte";
import { onMount, type Snippet, tick, untrack } from "svelte";
import {
	AlertTriangle,
	ChevronLeft,
	ChevronRight,
	ExternalLink,
	Pencil,
	Trash2,
} from "@lucide/svelte";
import { spotlightTarget } from "$lib/actions/spotlight";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import AvatarCircle from "$lib/components/ui/AvatarCircle.svelte";
import MemoryCleanupStatus from "$lib/components/ui/MemoryCleanupStatus.svelte";
import SegmentedControl from "$lib/components/ui/SegmentedControl.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import { t } from "$lib/i18n";
import { MIN_PASSWORD_LENGTH } from "$lib/shared/password-policy";
import { describeLocalMoment, timeZoneChoices } from "$lib/shared/time-zone";
import {
	fetchUserSkills,
	fetchUserSkillVariants,
	type UserSkill,
	type UserSkillVariant,
} from "$lib/client/api/skills";
import {
	getPersonalityProfileDisplayDescription,
	getPersonalityProfileDisplayName,
} from "$lib/utils/personality-profile-labels";
import {
	formatCompactCount,
	isEmailChanged,
	validatePasswordChange,
} from "./account-form";
import PasswordField from "./PasswordField.svelte";
import type { ReadAloudVoiceSettings } from "$lib/client/api/read-aloud-voices";
import ReadAloudSettingsCard from "$lib/components/read-aloud/voices/ReadAloudSettingsCard.svelte";
import SettingsDataImport from "./SettingsDataImport.svelte";
import TwoStepSettingsRow from "./TwoStepSettingsRow.svelte";
import SettingsPersonalAnalytics from "./SettingsPersonalAnalytics.svelte";
import type {
	AnalyticsResponse,
	TwoStepStatus,
} from "$lib/client/api/settings";
import type { ModelId, UserModelPreference } from "$lib/model-types";
import type { Project } from "$lib/server/services/projects";

type AvailableModel = {
	id: ModelId;
	displayName: string;
	iconUrl?: string | null;
};
type Theme = "system" | "light" | "dark";
type TitleLanguage = "auto" | "en" | "hu";
type UiLanguage = "en" | "hu";

let {
	activityViewOpen = $bindable(false),
	connectionsSection = undefined,
	userId,
	savedName,
	savedEmail,
	profilePicture = null,
	cacheBuster = 0,
	onOpenPictureEditor,
	onSaveName,
	onSaveEmail,
	onChangePassword,
	accountErrorMessage,
	twoStep = { enabled: false, since: null, backupCodesLeft: 0 },
	onTwoStepChanged = undefined,
	readAloudVoices = null,
	availableModels,
	selectedModel,
	effectiveModel,
	systemDefaultModel = effectiveModel,
	selectedTheme,
	selectedTitleLanguage,
	selectedUiLanguage,
	// The IANA zone the server holds (null until a browser has saved one) and
	// the one this device reports; the page reads the second in the browser.
	selectedTimeZone = null,
	detectedTimeZone = null,
	onChangeModel,
	onChangeTheme,
	onChangeTitleLanguage,
	onChangeUiLanguage,
	onChangeTimeZone = undefined,
	sendWithEnter = false,
	sendWithEnterSaving = false,
	onChangeSendWithEnter = undefined,
	memoryEnabled = true,
	memorySaving = false,
	onChangeMemoryEnabled = undefined,
	picturesAndVideosEnabled = true,
	picturesAndVideosSaving = false,
	onChangePicturesAndVideos = undefined,
	personalInstructions = null,
	onOpenPersonalInstructions = undefined,
	personalityProfiles = [],
	selectedPersonalityId = null,
	onChangePersonality = undefined,
	onOpenDownloadArchive,
	onOpenClearMemory,
	onOpenClearWorkspace,
	onOpenDeleteModal,
	archiveLoading = false,
	clearMemoryLoading = false,
	clearWorkspaceLoading = false,
	privacyControlsError = "",
	privacyControlsMessage = "",
	skillsEnabled = false,
	projects = [],
	// ADR-0043 slice 18c: personal analytics. PERSONAL ONLY — the page passes
	// only the personal analytics data path. The tab now shows a summary card
	// and opens the full view on demand rather than printing it inline.
	personalAnalyticsData = null,
	personalAnalyticsLoading = false,
	personalAnalyticsError = "",
	modelNames = {},
	modelIcons = {},
	onRetryPersonalAnalytics = undefined,
	selectedPersonalMonth = null,
	onPersonalMonthChange = undefined,
	onPersonalTimelineChange = undefined,
}: {
	activityViewOpen?: boolean;
	connectionsSection?: Snippet;
	userId: string;
	savedName: string;
	savedEmail: string;
	profilePicture?: string | null;
	cacheBuster?: number;
	onOpenPictureEditor: () => void;
	onSaveName: (name: string) => Promise<void>;
	onSaveEmail: (email: string, currentPassword: string) => Promise<void>;
	onChangePassword: (values: {
		currentPassword: string;
		newPassword: string;
	}) => Promise<{ signedOutOtherDevices: number }>;
	accountErrorMessage: (error: unknown) => string;
	twoStep?: TwoStepStatus;
	onTwoStepChanged?: (status: TwoStepStatus) => void;
	readAloudVoices?: ReadAloudVoiceSettings | null;
	availableModels: AvailableModel[];
	selectedModel: UserModelPreference;
	effectiveModel: ModelId;
	systemDefaultModel?: ModelId;
	selectedTheme: Theme;
	selectedTitleLanguage: TitleLanguage;
	selectedUiLanguage: UiLanguage;
	selectedTimeZone?: string | null;
	detectedTimeZone?: string | null;
	onChangeModel: (model: UserModelPreference) => void | Promise<void>;
	onChangeTheme: (theme: Theme) => void | Promise<void>;
	onChangeTitleLanguage: (lang: TitleLanguage) => void | Promise<void>;
	onChangeUiLanguage: (lang: UiLanguage) => void | Promise<void>;
	onChangeTimeZone?: ((zone: string) => void | Promise<void>) | undefined;
	/** "Send with Enter": Enter sends and Shift+Enter writes a new line. */
	sendWithEnter?: boolean;
	sendWithEnterSaving?: boolean;
	onChangeSendWithEnter?:
		| ((enabled: boolean) => void | Promise<void>)
		| undefined;
	memoryEnabled?: boolean;
	memorySaving?: boolean;
	onChangeMemoryEnabled?:
		| ((enabled: boolean) => void | Promise<void>)
		| undefined;
	/** "Pictures and videos": whether Alfy may make them in this person's chats. */
	picturesAndVideosEnabled?: boolean;
	picturesAndVideosSaving?: boolean;
	onChangePicturesAndVideos?:
		| ((enabled: boolean) => void | Promise<void>)
		| undefined;
	/** The saved text, or null when nothing has been set. */
	personalInstructions?: string | null;
	/** Opens the shared instructions dialog; the page owns the write. */
	onOpenPersonalInstructions?: (() => void) | undefined;
	personalityProfiles?: Array<{
		id: string;
		name: string;
		description: string;
	}>;
	selectedPersonalityId?: string | null;
	onChangePersonality?: ((id: string | null) => void) | undefined;
	onOpenDownloadArchive: () => void;
	onOpenClearMemory: () => void;
	onOpenClearWorkspace: () => void;
	onOpenDeleteModal: () => void;
	archiveLoading?: boolean;
	clearMemoryLoading?: boolean;
	clearWorkspaceLoading?: boolean;
	privacyControlsError?: string;
	privacyControlsMessage?: string;
	skillsEnabled?: boolean;
	projects?: Project[];
	personalAnalyticsData?: AnalyticsResponse | null;
	personalAnalyticsLoading?: boolean;
	personalAnalyticsError?: string;
	modelNames?: Record<string, string>;
	modelIcons?: Record<string, string | null | undefined>;
	onRetryPersonalAnalytics?: (() => void | Promise<void>) | undefined;
	selectedPersonalMonth?: string | null;
	onPersonalMonthChange?: ((month: string | null) => void) | undefined;
	onPersonalTimelineChange?: ((granularity: string) => void) | undefined;
} = $props();

const systemDefaultModelDisplayName = $derived(
	availableModels.find((model) => model.id === systemDefaultModel)
		?.displayName ?? systemDefaultModel,
);
const explicitModelOptions = $derived(
	availableModels.filter((model) => model.id !== systemDefaultModel),
);

let name = $state(untrack(() => savedName));
let nameSaving = $state(false);
let nameSaved = $state(false);
let nameError = $state("");

let accountSheet = $state<"email" | "password" | null>(null);
let sheetSaving = $state(false);
let sheetError = $state("");
let email = $state("");
let currentPassword = $state("");
let newPassword = $state("");
let confirmPassword = $state("");
let showCurrentPw = $state(false);
let showNewPw = $state(false);
let showConfirmPw = $state(false);
let signedOutOtherDevices = $state(0);
let passwordChanged = $state(false);

const emailChanged = $derived(isEmailChanged(email, savedEmail));

async function saveName() {
	if (nameSaving) return;
	const next = name.trim();
	if (next === savedName) {
		name = savedName;
		nameError = "";
		return;
	}
	nameSaving = true;
	nameError = "";
	try {
		await onSaveName(next);
		name = savedName;
		nameSaved = true;
	} catch (error) {
		nameError = accountErrorMessage(error);
	} finally {
		nameSaving = false;
	}
}

function openAccountSheet(sheet: "email" | "password") {
	email = savedEmail;
	currentPassword = "";
	newPassword = "";
	confirmPassword = "";
	showCurrentPw = false;
	showNewPw = false;
	showConfirmPw = false;
	sheetError = "";
	accountSheet = sheet;
}

async function submitAccountSheet(event: SubmitEvent) {
	event.preventDefault();
	if (sheetSaving || !accountSheet) return;
	const sheet = accountSheet;
	sheetError = "";
	if (sheet === "email") {
		if (!emailChanged) {
			accountSheet = null;
			return;
		}
		if (!currentPassword) {
			sheetError = $t("profileTab.emailNeedsPassword");
			return;
		}
	} else {
		const error = validatePasswordChange(
			currentPassword,
			newPassword,
			confirmPassword,
		);
		if (error) {
			sheetError = $t(error, { count: MIN_PASSWORD_LENGTH });
			return;
		}
	}

	sheetSaving = true;
	try {
		if (sheet === "email") {
			await onSaveEmail(email.trim(), currentPassword);
		} else {
			const changed = await onChangePassword({ currentPassword, newPassword });
			signedOutOtherDevices = changed.signedOutOtherDevices;
			passwordChanged = true;
		}
		currentPassword = "";
		newPassword = "";
		confirmPassword = "";
		accountSheet = null;
	} catch (error) {
		sheetError = accountErrorMessage(error);
	} finally {
		sheetSaving = false;
	}
}

function closeAccountSheet() {
	if (sheetSaving) return;
	currentPassword = "";
	newPassword = "";
	confirmPassword = "";
	accountSheet = null;
}

let activityOpenButton = $state<HTMLButtonElement>();
let activityBackButton = $state<HTMLButtonElement>();

async function toggleActivity(open: boolean) {
	activityViewOpen = open;
	await tick();
	(open ? activityBackButton : activityOpenButton)?.focus({
		preventScroll: true,
	});
}

// ── Full-view overlays ───────────────────────────────────────────────
// Client-only view state; NOT a route change. Each one replaces the Profile
// content and returns via a back chevron.

// Summary counts are lifted up here so the Skills row can read "N active ·
// M disabled" without rendering the full editor. The
// UserSkillsSettingsSurface is re-homed (rendered unchanged) inside the
// manager — its data loading is NOT duplicated beyond the summary.
let skillsSummary = $state<{ active: number; disabled: number }>({
	active: 0,
	disabled: 0,
});

async function loadSkillsSummary() {
	if (!skillsEnabled) return;
	try {
		const [skills, variants] = await Promise.all([
			fetchUserSkills(),
			fetchUserSkillVariants(),
		]);
		const all: Array<UserSkill | UserSkillVariant> = [...skills, ...variants];
		skillsSummary = {
			active: all.filter((skill) => skill.enabled).length,
			disabled: all.filter((skill) => !skill.enabled).length,
		};
	} catch {
		// Non-fatal: keep the zeroed summary. The manager surfaces real errors.
	}
}

onMount(() => {
	void loadSkillsSummary();
});

// ── Your activity summary ────────────────────────────────────────────
// Read straight off the analytics payload the page already loads; the full
// view below renders the same data through the unchanged analytics surface.
const personal = $derived(personalAnalyticsData?.personal ?? null);
const favoriteModelName = $derived(
	personal?.favoriteModel
		? (modelNames[personal.favoriteModel] ?? personal.favoriteModel)
		: null,
);

const themeOptions = $derived([
	{ id: "system" as const, label: $t("settings_system") },
	{ id: "light" as const, label: $t("settings_light") },
	{ id: "dark" as const, label: $t("settings_dark") },
]);
// Language names in their own language, in both dictionaries — see
// profileTab.langHungarian.
const uiLanguageOptions = $derived([
	{ id: "en" as const, label: $t("profileTab.langEnglish") },
	{ id: "hu" as const, label: $t("profileTab.langHungarian") },
]);
const titleLanguageOptions = $derived([
	{ id: "auto" as const, label: $t("settings_autoDetect") },
	{ id: "en" as const, label: $t("profileTab.langEnglish") },
	{ id: "hu" as const, label: $t("profileTab.langHungarian") },
]);

// The time zone row: the stored zone (or, until one is saved, the device's) is
// the one shown as chosen. Options are IANA names with the offset in force. The
// zone this device reports sits alone under its own heading and the rest under
// another, so the closed select shows a plain "Zone (UTC+01:00)" that fits; with
// no device zone the list is flat.
const shownTimeZone = $derived(selectedTimeZone ?? detectedTimeZone);
const timeZoneGroups = $derived.by(() => {
	const now = new Date();
	const option = (zone: string) => {
		const offset = describeLocalMoment(now, zone)?.offset;
		return { value: zone, label: offset ? `${zone} (${offset})` : zone };
	};
	const zones = timeZoneChoices({
		stored: selectedTimeZone,
		detected: detectedTimeZone,
	});
	const device =
		detectedTimeZone && zones.includes(detectedTimeZone)
			? detectedTimeZone
			: null;
	return {
		device: device ? option(device) : null,
		others: zones.filter((zone) => zone !== device).map(option),
	};
});

function handleTimeZoneSelect(event: Event) {
	const value = (event.currentTarget as HTMLSelectElement).value;
	if (value) void onChangeTimeZone?.(value);
}

function handleModelSelect(event: Event) {
	const value = (event.currentTarget as HTMLSelectElement).value;
	void onChangeModel(value === "" ? null : (value as ModelId));
}

function handlePersonalitySelect(event: Event) {
	const value = (event.currentTarget as HTMLSelectElement).value;
	onChangePersonality?.(value === "" ? null : value);
}
</script>

{#if activityViewOpen}
	<!-- The full Your activity view: the same personal analytics surface the
	     tab used to print inline, opened from the summary card instead. -->
	<div class="profile-fullview" data-testid="activity-fullview">
		<div class="profile-fullview-header">
			<button
				type="button"
				class="btn-icon-bare"
				aria-label={$t('profileTab.activityBack')}
				bind:this={activityBackButton}
				onclick={() => toggleActivity(false)}
			>
				<ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
			</button>
			<h2 class="profile-fullview-title">{$t('settings_sectionYourActivity')}</h2>
		</div>
		<section data-kit class="card">
			<SettingsPersonalAnalytics
				analyticsData={personalAnalyticsData}
				analyticsLoading={personalAnalyticsLoading}
				analyticsError={personalAnalyticsError}
				{modelNames}
				{modelIcons}
				onRetry={onRetryPersonalAnalytics ?? (() => {})}
				selectedMonth={selectedPersonalMonth}
				onMonthChange={onPersonalMonthChange}
				onTimelineChange={onPersonalTimelineChange}
			/>
		</section>
	</div>
{:else}

		<section id="account" data-section="account" aria-labelledby="account-heading">
			<h2 id="account-heading" class="section-heading">{$t('settings_sectionAccount')}</h2>
			<p class="section-lede">{$t('settings.accountLede')}</p>
			<div data-kit class="card setting-list">
				<div class="setting setting--center">
					<div class="account-photo">
						<AvatarCircle {userId} name={savedName || savedEmail} {profilePicture} {cacheBuster} size={48} />
						<div class="setting-text">
							<p class="setting-label">{$t('account.photo')}</p>
							<p class="setting-help">{$t('account.photoHelp')}</p>
						</div>
					</div>
					<button type="button" class="btn-secondary account-action" aria-haspopup="dialog" onclick={onOpenPictureEditor}>
						{$t('account.changePhoto')}
					</button>
				</div>
				<div class="setting setting--stack setting--center">
					<div class="setting-text">
						<label class="setting-label" for="name">{$t('settings_displayName')}</label>
						<p class="setting-help" id="account-name-help">{$t('account.nameHelp')}</p>
					</div>
					<div class="setting-control">
						<div class="input-wrap account-name-field">
							<input
								id="name"
								class="input"
								bind:value={name}
								autocomplete="name"
								placeholder={$t('settings_yourName')}
								readonly={nameSaving}
								aria-invalid={nameError ? true : undefined}
								aria-describedby={nameError ? 'account-name-help account-name-error' : 'account-name-help'}
								oninput={() => { nameSaved = false; nameError = ""; }}
								onblur={saveName}
								onkeydown={(event) => {
									if (event.key === 'Enter' && !event.isComposing) {
										event.preventDefault();
										event.currentTarget.blur();
									}
								}}
							/>
							<span class="input-status" aria-hidden="true" class:is-shown={nameSaved} data-testid="account-name-status">
								{nameSaved ? $t('account.saved') : ''}
							</span>
							<span class="sr-only" role="status">{nameSaved ? $t('account.saved') : ''}</span>
							{#if nameError}<p class="account-error" id="account-name-error" role="alert">{nameError}</p>{/if}
						</div>
					</div>
				</div>
				<div class="setting setting--center">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_emailAddress')}</p>
						<p class="setting-help account-email" title={savedEmail}>{savedEmail}</p>
					</div>
					<button type="button" class="btn-secondary account-action" aria-haspopup="dialog" onclick={() => openAccountSheet('email')}>
						{$t('account.changeEmail')}
					</button>
				</div>
				<div class="setting setting--center">
					<div class="setting-text">
						<p class="setting-label">{$t('account.password')}</p>
						<div class="setting-help" role="status">
							{#if passwordChanged}
								{$t('settings_passwordChanged')}
								{#if signedOutOtherDevices > 0}
									<p data-testid="account-signed-out-others">{$t('profileTab.signedOutOtherDevices')}</p>
								{/if}
							{/if}
						</div>
					</div>
					<button type="button" class="btn-secondary account-action" aria-haspopup="dialog" onclick={() => openAccountSheet('password')}>
						{$t('account.changePassword')}
					</button>
				</div>
				<TwoStepSettingsRow status={twoStep} onChanged={(next) => onTwoStepChanged?.(next)} />
			</div>
		</section>
		{#if accountSheet}
			<DialogShell
				title={$t(accountSheet === 'email' ? 'account.changeEmail' : 'account.changePassword')}
				description={accountSheet === 'email'
					? $t('account.emailHelp')
					: $t('profileTab.newPasswordPlaceholder', { count: MIN_PASSWORD_LENGTH })}
				onClose={closeAccountSheet}
				phonePresentation="sheet"
				scrollPanel
			>
				<form id="settings-account-sheet" class="account-sheet-form" onsubmit={submitAccountSheet}>
					{#if accountSheet === 'email'}
						<div class="field">
							<label class="field-label" for="email">{$t('settings_emailAddress')}</label>
							<input id="email" type="email" class="input" bind:value={email} autocomplete="email" required />
						</div>
					{/if}
					{#if accountSheet === 'password' || emailChanged}
						<div data-testid={accountSheet === 'email' ? 'email-change-password' : undefined}>
							<PasswordField
								id={accountSheet === 'email' ? 'email-change-pw' : 'current-pw'}
								label={$t('settings_currentPassword')}
								bind:value={currentPassword}
								bind:shown={showCurrentPw}
								autocomplete="current-password"
							/>
						</div>
					{/if}
					{#if accountSheet === 'password'}
						<PasswordField
							id="new-pw"
							label={$t('settings_newPassword')}
							bind:value={newPassword}
							bind:shown={showNewPw}
							autocomplete="new-password"
							placeholder={$t('profileTab.newPasswordPlaceholder', { count: MIN_PASSWORD_LENGTH })}
						/>
						<PasswordField
							id="confirm-pw"
							label={$t('settings_confirmNewPassword')}
							bind:value={confirmPassword}
							bind:shown={showConfirmPw}
							autocomplete="new-password"
						/>
					{/if}
					{#if sheetError}<p class="account-error" role="alert">{sheetError}</p>{/if}
				</form>
				{#snippet footer()}
					<button type="button" class="btn-secondary" onclick={closeAccountSheet} disabled={sheetSaving}>
						{$t('common.cancel')}
					</button>
					<button type="submit" form="settings-account-sheet" class="btn-primary" disabled={sheetSaving}>
						{$t(sheetSaving ? 'settings_saving' : accountSheet === 'email' ? 'account.saveEmail' : 'account.changePassword')}
					</button>
				{/snippet}
			</DialogShell>
		{/if}
		<!-- ═══ Preferences ═══ -->
		<section id="preferences" data-section="preferences" aria-labelledby="preferences-heading">
			<h2 id="preferences-heading" class="section-heading">{$t('settings_sectionPreferences')}</h2>
			<p class="section-lede">{$t('profileTab.preferencesDesc')}</p>
			<div data-kit class="card">
			<div class="setting-list">
				<!-- Show me rings both model and style together. -->
				<div
					class="setting-group"
					data-testid="settings-style-group"
					use:spotlightTarget={"settings.style"}
				>
					<div class="setting setting--stack">
						<div class="setting-text">
							<p class="setting-label">{$t('settings_defaultModel')}</p>
							<p class="setting-help">{$t('profileTab.defaultModelHelp')}</p>
						</div>
						<div class="setting-control">
							<div class="select">
								<select
									data-testid="settings-default-model-select"
									aria-label={$t('settings_defaultModel')}
									value={selectedModel ?? ''}
									onchange={handleModelSelect}
								>
									<option value="">
										{$t('settings.systemDefaultModelResolved', { model: systemDefaultModelDisplayName })}
									</option>
									{#each explicitModelOptions as model (model.id)}
										<option value={model.id}>{model.displayName}</option>
									{/each}
								</select>
								<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
							</div>
							{#if explicitModelOptions.length > 0}
								<span class="settings-row-hint">
									{$t('profileTab.otherModelsAvailable', { count: explicitModelOptions.length })}
								</span>
							{/if}
						</div>
					</div>

					{#if personalityProfiles.length > 0}
						<div class="setting setting--stack">
							<div class="setting-text">
								<p class="setting-label">{$t('settings_conversationStyle')}</p>
								<p class="setting-help">{$t('settings_conversationStyleNote')}</p>
							</div>
							<div class="setting-control">
								<div class="select">
									<select
										data-testid="settings-conversation-style-select"
										aria-label={$t('settings_conversationStyle')}
										value={selectedPersonalityId ?? ''}
										onchange={handlePersonalitySelect}
									>
										<option value="">{$t('composerTools.defaultStyle')}</option>
										{#each personalityProfiles as profile (profile.id)}
											<option
												value={profile.id}
												title={getPersonalityProfileDisplayDescription(profile, $t)}
											>{getPersonalityProfileDisplayName(profile, $t)}</option>
										{/each}
									</select>
									<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
								</div>
							</div>
						</div>
					{/if}
				</div>

				<div class="setting setting--stack">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_appearance')}</p>
						<p class="setting-help">{$t('profileTab.appearanceHelp')}</p>
					</div>
					<div class="setting-control">
						<SegmentedControl
							items={themeOptions}
							value={selectedTheme}
							ariaLabel={$t('settings_appearance')}
							onChange={onChangeTheme}
						/>
					</div>
				</div>

				<div class="setting setting--stack">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_interfaceLanguage')}</p>
						<p class="setting-help">{$t('settings_interfaceLanguageNote')}</p>
					</div>
					<div class="setting-control">
						<SegmentedControl
							items={uiLanguageOptions}
							value={selectedUiLanguage}
							ariaLabel={$t('settings_interfaceLanguage')}
							onChange={onChangeUiLanguage}
							spotlight="settings.language"
						/>
					</div>
				</div>

				<div class="setting setting--stack">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_titleLanguage')}</p>
						<p class="setting-help">{$t('profileTab.titleLanguageHelp')}</p>
					</div>
					<div class="setting-control">
						<SegmentedControl
							items={titleLanguageOptions}
							value={selectedTitleLanguage}
							ariaLabel={$t('settings_titleLanguage')}
							onChange={onChangeTitleLanguage}
						/>
					</div>
				</div>

				<div class="setting setting--stack">
					<div class="setting-text">
						<p class="setting-label">{$t('profileTab.timeZone')}</p>
						<p class="setting-help">{$t('profileTab.timeZoneHelp')}</p>
					</div>
					<div class="setting-control">
						<div class="select">
							<select
								data-testid="settings-time-zone-select"
								aria-label={$t('profileTab.timeZone')}
								value={shownTimeZone ?? ''}
								onchange={handleTimeZoneSelect}
							>
								{#if shownTimeZone === null}
									<option value="" disabled>—</option>
								{/if}
								{#if timeZoneGroups.device}
									<optgroup label={$t('profileTab.timeZoneThisDevice')}>
										<option value={timeZoneGroups.device.value}>{timeZoneGroups.device.label}</option>
									</optgroup>
									<optgroup label={$t('profileTab.timeZoneOthers')}>
										{#each timeZoneGroups.others as option (option.value)}
											<option value={option.value}>{option.label}</option>
										{/each}
									</optgroup>
								{:else}
									{#each timeZoneGroups.others as option (option.value)}
										<option value={option.value}>{option.label}</option>
									{/each}
								{/if}
							</select>
							<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
						</div>
					</div>
				</div>

				<!-- The person's own Send with Enter switch: on, Enter sends and
				     Shift+Enter writes a new line in the message box; off, Enter writes
				     the new line and Ctrl/Cmd+Enter sends. A touch-only screen keeps
				     Enter for new lines either way (chat/composer-keys.ts). The guide's
				     Show me rings this row (settings.sendWithEnter). -->
				<div class="setting desktop-keyboard-setting" use:spotlightTarget={"settings.sendWithEnter"}>
					<div class="setting-text">
						<p class="setting-label">{$t('profileTab.sendWithEnter')}</p>
						<p class="setting-help">{$t('profileTab.sendWithEnterHelp')}</p>
					</div>
					<div class="setting-control">
						<Toggle
							checked={sendWithEnter}
							disabled={sendWithEnterSaving}
							ariaLabel={$t('profileTab.sendWithEnter')}
							onChange={(next) => onChangeSendWithEnter?.(next)}
						/>
						<span class="settings-row-hint">
							{sendWithEnter
								? $t('profileTab.sendWithEnterOn')
								: $t('profileTab.sendWithEnterOff')}
						</span>
					</div>
				</div>
				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('profileTab.learnFromChats')}</p>
						<p class="setting-help">{$t('settings_memoryHelp')}</p>
						<a class="link link--sm link--control" href="/knowledge#memory">{$t('profileTab.seeRemembers')}<ChevronRight size={14} aria-hidden="true" /></a>
					</div>
					<div class="setting-control">
						<Toggle
							checked={memoryEnabled}
							disabled={memorySaving}
							ariaLabel={$t('profileTab.learnFromChats')}
							onChange={(next) => onChangeMemoryEnabled?.(next)}
						/>
						<span class="settings-row-hint">
							{memoryEnabled ? $t('profileTab.memoryOn') : $t('profileTab.memoryOff')}
						</span>
					</div>
				</div>
			</div>
		</div>
		</section>

		<!-- ═══ Read aloud (only while it is on) ═══ -->
		<ReadAloudSettingsCard initial={readAloudVoices} />

		<!-- ═══ Assistant behaviour ═══ -->
		<section id="assistant" data-section="assistant" aria-labelledby="assistant-heading">
			<h2 id="assistant-heading" class="section-heading">{$t('settings_sectionAssistant')}</h2>
			<p class="section-lede">{$t('profileTab.assistantDesc')}</p>
			<div data-kit class="card">
			<div class="setting-list">
				<!-- The dialog holds the full text of the one-line preview. -->
				<div class="setting" use:spotlightTarget={"settings.instructions"}>
					<div class="setting-text">
						<p class="setting-label">
							{$t('profileTab.personalInstructions')}
						</p>
						<p class="setting-help">
							{$t('profileTab.personalInstructionsHelp')}
						</p>
						<p
							class="instructions-preview"
							class:instructions-preview--empty={!personalInstructions}
							data-testid="personal-instructions-preview"
						>
							{personalInstructions ||
								$t('profileTab.personalInstructionsEmpty')}
						</p>
					</div>
					<div class="setting-control">
						<button
							type="button"
							class="link link--sm link--control"
							data-testid="personal-instructions-open"
							onclick={() => onOpenPersonalInstructions?.()}
						>
							<Pencil size={13} strokeWidth={2} aria-hidden="true" />
							{personalInstructions
								? $t('profileTab.personalInstructionsEdit')
								: $t('profileTab.personalInstructionsAdd')}
						</button>
					</div>
				</div>

				<!-- The person's own Pictures and videos switch. Off, their chats are
				     not offered make_image or make_video (images/picture-making.ts);
				     what was made stays, and sending photos is not affected. The
				     guide's Show me rings this row (settings.pictures). -->
				<div class="setting" use:spotlightTarget={"settings.pictures"}>
					<div class="setting-text">
						<p class="setting-label">{$t('profileTab.picturesAndVideos')}</p>
						<p class="setting-help">{$t('profileTab.picturesAndVideosHelp')}</p>
					</div>
					<div class="setting-control">
						<Toggle
							checked={picturesAndVideosEnabled}
							disabled={picturesAndVideosSaving}
							ariaLabel={$t('profileTab.picturesAndVideos')}
							onChange={(next) => onChangePicturesAndVideos?.(next)}
						/>
						<span class="settings-row-hint">
							{picturesAndVideosEnabled
								? $t('profileTab.picturesAndVideosOn')
								: $t('profileTab.picturesAndVideosOff')}
						</span>
					</div>
				</div>

				<div class="setting setting--stack" use:spotlightTarget={"settings.skills"}>
					<div class="setting-text">
						<p class="setting-label">{$t('settings_skillsManagerSummaryLabel')}</p>
						<p class="setting-help">
							{skillsEnabled ? $t('profileTab.skillsHelp') : $t('skills.disabled')}
						</p>
					</div>
					{#if skillsEnabled}
						<div class="setting-control">
							<span class="settings-pill settings-pill-active">
								{$t('profileTab.skillsCountEnabled', { count: skillsSummary.active })}
							</span>
							<span class="settings-pill">
								{$t('profileTab.skillsCountDisabled', { count: skillsSummary.disabled })}
							</span>
							<a
								href="/settings/skills"
								class="link link--sm link--control"
								data-testid="skills-summary-card"
								aria-label={$t('settings_skillsManagerOpenA11y')}
							>
								{$t('profileTab.manageSkills')}
								<ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
							</a>
						</div>
					{/if}
				</div>

			</div>
		</div>
		</section>

		<!-- ═══ Your activity — summary, with the full view one click away ═══ -->
		<section id="activity" data-section="activity" aria-labelledby="activity-heading" use:spotlightTarget={"settings.activity"}>
			<h2 id="activity-heading" class="section-heading">{$t('settings_sectionYourActivity')}</h2>
			<p class="section-lede">{$t('profileTab.activityDesc')}</p>
			<div data-kit class="card">
			<div class="card-head justify-end">
				<div class="flex items-center gap-2 shrink-0">
					<button
						type="button"
						class="link link--sm link--control"
						data-testid="activity-open"
						bind:this={activityOpenButton}
						onclick={() => toggleActivity(true)}
					>
						{$t('profileTab.activityOpen')}
						<ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
					</button>
				</div>
			</div>
			{#if personal}
				<div class="activity-hero">
					<p class="activity-hero-value">{formatCompactCount(personal.totalTokens)}</p>
					<p class="activity-hero-label">{$t('profileTab.tokensAllTime')}</p>
					<p class="activity-hero-split">
						{$t('profileTab.tokensSplit', {
							completion: formatCompactCount(personal.outputTokens),
							reasoning: formatCompactCount(personal.reasoningTokens),
						})}
					</p>
					<div class="activity-split-bar" aria-hidden="true">
						<span style={`flex: ${Math.max(personal.outputTokens, 1)}`}></span>
						<span
							class="activity-split-bar-soft"
							style={`flex: ${Math.max(personal.reasoningTokens, 1)}`}
						></span>
					</div>
				</div>
				<div class="activity-stats">
					<div class="stat-card">
						<p class="stat-value">{personal.totalMessages.toLocaleString()}</p>
						<p class="stat-label">{$t('profileTab.messages')}</p>
					</div>
					<div class="stat-card">
						<p class="stat-value">{personal.chatCount.toLocaleString()}</p>
						<p class="stat-label">{$t('profileTab.conversations')}</p>
					</div>
					<div class="stat-card activity-stat-wide">
						<p class="stat-value activity-stat-model">
							{favoriteModelName ?? $t('profileTab.activityEmpty')}
						</p>
						<p class="stat-label">{$t('profileTab.mostUsedModel')}</p>
					</div>
				</div>
			{:else if personalAnalyticsLoading}
				<p class="setting-help">{$t('common.loading')}</p>
			{:else if personalAnalyticsError}
				<!-- A failed load is not an empty account. Saying "Nothing recorded
				     yet" here told a user with four thousand messages that they had
				     never used the product, and hid the retry behind the full view. -->
				<p class="privacy-feedback privacy-feedback-error" data-testid="activity-error">
					{personalAnalyticsError}
				</p>
				{#if onRetryPersonalAnalytics}
					<button
						type="button"
						class="link link--sm link--control"
						data-testid="activity-retry"
						onclick={() => onRetryPersonalAnalytics?.()}
					>{$t('analytics.retry')}</button>
				{/if}
			{:else}
				<p class="setting-help">{$t('profileTab.activityEmpty')}</p>
			{/if}
		</div>
		</section>

		{@render connectionsSection?.()}

		<!-- ═══ Data & privacy ═══ -->
		<section id="privacy" data-section="privacy" aria-labelledby="privacy-heading" use:spotlightTarget={"settings.data"}>
			<h2 id="privacy-heading" class="section-heading">{$t('settings_sectionDataPrivacy')}</h2>
			<p class="section-lede">{$t('profileTab.dataPrivacyDesc')}</p>
			<div data-kit class="card">
			<MemoryCleanupStatus />
			<!-- Outcome of a privacy action (archive prepared, memory cleared).
			     One strip, here, rather than one per card. -->
			{#if privacyControlsError}
				<p class="privacy-feedback privacy-feedback-error">{privacyControlsError}</p>
			{/if}
			{#if privacyControlsMessage}
				<p class="privacy-feedback privacy-feedback-ok">{privacyControlsMessage}</p>
			{/if}
			<div class="setting-list">
				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_privacyPolicy')}</p>
						<p class="setting-help">{$t('profileTab.privacyPolicyHelp')}</p>
					</div>
					<div class="setting-control">
						<a
							href="/privacy"
							class="link link--sm link--control"
							aria-label={$t('settings_privacyPolicy')}
						>
							<ExternalLink size={13} strokeWidth={2} aria-hidden="true" />
							{$t('profileTab.readThePolicy')}
						</a>
					</div>
				</div>

				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('chatgptImport.settingsButton')}</p>
						<p class="setting-help">{$t('profileTab.importHelp')}</p>
					</div>
					<div class="setting-control">
						<!-- Import folded into Data & privacy, where it belongs. The
						     component and its modal are unchanged; only its chrome
						     drops away so it can sit in a row. -->
						<SettingsDataImport {projects} variant="row" />
					</div>
				</div>

				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_downloadMyData')}</p>
						<p class="setting-help">{$t('profileTab.downloadHelp')}</p>
					</div>
					<div class="setting-control">
						<button
							type="button"
							class="btn-secondary btn-sm"
							aria-label={$t('settings_downloadMyData')}
							onclick={onOpenDownloadArchive}
							disabled={archiveLoading}
						>{$t('profileTab.prepareArchive')}</button>
					</div>
				</div>
			</div>
		</div>
		<!-- ═══ Things that cannot be undone — last card on the page ═══ -->
		<div
			data-kit class="card mt-4"

			data-testid="profile-danger-card"
		>
			<div class="card-head">
				<div class="min-w-0">
					<h3 class="card-title danger-title">
						<AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
						{$t('profileTab.dangerTitle')}
					</h3>
					<p class="card-desc">{$t('profileTab.dangerDesc')}</p>
				</div>
			</div>
			<div class="setting-list">
				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_clearMemoryAndKnowledge')}</p>
						<p class="setting-help">{$t('profileTab.clearMemoryHelp')}</p>
					</div>
					<div class="setting-control">
						<button
							type="button"
							class="btn-secondary btn-sm"
							aria-label={$t('settings_clearMemoryAndKnowledge')}
							onclick={onOpenClearMemory}
							disabled={clearMemoryLoading}
						>{$t('profileTab.clearAction')}</button>
					</div>
				</div>
				<div class="setting">
					<div class="setting-text">
						<p class="setting-label">{$t('settings_clearWorkspaceData')}</p>
						<p class="setting-help">{$t('profileTab.clearWorkspaceHelp')}</p>
					</div>
					<div class="setting-control">
						<button
							type="button"
							class="btn-secondary btn-sm"
							aria-label={$t('settings_clearWorkspaceData')}
							onclick={onOpenClearWorkspace}
							disabled={clearWorkspaceLoading}
						>{$t('profileTab.clearAction')}</button>
					</div>
				</div>
				<div class="setting">
					<div class="setting-text">
						<p class="setting-label setting-label--danger">
							{$t('settings_deleteAccountPrivacy')}
						</p>
						<p class="setting-help">{$t('profileTab.deleteAccountHelp')}</p>
					</div>
					<div class="setting-control">
						<button
							type="button"
							class="btn-secondary btn-sm"
							aria-label={$t('settings_deleteAccountPrivacy')}
							onclick={onOpenDeleteModal}
						>
							<Trash2 size={12} strokeWidth={2} aria-hidden="true" />
							{$t('profileTab.deleteAction')}
						</button>
					</div>
				</div>
			</div>
		</div>
		</section>
{/if}

<style>
	.account-photo {
		display: flex;
		align-items: center;
		min-width: 0;
		gap: var(--space-sm);
	}
	.account-action {
		min-height: 44px;
		flex-shrink: 0;
	}
	.account-email {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.account-name-field:not(:has(.input-status.is-shown)) .input {
		padding-inline-end: 0.75rem;
	}
	.account-name-field .input-status {
		top: 22px;
	}
	.account-sheet-form {
		display: grid;
		gap: var(--space-md);
	}
	.account-error {
		margin: var(--space-xs) 0 0;
		color: var(--danger);
		font-size: var(--text-sm);
	}

	/* ── Personal instructions ─────────────────────────────────────────── */
	/* One line, truncated. The full text lives in the dialog: this is a
	   reminder that something is set, not a place to read it. */
	.instructions-preview {
		margin: 0.4375rem 0 0 0;
		padding: 0.375rem 0.5625rem;
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
		background: var(--surface-page);
		font-size: var(--text-xs);
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.instructions-preview--empty {
		color: var(--text-muted);
	}

	/* ── Row furniture ─────────────────────────────────────────────────── */
	.settings-row-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.settings-pill {
		display: inline-flex;
		align-items: center;
		padding: 0.1875rem 0.5rem;
		border-radius: var(--radius-full);
		border: 1px solid var(--border-default);
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--text-muted);
		white-space: nowrap;
	}

	.settings-pill-active {
		color: var(--accent);
		border-color: color-mix(in srgb, var(--accent) 38%, transparent);
		background: color-mix(in srgb, var(--accent) 10%, transparent);
	}

	.privacy-feedback {
		margin: 0 0 0.75rem 0;
		font-size: 0.8125rem;
		line-height: 1.5;
	}

	.privacy-feedback-error {
		color: var(--danger);
	}

	.privacy-feedback-ok {
		color: var(--success);
	}

	/* ── Your activity summary ─────────────────────────────────────────── */
	.activity-hero {
		border: 1px solid var(--accent);
		border-radius: var(--radius-md);
		padding: 0.75rem;
		background: var(--surface-page);
	}

	.activity-hero-value {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 700;
		line-height: 1.1;
		color: var(--accent);
	}

	.activity-hero-label {
		margin: 0.25rem 0 0 0;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.activity-hero-split {
		margin: 0.35rem 0 0 0;
		font-size: 0.7rem;
		color: var(--text-muted);
	}

	.activity-split-bar {
		display: flex;
		gap: 2px;
		margin-top: 0.5rem;
		height: 4px;
		border-radius: var(--radius-full);
		overflow: hidden;
	}

	.activity-split-bar span {
		background: var(--accent);
	}

	.activity-split-bar span.activity-split-bar-soft {
		background: color-mix(in srgb, var(--accent) 40%, transparent);
	}

	.activity-stats {
		display: grid;
		grid-template-columns: 1fr 1fr 1.5fr;
		gap: 0.625rem;
		margin-top: 0.625rem;
	}

	.activity-stat-model {
		font-size: 1rem;
		overflow-wrap: anywhere;
	}

	@media (max-width: 420px) {
		.activity-stats {
			grid-template-columns: 1fr 1fr;
		}

		.activity-stat-wide {
			grid-column: 1 / -1;
		}
	}

	/* ── Danger card ───────────────────────────────────────────────────── */
	.danger-title {
		display: flex;
		align-items: center;
		gap: 0.4375rem;
	}

	.danger-title :global(svg) {
		color: var(--danger);
		flex-shrink: 0;
	}

	/* ── Full-view overlays (Skills, Your activity) ────────────────────── */
	.profile-fullview {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
	}

	.profile-fullview-header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.profile-fullview-title {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	/* ── Phone: every target is at least 44px ──────────────────────────── */
	@media (max-width: 639px), (hover: none) and (pointer: coarse) {
		.desktop-keyboard-setting {
			display: none;
		}
	}

</style>
