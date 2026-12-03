<script lang="ts">
import {
	analyticsPeriod,
	resetAnalyticsPeriodOnExit,
} from "$lib/stores/analytics-period";
import { isPlexCategory } from "$lib/shared/plex-categories";
import { onMount, tick, untrack } from "svelte";
import { get } from "svelte/store";
import { afterNavigate, goto, onNavigate, replaceState } from "$app/navigation";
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
import ProfilePictureEditor from "$lib/components/ui/ProfilePictureEditor.svelte";
import InstructionsDialog from "$lib/components/instructions/InstructionsDialog.svelte";
import {
	type InstructionScope,
	normalizeInstructionText,
} from "$lib/shared/instructions";
import { fetchPublicPersonalityProfiles } from "$lib/client/api/admin";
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
import SettingsConnectionsTab from "./_components/SettingsConnectionsTab.svelte";
import SettingsProfileTab from "./_components/SettingsProfileTab.svelte";
import { getOAuthErrorReasonKey } from "./oauth-return";
import type { ModelId, UserModelPreference } from "$lib/model-types";
import type { TwoStepStatus } from "$lib/client/api/settings";
import type { PageProps, Snapshot } from "./$types";

let { data }: PageProps = $props();
const getData = () => data;

const initialUserSettings = getData().userSettings;
const initialPreferences = initialUserSettings.preferences;
const isAdmin = initialUserSettings.role === "admin";
// Spec §3.2's Account row. The server load owns the truth; a change from the
// row updates this so the card does not wait for a reload.
let twoStepStatus = $state<TwoStepStatus>(untrack(() => data.twoStep));
let scrollRoot = $state<HTMLDivElement>();

onNavigate(({ to }) => {
	return () => resetAnalyticsPeriodOnExit(to?.url.pathname);
});

afterNavigate(({ from }) => {
	if (from?.url.pathname === "/settings/activity") {
		void tick().then(() =>
			scrollRoot
				?.querySelector<HTMLAnchorElement>('[href="/settings/activity"]')
				?.focus({ preventScroll: true }),
		);
	}
});

// Settings scrolls in its own column. Keep its exact position when the
// Skills back link traverses the browser's history.
export const snapshot: Snapshot<number> = {
	capture: () => scrollRoot?.scrollTop ?? 0,
	restore: (top) => {
		requestAnimationFrame(() => {
			if (scrollRoot) scrollRoot.scrollTop = top;
		});
	},
};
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
const profileAvailableModels = $derived(
	data.availableModels.filter((model) => model.isThirdParty !== false),
);

let savedName = $state(initialUserSettings.name ?? "");
let savedEmail = $state(initialUserSettings.email);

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

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function loadAnalytics() {
	analyticsLoading = true;
	analyticsError = "";
	try {
		analyticsData = await fetchAnalytics(
			false,
			$analyticsPeriod ?? undefined,
			"weekly",
		);
	} catch (error: unknown) {
		analyticsError = errorMessage(error);
	} finally {
		analyticsLoading = false;
		analyticsLoaded = true;
	}
}

async function removePhoto() {
	if (removingPhoto) return;
	removingPhoto = true;
	try {
		await deleteAvatar();
		setAvatarRemoved();
		showPictureEditor = false;
	} catch {
		showToast({ type: "error", message: $t("account.photoRemoveFailed") });
	} finally {
		removingPhoto = false;
	}
}

/** Localize recognized account refusals, including password checks. */
function accountErrorMessage(error: unknown): string {
	if (error instanceof ApiError && error.errorKey) {
		const key = error.errorKey as I18nKey;
		const translated = $t(key);
		// An unknown key comes back as itself.
		if (translated !== key) return translated;
	}
	return errorMessage(error);
}

async function saveName(name: string) {
	const saved = await updateProfile({ name });
	savedName = saved.name ?? "";
}

async function saveEmail(email: string, currentPassword: string) {
	const saved = await updateProfile({ email, currentPassword });
	savedEmail = saved.email;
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
	const connection = connections.find((conn) => conn.id === id);
	const revocation = await disconnectConnection(id);
	connections = connections.filter((conn) => conn.id !== id);
	if (!connection) return;
	const provider = providerDisplayName(connection.provider, $t);
	switch (revocation) {
		case "revoked":
			showToast({ type: "success", message: $t("connections.disconnect.revoked", { provider }) });
			break;
		case "requested":
			showToast({ type: "success", message: $t("connections.disconnect.requested", { provider }) });
			break;
		case "failed":
			showToast({ type: "error", message: $t("connections.disconnect.revokeFailed", { provider }) });
			break;
	}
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
			(data.gmailPilotEnabled || data.drivePilotEnabled))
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
	if (!personalityProfilesLoaded) {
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
				gmailPilotEnabled={data.gmailPilotEnabled ?? false}
				drivePilotEnabled={data.drivePilotEnabled ?? false}
				onRequestGoogleCalendarWrites={data.googleCalendarWriteReviewEnabled ? requestGoogleCalendarWrites : undefined}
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
			<h1 class="page-title mb-5">{$t("settings")}</h1>
							<SectionLayout>
					{#snippet index()}
						<SectionIndex {items} mode="scroll" hash="replace" ariaLabel={$t("settings.sectionNavLabel")} {scrollRoot} {columnEl} />
					{/snippet}
					{@render profileSections()}
				</SectionLayout>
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
				gmailPilotEnabled={data.gmailPilotEnabled ?? false}
				drivePilotEnabled={data.drivePilotEnabled ?? false}
				canRequestGoogleCalendarEditing={data.googleCalendarWriteReviewEnabled ?? false}
				requestedCapabilities={wizardRequestedCapabilities}
				{isAdmin}
				onOpenAdminIntegrations={openAdminIntegrations}
				onClose={closeConnectWizard}
				onConnected={handleConnectWizardConnected}
			/>
		{/if}
	</div>
</div>

{#snippet profileSections()}
	<SettingsProfileTab
		userId={data.userSettings.id}
				{savedName}
				{savedEmail}
				profilePicture={$avatarState.profilePicture}
				cacheBuster={$avatarState.cacheBuster}
				onOpenPictureEditor={() => (showPictureEditor = true)}
				onSaveName={saveName}
				onSaveEmail={saveEmail}
				onChangePassword={updatePassword}
				{accountErrorMessage}
				twoStep={twoStepStatus}
				onTwoStepChanged={(next) => (twoStepStatus = next)}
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
				skillsEnabled={data.composerCommandRegistryEnabled ?? false}
				projects={$projects}
				readAloudVoices={data.readAloudVoices ?? null}
				personalAnalyticsData={analyticsData}
				personalAnalyticsLoading={!analyticsLoaded || analyticsLoading}
				personalAnalyticsError={analyticsError}
				onRetryPersonalAnalytics={loadAnalytics}
				{connectionsSection}
			/>
{/snippet}

{#if showPictureEditor}
	<ProfilePictureEditor
		phonePresentation="sheet"
		onRemovePhoto={$avatarState.profilePicture ? removePhoto : undefined}
		{removingPhoto}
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

	:global(.stat-card > .stat-label),
	:global(.stat-card--hero > .stat-label) {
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


	/* Settings and Administration share their content width. */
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
