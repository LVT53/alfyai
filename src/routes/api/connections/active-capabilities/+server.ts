import { json } from "@sveltejs/kit";
import { requireApiUser } from "$lib/server/api/auth";
import { plexAccountDisplayName } from "$lib/server/services/connections/providers/plex";
import {
	CAPABILITIES,
	CAPABILITY_META,
} from "$lib/server/services/connections/registry";
import {
	getDefaultOnCapabilities,
	getEnabledConnectionCapabilities,
	resolveConnectionsForCapability,
} from "$lib/server/services/connections/resolve";
import { listConnectionsForUser } from "$lib/server/services/connections/store";
import type { RequestHandler } from "./$types";

// GET /api/connections/active-capabilities — feeds the chat composer
// (Issue 7.2). Returns, for the authenticated caller only:
//   - served: capabilities the user has at least one connected connection
//     serving (same predicate as getEnabledConnectionCapabilities).
//   - defaultOn: the subset of `served` with defaultOn=true on a serving
//     connection — the set the composer initializes its toggles to.
//   - accounts: per served capability, the connections serving it (id/label/
//     provider only, no secrets) so the composer can render the multi-account
//     indicator when more than one connection serves a capability.
export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	const userId = user.id;

	const [served, defaultOn] = await Promise.all([
		getEnabledConnectionCapabilities(userId),
		getDefaultOnCapabilities(userId),
	]);

	const orderedServed = CAPABILITIES.filter((capability) =>
		served.has(capability),
	);

	const accounts = await Promise.all(
		orderedServed.map(async (capability) => {
			const connections = await resolveConnectionsForCapability(
				userId,
				capability,
			);
			return {
				capability,
				connections: connections.map((conn) => ({
					id: conn.id,
					label: conn.label,
					provider: conn.provider,
				})),
			};
		}),
	);

	// Connections redesign — the composer's plug used to be one switch for all
	// connections or none, so it never needed to know what a connection WAS.
	// It now opens the same list of accounts the settings tab shows, which
	// needs every connection (not only the ones currently serving something):
	// "4 of 6 accounts enabled" and "GitHub needs attention" are both about
	// the ones that AREN'T serving.
	//
	// Additive: `served`/`defaultOn`/`accounts` above are untouched, and the
	// capability list per connection is the SERVED subset, so this can only
	// ever narrow what a client asks for — never widen it.
	const all = await listConnectionsForUser(userId);
	const connections = (
		await Promise.all(
			all.map(async (conn) => ({
				id: conn.id,
				label: conn.label,
				provider: conn.provider,
				accountIdentifier: conn.accountIdentifier,
				...(conn.provider === "plex"
					? { accountDisplayName: await plexAccountDisplayName(conn) }
					: {}),
				status: conn.status,
				defaultOn: conn.defaultOn,
				capabilities: orderedServed.filter(
					(capability) =>
						CAPABILITY_META[capability].providers.includes(conn.provider) &&
						conn.capabilities.includes(capability) &&
						conn.status === "connected",
				),
			})),
		)
	).sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));

	return json({
		served: orderedServed,
		defaultOn: CAPABILITIES.filter((capability) => defaultOn.has(capability)),
		accounts,
		connections,
	});
};
