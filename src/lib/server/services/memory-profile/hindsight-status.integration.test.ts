// What the administrator is told about Hindsight: one word, never an address,
// a key or a tenant, and never more than one question at a time.

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { HINDSIGHT_ENGINE_COMMIT } from "./contracts";

const TENANT = "a3f54a51-679f-4211-9920-519ec8cb821d";
const URL_SET = "http://127.0.0.1:9999";
const MASTER = "ab".repeat(32);
const NOW = new Date("2026-12-27T12:00:00.000Z");

let h: EngineHarness;
let settings: Record<string, unknown>;
let transport: ReturnType<typeof vi.fn<() => Promise<Response>>>;
let logs: unknown[][];

beforeEach(async () => {
	h = await bootEngine("hindsight-status");
	vi.useFakeTimers({
		toFake: ["Date", "setTimeout", "clearTimeout"],
		now: NOW,
	});
	settings = {
		hindsightUrl: URL_SET,
		hindsightAllowedUrls: [URL_SET, "http://127.0.0.1:9998"],
		hindsightTenantKeys: "{}",
		hindsightTenantMasterKeys: JSON.stringify({ v1: MASTER }),
		hindsightTenantActiveKey: "v1",
	};
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockImplementation(() => ({
		...base,
		...settings,
	}));
	transport = vi.fn(async () => answer());
	vi.spyOn(
		await import("./private-endpoint"),
		"fetchPrivateMemory",
	).mockImplementation(transport);
	logs = [];
	for (const level of ["log", "info", "warn", "error", "debug"] as const)
		vi.spyOn(console, level).mockImplementation((...line) => {
			logs.push(line);
		});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

function answer(more: Record<string, unknown> = {}): Response {
	return Response.json({
		engine_commit: HINDSIGHT_ENGINE_COMMIT,
		extension: "alfyai-identity-v1",
		tenant_extension: "AlfyTenant",
		tenant_binding: createHash("sha256")
			.update(`alfyai_t_${TENANT.replaceAll("-", "_")}`)
			.digest("hex"),
		...more,
	});
}

function onHindsight(): void {
	h.fixture.sqlite
		.prepare(
			"INSERT INTO memory_accounts (user_id, tenant_id, authority, lifecycle_state) VALUES (?, ?, 'hindsight', 'active')",
		)
		.run(h.userId, TENANT);
}

async function status(options?: { refresh?: boolean }) {
	const { readHindsightStatus } = await import("./hindsight-status");
	return readHindsightStatus(options);
}

describe("what Hindsight's status says", () => {
	it.each<[string, () => Promise<Response>, string]>([
		["the right engine", async () => answer(), "ok"],
		[
			"another engine",
			async () => answer({ engine_commit: "other" }),
			"wrong_version",
		],
		[
			"an engine without the app's extension",
			async () => answer({ extension: undefined }),
			"wrong_version",
		],
		[
			"no connection",
			async () => {
				throw new TypeError(`connect ECONNREFUSED ${URL_SET}`);
			},
			"unreachable",
		],
		[
			"a proxy without the engine",
			async () => new Response("", { status: 502 }),
			"unreachable",
		],
		[
			"a refused key",
			async () => new Response("", { status: 401 }),
			"wrong_setup",
		],
		[
			"something else at that address",
			async () => new Response("", { status: 404 }),
			"wrong_setup",
		],
		[
			"a web page at that address",
			async () => new Response("<html>"),
			"wrong_setup",
		],
	])("%s", async (_name, respond, expected) => {
		onHindsight();
		transport.mockImplementation(respond);
		expect(await status()).toEqual({
			status: expected,
			checkedAt: NOW.toISOString(),
		});
	});

	it.each<[string, Record<string, unknown>, string]>([
		["no address", { hindsightUrl: " " }, "not_configured"],
		["no keys", { hindsightTenantMasterKeys: "{}" }, "not_configured"],
		["keys nobody can read", { hindsightTenantMasterKeys: "{" }, "wrong_setup"],
		[
			"an active key that is not there",
			{ hindsightTenantActiveKey: "v2" },
			"wrong_setup",
		],
		[
			"an address that is not allowed",
			{ hindsightUrl: "https://public.example" },
			"wrong_setup",
		],
	])("%s, without asking anybody", async (_name, change, expected) => {
		onHindsight();
		Object.assign(settings, change);
		expect((await status()).status).toBe(expected);
		expect(transport).not.toHaveBeenCalled();
	});

	it("says it did not check while no account is on Hindsight", async () => {
		expect((await status()).status).toBe("not_checked");
		expect(transport).not.toHaveBeenCalled();
	});

	it("tells and logs nothing about the address, the key or the tenant", async () => {
		onHindsight();
		for (const respond of [
			async () => answer(),
			async () => answer({ engine_commit: "x" }),
			async () => {
				throw new Error(`${URL_SET} ${MASTER} ${TENANT}`);
			},
		]) {
			transport.mockImplementation(respond);
			vi.setSystemTime(Date.now() + 60_000);
			const report = await status();
			expect(Object.keys(report).sort()).toEqual(["checkedAt", "status"]);
			const said = JSON.stringify([report, logs]);
			for (const secret of [URL_SET, "9999", MASTER, TENANT])
				expect(said).not.toContain(secret);
		}
		expect(logs).toEqual([]);
	});
});

describe("how often it asks", () => {
	const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

	it("keeps an answer for 30 seconds", async () => {
		onHindsight();
		await status();
		later(29_000);
		expect((await status()).checkedAt).toBe(NOW.toISOString());
		expect(transport).toHaveBeenCalledTimes(1);
		later(2_000);
		await status();
		expect(transport).toHaveBeenCalledTimes(2);
	});

	it("shares one question between everybody who asks meanwhile", async () => {
		onHindsight();
		let reply = (_: Response) => {};
		transport.mockImplementation(
			() =>
				new Promise((resolve) => {
					reply = resolve;
				}),
		);
		const asked = [status(), status({ refresh: true }), status()];
		await vi.waitFor(() => expect(transport).toHaveBeenCalled());
		reply(answer());
		const reports = await Promise.all(asked);
		expect(new Set(reports).size).toBe(1);
		expect(transport).toHaveBeenCalledTimes(1);
	});

	it("asks again for Re-check, but not when pressed again at once", async () => {
		onHindsight();
		await status();
		later(1_000);
		for (let i = 0; i < 10; i++) await status({ refresh: true });
		expect(transport).toHaveBeenCalledTimes(1);
		later(5_000);
		for (let i = 0; i < 10; i++) await status({ refresh: true });
		expect(transport).toHaveBeenCalledTimes(2);
	});

	it("asks again as soon as the address changes", async () => {
		onHindsight();
		await status();
		settings.hindsightUrl = "http://127.0.0.1:9998";
		await status();
		expect(transport).toHaveBeenCalledTimes(2);
	});

	it("gives up after four seconds, even on a call that ignores its signal", async () => {
		onHindsight();
		transport.mockImplementation(() => new Promise(() => {}));
		const asked = status();
		await vi.waitFor(() => expect(transport).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(4_000);
		expect((await asked).status).toBe("unreachable");
	});
});
