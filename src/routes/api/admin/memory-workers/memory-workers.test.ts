// The status route the deploy script reads: who may read it, and exactly what it
// answers. The database and `readWorkerStatus` are real.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	bootEngine,
	type EngineHarness,
} from "$lib/server/services/jobs/testing/harness";

const KEY = "test-signing-key";
const WORKER = "memory:test-host:1:boot";

let h: EngineHarness;

beforeEach(async () => {
	h = await bootEngine("memory-workers-route");
});

afterEach(() => {
	vi.unstubAllEnvs();
	h.cleanup();
});

async function load(signingKey = KEY) {
	vi.stubEnv("ALFYAI_API_SIGNING_KEY", signingKey);
	vi.resetModules();
	const { db } = await import("$lib/server/db");
	const schema = await import("$lib/server/db/schema");
	const lanes = await import(
		"$lib/server/services/memory-profile/worker-lanes"
	);
	const route = await import("./+server");
	return { db, schema, lanes, route };
}

type Loaded = Awaited<ReturnType<typeof load>>;

function get(
	f: Loaded,
	options: { authorization?: string; role?: "admin" | "user" } = {},
) {
	const headers: Record<string, string> = {};
	if (options.authorization) headers.Authorization = options.authorization;
	return f.route.GET({
		request: new Request("http://localhost/api/admin/memory-workers", {
			headers,
		}),
		locals: {
			user: options.role ? { id: h.userId, role: options.role } : null,
		},
		url: new URL("http://localhost/api/admin/memory-workers"),
	} as unknown as Parameters<Loaded["route"]["GET"]>[0]);
}

describe("GET /api/admin/memory-workers", () => {
	it.each([
		["nobody", {}],
		["a wrong key", { authorization: "Bearer wrong-signing-key" }],
		["a key of another length", { authorization: "Bearer x" }],
		["the key without Bearer", { authorization: KEY }],
	])("answers 401 to %s", async (_who, options) => {
		const f = await load();

		const response = await get(f, options);

		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: "Unauthorized" });
	});

	it("answers 401 when no signing key is configured, whatever is sent", async () => {
		const f = await load("");

		const response = await get(f, { authorization: `Bearer ${KEY}` });

		expect(response.status).toBe(401);
	});

	it("answers 403 to a signed-in member", async () => {
		const f = await load();

		const response = await get(f, { role: "user" });

		expect(response.status).toBe(403);
		expect(await response.json()).toEqual({ error: "Forbidden" });
	});

	it.each([
		["the service key", { authorization: `Bearer ${KEY}` }],
		["an admin session", { role: "admin" as const }],
	])("answers %s with ids, times and booleans only", async (_who, options) => {
		const f = await load();
		f.db
			.insert(f.schema.memoryAccounts)
			.values({
				userId: h.userId,
				tenantId: "tenant-1",
				authority: "hindsight",
			})
			.run();
		f.lanes.touchLanes(WORKER);

		const response = await get(f, options);

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		const body = await response.json();
		expect(body).toEqual({
			workerEnabled: false,
			switchedOnAt: null,
			draining: false,
			workerId: WORKER,
			release: null,
			lanes: [
				{
					userId: h.userId,
					served: true,
					workerId: WORKER,
					release: null,
					seenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
					sameSince: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
					pausedAt: null,
					pausedBy: null,
				},
			],
		});
		const user = f.db.select().from(f.schema.users).all()[0];
		expect(user.email).toBeTruthy();
		expect(JSON.stringify(body)).not.toContain(user.email);
		if (user.name) expect(JSON.stringify(body)).not.toContain(user.name);
	});
});
