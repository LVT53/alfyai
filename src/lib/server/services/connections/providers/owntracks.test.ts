import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "$lib/server/db/schema";

let dbPath: string;
let sqlite: Database.Database;

vi.mock("$lib/server/db", () => ({
	get db() {
		return drizzle(sqlite, { schema });
	},
}));

function seedUser(
	userId: string,
	owntracksUser: string | null = userId === USER_A ? "alice_ot" : "bob_ot",
) {
	const db = drizzle(sqlite, { schema });
	const now = new Date();
	db.insert(schema.users)
		.values({
			id: userId,
			email: `${userId}@example.com`,
			passwordHash: "hash",
			owntracksUser,
			createdAt: now,
			updatedAt: now,
		})
		.run();
}

const ENV_KEYS = [
	"OWNTRACKS_RECORDER_URL",
	"OWNTRACKS_RECORDER_USER",
	"OWNTRACKS_RECORDER_PASS",
];

function setConfiguredEnv(url = "http://127.0.0.1:8083") {
	process.env.OWNTRACKS_RECORDER_URL = url;
}

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

beforeEach(() => {
	vi.resetModules();
	for (const key of ENV_KEYS) delete process.env[key];

	dbPath = `${tmpdir()}/alfyai-test-connections-owntracks-${randomUUID()}.db`;
	sqlite = new Database(dbPath);
	sqlite.pragma("foreign_keys = ON");
	migrate(drizzle(sqlite, { schema }), { migrationsFolder: "./drizzle" });
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			if (url.pathname !== "/api/0/list" || !url.searchParams.has("user")) {
				throw new Error(`Unexpected recorder request: ${url}`);
			}
			return jsonResponse(200, {
				results: ["phone", "watch", "tablet", "devA", "devB"],
			});
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	sqlite.close();
	try {
		unlinkSync(dbPath);
	} catch {
		// best effort
	}
	for (const key of ENV_KEYS) delete process.env[key];
});

const USER_A = "userA";
const USER_B = "userB";

// ---------------------------------------------------------------------------
// Admin config gate — not_configured, no fetch
// ---------------------------------------------------------------------------

describe("config: OWNTRACKS_RECORDER_URL unset", () => {
	it("owntracksListDevices throws a typed not_configured error without ever calling fetch", async () => {
		seedUser(USER_A);
		const { owntracksListDevices, OwnTracksError } = await import(
			"./owntracks"
		);
		const fetchMock = vi.fn();

		await expect(
			owntracksListDevices(USER_A, {
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toBeInstanceOf(OwnTracksError);
		await expect(
			owntracksListDevices(USER_A, {
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toMatchObject({ code: "not_configured" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("owntracksConnect throws a typed not_configured error without ever calling fetch", async () => {
		seedUser(USER_A);
		const { owntracksConnect, OwnTracksError } = await import("./owntracks");
		const fetchMock = vi.fn();

		await expect(
			owntracksConnect({
				userId: USER_A,
				otUser: "alice",
				otDevice: "phone",
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toBeInstanceOf(OwnTracksError);
		await expect(
			owntracksConnect({
				userId: USER_A,
				otUser: "alice",
				otDevice: "phone",
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toMatchObject({ code: "not_configured" });
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------------------
// owntracksListDevices
// ---------------------------------------------------------------------------

describe("owntracksListDevices", () => {
	it("asks only for the assigned user's devices and last-seen timestamps", async () => {
		seedUser(USER_A, "alice");
		setConfiguredEnv();
		const { owntracksListDevices } = await import("./owntracks");
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(jsonResponse(200, { results: ["phone", "watch"] }))
			.mockResolvedValueOnce(
				jsonResponse(200, [
					{ topic: "owntracks/alice/phone", tst: 101 },
					{ topic: "owntracks/bob/watch", tst: 202 },
				]),
			);

		expect(await owntracksListDevices(USER_A, { fetch: fetchMock })).toEqual({
			assignment: true,
			devices: [
				{ otUser: "alice", otDevice: "phone", lastSeen: 101 },
				{ otUser: "alice", otDevice: "watch" },
			],
		});
		expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
			"http://127.0.0.1:8083/api/0/list?user=alice",
			"http://127.0.0.1:8083/api/0/last?user=alice&fields=tst,username,device,topic",
		]);
	});

	it("does not consult the recorder for a member without an assignment", async () => {
		seedUser(USER_A, null);
		setConfiguredEnv();
		const { owntracksListDevices } = await import("./owntracks");
		const fetchMock = vi.fn<typeof fetch>();
		expect(await owntracksListDevices(USER_A, { fetch: fetchMock })).toEqual({
			assignment: false,
			devices: [],
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------------------
// owntracksConnect
// ---------------------------------------------------------------------------

describe("owntracksConnect", () => {
	it("stores config {otUser, otDevice}, an accountIdentifier, capability 'location', and no secret", async () => {
		seedUser(USER_A, "alice");
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");

		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice",
			otDevice: "phone",
		});

		expect(connection.provider).toBe("owntracks");
		expect(connection.accountIdentifier).toBe("alice/phone");
		expect(connection.label).toBe("alice / phone");
		expect(connection.capabilities).toEqual(["location"]);
		expect(connection.status).toBe("connected");
		expect(connection.config).toEqual({
			otUser: "alice",
			otDevice: "phone",
			bindingVerified: true,
		});
		expect(connection.hasSecret).toBe(false);
		expect("secret" in connection).toBe(false);
	});

	it("keeps legacy generic labels useful without changing identifiers or losing a custom label on reconnect", async () => {
		setConfiguredEnv();
		seedUser(USER_A, "iris");
		const { createConnection, getConnection, updateConnection } = await import(
			"../store"
		);
		const { owntracksConnect } = await import("./owntracks");
		const legacy = await createConnection({
			userId: USER_A,
			provider: "owntracks",
			label: "OwnTracks",
			accountIdentifier: "mira/tablet",
			config: { otUser: "mira", otDevice: "tablet" },
		});
		expect((await getConnection(USER_A, legacy.id))?.label).toBe(
			"mira / tablet",
		);
		const params = { userId: USER_A, otUser: "iris", otDevice: "phone" };
		const first = await owntracksConnect({ ...params, label: "Travel phone" });
		await updateConnection(USER_A, first.connection.id, {
			config: { ...first.connection.config, homeLat: 0, homeLon: 0 },
		});
		const again = await owntracksConnect(params);
		expect(again.connection).toMatchObject({
			id: first.connection.id,
			label: "Travel phone",
			accountIdentifier: "iris/phone",
			config: { otUser: "iris", otDevice: "phone", homeLat: 0, homeLon: 0 },
		});
	});
	it("rejects empty otUser/otDevice as invalid_config", async () => {
		seedUser(USER_A, "alice");
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");

		await expect(
			owntracksConnect({ userId: USER_A, otUser: "  ", otDevice: "phone" }),
		).rejects.toMatchObject({ code: "invalid_config" });
		await expect(
			owntracksConnect({ userId: USER_A, otUser: "alice", otDevice: "" }),
		).rejects.toMatchObject({ code: "invalid_config" });
	});

	it("refuses a different recorder account without querying it or creating a connection", async () => {
		seedUser(USER_A, "alice");
		seedUser(USER_B, "bob");
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const fetchMock = vi.fn<typeof fetch>();
		await expect(
			owntracksConnect({
				userId: USER_A,
				otUser: "bob",
				otDevice: "phone",
				fetch: fetchMock,
			}),
		).rejects.toMatchObject({ code: "device_unavailable" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("allows only one account to claim a device and then hides it from the other picker", async () => {
		seedUser(USER_A, "shared");
		seedUser(USER_B, "shared");
		setConfiguredEnv();
		const { owntracksConnect, owntracksListDevices } = await import(
			"./owntracks"
		);
		const results = await Promise.allSettled(
			[USER_A, USER_B].map((userId) =>
				owntracksConnect({ userId, otUser: "shared", otDevice: "phone" }),
			),
		);
		expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
			1,
		);
		const rejectedIndex = results.findIndex(
			({ status }) => status === "rejected",
		);
		expect(results[rejectedIndex]).toMatchObject({
			reason: { code: "device_unavailable" },
		});
		const listing = await owntracksListDevices([USER_A, USER_B][rejectedIndex]);
		expect(listing.devices.map(({ otDevice }) => otDevice)).not.toContain(
			"phone",
		);
		expect(listing.devices.map(({ otDevice }) => otDevice)).toContain("watch");
	});

	it("invalidates old locations and home writes when the admin clears the assignment", async () => {
		seedUser(USER_A, "shared");
		seedUser(USER_B, "shared");
		setConfiguredEnv();
		const { owntracksConnect, owntracksLastLocation } = await import(
			"./owntracks"
		);
		const { getConnection, saveOwnTracksHome } = await import("../store");
		const { setManagedUserOwnTracksUser } = await import("../../user-admin");
		const params = { userId: USER_A, otUser: "shared", otDevice: "phone" };
		const { connection } = await owntracksConnect(params);
		expect(
			saveOwnTracksHome(USER_A, connection.id, { homeLat: 47, homeLon: 19 })
				?.config,
		).toMatchObject({
			homeLat: 47,
			homeLon: 19,
		});
		const fetchMock = vi.fn<typeof fetch>(async () => {
			await setManagedUserOwnTracksUser(USER_A, null);
			return jsonResponse(200, [{ lat: 47, lon: 19, tst: 101 }]);
		});
		expect(
			await owntracksLastLocation(USER_A, connection.id, { fetch: fetchMock }),
		).toBeNull();
		expect(
			saveOwnTracksHome(USER_A, connection.id, {
				homeLat: null,
				homeLon: null,
			}),
		).toBeNull();
		expect(await getConnection(USER_A, connection.id)).toMatchObject({
			status: "needs_reauth",
			config: { homeLat: 47, homeLon: 19 },
		});
		await expect(
			owntracksConnect({ ...params, userId: USER_B }),
		).resolves.toMatchObject({
			connection: { userId: USER_B },
		});
	});

	it("rechecks the assignment before persisting a bind", async () => {
		seedUser(USER_A, "alice");
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const fetchMock = vi.fn<typeof fetch>(async () => {
			drizzle(sqlite, { schema })
				.update(schema.users)
				.set({ owntracksUser: "bob" })
				.where(eq(schema.users.id, USER_A))
				.run();
			return jsonResponse(200, { results: ["phone"] });
		});
		await expect(
			owntracksConnect({
				userId: USER_A,
				otUser: "alice",
				otDevice: "phone",
				fetch: fetchMock,
			}),
		).rejects.toMatchObject({ code: "device_unavailable" });
	});

	it("re-connecting the same (otUser, otDevice) updates (not duplicates) the connection", async () => {
		seedUser(USER_A, "alice");
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const { listConnectionsForUser } = await import("../store");

		const first = await owntracksConnect({
			userId: USER_A,
			otUser: "alice",
			otDevice: "phone",
			label: "My Phone",
		});
		const second = await owntracksConnect({
			userId: USER_A,
			otUser: "alice",
			otDevice: "phone",
			label: "My Phone (again)",
		});

		expect(second.connection.id).toBe(first.connection.id);
		const rows = await listConnectionsForUser(USER_A);
		expect(rows).toHaveLength(1);
	});
});

// ---------------------------------------------------------------------------
// ISOLATION — the critical property of this whole module.
// ---------------------------------------------------------------------------

describe("ISOLATION — per-user device isolation", () => {
	it("userA can read their own device, but reading userB's connection returns null and never hits the recorder for userB's device", async () => {
		seedUser(USER_A);
		seedUser(USER_B);
		setConfiguredEnv();
		const { owntracksConnect, owntracksLastLocation } = await import(
			"./owntracks"
		);

		const { connection: connA } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});
		const { connection: connB } = await owntracksConnect({
			userId: USER_B,
			otUser: "bob_ot",
			otDevice: "devB",
		});

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			expect(url).toContain("user=alice_ot");
			expect(url).toContain("device=devA");
			return jsonResponse(200, [
				{ lat: 1.1, lon: 2.2, tst: 1750000000, addr: "Home" },
			]);
		});

		const fixA = await owntracksLastLocation(USER_A, connA.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(fixA).toEqual({
			lat: 1.1,
			lon: 2.2,
			at: new Date(1750000000 * 1000).toISOString(),
			place: "Home",
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);

		// userA attempts to read userB's connection. This must resolve to
		// nothing and must NOT touch the recorder at all — there is no code
		// path in this module that lets a caller supply otUser/otDevice
		// directly, so the only way to reach userB's device would be through
		// this connectionId, and the connection store's userId-scoped WHERE
		// clause refuses to return a row that isn't userA's.
		fetchMock.mockClear();
		const fixCrossUser = await owntracksLastLocation(USER_A, connB.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(fixCrossUser).toBeNull();
		expect(fetchMock).not.toHaveBeenCalled();

		// Sanity: userB really does own connB and can read their own device.
		fetchMock.mockClear();
		const fetchMockB = vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			expect(url).toContain("user=bob_ot");
			expect(url).toContain("device=devB");
			return jsonResponse(200, [{ lat: 9.9, lon: 8.8, tst: 1750000001 }]);
		});
		const fixB = await owntracksLastLocation(USER_B, connB.id, {
			fetch: fetchMockB as unknown as typeof fetch,
		});
		expect(fixB?.lat).toBe(9.9);
	});

	it("owntracksLocationHistory also refuses a connectionId the caller doesn't own, without ever fetching", async () => {
		seedUser(USER_A);
		seedUser(USER_B);
		setConfiguredEnv();
		const { owntracksConnect, owntracksLocationHistory } = await import(
			"./owntracks"
		);

		const { connection: connB } = await owntracksConnect({
			userId: USER_B,
			otUser: "bob_ot",
			otDevice: "devB",
		});

		const fetchMock = vi.fn();
		const history = await owntracksLocationHistory(
			USER_A,
			connB.id,
			{},
			{ fetch: fetchMock as unknown as typeof fetch },
		);

		expect(history).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("a nonexistent connectionId returns null/empty without ever fetching", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksLastLocation, owntracksLocationHistory } = await import(
			"./owntracks"
		);
		const fetchMock = vi.fn();

		expect(
			await owntracksLastLocation(USER_A, "does-not-exist", {
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).toBeNull();
		expect(
			await owntracksLocationHistory(
				USER_A,
				"does-not-exist",
				{},
				{ fetch: fetchMock as unknown as typeof fetch },
			),
		).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------------------
// owntracksLastLocation
// ---------------------------------------------------------------------------

describe("owntracksLastLocation", () => {
	async function seedConn() {
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});
		return connection;
	}

	it("maps the first Position to a LocationFix (addr -> place)", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLastLocation } = await import("./owntracks");

		const fetchMock = vi.fn(async () =>
			jsonResponse(200, [
				{ lat: 47.5, lon: 19.05, tst: 1751000000, addr: "Budapest", batt: 88 },
			]),
		);

		const fix = await owntracksLastLocation(USER_A, conn.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(fix).toEqual({
			lat: 47.5,
			lon: 19.05,
			at: new Date(1751000000 * 1000).toISOString(),
			place: "Budapest",
			battery: 88,
		});
	});

	it("an empty array response maps to null", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLastLocation } = await import("./owntracks");

		const fetchMock = vi.fn(async () => jsonResponse(200, []));

		const fix = await owntracksLastLocation(USER_A, conn.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(fix).toBeNull();
	});

	it("a recorder 5xx throws a typed request_failed error and marks the connection status error", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLastLocation, OwnTracksError } = await import(
			"./owntracks"
		);
		const { getConnection } = await import("../store");

		const fetchMock = vi.fn(async () => jsonResponse(500, { error: "boom" }));

		await expect(
			owntracksLastLocation(USER_A, conn.id, {
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toBeInstanceOf(OwnTracksError);

		const updated = await getConnection(USER_A, conn.id);
		expect(updated?.status).toBe("error");
	});

	it("a network failure throws a typed request_failed error", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLastLocation, OwnTracksError } = await import(
			"./owntracks"
		);

		const fetchMock = vi.fn(async () => {
			throw new Error("ECONNREFUSED");
		});

		await expect(
			owntracksLastLocation(USER_A, conn.id, {
				fetch: fetchMock as unknown as typeof fetch,
			}),
		).rejects.toBeInstanceOf(OwnTracksError);
	});
});

// ---------------------------------------------------------------------------
// owntracksLocationHistory
// ---------------------------------------------------------------------------

describe("owntracksLocationHistory", () => {
	async function seedConn() {
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});
		return connection;
	}

	it("applies from/to/format and maps data[] to LocationFix[]", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			expect(url).toContain("user=alice_ot");
			expect(url).toContain("device=devA");
			expect(url).toContain("from=2026-01-01");
			expect(url).toContain("to=2026-01-31");
			expect(url).toContain("format=json");
			return jsonResponse(200, {
				count: 2,
				data: [
					{ lat: 1, lon: 2, tst: 1750000000 },
					{ lat: 3, lon: 4, tst: 1750000100 },
				],
			});
		});

		const fixes = await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ from: "2026-01-01", to: "2026-01-31" },
			{ fetch: fetchMock as unknown as typeof fetch },
		);

		expect(fixes).toEqual([
			{ lat: 1, lon: 2, at: new Date(1750000000 * 1000).toISOString() },
			{ lat: 3, lon: 4, at: new Date(1750000100 * 1000).toISOString() },
		]);
	});

	it("defaults to the last 7 days when from/to are omitted, with an inclusive (end-of-day) `to`", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			expect(url.searchParams.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			// BUG2: a bare `to=YYYY-MM-DD` is parsed by the Recorder as
			// 00:00:00 of that day (start of day), which would silently
			// exclude every fix from "today" — the default upper bound must
			// carry an explicit end-of-day time component.
			expect(url.searchParams.get("to")).toMatch(
				/^\d{4}-\d{2}-\d{2}T23:59:59$/,
			);
			return jsonResponse(200, { count: 0, data: [] });
		});

		await owntracksLocationHistory(
			USER_A,
			conn.id,
			{},
			{ fetch: fetchMock as unknown as typeof fetch },
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("BUG2: a caller-supplied bare-date `to` (e.g. today) is widened to end-of-day so today's fixes aren't excluded", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			expect(url.searchParams.get("to")).toBe("2026-01-31T23:59:59");
			return jsonResponse(200, { count: 0, data: [] });
		});

		await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ from: "2026-01-01", to: "2026-01-31" },
			{ fetch: fetchMock as unknown as typeof fetch },
		);
	});

	it("BUG2: a caller-supplied `to` that already carries a time component is left untouched", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			expect(url.searchParams.get("to")).toBe("2026-01-31T12:00:00");
			return jsonResponse(200, { count: 0, data: [] });
		});

		await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ from: "2026-01-01", to: "2026-01-31T12:00:00" },
			{ fetch: fetchMock as unknown as typeof fetch },
		);
	});

	it("applies a limit, capping the returned fixes", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async () =>
			jsonResponse(200, {
				count: 3,
				data: [
					{ lat: 1, lon: 1, tst: 1 },
					{ lat: 2, lon: 2, tst: 2 },
					{ lat: 3, lon: 3, tst: 3 },
				],
			}),
		);

		const fixes = await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ limit: 2 },
			{ fetch: fetchMock as unknown as typeof fetch },
		);
		expect(fixes).toHaveLength(2);
	});

	it("BUG3: passes the Recorder's native `limit` query param (reverse-search — see API.md) so it can shrink the payload server-side", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			expect(url.searchParams.get("limit")).toBe("2");
			return jsonResponse(200, { count: 0, data: [] });
		});

		await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ limit: 2 },
			{ fetch: fetchMock as unknown as typeof fetch },
		);
	});

	it("BUG3: returns the NEWEST N fixes (by tst), not the oldest, when the Recorder hands back more oldest-first rows than `limit`", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		// The Recorder's lsscan (storage.c) returns rows oldest-first — this
		// fixture is deliberately oldest-first and deliberately longer than
		// the requested limit, simulating a Recorder that hands back (or
		// doesn't itself truncate to) more than `limit` rows.
		const fetchMock = vi.fn(async () =>
			jsonResponse(200, {
				count: 5,
				data: [
					{ lat: 1, lon: 1, tst: 1000 }, // oldest
					{ lat: 2, lon: 2, tst: 2000 },
					{ lat: 3, lon: 3, tst: 3000 },
					{ lat: 4, lon: 4, tst: 4000 },
					{ lat: 5, lon: 5, tst: 5000 }, // newest
				],
			}),
		);

		const fixes = await owntracksLocationHistory(
			USER_A,
			conn.id,
			{ limit: 2 },
			{ fetch: fetchMock as unknown as typeof fetch },
		);

		// Must be the two NEWEST fixes (tst 4000, 5000), not the two oldest
		// (tst 1000, 2000) that a naive `.slice(0, limit)` on an
		// ascending/oldest-first array would keep.
		expect(fixes.map((f) => f.lat)).toEqual([4, 5]);
	});

	it("an empty data[] maps to an empty array", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory } = await import("./owntracks");

		const fetchMock = vi.fn(async () => jsonResponse(200, { data: [] }));

		const fixes = await owntracksLocationHistory(
			USER_A,
			conn.id,
			{},
			{ fetch: fetchMock as unknown as typeof fetch },
		);
		expect(fixes).toEqual([]);
	});

	it("a recorder 5xx throws a typed request_failed error", async () => {
		seedUser(USER_A);
		const conn = await seedConn();
		const { owntracksLocationHistory, OwnTracksError } = await import(
			"./owntracks"
		);

		const fetchMock = vi.fn(async () => jsonResponse(503, { error: "boom" }));

		await expect(
			owntracksLocationHistory(
				USER_A,
				conn.id,
				{},
				{ fetch: fetchMock as unknown as typeof fetch },
			),
		).rejects.toBeInstanceOf(OwnTracksError);
	});
});

// ---------------------------------------------------------------------------
// owntracksAdapter.checkHealth
// ---------------------------------------------------------------------------

describe("owntracksAdapter.checkHealth", () => {
	it("a successful /api/0/last call -> connected", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksConnect, owntracksAdapter } = await import("./owntracks");
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});

		const fetchMock = vi.fn(async () => jsonResponse(200, []));
		const health = await owntracksAdapter.checkHealth("", connection, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(health.status).toBe("connected");
	});

	it("a recorder failure -> error", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksConnect, owntracksAdapter } = await import("./owntracks");
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});

		const fetchMock = vi.fn(async () => jsonResponse(500, { error: "boom" }));
		const health = await owntracksAdapter.checkHealth("", connection, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(health.status).toBe("error");
	});

	it("OWNTRACKS_RECORDER_URL unset -> error, without calling fetch", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksConnect } = await import("./owntracks");
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});

		// Unconfigure after connecting (config is read live at checkHealth time).
		delete process.env.OWNTRACKS_RECORDER_URL;
		vi.resetModules();
		const { owntracksAdapter } = await import("./owntracks");
		const fetchMock = vi.fn();
		const health = await owntracksAdapter.checkHealth("", connection, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(health.status).toBe("error");
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------------------
// B7 — haversineDistanceMeters (pure helper, no recorder involved)
// ---------------------------------------------------------------------------

describe("haversineDistanceMeters", () => {
	it("returns 0 for identical points", async () => {
		const { haversineDistanceMeters } = await import("./owntracks");
		expect(
			haversineDistanceMeters(
				{ lat: 47.4979, lon: 19.0402 },
				{ lat: 47.4979, lon: 19.0402 },
			),
		).toBe(0);
	});

	it("is symmetric", async () => {
		const { haversineDistanceMeters } = await import("./owntracks");
		const a = { lat: 47.4979, lon: 19.0402 };
		const b = { lat: 48.2082, lon: 16.3738 };
		expect(haversineDistanceMeters(a, b)).toBeCloseTo(
			haversineDistanceMeters(b, a),
			6,
		);
	});

	it("computes a realistic great-circle distance (London-Paris, ~343-345km)", async () => {
		const { haversineDistanceMeters } = await import("./owntracks");
		const london = { lat: 51.5074, lon: -0.1278 };
		const paris = { lat: 48.8566, lon: 2.3522 };
		const meters = haversineDistanceMeters(london, paris);
		expect(meters).toBeGreaterThan(340000);
		expect(meters).toBeLessThan(346000);
	});
});

// ---------------------------------------------------------------------------
// B7 — groupFixesByPlace (pure helper, no recorder involved)
// ---------------------------------------------------------------------------

describe("groupFixesByPlace", () => {
	it("merges consecutive fixes sharing the same place into one visit with from/to/fixCount", async () => {
		const { groupFixesByPlace } = await import("./owntracks");
		const visits = groupFixesByPlace([
			{ lat: 1, lon: 1, at: "2026-01-01T08:00:00.000Z", place: "Office" },
			{ lat: 1, lon: 1, at: "2026-01-01T09:00:00.000Z", place: "Office" },
			{ lat: 1, lon: 1, at: "2026-01-01T10:00:00.000Z", place: "Office" },
		]);
		expect(visits).toEqual([
			{
				place: "Office",
				from: "2026-01-01T08:00:00.000Z",
				to: "2026-01-01T10:00:00.000Z",
				fixCount: 3,
			},
		]);
	});

	it("keeps a non-consecutive re-visit to the same place as a separate visit entry", async () => {
		const { groupFixesByPlace } = await import("./owntracks");
		const visits = groupFixesByPlace([
			{ lat: 1, lon: 1, at: "2026-01-01T08:00:00.000Z", place: "Office" },
			{ lat: 2, lon: 2, at: "2026-01-01T12:00:00.000Z", place: "Cafe" },
			{ lat: 1, lon: 1, at: "2026-01-01T18:00:00.000Z", place: "Office" },
		]);
		expect(visits).toEqual([
			{
				place: "Office",
				from: "2026-01-01T08:00:00.000Z",
				to: "2026-01-01T08:00:00.000Z",
				fixCount: 1,
			},
			{
				place: "Cafe",
				from: "2026-01-01T12:00:00.000Z",
				to: "2026-01-01T12:00:00.000Z",
				fixCount: 1,
			},
			{
				place: "Office",
				from: "2026-01-01T18:00:00.000Z",
				to: "2026-01-01T18:00:00.000Z",
				fixCount: 1,
			},
		]);
	});

	it("groups fixes with no place label under a single 'Unknown location' bucket", async () => {
		const { groupFixesByPlace } = await import("./owntracks");
		const visits = groupFixesByPlace([
			{ lat: 1, lon: 1, at: "2026-01-01T08:00:00.000Z" },
			{ lat: 1, lon: 1, at: "2026-01-01T09:00:00.000Z" },
		]);
		expect(visits).toEqual([
			{
				place: "Unknown location",
				from: "2026-01-01T08:00:00.000Z",
				to: "2026-01-01T09:00:00.000Z",
				fixCount: 2,
			},
		]);
	});

	it("an empty fixes array returns an empty visits array", async () => {
		const { groupFixesByPlace } = await import("./owntracks");
		expect(groupFixesByPlace([])).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// B7 — ownTracksHomeReference: opportunistic read of an already-stored
// home/reference coordinate off the connection's own config. No new
// persistence layer is added — if the field isn't there, this returns null.
// ---------------------------------------------------------------------------

describe("ownTracksHomeReference", () => {
	it("returns null when the connection config carries no homeLat/homeLon", async () => {
		seedUser(USER_A);
		const conn = await (async () => {
			setConfiguredEnv();
			const { owntracksConnect } = await import("./owntracks");
			const { connection } = await owntracksConnect({
				userId: USER_A,
				otUser: "alice_ot",
				otDevice: "devA",
			});
			return connection;
		})();
		const { ownTracksHomeReference } = await import("./owntracks");
		expect(ownTracksHomeReference(conn)).toBeNull();
	});

	it("returns {lat, lon} when the connection config carries numeric homeLat/homeLon", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksConnect, ownTracksHomeReference } = await import(
			"./owntracks"
		);
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});
		const withHome = {
			...connection,
			config: { ...connection.config, homeLat: 47.5, homeLon: 19.05 },
		};
		expect(ownTracksHomeReference(withHome)).toEqual({ lat: 47.5, lon: 19.05 });
	});

	it("returns null when only one of homeLat/homeLon is present or either is non-numeric", async () => {
		seedUser(USER_A);
		setConfiguredEnv();
		const { owntracksConnect, ownTracksHomeReference } = await import(
			"./owntracks"
		);
		const { connection } = await owntracksConnect({
			userId: USER_A,
			otUser: "alice_ot",
			otDevice: "devA",
		});
		expect(
			ownTracksHomeReference({
				...connection,
				config: { ...connection.config, homeLat: 47.5 },
			}),
		).toBeNull();
		expect(
			ownTracksHomeReference({
				...connection,
				config: { ...connection.config, homeLat: "47.5", homeLon: 19.05 },
			}),
		).toBeNull();
	});
});

// ---------------------------------------------------------------------------
// No write path exists
// ---------------------------------------------------------------------------

describe("owntracks module surface — no write path", () => {
	it("exports only connect/read functions and the adapter, never a write function", async () => {
		setConfiguredEnv();
		const mod = await import("./owntracks");
		const exportedNames = Object.keys(mod);
		const writeLikeNames = exportedNames.filter((name) =>
			/write|create|update|delete|upload|scrobble|markWatched|markPlayed/i.test(
				name,
			),
		);
		expect(writeLikeNames).toEqual([]);
	});
});
