import type {
	BoschHostedGrant,
	BoschHostedSetup,
	BoschHostedStart,
} from "$lib/shared/bosch-hosted";
import type { ConnectionRevocation } from "$lib/shared/connection-disconnect";
import type { PlexCategory } from "$lib/shared/plex-categories";
import { requestJson, requestVoid } from "./http";

// Client-side mirror of the server ConnectionPublic DTO
// (src/lib/server/services/connections/store.ts). Never add a secret field
// here — the server DTO deliberately excludes them.
export type ConnectionPublic = {
	id: string;
	provider: string;
	label: string;
	accountIdentifier: string | null;
	accountDisplayName?: string | null;
	status: "connected" | "needs_reauth" | "error" | "disconnected";
	statusDetail: string | null;
	defaultOn: boolean;
	allowWrites: boolean;
	writeAllowlist: string[];
	capabilities: string[];
	plexCategories?: PlexCategory[];
	// Connections redesign — what the PROVIDER granted, as opposed to
	// `capabilities`, which is what the user has switched on. A capability in
	// the provider's catalogue but missing here was denied (Google Contacts
	// unticked on the consent screen, a CalDAV server with no address books),
	// and the detail dialog renders it as a greyed line with "Ask again"
	// instead of a switch with no permission behind it. Optional so a response
	// from an older server (or a hand-built test fixture) still type-checks;
	// read it through grantedCapabilitiesOf() in status-grammar.ts, which
	// falls back to the provider's full catalogue.
	grantedCapabilities?: string[];
	config: Record<string, unknown>;
	oauthScopes: string[];
	tokenExpiresAt: number | null;
	hasSecret: boolean;
	hasWriteSecret: boolean;
	// Connections redesign — the "and when" half of the status sentence.
	// Optional/nullable: null when a connection has never been read through,
	// or has never changed status since it was created.
	lastUsedAt?: number | null;
	statusChangedAt?: number | null;
	createdAt: number;
	updatedAt: number;
};

export async function fetchConnections(): Promise<ConnectionPublic[]> {
	const { connections } = await requestJson<{
		connections: ConnectionPublic[];
	}>("/api/connections", undefined, "Failed to load connections");
	return connections;
}

export async function updateConnection(
	id: string,
	patch: {
		allowWrites?: boolean;
		defaultOn?: boolean;
		capabilities?: string[];
		plexCategory?: { category: PlexCategory; enabled: boolean };
		// Issue 7.1 — root paths a path-based write provider (e.g. nextcloud)
		// is allowed to write under. Server-side validated/normalized; see
		// src/routes/api/connections/[id]/+server.ts.
		writeAllowlist?: string[];
	},
): Promise<ConnectionPublic> {
	return requestJson<ConnectionPublic>(
		`/api/connections/${id}`,
		{
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(patch),
		},
		"Failed to update connection",
	);
}

// Connections redesign — asks the server to ask the provider whether this
// connection still works, and returns the refreshed connection.
//
// The status a row shows is otherwise only ever written as a side effect of a
// provider read during a chat turn, so a token revoked at the provider reads
// "Connected" here until a question happens to need it. The tab calls this
// when a detail dialog opens — the moment the user is actually asking whether
// this account still works.
export async function recheckConnection(id: string): Promise<ConnectionPublic> {
	const { connection } = await requestJson<{ connection: ConnectionPublic }>(
		`/api/connections/${id}/recheck`,
		{ method: "POST" },
		"Failed to check this connection",
	);
	return connection;
}

export async function disconnectConnection(
	id: string,
): Promise<ConnectionRevocation> {
	const { revocation } = await requestJson<{
		revocation: ConnectionRevocation;
	}>(`/api/connections/${id}`, { method: "DELETE" }, "Failed to disconnect");
	return revocation;
}

// Issue 7.2 — feeds the chat composer's per-conversation capability toggles.
// `served` are the capabilities the user currently has a connected
// connection serving; `defaultOn` (a subset of `served`) is what the
// composer initializes its toggles to; `accounts` lists, per served
// capability, the connections serving it (for the multi-account indicator).
export type ActiveCapabilitiesAccount = {
	id: string;
	label: string;
	provider: string;
};

// Connections redesign — one entry per connection the user has, including the
// ones that are NOT currently serving anything: the composer's account list
// has to be able to say "4 of 6 accounts are ready" and point at the two that
// aren't. `capabilities` is the SERVED subset, so a selection built from this
// can only narrow what the client asks for.
export type ActiveCapabilitiesConnection = {
	id: string;
	label: string;
	provider: string;
	accountIdentifier: string | null;
	accountDisplayName?: string | null;
	status: "connected" | "needs_reauth" | "error" | "disconnected";
	defaultOn: boolean;
	capabilities: string[];
};

export type ActiveCapabilitiesResponse = {
	served: string[];
	defaultOn: string[];
	accounts: {
		capability: string;
		connections: ActiveCapabilitiesAccount[];
	}[];
	// Optional so an older server (or a test fixture) still type-checks; the
	// composer falls back to its all-or-nothing switch when it is absent.
	connections?: ActiveCapabilitiesConnection[];
};

export async function fetchActiveCapabilities(): Promise<ActiveCapabilitiesResponse> {
	return requestJson<ActiveCapabilitiesResponse>(
		"/api/connections/active-capabilities",
		undefined,
		"Failed to load active capabilities",
	);
}

// Issue 7.3 — connect wizard start/poll/devices wrappers. Each mirrors the
// EXACT request/response contract of its `+server.ts` route (read there —
// see src/routes/api/connections/<provider>/start/+server.ts) rather than
// guessing shapes.

// `signal` is optional and additive: the connect wizard shows a "Connecting
// …" state with a Cancel, and Cancel has to actually stop waiting rather than
// just hiding a request that is still in flight.
function postJson<T>(
	path: string,
	body: unknown,
	errorMessage: string,
	signal?: AbortSignal,
) {
	return requestJson<T>(
		path,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			...(signal ? { signal } : {}),
		},
		errorMessage,
	);
}

// Shared response shape for every OAuth-connectMethod provider's start route
// (currently google + onedrive) — each just returns the provider's consent-
// screen URL to redirect the browser to.
export type OAuthConnectStartResponse = { authUrl: string };
// Back-compat alias — kept so any existing import of the old Google-specific
// name keeps working.
export type GoogleConnectStartResponse = OAuthConnectStartResponse;

// POST /api/connections/google/start — src/routes/api/connections/google/start/+server.ts
export async function startGoogleConnect(
	capabilities: string[],
	calendarWriteConnectionId?: string,
	requestCalendarEditing?: boolean,
	options?: {
		googleConnectionId?: string;
		requestGmailEditing?: boolean;
		requestDriveEditing?: boolean;
		requestTasksEditing?: boolean;
	},
): Promise<OAuthConnectStartResponse> {
	return postJson<OAuthConnectStartResponse>(
		"/api/connections/google/start",
		{
			capabilities,
			...(requestCalendarEditing ? { requestCalendarEditing: true } : {}),
			...(options?.googleConnectionId
				? { googleConnectionId: options.googleConnectionId }
				: {}),
			...(options?.requestTasksEditing ? { requestTasksEditing: true } : {}),
			...(options?.requestDriveEditing ? { requestDriveEditing: true } : {}),
			...(options?.requestGmailEditing ? { requestGmailEditing: true } : {}),
			...(calendarWriteConnectionId ? { calendarWriteConnectionId } : {}),
		},
		"Failed to start Google connect",
	);
}

// POST /api/connections/onedrive/start — src/routes/api/connections/onedrive/start/+server.ts
export async function startOneDriveConnect(
	capabilities: string[],
	options?: { writePermissions?: string[]; connectionId?: string },
): Promise<OAuthConnectStartResponse> {
	return postJson<OAuthConnectStartResponse>(
		"/api/connections/onedrive/start",
		{ capabilities, ...options },
		"Failed to start OneDrive connect",
	);
}

export type NextcloudConnectStartResponse = {
	loginUrl: string;
	pollToken: string;
	pollEndpoint: string;
	serverUrl: string;
};

// POST /api/connections/nextcloud/start — src/routes/api/connections/nextcloud/start/+server.ts
export async function startNextcloudConnect(
	serverUrl: string,
): Promise<NextcloudConnectStartResponse> {
	return postJson<NextcloudConnectStartResponse>(
		"/api/connections/nextcloud/start",
		{ serverUrl },
		"Failed to start Nextcloud login",
	);
}

export type NextcloudConnectPollResponse =
	| { status: "pending" }
	| { status: "connected"; connection: ConnectionPublic };

// POST /api/connections/nextcloud/poll — src/routes/api/connections/nextcloud/poll/+server.ts
export async function pollNextcloudConnect(params: {
	serverUrl: string;
	pollToken: string;
}): Promise<NextcloudConnectPollResponse> {
	return postJson<NextcloudConnectPollResponse>(
		"/api/connections/nextcloud/poll",
		params,
		"Failed to poll Nextcloud login",
	);
}

// POST /api/connections/immich/start — src/routes/api/connections/immich/start/+server.ts
export async function startImmichConnect(
	params: {
		serverUrl: string;
		email: string;
		password: string;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/immich/start",
		params,
		"Failed to connect to the Immich server",
		signal,
	);
}

// POST /api/connections/immich/enable-writes —
// src/routes/api/connections/immich/enable-writes/+server.ts. Makes the
// write-scoped key one Immich connection writes with (the key it connected with
// can never write) from the account's password, which the server uses once and
// does not keep. It does not switch writes on: that stays the person's own
// switch, so a caller does that next with updateConnection.
export async function enableImmichWrites(
	connectionId: string,
	password: string,
): Promise<ConnectionPublic> {
	const { connection } = await postJson<{ connection: ConnectionPublic }>(
		"/api/connections/immich/enable-writes",
		{ connectionId, password },
		"Failed to create the Immich write key",
	);
	return connection;
}

type PlexServerChoice = { id: string; name: string };
type PlexReady = { status: "ready"; servers: PlexServerChoice[] };
export function startPlexLink(
	connectionId: string | null,
	signal: AbortSignal,
) {
	return postJson<
		{ attemptId: string } & ({ authUrl: string; expiresAt: number } | PlexReady)
	>(
		"/api/connections/plex/link/start",
		connectionId ? { connectionId } : {},
		"Could not start Plex sign-in",
		signal,
	);
}
export function pollPlexLink(attemptId: string, signal: AbortSignal) {
	return postJson<{ status: "pending" | "expired" } | PlexReady>(
		"/api/connections/plex/link/status",
		{ attemptId },
		"Could not find Plex servers",
		signal,
	);
}
export function selectPlexServer(
	attemptId: string,
	serverId: string,
	signal: AbortSignal,
) {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/plex/link/select",
		{ attemptId, serverId },
		"Could not connect to the Plex server",
		signal,
	);
}

// POST /api/connections/github/start — src/routes/api/connections/github/start/+server.ts
export async function startGitHubConnect(
	params: {
		token: string;
		baseUrl?: string;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/github/start",
		params,
		"Failed to connect to GitHub",
		signal,
	);
}

// POST /api/connections/apple/start — src/routes/api/connections/apple/start/+server.ts
export async function startAppleConnect(
	params: {
		appleId: string;
		appPassword: string;
		capabilities?: string[];
		mailAddress?: string;
		connectionId?: string;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/apple/start",
		params,
		"Failed to connect to Apple iCloud",
		signal,
	);
}

// POST /api/connections/caldav/start — src/routes/api/connections/caldav/start/+server.ts
export async function startCalDavConnect(
	params: {
		serverUrl: string;
		username: string;
		appPassword: string;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/caldav/start",
		params,
		"Failed to connect to the CalDAV server",
		signal,
	);
}

// POST /api/connections/email/start — src/routes/api/connections/email/start/+server.ts
export async function startEmailConnect(
	params: {
		email: string;
		imapHost: string;
		imapPort?: number;
		imapSecure?: boolean;
		password: string;
		smtpHost?: string;
		smtpPort?: number;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/email/start",
		params,
		"Failed to connect to the mailbox",
		signal,
	);
}

export type OwnTracksDevice = {
	otUser: string;
	otDevice: string;
	// Connections redesign — epoch seconds of the device's last fix, when the
	// recorder had one. Optional: the picker shows the "Last seen …" line only
	// when it is present rather than inventing one.
	lastSeen?: number;
};

// GET /api/connections/owntracks/devices — src/routes/api/connections/owntracks/devices/+server.ts
export async function fetchOwnTracksDevices(): Promise<{
	assignment: boolean;
	devices: OwnTracksDevice[];
}> {
	return requestJson<{ assignment: boolean; devices: OwnTracksDevice[] }>(
		"/api/connections/owntracks/devices",
		undefined,
		"Failed to list OwnTracks devices",
	);
}

export type NextcloudFolderSuggestion = { path: string; name: string };

// GET /api/connections/[id]/nextcloud-folders — src/routes/api/connections/[id]/nextcloud-folders/+server.ts
// Backs the write-allowlist folder editor's suggestion dropdown (Redesign
// R9, nextcloud only). Callers are expected to catch a rejection (offline /
// needs_reauth / not a nextcloud connection) and fall back to plain manual
// entry — this wrapper never swallows the error itself.
export async function fetchNextcloudFolders(
	connectionId: string,
	path?: string,
): Promise<NextcloudFolderSuggestion[]> {
	const query = path ? `?path=${encodeURIComponent(path)}` : "";
	const { folders } = await requestJson<{
		folders: NextcloudFolderSuggestion[];
	}>(
		`/api/connections/${connectionId}/nextcloud-folders${query}`,
		undefined,
		"Failed to list Nextcloud folders",
	);
	return folders;
}

const boschBikesPath = "/api/connections/bosch/bikes";

export function fetchBoschBikeNames(signal: AbortSignal) {
	return requestJson<{ bikes: { id: string; name: string | null }[] }>(
		boschBikesPath,
		{ signal },
		"Could not load Bosch bikes",
	);
}

export function saveBoschBikeName(
	id: string,
	name: string,
	signal: AbortSignal,
) {
	return requestVoid(
		boschBikesPath,
		{
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, name }),
			signal,
		},
		"Could not save Bosch bike name",
	);
}

const boschHostedPath = "/api/connections/bosch/hosted";

export function fetchHostedBoschSetup(signal?: AbortSignal) {
	return requestJson<BoschHostedSetup>(
		boschHostedPath,
		{ signal },
		"Could not load Bosch setup",
	);
}

export function startHostedBoschSetup(
	params: BoschHostedStart,
	signal?: AbortSignal,
) {
	return postJson<OAuthConnectStartResponse>(
		boschHostedPath,
		params,
		"Could not start Bosch sign-in",
		signal,
	);
}

export function updateHostedBoschGrants(
	grants: BoschHostedGrant[],
	signal?: AbortSignal,
) {
	return requestVoid(
		boschHostedPath,
		{
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ grants }),
			signal,
		},
		"Could not save Bosch permissions",
	);
}

export function startBoschPairing(signal?: AbortSignal) {
	return postJson<{ connectionId: string; pairingToken: string }>(
		"/api/connections/bosch/start",
		{},
		"Could not start Bosch pairing",
		signal,
	);
}

// POST /api/connections/owntracks/start — src/routes/api/connections/owntracks/start/+server.ts
export async function startOwnTracksConnect(
	params: {
		otUser: string;
		otDevice: string;
		label?: string;
	},
	signal?: AbortSignal,
): Promise<{ connection: ConnectionPublic }> {
	return postJson<{ connection: ConnectionPublic }>(
		"/api/connections/owntracks/start",
		params,
		"Failed to connect to OwnTracks",
		signal,
	);
}

// PATCH /api/connections/[id]/owntracks-home —
// src/routes/api/connections/[id]/owntracks-home/+server.ts
// Task 10 — sets or clears (pass both as null) the home lat/lon the
// "distance" location-tool action reads via ownTracksHomeReference. Config,
// not a secret — never touches the vault or the write-confirm firewall.
export async function updateOwnTracksHome(
	id: string,
	patch: { homeLat: number | null; homeLon: number | null },
): Promise<ConnectionPublic> {
	return requestJson<ConnectionPublic>(
		`/api/connections/${id}/owntracks-home`,
		{
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(patch),
		},
		"Failed to update the home location",
	);
}

// Issue 7.4 — locality privacy controls. Option C (warn-once before sending
// connector data to a cloud model) and Option A (per-user local-distill
// toggle). See src/lib/server/services/connections/locality.ts for the
// underlying logic these thin endpoints expose.

export type CloudWarningResponse = { shouldWarn: boolean };

// POST /api/connections/cloud-warning — src/routes/api/connections/cloud-warning/+server.ts
export async function checkCloudWarning(
	modelId: string,
	capabilities: string[],
): Promise<CloudWarningResponse> {
	return postJson<CloudWarningResponse>(
		"/api/connections/cloud-warning",
		{ modelId, capabilities },
		"Failed to check the cloud connector warning",
	);
}

// POST /api/connections/cloud-ack — src/routes/api/connections/cloud-ack/+server.ts
export async function ackCloudConnector(): Promise<void> {
	await requestVoid(
		"/api/connections/cloud-ack",
		{ method: "POST" },
		"Failed to acknowledge the cloud connector warning",
	);
}

export type LocalityResponse = { localDistill: boolean };

// GET /api/connections/locality — src/routes/api/connections/locality/+server.ts
export async function fetchLocality(): Promise<LocalityResponse> {
	return requestJson<LocalityResponse>(
		"/api/connections/locality",
		undefined,
		"Failed to load the locality preference",
	);
}

// PATCH /api/connections/locality — src/routes/api/connections/locality/+server.ts
export async function setLocalDistill(
	enabled: boolean,
): Promise<LocalityResponse> {
	return requestJson<LocalityResponse>(
		"/api/connections/locality",
		{
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ localDistill: enabled }),
		},
		"Failed to update the locality preference",
	);
}
