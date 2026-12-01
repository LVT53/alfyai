import { describe, expect, it } from "vitest";
import connectionWords from "$lib/i18n/connections";
import {
	CONNECTABLE_PROVIDER_LIST,
	groupConnectableProviders,
	isKnownProvider,
	PROVIDER_CATALOG,
	PROVIDER_LIST,
	plexAccountLabel,
	providerDisplayName,
} from "./provider-catalog";

it("names connector entries independently from the email capability", () => {
	expect(PROVIDER_CATALOG.imap.displayName).toBe("Other email");
	expect(PROVIDER_CATALOG.imap.capabilities).toEqual(["email"]);
	expect(PROVIDER_CATALOG.apple.displayName).toBe("Apple");
	expect(
		providerDisplayName("imap", (key) =>
			key === "connections.provider.imap.name" ? "Egyéb e-mail" : "",
		),
	).toBe("Egyéb e-mail");
});
it("prefers the Plex user name, then a readable server name, without exposing the ID", () => {
	const saved = { label: "Living room", accountIdentifier: "machine-abc" };
	expect(
		plexAccountLabel({ ...saved, accountDisplayName: " Alex Rivers " }, "Plex"),
	).toBe("Alex Rivers");
	expect(plexAccountLabel(saved, "Plex")).toBe("Living room");
	expect(
		plexAccountLabel({ ...saved, label: "machine-abc" }, "Plex"),
	).toBeNull();
});
it.each(["en", "hu"] as const)(
	"has a translated card description for every connectable provider in %s",
	(locale) => {
		for (const provider of CONNECTABLE_PROVIDER_LIST) {
			expect(connectionWords[locale]).toHaveProperty(
				[`connections.provider.${provider}.blurb`],
				expect.any(String),
			);
		}
	},
);
describe("groupConnectableProviders", () => {
	it("splits connectable providers into product and custom groups", () => {
		const { product, custom } = groupConnectableProviders();
		expect(product).toEqual([
			"nextcloud",
			"immich",
			"imap",
			"google",
			"apple",
			"plex",
			"bosch",
			"owntracks",
			"github",
			"onedrive",
		]);
		expect(custom).toEqual(["caldav"]);
	});

	it("preserves CONNECTABLE_PROVIDER_LIST ordering within each group", () => {
		const { product, custom } = groupConnectableProviders();
		const recombined = [...product, ...custom];
		// Every grouped provider appears in the same relative order it has in
		// the source list (products first because they lead PROVIDER_CATALOG's
		// declaration order, custom last).
		const sourceOrder = CONNECTABLE_PROVIDER_LIST.filter((p) =>
			recombined.includes(p),
		);
		expect(product).toEqual(
			sourceOrder.filter((p) => PROVIDER_CATALOG[p].group === "product"),
		);
		expect(custom).toEqual(
			sourceOrder.filter((p) => PROVIDER_CATALOG[p].group === "custom"),
		);
	});

	it("covers exactly the connectable providers, nothing more", () => {
		const { product, custom } = groupConnectableProviders();
		expect([...product, ...custom].sort()).toEqual(
			[...CONNECTABLE_PROVIDER_LIST].sort(),
		);
	});

	it("excludes the resolver-only 'contacts' provider (not connectable)", () => {
		const { product, custom } = groupConnectableProviders();
		expect(product).not.toContain("contacts");
		expect(custom).not.toContain("contacts");
		// contacts is still catalogued and tagged custom, just not connectable.
		expect(PROVIDER_CATALOG.contacts.connectable).toBe(false);
		expect(PROVIDER_CATALOG.contacts.group).toBe("custom");
	});

	it("never includes retired Todoist anywhere", () => {
		const { product, custom } = groupConnectableProviders();
		expect(product).not.toContain("todoist");
		expect(custom).not.toContain("todoist");
		expect(isKnownProvider("todoist")).toBe(false);
	});

	it("tags every catalogued provider with a valid group", () => {
		for (const provider of PROVIDER_LIST) {
			expect(["product", "custom"]).toContain(PROVIDER_CATALOG[provider].group);
		}
	});
});
