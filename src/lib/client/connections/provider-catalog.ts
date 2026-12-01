// Issue 7.1 — client-side provider catalog for the Connections settings
// panel. This is a MANUAL MIRROR of the server-only
// src/lib/server/services/connections/registry.ts (PROVIDER_META). Client
// code must never import from $lib/server, so this data is duplicated
// on purpose rather than shared — the same posture as the ConnectionPublic
// mirror in src/lib/client/api/connections.ts. Keep the two files in sync
// whenever a provider's capabilities/connect method/displayName changes.

export type Capability =
	| "cycling"
	| "calendar"
	| "files"
	| "photos"
	| "email"
	| "location"
	| "media"
	| "contacts"
	| "repos"
	| "tasks"
	| "teams_chat"
	| "teams_channels"
	| "teams_files";

export type ConnectMethod =
	| "oauth"
	| "local-bridge"
	| "login-flow-v2"
	| "pin-link"
	| "password-key"
	| "app-password";

// Catalog grouping (ADR-0051 Decision 2, slice E1). "product" = a concrete,
// branded product integration; "custom" = a generic protocol adapter the user
// points at their own server. The "Add a connection" list renders a divider
// between the two groups (see groupConnectableProviders below). Mirror of
// ProviderGroup in the server registry (registry.ts) — keep in sync.
export type ProviderGroup = "product" | "custom";

export type ConnectionProvider =
	| "nextcloud"
	| "immich"
	| "imap"
	| "google"
	| "apple"
	| "plex"
	| "bosch"
	| "owntracks"
	| "contacts"
	| "github"
	| "onedrive"
	| "caldav";

export type ProviderCatalogEntry = {
	displayName: string;
	capabilities: Capability[];
	connectMethod: ConnectMethod;
	// Can the user turn "allow writes" on for this provider at all? False
	// for read-only providers (plex/owntracks/contacts) — the panel hides
	// the allow-writes toggle entirely for those.
	writable: boolean;
	// True only for the (currently one) provider whose writes are scoped by
	// filesystem-style root paths (nextcloud) — that gets the
	// write-allowlist chip editor. Other writable providers (calendar/
	// email/immich) confirm every write individually instead, so the panel
	// shows a one-line note rather than an allowlist editor for them.
	pathBasedWrites: boolean;
	// Name of a @lucide/svelte icon component (e.g. "Cloud"). Looked up by
	// the panel via a small local icon map — kept as a string here so this
	// module has no Svelte/component dependency.
	icon: string;
	// True if this provider has its own standalone connect flow and should
	// be offered in the "Add a connection" list. False for resolver-only
	// providers (currently just "contacts") that ride on another
	// connection's capability (Google/Apple/Nextcloud contacts) instead of
	// having a connect route of their own — see
	// ConnectWizardModal.svelte's "unavailable" fallback for the backstop
	// if one of these is ever opened directly.
	connectable: boolean;
	// Which "Add a connection" group this provider belongs to — a branded
	// product vs a generic protocol integration (see ProviderGroup above).
	group: ProviderGroup;
};

export const PROVIDER_CATALOG: Record<
	ConnectionProvider,
	ProviderCatalogEntry
> = {
	nextcloud: {
		displayName: "Nextcloud",
		capabilities: ["files", "contacts"],
		connectMethod: "login-flow-v2",
		writable: true,
		pathBasedWrites: true,
		icon: "Cloud",
		connectable: true,
		group: "product",
	},
	immich: {
		displayName: "Immich",
		capabilities: ["photos"],
		connectMethod: "password-key",
		writable: true,
		pathBasedWrites: false,
		icon: "Image",
		connectable: true,
		group: "product",
	},
	imap: {
		displayName: "Other email",
		capabilities: ["email"],
		connectMethod: "app-password",
		writable: true,
		pathBasedWrites: false,
		icon: "Mail",
		connectable: true,
		group: "product",
	},
	google: {
		displayName: "Google",
		capabilities: ["calendar", "contacts", "email", "files", "tasks"],
		connectMethod: "oauth",
		writable: true,
		pathBasedWrites: false,
		icon: "Calendar",
		connectable: true,
		group: "product",
	},
	apple: {
		displayName: "Apple",
		capabilities: ["calendar", "contacts", "email"],
		connectMethod: "app-password",
		writable: true,
		pathBasedWrites: false,
		icon: "Apple",
		connectable: true,
		group: "product",
	},
	plex: {
		displayName: "Plex",
		capabilities: ["media"],
		connectMethod: "pin-link",
		writable: false,
		pathBasedWrites: false,
		icon: "CirclePlay",
		connectable: true,
		group: "product",
	},
	bosch: {
		displayName: "Bosch eBike Flow",
		capabilities: ["cycling"],
		connectMethod: "local-bridge",
		group: "product",
		writable: false,
		pathBasedWrites: false,
		icon: "Bike",
		connectable: true,
	},
	owntracks: {
		displayName: "OwnTracks",
		capabilities: ["location"],
		connectMethod: "password-key",
		writable: false,
		pathBasedWrites: false,
		icon: "MapPin",
		connectable: true,
		group: "product",
	},
	contacts: {
		displayName: "Contacts (CardDAV)",
		capabilities: ["contacts"],
		connectMethod: "app-password",
		writable: false,
		pathBasedWrites: false,
		icon: "Contact",
		// Resolver-only: contacts ride on Google/Apple/Nextcloud connections
		// and have no standalone connect route (see registry.ts on the
		// server side). Excluded from the "Add a connection" list.
		connectable: false,
		// Generic CardDAV protocol integration (grouped with other custom
		// integrations even though it isn't connectable and won't appear in the
		// add list).
		group: "custom",
	},
	github: {
		displayName: "GitHub",
		capabilities: ["repos"],
		connectMethod: "app-password",
		// Read-only in v1 (see providers/github.ts) — no allow-writes toggle.
		writable: false,
		pathBasedWrites: false,
		icon: "Github",
		connectable: true,
		group: "product",
	},
	onedrive: {
		displayName: "Microsoft",
		capabilities: [
			"files",
			"calendar",
			"email",
			"contacts",
			"teams_chat",
			"teams_channels",
			"teams_files",
		],
		connectMethod: "oauth",
		writable: true,
		pathBasedWrites: true,
		icon: "Cloud",
		connectable: true,
		group: "product",
	},
	// Task 9b: widened from tasks-only (9a) — a caldav connection now discovers
	// and can serve calendar/contacts/tasks (see registry.ts's PROVIDER_META
	// .caldav for the same widening server-side); which of the three a given
	// connection actually has enabled reflects what its server supports (see
	// capabilitiesFromConfig in providers/caldav-tasks.ts).
	caldav: {
		displayName: "CalDAV",
		capabilities: ["tasks", "calendar", "contacts"],
		connectMethod: "app-password",
		// Read-only in v1 (see providers/caldav-tasks.ts) — no allow-writes toggle.
		writable: false,
		pathBasedWrites: false,
		icon: "ListTodo",
		connectable: true,
		group: "custom",
	},
};

export const PROVIDER_LIST: ConnectionProvider[] = Object.keys(
	PROVIDER_CATALOG,
) as ConnectionProvider[];

// Providers to offer in the "Add a connection" list (SettingsConnectionsTab).
// Excludes resolver-only providers like "contacts" — see the `connectable`
// flag above.
export const CONNECTABLE_PROVIDER_LIST: ConnectionProvider[] =
	PROVIDER_LIST.filter((provider) => PROVIDER_CATALOG[provider].connectable);

// ADR-0051 Decision 2 (slice E1) — splits CONNECTABLE_PROVIDER_LIST into the
// two catalog groups for the "Add a connection" list's divider. Ordering
// within each group is preserved from CONNECTABLE_PROVIDER_LIST (i.e. from
// PROVIDER_CATALOG's declaration order). Resolver-only providers (e.g.
// contacts) are already absent because they aren't connectable.
export type ConnectableProviderGroups = {
	product: ConnectionProvider[];
	custom: ConnectionProvider[];
};

export function groupConnectableProviders(): ConnectableProviderGroups {
	const product: ConnectionProvider[] = [];
	const custom: ConnectionProvider[] = [];
	for (const provider of CONNECTABLE_PROVIDER_LIST) {
		if (PROVIDER_CATALOG[provider].group === "product") {
			product.push(provider);
		} else {
			custom.push(provider);
		}
	}
	return { product, custom };
}

export function isKnownProvider(
	provider: string,
): provider is ConnectionProvider {
	return provider in PROVIDER_CATALOG;
}

// Falls back to a minimal, still-usable entry for a provider id the client
// catalog doesn't (yet) recognize, so a server-added provider never crashes
// the panel — it just renders generically until the catalog is updated.
export function getProviderCatalogEntry(
	provider: string,
	gmailPilotEnabled = false,
	drivePilotEnabled = false,
): ProviderCatalogEntry {
	if (provider === "google") {
		const entry = PROVIDER_CATALOG.google;
		return {
			...entry,
			capabilities: entry.capabilities.filter(
				(cap) =>
					(cap !== "email" || gmailPilotEnabled) &&
					(cap !== "files" || drivePilotEnabled),
			),
		};
	}
	if (isKnownProvider(provider)) {
		return PROVIDER_CATALOG[provider];
	}
	return {
		displayName: provider,
		capabilities: [],
		connectMethod: "password-key",
		writable: false,
		pathBasedWrites: false,
		icon: "Cloud",
		connectable: false,
		group: "custom",
	};
}

/** The visible secondary identity of a saved Plex connection. */
export function plexAccountLabel(
	connection: {
		label: string;
		accountIdentifier: string | null;
		accountDisplayName?: string | null;
	},
	providerName: string,
): string | null {
	const identifier = connection.accountIdentifier?.trim();
	const accountName = connection.accountDisplayName?.trim();
	if (accountName && accountName !== identifier) return accountName;
	const serverName = connection.label.trim();
	return serverName && serverName !== identifier && serverName !== providerName
		? serverName
		: null;
}

export function providerDisplayName(
	provider: string,
	translate: (key: "connections.provider.imap.name") => string,
): string {
	return provider === "imap"
		? translate("connections.provider.imap.name")
		: getProviderCatalogEntry(provider).displayName;
}
