<script lang="ts">
import { isPlexCategory } from "$lib/shared/plex-categories";
import { onMount, tick, untrack } from "svelte";
import { get } from "svelte/store";
import { goto, invalidate, replaceState } from "$app/navigation";
import { page } from "$app/state";
import {
	AudioLines,
	ChartNoAxesColumn,
	Fingerprint,
	Link2,
	Settings2,
	ShieldCheck,
	Sparkles,
	UserRound,
} from "@lucide/svelte";
import SectionLayout from "$lib/components/ui/SectionLayout.svelte";
import SectionIndex from "$lib/components/ui/SectionIndex.svelte";
import type { SectionIndexItem } from "$lib/components/ui/section-index";
import { readAloudAvailable } from "$lib/stores/read-aloud";
import UserSkillsSettingsSurface from "./_components/UserSkillsSettingsSurface.svelte";
import ProfilePictureEditor from "$lib/components/ui/ProfilePictureEditor.svelte";
import InstructionsDialog from "$lib/components/instructions/InstructionsDialog.svelte";
import {
	type InstructionScope,
	normalizeInstructionText,
} from "$lib/shared/instructions";
import { ApiError } from "$lib/client/api/http";
import { clearConversationSessionState } from "$lib/client/conversation-session";
import {
	clearMemoryAndKnowledge,
	clearWorkspaceData,
	deleteAccount,
	deleteAvatar,
	downloadAccountDataArchive,
	fetchAnalytics,
	saveBlobAsDownload,
	updateAdminConfig,
	updatePassword,
	updateProfile,
	updateUserPreferences,
	type AnalyticsResponse,
} from "$lib/client/api/settings";
import {
	fetchAdminUsers,
	fetchPublicPersonalityProfiles,
} from "$lib/client/api/admin";
import {
	disconnectConnection,
	enableImmichWrites,
	fetchConnections,
	fetchLocality,
	recheckConnection,
	setLocalDistill,
	startGoogleConnect,
	updateConnection,
	updateOwnTracksHome,
	type ConnectionPublic,
} from "$lib/client/api/connections";
import {
	providerDisplayName,
	type ConnectionProvider,
} from "$lib/client/connections/provider-catalog";
import { reconcileConversationSnapshot } from "$lib/stores/conversations";
import {
	avatarState,
	setAvatarRemoved,
	setAvatarUploaded,
} from "$lib/stores/avatar";
import { projects } from "$lib/stores/projects";
import { ADMIN_INTEGRATIONS_HREF } from "$lib/client/connections/wizard-variant";
import { detectBrowserTimeZone } from "$lib/shared/time-zone";
import {
	setSelectedModelAndSync,
	setModelPreferenceAndSync,
	setSendWithEnterAndSync,
	setTitleLanguageAndSync,
	setUiLanguageAndSync,
	uiLanguage,
	type TitleLanguage,
	type UiLanguage,
} from "$lib/stores/settings";
import { setThemeAndSync } from "$lib/stores/theme";
import { showToast } from "$lib/stores/toast";
import { currentConversationId } from "$lib/stores/ui";
import { t, type I18nKey } from "$lib/i18n";
import ConnectWizardModal from "./_components/ConnectWizardModal.svelte";
import PrivacyActionModal, {
	type PrivacyAction,
} from "./_components/PrivacyActionModal.svelte";
import SettingsAdministrationTab from "./_components/SettingsAdministrationTab.svelte";
import SettingsConnectionsTab from "./_components/SettingsConnectionsTab.svelte";
import SettingsProfileTab from "./_components/SettingsProfileTab.svelte";
import {
	formatSavedAt,
	isAccountDirty,
	isEmailPasswordRequired,
	isEmailPasswordWanted,
	needsEmailPassword,
	planAccountSave,
	type AccountBaseline,
} from "./_components/account-form";
import { getOAuthErrorReasonKey } from "./oauth-return";
import type { ModelId, UserModelPreference } from "$lib/model-types";
import type { ReadAloudVoiceSettings } from "$lib/client/api/read-aloud-voices";
import type { TwoStepStatus } from "$lib/client/api/settings";
import type { PageProps } from "./$types";

// Extended data interface for admin-specific properties
interface SettingsPageData {
	googleCalendarWriteReviewEnabled?: boolean;
	gmailPilotEnabled?: boolean;
	drivePilotEnabled?: boolean;
	/** The Read aloud card's voices (null while read aloud is off). */
	readAloudVoices?: ReadAloudVoiceSettings | null;
	userSettings: {
		id: string;
		email: string;
		name: string | null;
		role: "user" | "admin";
		preferences: {
			preferredModel: UserModelPreference;
			effectiveModel: ModelId;
			systemDefaultModel: ModelId;
			theme: "system" | "light" | "dark";
			titleLanguage: "auto" | "en" | "hu";
			uiLanguage: "en" | "hu";
			timeZone?: string | null;
			memoryEnabled?: boolean;
			picturesAndVideosEnabled?: boolean;
			sendWithEnter?: boolean;
		};
		profilePicture: string | null;
	};
	currentConfigValues?: Record<string, string>;
	modelNames?: Record<string, string>;
	availableModels?: Array<{
		id: ModelId;
		displayName: string;
		iconUrl?: string | null;
		isThirdParty?: boolean;
	}>;
	envDefaults?: Record<string, string>;
	composerCommandRegistryEnabled?: boolean;
	twoStep?: TwoStepStatus;
}

let {
	data,
	surface = "settings",
}: Pick<PageProps, "data"> & { surface?: "settings" | "admin" | "skills" } =
	$props();
const getData = () => data;

const initialUserSettings = getData().userSettings;
const initialPreferences = initialUserSettings.preferences;
const initialCurrentConfigValues = (getData() as SettingsPageData)
	.currentConfigValues;
const isAdmin = initialUserSettings.role === "admin";
// Spec §3.2's Account row. The server load owns the truth; a change from the
// row updates this so the card does not wait for a reload.
let twoStepStatus = $state<TwoStepStatus>(
	(getData() as SettingsPageData).twoStep ?? {
		enabled: false,
		since: null,
		backupCodesLeft: 0,
	},
);
let activityViewOpen = $state(false);
let activityScrollTop = 0;
let scrollRoot = $state<HTMLDivElement>();
let columnEl = $state<HTMLDivElement>();
let items = $derived<SectionIndexItem[]>([
	{ id: "account", label: $t("settings_sectionAccount"), icon: UserRound },
	{
		id: "preferences",
		label: $t("settings_sectionPreferences"),
		icon: Settings2,
	},
	...(data.readAloudVoices || $readAloudAvailable
		? [
				{
					id: "readaloud",
					label: $t("readAloud.settings.title"),
					icon: AudioLines,
				},
			]
		: []),
	{ id: "assistant", label: $t("settings_sectionAssistant"), icon: Sparkles },
	{
		id: "activity",
		label: $t("settings_sectionYourActivity"),
		icon: ChartNoAxesColumn,
	},
	{ id: "connections", label: $t("settingsConnections"), icon: Link2 },
	{
		id: "privacy",
		label: $t("settings_sectionDataPrivacy"),
		icon: Fingerprint,
	},
	...(isAdmin
		? [
				{
					id: "administration",
					label: $t("settingsAdministration"),
					icon: ShieldCheck,
					href: "/admin",
				},
			]
		: []),
]);
const modelNames = (getData() as SettingsPageData).modelNames ?? {
	model1: "Model 1",
	model2: "Model 2",
};
const availableModels = ((getData() as SettingsPageData).availableModels ?? [
	{ id: "model1", displayName: modelNames.model1, isThirdParty: false },
	{ id: "model2", displayName: modelNames.model2, isThirdParty: false },
]) as Array<{
	id: ModelId;
	displayName: string;
	iconUrl?: string | null;
	isThirdParty?: boolean;
}>;
const modelIcons = Object.fromEntries(
	availableModels.map((model) => [model.id, model.iconUrl ?? null]),
) as Record<string, string | null>;
const profileAvailableModels = $derived(
	availableModels.filter((model) => model.isThirdParty !== false),
);

let name = $state(initialUserSettings.name ?? "");
let email = $state(initialUserSettings.email);
// The account password typed under the email box, which is shown only while
// the email differs from the saved one: changing it asks for the password.
let emailPassword = $state("");
// The server answered that the email needs the password although this page saw
// no change in the address (the address was changed from another tab, so the
// saved one this page holds is stale). The box shows until a save lands or the
// card is discarded, instead of an error about a box that is not there.
let emailPasswordWanted = $state(false);

let currentPassword = $state("");
let newPassword = $state("");
let confirmPassword = $state("");
let showCurrentPw = $state(false);
let showNewPw = $state(false);
let showConfirmPw = $state(false);

// Profile redesign — one identity card under one Save. The baseline is what
// the server last confirmed; "dirty", "what would this Save do" and "when
// did it last go clean" are all measured against it (see account-form.ts).
// The page owns the baseline and the writes that change it.
let accountBaseline = $state<AccountBaseline>({
	name: initialUserSettings.name ?? "",
	email: initialUserSettings.email,
});
let accountSaving = $state(false);
let accountSavedAt = $state<Date | null>(null);
// How many other devices the last password change signed out. The card names
// it while it is above zero, so a phone that quietly stopped working is not a
// surprise; the next Save or a Discard puts it away.
let signedOutOtherDevices = $state(0);

const accountValues = $derived({
	name,
	email,
	emailPassword,
	emailPasswordWanted,
	currentPassword,
	newPassword,
	confirmPassword,
});
const accountDirty = $derived(isAccountDirty(accountValues, accountBaseline));
const accountSavedAtLabel = $derived(
	accountSavedAt ? formatSavedAt(accountSavedAt, $uiLanguage) : "",
);
// The identity card now PRINTS the name and the email above the boxes that
// edit them, so they have to be the saved values, not the ones the server
// load happened to ship with. `data.userSettings` is not re-fetched after a
// PATCH, so reading it there left "Admin User / admin@local" standing over
// an input that already said something else. The baseline is by definition
// what the server last confirmed, so it is the right source for both.
const savedDisplayName = $derived(
	accountBaseline.name.trim() || accountBaseline.email,
);

let selectedModel = $state<UserModelPreference>(
	initialPreferences.preferredModel,
);
let effectiveModel = $state<ModelId>(initialPreferences.effectiveModel);
const systemDefaultModel =
	initialPreferences.systemDefaultModel ?? initialPreferences.effectiveModel;
let selectedTheme = $state(initialPreferences.theme);
let selectedTitleLanguage = $state(initialPreferences.titleLanguage ?? "auto");
let selectedUiLanguage = $state<UiLanguage>(
	initialPreferences.uiLanguage ?? "en",
);
// The IANA zone the server holds (null until a browser has saved one) and the
// one this browser reports, read after mount: on the server it would be the
// server's own.
let selectedTimeZone = $state<string | null>(
	initialPreferences.timeZone ?? null,
);
let detectedTimeZone = $state<string | null>(null);
onMount(() => {
	detectedTimeZone = detectBrowserTimeZone();
});
let selectedPersonalityId = $state<string | null>(
	initialPreferences.preferredPersonalityId ?? null,
);
let selectedMemoryEnabled = $state<boolean>(
	initialPreferences.memoryEnabled ?? true,
);
let memorySaving = $state(false);
// The person's own "Pictures and videos" switch (on unless they turned it off).
let selectedPicturesAndVideos = $state<boolean>(
	initialPreferences.picturesAndVideosEnabled ?? true,
);
let picturesAndVideosSaving = $state(false);
// The person's own "Send with Enter" switch (off unless they turned it on).
let selectedSendWithEnter = $state<boolean>(
	initialPreferences.sendWithEnter ?? false,
);
let sendWithEnterSaving = $state(false);

// Personal instructions (Workspaces feature 1, slice C). The page owns the
// write; the shared dialog owns the editing, so Slice D's project scope and
// Slice F's /instruction can open the same component with a different scope.
const PERSONAL_INSTRUCTION_SCOPE: InstructionScope = { kind: "personal" };
const PERSONAL_INSTRUCTION_SCOPES: InstructionScope[] = [
	PERSONAL_INSTRUCTION_SCOPE,
];
let personalInstructions = $state<string | null>(
	initialPreferences.personalInstructions ?? null,
);
let instructionsDialogOpen = $state(false);
let personalityProfiles = $state<
	Array<{ id: string; name: string; description: string }>
>([]);
// "We have asked", not "we have something". The Profile $effect below reads
// this instead of `personalityProfiles.length`, because a workspace with no
// styles configured answers the fetch with an empty list — which left the
// condition that started the fetch still true, so the effect fired the next
// one, for ever. Mirrors connectionsLoaded/localityLoaded.
let personalityProfilesLoaded = $state(false);

let privacyAction = $state<PrivacyAction | null>(null);
let privacyPassword = $state("");
let privacyError = $state("");
let privacyMessage = $state("");
let privacyLoading = $state(false);
let showPrivacyPw = $state(false);
const archiveLoading = $derived(privacyLoading && privacyAction === "archive");
const clearMemoryLoading = $derived(
	privacyLoading && privacyAction === "clearMemory",
);
const clearWorkspaceLoading = $derived(
	privacyLoading && privacyAction === "clearWorkspace",
);

let adminConfig = $state<Record<string, string>>(
	initialCurrentConfigValues ? { ...initialCurrentConfigValues } : {},
);
// What the server last confirmed. The System pane measures "unsaved" against
// this, and it lives HERE rather than inside the pane because switching to the
// Users or Campaigns sub-tab unmounts the pane: a baseline that died with the
// component would come back re-snapshotted from the already-edited
// `adminConfig`, and every pending edit would read as saved and be dropped.
let adminConfigSaved = $state<Record<string, string>>({});
let adminSaving = $state(false);
let adminMessage = $state("");
let adminError = $state("");

// Auto-dismiss success messages after 4 seconds.
// B3: profile/password success+failure now route through the shared toast
// (see saveProfile/savePassword below) instead of this local field — the
// admin config pane is explicitly out of scope for that migration and keeps
// its own inline adminMessage/adminError feedback.
let messageTimers: ReturnType<typeof setTimeout>[] = [];
function showAdminMessage(text: string) {
	adminMessage = text;
	const timer = setTimeout(() => {
		adminMessage = "";
	}, 4000);
	messageTimers.push(timer);
}

let analyticsData = $state<AnalyticsResponse | null>(null);
let analyticsLoading = $state(false);
let analyticsError = $state("");
// Same reason as personalityProfilesLoaded: a FAILED load leaves analyticsData
// null, so "no data and not loading" was true again the instant the request
// settled and the Profile $effect fired the next one. Retrying is the Retry
// button's job — this latch only says whether the automatic first attempt has
// happened. Cleared by clearWorkspaceClientState, which wipes the data on
// purpose and does want a fresh read.
let analyticsLoaded = $state(false);
let analyticsMonth = $state<string | null>(null);
let systemAnalyticsMonth = $state<string | null>(null);
let excludedAnalyticsUserIds = $state<string[]>(parseExcludedUserIds());
let allAdminUsers = $state<
	Array<{ id: string; email: string; name: string | null }>
>([]);
let excludedUsersLoading = $state(false);
let showPictureEditor = $state(false);
let removingPhoto = $state(false);

// Connections loads after the initial paint and updates optimistically.
let connections = $state<ConnectionPublic[]>([]);
let connectionsLoaded = $state(false);
let connectionsLoading = $state(false);
// Connections redesign — a failed load is its own state now. It used to
// render the same "No connections yet" card as a genuinely empty account,
// with a code comment saying the user could retry by revisiting the page.
let connectionsLoadFailed = $state(false);
// Private processing can load or fail independently of the connection list.
let localDistill = $state(false);
let localityLoaded = $state(false);
let localityLoading = $state(false);
// Connections redesign — a locality read that failed is not the same answer
// as "off". See loadLocality() below.
let localityLoadFailed = $state(false);
// Raised by SettingsConnectionsTab's onStartConnect/onReconnect callback
// props; consumed by the ConnectWizardModal below (Issue 7.3).
let connectWizardProvider = $state<ConnectionProvider | null>(null);
let reconnectConnectionId = $state<string | null>(null);
// Connections redesign — capabilities the wizard should open pre-ticked,
// set by "Ask again" on a capability the provider denied. Empty means "use
// whatever the connection already has".
let wizardRequestedCapabilities = $state<string[]>([]);
// Non-null only while reconnectConnectionId is set — resolved from the
// already-loaded connections list so the wizard can prefill non-secret
// fields (server URL, email, ...) from the existing connection's config.
// Named distinctly from the reconnectConnection() handler function below
// (SettingsConnectionsTab's onReconnect callback prop).
const reconnectConnectionRecord = $derived(
	reconnectConnectionId
		? (connections.find((conn) => conn.id === reconnectConnectionId) ?? null)
		: null,
);
async function setActivityView(open: boolean) {
	if (open) activityScrollTop = scrollRoot?.scrollTop ?? 0;
	activityViewOpen = open;
	await tick();
	if (scrollRoot) scrollRoot.scrollTop = open ? 0 : activityScrollTop;
}

// Issue 7.3 — transient notice shown after the Google OAuth callback
// redirects back here (?connected=<provider> / ?error=<code>; see the
// src/routes/api/oauth/google/callback/+server.ts).
// B3: routed through the shared toast only (previously also rendered an
// inline banner above the Connections tab, which duplicated the message).
function showConnectionsNotice(notice: {
	type: "success" | "error";
	provider?: string;
	reasonKey?: I18nKey;
}) {
	const message =
		notice.type === "success"
			? get(t)("connections.oauthReturn.success", {
					provider: providerDisplayName(notice.provider ?? "", get(t)),
				})
			: get(t)("connections.oauthReturn.error", {
					reason: get(t)(
						notice.reasonKey ?? "connections.oauthReturn.reason.generic",
					),
				});
	showToast({ type: notice.type, message });
}

function parseExcludedUserIds(): string[] {
	const raw = initialCurrentConfigValues?.ANALYTICS_EXCLUDED_USER_IDS;
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		if (Array.isArray(parsed) && parsed.every((id) => typeof id === "string")) {
			return parsed;
		}
	} catch {
		// not valid JSON, return empty
	}
	return [];
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function loadAnalytics(
	month?: string | null,
	timeline: string | null = "weekly",
	systemMonth: string | null = systemAnalyticsMonth,
) {
	analyticsLoading = true;
	analyticsError = "";
	try {
		analyticsData = await fetchAnalytics(
			import.meta.env.DEV,
			month ?? undefined,
			timeline ?? undefined,
			systemMonth ?? undefined,
		);
	} catch (error: unknown) {
		analyticsError = errorMessage(error);
	} finally {
		analyticsLoading = false;
		analyticsLoaded = true;
	}
}

async function handleMonthChange(month: string | null) {
	analyticsMonth = month;
	systemAnalyticsMonth = month;
	await loadAnalytics(month, "weekly", month);
}

async function handleTimelineChange(granularity: string) {
	await loadAnalytics(analyticsMonth, granularity, systemAnalyticsMonth);
}

async function handleSystemMonthChange(month: string | null) {
	analyticsMonth = month;
	systemAnalyticsMonth = month;
	await loadAnalytics(month, "weekly", month);
}

async function loadAllAdminUsers() {
	if (!isAdmin) return;
	excludedUsersLoading = true;
	try {
		const users = await fetchAdminUsers();
		const activeUsers = users.map((u) => ({
			id: u.id,
			email: u.email,
			name: u.name,
		}));
		const activeIds = new Set(activeUsers.map((u) => u.id));
		const historicalUsers = (analyticsData?.analyticsUsers ?? [])
			.filter((u) => !activeIds.has(u.userId))
			.map((u) => ({
				id: u.userId,
				email: u.email ?? "",
				name: u.name ?? u.email ?? u.userId,
			}));
		allAdminUsers = [...activeUsers, ...historicalUsers];
	} catch {
		// non-fatal
	} finally {
		excludedUsersLoading = false;
	}
}

async function handleExcludedUsersChange(userIds: string[]) {
	excludedAnalyticsUserIds = userIds;
	// Only this key: spreading `adminConfig` after it put the OLD value back
	// (so the change never persisted), and `adminConfig` now also carries the
	// System pane's unsaved edits, which this call must not commit.
	await updateAdminConfig({
		ANALYTICS_EXCLUDED_USER_IDS: JSON.stringify(userIds),
	});
	adminConfig = {
		...adminConfig,
		ANALYTICS_EXCLUDED_USER_IDS: JSON.stringify(userIds),
	};
	await loadAnalytics(analyticsMonth, "weekly", systemAnalyticsMonth);
}

async function removePhoto() {
	removingPhoto = true;
	try {
		await deleteAvatar();
		setAvatarRemoved();
	} catch {
		// Non-fatal
	} finally {
		removingPhoto = false;
	}
}

/**
 * One Save for the whole identity card.
 *
 * Which of the two calls it makes is decided by planAccountSave, not by
 * which button was pressed: name/email go only when they changed, the
 * password goes only when the user actually typed into one of the three
 * boxes. Both requests are awaited so a half-applied save reports the half
 * that failed rather than claiming success.
 */
function clearPasswordFields() {
	currentPassword = "";
	newPassword = "";
	confirmPassword = "";
}

/**
 * The line for an account action the server refused: a Save on the identity
 * card, or one of the four actions that confirm with the password (the data
 * archive, clear memory, clear workspace, delete account). A refusal that
 * carries a key the dictionary knows (a wrong password, a throttled one) is
 * read in the reader's language; anything else is the server's own sentence,
 * as it always was.
 */
function accountErrorMessage(error: unknown): string {
	if (error instanceof ApiError && error.errorKey) {
		const key = error.errorKey as I18nKey;
		const translated = $t(key);
		// An unknown key comes back as itself.
		if (translated !== key) return translated;
	}
	return errorMessage(error);
}

async function saveAccount() {
	const plan = planAccountSave(
		{
			name,
			email,
			emailPassword,
			emailPasswordWanted,
			currentPassword,
			newPassword,
			confirmPassword,
		},
		accountBaseline,
	);
	if (!plan.ok) {
		showToast({
			type: "error",
			message: $t(plan.errorKey, plan.errorParams),
		});
		return;
	}

	accountSaving = true;
	signedOutOtherDevices = 0;
	try {
		if (plan.saveProfile) {
			const saved = await updateProfile({
				name: name.trim() || null,
				email,
				// Only a changed address carries the password (or one the server
				// has said it wants one for); a rename sends none.
				...(needsEmailPassword(accountValues, accountBaseline)
					? { currentPassword: emailPassword }
					: {}),
			});
			// What the server holds, not what was typed: it trims the name and
			// lowercases the address, and keeps the stored address when only its
			// letters changed. The card shows that, so it never claims an address
			// the server does not have.
			name = saved.name ?? "";
			email = saved.email;
			accountBaseline = { name, email };
			emailPassword = "";
			emailPasswordWanted = false;
		}
		if (plan.savePassword) {
			const changed = await updatePassword({ currentPassword, newPassword });
			signedOutOtherDevices = changed.signedOutOtherDevices;
			clearPasswordFields();
		}
		accountSavedAt = new Date();
		showToast({ type: "success", message: $t(plan.successKey) });
	} catch (error: unknown) {
		// The server wants the account password for the email although the page
		// saw no change: show the box the message is about.
		if (isEmailPasswordRequired(error)) emailPasswordWanted = true;
		showToast({ type: "error", message: accountErrorMessage(error) });
	} finally {
		accountSaving = false;
	}
}

/** Put the card back to what the server last confirmed. */
function discardAccount() {
	name = accountBaseline.name;
	email = accountBaseline.email;
	emailPassword = "";
	emailPasswordWanted = false;
	clearPasswordFields();
	signedOutOtherDevices = 0;
}

async function changePersonality(id: string | null) {
	selectedPersonalityId = id;
	await updateUserPreferences({ preferredPersonalityId: id }).catch(() => {});
}

async function changeModel(model: UserModelPreference) {
	selectedModel = model;
	effectiveModel = model ?? systemDefaultModel;
	if (model === null) {
		await setModelPreferenceAndSync(null, systemDefaultModel);
	} else {
		await setSelectedModelAndSync(model);
	}
}

async function changeTheme(theme: "system" | "light" | "dark") {
	selectedTheme = theme;
	await setThemeAndSync(theme);
}

async function changeTitleLanguage(lang: TitleLanguage) {
	selectedTitleLanguage = lang;
	await setTitleLanguageAndSync(lang);
}

async function changeUiLanguage(lang: UiLanguage) {
	selectedUiLanguage = lang;
	await setUiLanguageAndSync(lang);
}

async function changeTimeZone(zone: string) {
	const previous = selectedTimeZone;
	selectedTimeZone = zone;
	try {
		await updateUserPreferences({ timeZone: zone });
	} catch {
		// Not saved: show what the server still holds, not a zone it never got.
		selectedTimeZone = previous;
	}
}

// These parameters come from the provider callbacks and are consumed once.
$effect(() => {
	if (surface !== "settings") return;
	const url = page.url;
	if (url?.hash !== "#connections") return;
	const connectedProvider = url.searchParams.get("connected");
	const oauthErrorCode = url.searchParams.get("error");
	if (!connectedProvider && !oauthErrorCode) return;
	if (connectedProvider) {
		showConnectionsNotice({ type: "success", provider: connectedProvider });
	} else if (oauthErrorCode) {
		showConnectionsNotice({
			type: "error",
			reasonKey: getOAuthErrorReasonKey(oauthErrorCode),
		});
	}
	const nextUrl = new URL(url);
	nextUrl.searchParams.delete("connected");
	nextUrl.searchParams.delete("error");
	replaceState(nextUrl, page.state);
});

async function changeMemoryEnabled(enabled: boolean) {
	const previous = selectedMemoryEnabled;
	selectedMemoryEnabled = enabled;
	memorySaving = true;
	try {
		await updateUserPreferences({ memoryEnabled: enabled });
	} catch {
		// Revert the optimistic switch if the write fails.
		selectedMemoryEnabled = previous;
	} finally {
		memorySaving = false;
	}
}

// Optimistic like changeMemoryEnabled: the switch moves at once and goes back
// if the save fails.
async function changePicturesAndVideos(enabled: boolean) {
	const previous = selectedPicturesAndVideos;
	selectedPicturesAndVideos = enabled;
	picturesAndVideosSaving = true;
	try {
		await updateUserPreferences({ picturesAndVideosEnabled: enabled });
	} catch {
		selectedPicturesAndVideos = previous;
	} finally {
		picturesAndVideosSaving = false;
	}
}

// Optimistic like changeMemoryEnabled. The save goes through the store, so the
// message box takes the new keys at once and gives them back with the switch.
async function changeSendWithEnter(enabled: boolean) {
	const previous = selectedSendWithEnter;
	selectedSendWithEnter = enabled;
	sendWithEnterSaving = true;
	try {
		await setSendWithEnterAndSync(enabled);
	} catch {
		selectedSendWithEnter = previous;
	} finally {
		sendWithEnterSaving = false;
	}
}

// Optimistic like changeMemoryEnabled, but it answers the dialog instead of
// swallowing: the dialog stays open with the text intact when the write fails,
// because closing would throw away what the user just wrote.
//
// The failure message is the dialog's own localized one rather than the
// thrown text: server prose is English, and "Instructions are too long" is a
// sentence a Hungarian reader would get in the wrong language. The too-long
// case is refused locally anyway — the counter and the disabled Save are the
// same rule the API enforces.
async function savePersonalInstructions(payload: {
	scope: InstructionScope;
	text: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
	const previous = personalInstructions;
	personalInstructions = normalizeInstructionText(payload.text);
	try {
		await updateUserPreferences({ personalInstructions: payload.text });
		instructionsDialogOpen = false;
		return { ok: true };
	} catch {
		// Revert the optimistic row so it keeps showing what is stored.
		personalInstructions = previous;
		return { ok: false, error: "" };
	}
}

// Issue 7.1 — Connections tab handlers. Each toggle flips local state
// optimistically then persists via updateConnection, reverting on failure
// (mirrors changeMemoryEnabled above). onDisconnect removes the row from
// local state only after the DELETE succeeds (no optimistic removal —
// there's nothing sensible to "revert" a vanished card back to).
//
// Connections redesign — every one of these now RE-THROWS after reverting.
// The revert is still what keeps the UI honest; the throw is what lets
// SettingsConnectionsTab tell the user which change didn't save and offer to
// try it again. Swallowing was the single biggest source of silent failure on
// this screen.
async function loadConnections() {
	if (connectionsLoading) return;
	connectionsLoading = true;
	try {
		connections = await fetchConnections();
		connectionsLoadFailed = false;
	} catch {
		// The tab renders its own "we couldn't load your connections" card with
		// a retry — distinct from a genuinely empty account.
		connectionsLoadFailed = true;
	} finally {
		connectionsLoading = false;
		connectionsLoaded = true;
	}
}

// Load this independently so a failed account list cannot hide the privacy setting.
async function loadLocality() {
	if (localityLoading) return;
	localityLoading = true;
	try {
		const result = await fetchLocality();
		localDistill = result.localDistill;
		localityLoadFailed = false;
	} catch {
		// Connections redesign — this used to swallow with a comment saying
		// the user could retry by revisiting the tab. The switch then showed
		// "off" — a definite answer about where their data goes — when the
		// truth was that we had no idea. The card now says so and offers the
		// one action that fixes it.
		localityLoadFailed = true;
	} finally {
		localityLoading = false;
		localityLoaded = true;
	}
}

async function toggleLocalDistill(next: boolean) {
	const previous = localDistill;
	localDistill = next;
	try {
		await setLocalDistill(next);
	} catch (err) {
		localDistill = previous;
		throw err;
	}
}

function patchConnectionLocal(id: string, patch: Partial<ConnectionPublic>) {
	connections = connections.map((conn) =>
		conn.id === id ? { ...conn, ...patch } : conn,
	);
}

async function toggleConnectionCapability(
	id: string,
	capability: string,
	next: boolean,
) {
	if (isPlexCategory(capability)) {
		const updated = await updateConnection(id, {
			plexCategory: { category: capability, enabled: next },
		});
		patchConnectionLocal(id, {
			capabilities: updated.capabilities,
			plexCategories: updated.plexCategories,
		});
		return;
	}
	const previous = connections.find((conn) => conn.id === id)?.capabilities;
	if (!previous) return;
	const nextCapabilities = next
		? [...previous, capability]
		: previous.filter((cap) => cap !== capability);
	patchConnectionLocal(id, { capabilities: nextCapabilities });
	try {
		await updateConnection(id, { capabilities: nextCapabilities });
	} catch (err) {
		patchConnectionLocal(id, { capabilities: previous });
		throw err;
	}
}

async function requestGoogleCalendarWrites(id: string) {
	const { authUrl } = await startGoogleConnect(["calendar"], id);
	window.location.assign(authUrl);
}

async function toggleConnectionAllowWrites(id: string, next: boolean) {
	const previous = connections.find((conn) => conn.id === id)?.allowWrites;
	if (previous === undefined) return;
	patchConnectionLocal(id, { allowWrites: next });
	try {
		await updateConnection(id, { allowWrites: next });
	} catch (err) {
		patchConnectionLocal(id, { allowWrites: previous });
		throw err;
	}
}

// Immich: the key it connected with can never write, so "Let Alfy write" first
// makes a second one from the account's password. The password goes to the
// server for that one call and is not kept here. Rejects on failure so the
// dialog can say why; switching writes on is the caller's next step.
async function enableConnectionWriteKey(id: string, password: string) {
	const connection = await enableImmichWrites(id, password);
	patchConnectionLocal(id, { hasWriteSecret: connection.hasWriteSecret });
}

async function toggleConnectionDefaultOn(id: string, next: boolean) {
	const previous = connections.find((conn) => conn.id === id)?.defaultOn;
	if (previous === undefined) return;
	patchConnectionLocal(id, { defaultOn: next });
	try {
		await updateConnection(id, { defaultOn: next });
	} catch (err) {
		patchConnectionLocal(id, { defaultOn: previous });
		throw err;
	}
}

async function updateConnectionWriteAllowlist(id: string, next: string[]) {
	const previous = connections.find((conn) => conn.id === id)?.writeAllowlist;
	if (!previous) return;
	patchConnectionLocal(id, { writeAllowlist: next });
	try {
		await updateConnection(id, { writeAllowlist: next });
	} catch (err) {
		patchConnectionLocal(id, { writeAllowlist: previous });
		throw err;
	}
}

// Task 10 — sets/clears the OwnTracks connection's saved home lat/lon.
// Mirrors the optimistic-update/revert-on-failure pattern above, but patches
// the nested `config` object (merging in/deleting homeLat/homeLon) rather
// than a top-level field, since that's where the server stores it.
async function updateConnectionOwnTracksHome(
	id: string,
	next: { homeLat: number | null; homeLon: number | null },
) {
	const target = connections.find((conn) => conn.id === id);
	if (!target) return;
	const previousConfig = target.config;
	const nextConfig: Record<string, unknown> = { ...previousConfig };
	if (next.homeLat === null || next.homeLon === null) {
		delete nextConfig.homeLat;
		delete nextConfig.homeLon;
	} else {
		nextConfig.homeLat = next.homeLat;
		nextConfig.homeLon = next.homeLon;
	}
	patchConnectionLocal(id, { config: nextConfig });
	try {
		await updateOwnTracksHome(id, next);
	} catch (err) {
		patchConnectionLocal(id, { config: previousConfig });
		throw err;
	}
}

async function disconnectConnectionById(id: string) {
	// No try/catch: a failed disconnect must reach the caller, which keeps the
	// dialog open and says the row is still there. It used to be swallowed
	// with a comment saying "card stays put so the user can retry" — with
	// nothing on screen telling them there was anything to retry.
	await disconnectConnection(id);
	connections = connections.filter((conn) => conn.id !== id);
}

// Connections redesign — asks the provider whether one connection still
// works and folds the answer back into the list.
//
// This is what finally calls checkConnectionHealth (health.ts), which had
// never had a caller: status was only ever written as a side effect of a
// provider read during a chat turn, so a revoked token read "Connected" on
// this tab until a question happened to need it. The tab fires this when a
// detail dialog opens — the moment the user is asking about that account —
// rather than one network call per provider on every visit.
async function recheckConnectionHealth(id: string) {
	// Deliberately quiet on failure: the user asked to LOOK at a connection,
	// not to change one, and a check that could not run has changed nothing
	// and lost nothing. The row keeps the last status we knew. A recovery card
	// here would be a message about our own bookkeeping.
	try {
		const fresh = await recheckConnection(id);
		patchConnectionLocal(id, {
			status: fresh.status,
			statusDetail: fresh.statusDetail,
			statusChangedAt: fresh.statusChangedAt,
			lastUsedAt: fresh.lastUsedAt,
		});
	} catch {
		// Intentionally ignored — see above.
	}
}

function startConnect(provider: ConnectionProvider) {
	reconnectConnectionId = null;
	wizardRequestedCapabilities = [];
	connectWizardProvider = provider;
}

function reconnectConnection(connectionId: string) {
	const target = connections.find((conn) => conn.id === connectionId);
	reconnectConnectionId = connectionId;
	wizardRequestedCapabilities =
		target?.provider === "onedrive" ? target.capabilities : [];
	connectWizardProvider = (target?.provider as ConnectionProvider) ?? null;
}

// Connections redesign — "Ask again" on a capability the provider denied.
// Re-opens the same wizard in reconnect mode with the denied capability
// pre-ticked. Microsoft preserves the user’s current switches during consent.
function askAgainForCapability(connectionId: string, capability: string) {
	const target = connections.find((conn) => conn.id === connectionId);
	if (!target) return;
	reconnectConnectionId = connectionId;
	const alreadySelected =
		target.provider === "onedrive" ||
		target.provider === "apple" ||
		(target.provider === "google" &&
			((data as SettingsPageData).gmailPilotEnabled ||
				(data as SettingsPageData).drivePilotEnabled))
			? target.capabilities
			: (target.grantedCapabilities ?? []);
	wizardRequestedCapabilities = [...new Set([...alreadySelected, capability])];
	connectWizardProvider = target.provider as ConnectionProvider;
}

function closeConnectWizard() {
	connectWizardProvider = null;
	reconnectConnectionId = null;
	wizardRequestedCapabilities = [];
}

function handleConnectWizardConnected() {
	void loadConnections();
}

function openAdminIntegrations() {
	closeConnectWizard();
	if (isAdmin) void goto(ADMIN_INTEGRATIONS_HREF);
}

function openPrivacyAction(action: PrivacyAction) {
	privacyAction = action;
	privacyPassword = "";
	privacyError = "";
	privacyMessage = "";
	showPrivacyPw = false;
}

function closePrivacyAction() {
	privacyAction = null;
	privacyPassword = "";
	privacyError = "";
	showPrivacyPw = false;
}

function clearWorkspaceClientState() {
	reconcileConversationSnapshot([], { resetLocalState: true });
	projects.set([]);
	currentConversationId.set(null);
	clearConversationSessionState();
	analyticsData = null;
	analyticsError = "";
	// Deliberate wipe: let the Profile $effect read the emptied account once.
	analyticsLoaded = false;
}

async function downloadArchive(password: string) {
	const archive = await downloadAccountDataArchive(password);
	saveBlobAsDownload(archive.blob, archive.filename);
}

async function confirmPrivacyAction() {
	if (!privacyAction) return;
	privacyError = "";
	privacyLoading = true;
	const action = privacyAction;
	try {
		if (action === "archive") {
			await downloadArchive(privacyPassword);
			privacyMessage = $t("settings_archiveDownloaded");
			closePrivacyAction();
			return;
		}
		if (action === "clearMemory") {
			const cleanup = await clearMemoryAndKnowledge(privacyPassword);
			privacyMessage = cleanup.nativeCleanupPending
				? ""
				: $t("settings_clearMemorySuccess");
			window.dispatchEvent(new Event("memory-cleanup-changed"));
			closePrivacyAction();
			return;
		}
		if (action === "clearWorkspace") {
			await clearWorkspaceData(privacyPassword);
			clearWorkspaceClientState();
			closePrivacyAction();
			await goto("/login");
			return;
		}
		await deleteAccount(privacyPassword);
		clearWorkspaceClientState();
		closePrivacyAction();
		await goto("/login");
	} catch (error: unknown) {
		privacyError = accountErrorMessage(error);
	} finally {
		privacyLoading = false;
	}
}

async function downloadArchiveFromDestructiveModal() {
	if (!privacyPassword || privacyLoading) return;
	privacyError = "";
	privacyLoading = true;
	try {
		await downloadArchive(privacyPassword);
		privacyMessage = $t("settings_archiveDownloaded");
	} catch (error: unknown) {
		privacyError = accountErrorMessage(error);
	} finally {
		privacyLoading = false;
	}
}

// `patch` is what the admin System pane changed. Called without one (any other
// caller), it still writes the whole config, exactly as before. Returns whether
// the write landed: the System pane must keep its edits pending when it did
// not, or a rejected save would quietly read as "all saved".
async function saveAdminConfig(
	patch?: Record<string, string>,
): Promise<boolean> {
	adminSaving = true;
	adminMessage = "";
	adminError = "";
	try {
		const configToSave = patch ? { ...patch } : { ...adminConfig };
		if (configToSave.WEB_PUSH_VAPID_PRIVATE_KEY === "[set]") {
			delete configToSave.WEB_PUSH_VAPID_PRIVATE_KEY;
		}
		await updateAdminConfig(configToSave);
		await invalidate("app:shell");
		showAdminMessage("Configuration saved.");
		return true;
	} catch (error: unknown) {
		adminError = errorMessage(error);
		return false;
	} finally {
		adminSaving = false;
	}
}

$effect(() => {
	if (surface !== "admin") return;
	untrack(() => {
		void (async () => {
			if (!analyticsData && !analyticsLoading) await loadAnalytics();
			await loadAllAdminUsers();
		})();
	});
});

// Activity and Connections can grow substantially after a direct jump to a
// later section. Hold its heading where it landed while the first reads settle.
async function keepSectionPosition(load: () => Promise<unknown>) {
	const scroller = scrollRoot;
	const hash = window.location.hash;
	const section = document.getElementById(hash.slice(1));
	if (!scroller || !section?.hasAttribute("data-section")) {
		await load();
		return;
	}

	const top = section.getBoundingClientRect().top;
	const viewport = scroller.getBoundingClientRect();
	if (top < viewport.top || top >= viewport.bottom) {
		await load();
		return;
	}

	const interaction = new AbortController();
	const cancel = () => interaction.abort();
	for (const event of ["pointerdown", "wheel", "keydown", "resize"]) {
		window.addEventListener(event, cancel, {
			capture: true,
			passive: true,
			signal: interaction.signal,
		});
	}
	try {
		await load();
		await tick();
		if (
			!interaction.signal.aborted &&
			section.isConnected &&
			window.location.hash === hash
		) {
			scroller.scrollTop +=
				(section.getBoundingClientRect().top - top) /
				(scroller.currentCSSZoom || 1);
		}
	} finally {
		interaction.abort();
	}
}

onMount(() => {
	if (surface !== "settings") return;
	const loadSections = () => {
		void keepSectionPosition(() =>
			Promise.all([loadConnections(), loadLocality(), loadAnalytics()]),
		);
	};
	if (typeof requestIdleCallback === "function") {
		const idle = requestIdleCallback(loadSections, { timeout: 500 });
		return () => cancelIdleCallback(idle);
	}
	if (typeof IntersectionObserver !== "function" || !scrollRoot) {
		const timer = setTimeout(loadSections);
		return () => clearTimeout(timer);
	}
	const observer = new IntersectionObserver(
		(entries) => {
			const visible = entries.filter((entry) => entry.isIntersecting);
			if (visible.length === 0) return;
			void keepSectionPosition(() =>
				Promise.all(
					visible.flatMap(({ target }) => {
						observer.unobserve(target);
						return target.id === "activity"
							? [loadAnalytics()]
							: [loadConnections(), loadLocality()];
					}),
				),
			);
		},
		{ root: scrollRoot, rootMargin: "300px" },
	);
	for (const target of scrollRoot.querySelectorAll("#activity, #connections"))
		observer.observe(target);
	return () => observer.disconnect();
});

$effect(() => {
	if (surface === "settings" && !personalityProfilesLoaded) {
		personalityProfilesLoaded = true;
		void fetchPublicPersonalityProfiles()
			.then((profiles) => {
				personalityProfiles = profiles;
				if (
					selectedPersonalityId &&
					!profiles.some((profile) => profile.id === selectedPersonalityId)
				) {
					selectedPersonalityId = null;
					void updateUserPreferences({ preferredPersonalityId: null }).catch(
						() => {},
					);
				}
			})
			// A failed fetch leaves the latch set on purpose: the row simply does
			// not appear, and the next page load asks again. Re-arming it here
			// would hand the same spin back to a server that is answering with
			// an error instead of with an empty list.
			.catch(() => {});
	}
});
</script>

{#snippet connectionsSection()}
	<section id="connections" data-section="connections" aria-labelledby="connections-heading">
		<h2 id="connections-heading" class="section-heading">{$t("settingsConnections")}</h2>
		<p class="section-lede">{$t("settings.connectionsLede")}</p>
		<SettingsConnectionsTab
				{connections}
				loading={connectionsLoading || !connectionsLoaded}
				loadFailed={connectionsLoadFailed}
				onRetryLoad={loadConnections}
				onToggleCapability={toggleConnectionCapability}
				onToggleAllowWrites={toggleConnectionAllowWrites}
				gmailPilotEnabled={(data as SettingsPageData).gmailPilotEnabled ?? false}
				drivePilotEnabled={(data as SettingsPageData).drivePilotEnabled ?? false}
				onRequestGoogleCalendarWrites={(data as SettingsPageData).googleCalendarWriteReviewEnabled ? requestGoogleCalendarWrites : undefined}
				onEnableImmichWrites={enableConnectionWriteKey}
				onToggleDefaultOn={toggleConnectionDefaultOn}
				onUpdateWriteAllowlist={updateConnectionWriteAllowlist}
				onUpdateOwnTracksHome={updateConnectionOwnTracksHome}
				onDisconnect={disconnectConnectionById}
				onRecheck={recheckConnectionHealth}
				onStartConnect={startConnect}
				onReconnect={reconnectConnection}
				onAskAgain={askAgainForCapability}
				{localDistill}
				localityLoading={localityLoading || !localityLoaded}
				{localityLoadFailed}
				onRetryLocality={loadLocality}
				onToggleLocalDistill={toggleLocalDistill}
			/>
	</section>
{/snippet}

<div class="flex h-full min-h-0 w-full flex-1 flex-col overflow-y-auto" bind:this={scrollRoot} data-testid="settings-scroller" data-page-column>
	<div class="settings-shell mx-auto w-full" bind:this={columnEl}>
		{#if surface === "admin" && isAdmin}
			<a href="/settings" class="btn-ghost mb-4">{$t("settings")}</a>
			<h1 class="page-title mb-5">{$t("settingsAdministration")}</h1>
			<SettingsAdministrationTab
				currentUserId={data.userSettings.id}
				adminHasTwoStep={twoStepStatus.enabled}
				{modelNames}
				{availableModels}
				bind:adminConfig
				bind:adminConfigSaved
				envDefaults={(data as SettingsPageData).envDefaults ?? {}}
				{adminSaving}
				{adminMessage}
				{adminError}
				onSaveAdminConfig={saveAdminConfig}
				systemAnalyticsData={analyticsData}
				systemAnalyticsLoading={analyticsLoading}
				systemAnalyticsError={analyticsError}
				{modelIcons}
				onRetrySystemAnalytics={loadAnalytics}
				selectedSystemMonth={systemAnalyticsMonth}
				onSystemMonthChange={handleSystemMonthChange}
				systemAnalyticsUsers={allAdminUsers}
				excludedUserIds={excludedAnalyticsUserIds}
				onExcludedUsersChange={handleExcludedUsersChange}
			/>
		{:else if surface === "skills"}
			<a href="/settings#assistant" class="btn-ghost mb-4">{$t("settings_skillsManagerBack")}</a>
			<h1 class="page-title mb-5">{$t("settings_skillsManagerTitle")}</h1>
			<div data-testid="skills-fullview">
				<UserSkillsSettingsSurface skillsEnabled={data.composerCommandRegistryEnabled ?? false} />
			</div>
		{:else}
			<h1 class="page-title mb-5">{$t("settings")}</h1>
			<div class:activity-open={activityViewOpen}>
				<SectionLayout>
					{#snippet index()}
						<SectionIndex {items} mode="scroll" hash="replace" ariaLabel={$t("settings.sectionNavLabel")} {scrollRoot} {columnEl} />
					{/snippet}
					{@render profileSections()}
				</SectionLayout>
			</div>
			<InstructionsDialog
				open={instructionsDialogOpen}
				scope={PERSONAL_INSTRUCTION_SCOPE}
				scopes={PERSONAL_INSTRUCTION_SCOPES}
				initialText={{ personal: personalInstructions ?? "" }}
				onSave={savePersonalInstructions}
				onClose={() => (instructionsDialogOpen = false)}
			/>
			{#if connectWizardProvider}
			<ConnectWizardModal
				provider={connectWizardProvider}
				{reconnectConnectionId}
				reconnectConnection={reconnectConnectionRecord}
				gmailPilotEnabled={(data as SettingsPageData).gmailPilotEnabled ?? false}
				drivePilotEnabled={(data as SettingsPageData).drivePilotEnabled ?? false}
				canRequestGoogleCalendarEditing={(data as SettingsPageData).googleCalendarWriteReviewEnabled ?? false}
				requestedCapabilities={wizardRequestedCapabilities}
				{isAdmin}
				onOpenAdminIntegrations={openAdminIntegrations}
				onClose={closeConnectWizard}
				onConnected={handleConnectWizardConnected}
			/>
		{/if}
		{/if}
	</div>
</div>

{#snippet profileSections()}
	<SettingsProfileTab
				bind:activityViewOpen={() => activityViewOpen, setActivityView}
		userId={data.userSettings.id}
				userDisplayName={savedDisplayName}
				userEmail={accountBaseline.email}
				profilePicture={$avatarState.profilePicture}
				cacheBuster={$avatarState.cacheBuster}
				{removingPhoto}
				onOpenPictureEditor={() => (showPictureEditor = true)}
				onRemovePhoto={removePhoto}
				bind:name
				bind:email
				bind:emailPassword
				emailPasswordWanted={isEmailPasswordWanted(accountValues, accountBaseline)}
				bind:currentPassword
				bind:newPassword
				bind:confirmPassword
				bind:showCurrentPw
				bind:showNewPw
				bind:showConfirmPw
				{accountSaving}
				{accountDirty}
				savedAtLabel={accountSavedAtLabel}
				{signedOutOtherDevices}
				twoStep={twoStepStatus}
				onTwoStepChanged={(next) => (twoStepStatus = next)}
				onSaveAccount={saveAccount}
				onDiscardAccount={discardAccount}
				availableModels={profileAvailableModels}
				{selectedModel}
				{effectiveModel}
				{systemDefaultModel}
				{selectedTheme}
				{selectedTitleLanguage}
				{selectedUiLanguage}
				{selectedTimeZone}
				{detectedTimeZone}
				onChangeModel={changeModel}
				onChangeTheme={changeTheme}
				onChangeTitleLanguage={changeTitleLanguage}
				onChangeUiLanguage={changeUiLanguage}
				onChangeTimeZone={changeTimeZone}
				sendWithEnter={selectedSendWithEnter}
				{sendWithEnterSaving}
				onChangeSendWithEnter={changeSendWithEnter}
				memoryEnabled={selectedMemoryEnabled}
				{memorySaving}
				onChangeMemoryEnabled={changeMemoryEnabled}
				picturesAndVideosEnabled={selectedPicturesAndVideos}
				{picturesAndVideosSaving}
				onChangePicturesAndVideos={changePicturesAndVideos}
				{personalInstructions}
				onOpenPersonalInstructions={() => (instructionsDialogOpen = true)}
				{personalityProfiles}
				{selectedPersonalityId}
				onChangePersonality={changePersonality}
				onOpenDownloadArchive={() => openPrivacyAction('archive')}
				onOpenClearMemory={() => openPrivacyAction('clearMemory')}
				onOpenClearWorkspace={() => openPrivacyAction('clearWorkspace')}
				onOpenDeleteModal={() => openPrivacyAction('deleteAccount')}
				{archiveLoading}
				{clearMemoryLoading}
				{clearWorkspaceLoading}
				privacyControlsError={privacyError}
				privacyControlsMessage={privacyMessage}
				skillsEnabled={(data as SettingsPageData).composerCommandRegistryEnabled ?? false}
				projects={$projects}
				readAloudVoices={(data as SettingsPageData).readAloudVoices ?? null}
				personalAnalyticsData={analyticsData}
				personalAnalyticsLoading={!analyticsLoaded || analyticsLoading}
				personalAnalyticsError={analyticsError}
				{modelNames}
				{modelIcons}
				onRetryPersonalAnalytics={loadAnalytics}
				selectedPersonalMonth={analyticsMonth}
				onPersonalMonthChange={handleMonthChange}
				onPersonalTimelineChange={handleTimelineChange}
				{connectionsSection}
			/>
{/snippet}

{#if showPictureEditor}
	<ProfilePictureEditor
		onClose={() => (showPictureEditor = false)}
		onUploaded={() => {
			setAvatarUploaded(data.userSettings.id);
			showPictureEditor = false;
		}}
	/>
{/if}

{#if privacyAction}
	<PrivacyActionModal
		action={privacyAction}
		bind:password={privacyPassword}
		error={privacyError}
		loading={privacyLoading}
		bind:showPassword={showPrivacyPw}
		onConfirm={confirmPrivacyAction}
		onCancel={closePrivacyAction}
		onDownloadArchive={downloadArchiveFromDestructiveModal}
	/>
{/if}

<style>
	.activity-open :global(.section-layout) {
		display: block;
	}
	.activity-open :global(.section-index) {
		display: none;
	}

	:global(.pref-pill) {
		padding: 0.375rem 0.875rem;
		border-radius: var(--radius-full);
		border: 1px solid var(--border-default);
		font-size: 0.8125rem;
		color: var(--text-secondary);
		background: var(--surface-page);
		cursor: pointer;
		transition: all var(--duration-standard);
	}

	:global(.pref-pill:hover) {
		border-color: var(--accent);
		color: var(--text-primary);
	}

	:global(.pref-pill-active) {
		border-color: var(--accent);
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 10%, var(--surface-page) 90%);
		font-weight: 500;
	}

	:global(.stat-card) {
		background: var(--surface-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 0.75rem;
	}

	:global(.stat-value) {
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--text-primary);
		line-height: 1.2;
	}

	:global(.stat-label) {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin-top: 0.25rem;
	}

	:global(.stat-card--hero) {
		background: var(--surface-page);
		border: 1px solid var(--accent);
		border-radius: var(--radius-md);
		padding: 0.75rem;
	}

	:global(.stat-value-hero) {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--accent);
		line-height: 1.1;
	}

	:global(.stat-comparison) {
		font-size: 0.7rem;
		color: var(--text-muted);
		margin-top: 0.35rem;
	}

	:global(.month-label) {
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--text-primary);
		min-width: 7rem;
		text-align: center;
	}

	:global(.month-nav-btn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-full);
		background: var(--surface-page);
		color: var(--text-secondary);
		font-size: 0.75rem;
		cursor: pointer;
		transition: border-color var(--duration-standard);
	}

	:global(.month-nav-btn:hover:not(:disabled)) {
		border-color: var(--accent);
		color: var(--accent);
	}

	:global(.month-nav-btn:disabled) {
		opacity: 0.35;
		cursor: default;
	}

	:global(.month-alltime-btn) {
		margin-left: 0.5rem;
		font-size: 0.72rem;
		color: var(--text-muted);
		cursor: pointer;
		border: none;
		background: none;
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	:global(.month-alltime-btn:hover) {
		color: var(--accent);
	}

	:global(.timeline-toggle-btn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 26px;
		border: none;
		border-radius: var(--radius-full);
		background: transparent;
		color: var(--text-muted);
		font-size: 0.72rem;
		font-weight: 500;
		cursor: pointer;
		transition: background var(--duration-standard), color var(--duration-standard);
	}

	:global(.timeline-toggle-btn--active) {
		background: var(--accent-fill);
		color: var(--on-accent);
	}

	/* One width for Profile, Connections and Administration. The switcher
	   sits inside this shell, so two widths meant the control resized under
	   the cursor when you clicked it. */
	.settings-shell {
		container: settings-shell / inline-size;
		max-width: calc(224px + var(--space-xl) + 880px + 2 * var(--space-lg));
		padding: var(--space-lg);
	}

	@media (max-width: 639px) {
		.settings-shell {
			padding: var(--space-md);
		}
	}

</style>
