// The Memory page's routes against a real database: who may read them, and that
// nothing anybody wrote comes out of them, whatever stands in the rows.

import { createHash } from "node:crypto";
import type { Handle } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	bootEngine,
	type EngineHarness,
} from "$lib/server/services/jobs/testing/harness";
import { HINDSIGHT_ENGINE_COMMIT } from "$lib/server/services/memory-profile/contracts";

// Kit's own `sequence` needs a request store that only a running server has.
vi.mock("@sveltejs/kit/hooks", () => ({
	sequence: (...handlers: Handle[]) => handlers.at(-1),
}));
vi.mock("@sentry/sveltekit", () => ({
	init: vi.fn(),
	setUser: vi.fn(),
	sentryHandle: vi.fn(),
	handleErrorWithSentry: vi.fn(),
}));

const TENANT = "a3f54a51-679f-4211-9920-519ec8cb821d";
const MARKER = "zanzibar-kayak";
const NO_STORE = "private, no-store";

let h: EngineHarness;
let app: typeof import("$lib/server/db").sqlite;
let logs: string[];

beforeEach(async () => {
	h = await bootEngine("memory-health-routes");
	app = h.sqlite;
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockReturnValue({
		...base,
		hindsightWorkerEnabled: true,
		hindsightUrl: "http://127.0.0.1:9999",
		hindsightAllowedUrls: ["http://127.0.0.1:9999"],
		hindsightTenantMasterKeys: JSON.stringify({ v1: "ab".repeat(32) }),
		hindsightTenantActiveKey: "v1",
	});
	vi.spyOn(
		await import("$lib/server/services/memory-profile/private-endpoint"),
		"fetchPrivateMemory",
	).mockImplementation(async () =>
		Response.json({
			engine_commit: HINDSIGHT_ENGINE_COMMIT,
			extension: "alfyai-identity-v1",
			tenant_extension: "AlfyTenant",
			tenant_binding: createHash("sha256")
				.update(`alfyai_t_${TENANT.replaceAll("-", "_")}`)
				.digest("hex"),
		}),
	);
	logs = [];
	for (const level of ["log", "info", "warn", "error", "debug"] as const)
		vi.spyOn(console, level).mockImplementation((...line) => {
			logs.push(
				line
					.map((part) =>
						part instanceof Error
							? `${part.stack} ${JSON.stringify(part)}`
							: JSON.stringify(part),
					)
					.join(" "),
			);
		});
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

type User = { id: string; role: "admin" | "user" } | null;
const ADMIN: User = { id: "admin-1", role: "admin" };

const ROUTES = {
	list: ["", () => import("./+server")],
	summary: ["?summary=1", () => import("./+server")],
	account: ["/user-1", () => import("./[userId]/+server")],
	hindsight: ["/hindsight", () => import("./hindsight/+server")],
} as const;
type Route = keyof typeof ROUTES;
const ALL = Object.keys(ROUTES) as Route[];

async function get(
	route: Route,
	user: User = ADMIN,
	userId = "user-1",
): Promise<Response> {
	const [path, load] = ROUTES[route];
	const { GET } = (await load()) as {
		GET: (event: unknown) => Promise<Response>;
	};
	const url = new URL(`http://localhost/api/admin/memory-health${path}`);
	return GET({
		locals: { user },
		params: { userId },
		request: new Request(url),
		url,
	});
}

async function act(
	body: unknown,
	user: User = ADMIN,
	userId = "user-1",
): Promise<Response> {
	const { POST } = await import("./[userId]/actions/+server");
	const url = new URL(
		`http://localhost/api/admin/memory-health/${userId}/actions`,
	);
	return POST({
		locals: { user },
		params: { userId },
		request: new Request(url, {
			method: "POST",
			body: typeof body === "string" ? body : JSON.stringify(body),
		}),
		url,
	} as unknown as Parameters<typeof POST>[0]);
}

const run = (statement: string, ...values: unknown[]) =>
	h.fixture.sqlite.prepare(statement).run(...values);

/** One account with a job in every shape the read model tells apart. */
function seedAccount(): void {
	run(
		"INSERT INTO memory_accounts (user_id, tenant_id, authority, lifecycle_state) VALUES ('user-1', ?, 'hindsight', 'active')",
		TENANT,
	);
	run(
		"INSERT INTO memory_worker_lanes (user_id, worker_id, release, seen_at) VALUES ('user-1', 'memory:host:42:0c4a', '1bcb4ba69', unixepoch())",
	);
	run(
		"INSERT INTO memory_banks (id, user_id, scope_key, epoch) VALUES ('bank', 'user-1', 'personal', 0)",
	);
	const kinds = [
		"source",
		"source_cleanup",
		"action",
		"provision",
		"quarantine_extract",
		"bank_repair",
		"cleanup",
	];
	for (const kind of kinds)
		for (const status of ["queued", "running", "failed", "succeeded"]) {
			const id = `${kind}-${status}`;
			run(
				`INSERT INTO memory_source_revisions (id, bank_id, user_id, epoch, event_id, lineage_id, text, context, text_hash, asserted_at, state, native_submitted)
				 VALUES (?, 'bank', 'user-1', 0, ?, ?, 'Synthetic', '', 'h', 1, 'pending', 1)`,
				id,
				kind === "source" ? id : `manual:${id}`,
				id,
			);
			if (kind === "action")
				run(
					"INSERT INTO memory_actions (id, user_id, bank_id, epoch, request_id, kind, cleanup_pending) VALUES (?, 'user-1', 'bank', 0, ?, 'edit', 1)",
					id,
					id,
				);
			run(
				`INSERT INTO memory_delivery_jobs (id, user_id, bank_id, epoch, kind, status, source_id, action_id, request_id, error_code, attempt_count, current_attempt_id, started_at, completed_at)
				 VALUES (?, ?, 'bank', 0, ?, ?, ?, ?, ?, 'native_unavailable', 1, ?, 1, 1)`,
				id,
				kind === "cleanup" ? TENANT : "user-1",
				kind,
				status,
				kind === "action" ? null : id,
				kind === "action" ? id : null,
				id,
				id,
			);
			run(
				"INSERT INTO memory_delivery_attempts (id, job_id, attempt_number, status, claimed_at, finished_at) VALUES (?, ?, 1, ?, 1, unixepoch())",
				id,
				id,
				status === "queued" ? "failed" : status,
			);
		}
}

describe("who may read it", () => {
	it.each(ALL)("%s: an administrator, and nobody keeps it", async (route) => {
		seedAccount();
		const response = await get(route);
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe(NO_STORE);
	});

	it.each(ALL)("%s: not a member", async (route) => {
		await expect(
			get(route, { id: "user-1", role: "user" }),
		).rejects.toMatchObject({ status: 403 });
	});

	it.each(ALL)("%s: nobody signed out", async (route) => {
		// The app's gate answers 401 before a route runs; the route itself
		// refuses too, as its neighbours do.
		await expect(get(route, null)).rejects.toMatchObject({ status: 302 });
		const { handle } = await import("../../../../hooks.server");
		const url = new URL(
			`http://localhost/api/admin/memory-health${ROUTES[route][0]}`,
		);
		const resolve = vi.fn();
		const response = await handle({
			event: {
				cookies: { get: () => undefined, set: vi.fn() },
				locals: {},
				url,
				request: new Request(url),
			},
			resolve,
		} as unknown as Parameters<Handle>[0]);
		expect(response.status).toBe(401);
		expect(resolve).not.toHaveBeenCalled();
	});
});

describe("what the routes answer", () => {
	it("leaves the accounts out of the summary, and only them", async () => {
		seedAccount();
		const { accounts, generatedAt, ...list } = await (await get("list")).json();
		const summary = await (await get("summary")).json();
		expect(accounts).toHaveLength(1);
		expect(summary).toEqual({ ...list, generatedAt: expect.any(String) });
		expect(generatedAt).toEqual(expect.any(String));
	});

	it("knows no such account", async () => {
		const response = await get("account", ADMIN, "nobody");
		expect(response.status).toBe(404);
	});

	it.each(["list", "account"] as const)(
		"%s: a failed read says so without its error's words",
		async (route) => {
			vi.spyOn(
				await import("$lib/server/services/memory-profile/worker-lanes"),
				"readWorkerStatus",
			).mockImplementation(() => {
				throw new Error(MARKER);
			});
			const response = await get(route);
			expect(response.status).toBe(500);
			expect(await response.text()).not.toContain(MARKER);
			expect(logs).toHaveLength(1);
			expect(logs.join()).not.toContain(MARKER);
		},
	);
});

describe("what an administrator may do", () => {
	it("acts, answers with the account as it is now, and records who did it", async () => {
		seedAccount();
		const before = await (await get("account")).json();
		const response = await act({ action: "retry" });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe(NO_STORE);
		const answer = await response.json();
		expect(answer).toMatchObject({
			action: "retry",
			affected: before.account.actions.retry,
		});
		expect(answer.affected).toBeGreaterThan(0);
		const { generatedAt: _, ...now } = await (await get("account")).json();
		expect(answer.detail).toEqual(now);
		expect(logs).toEqual([
			`"[MEMORY] Administration action" ${JSON.stringify({
				adminId: "admin-1",
				userId: "user-1",
				action: "retry",
				affected: answer.affected,
			})}`,
		]);
	});

	it.each([
		["not JSON", "{"],
		["no object", '"retry"'],
		["a list", ["retry"]],
		["nothing", null],
		["an unknown action", { action: "erase" }],
		["an inherited name", { action: "toString" }],
		["more than the action", { action: "retry", jobId: "source-failed" }],
	])("refuses a body that is %s, and does nothing", async (_name, body) => {
		seedAccount();
		const response = await act(body);
		expect(response.status).toBe(400);
		expect(response.headers.get("cache-control")).toBe(NO_STORE);
		expect(await response.text()).not.toContain("erase");
		expect(
			app
				.prepare(
					"SELECT count(*) AS n FROM memory_delivery_jobs WHERE status = 'failed'",
				)
				.get(),
		).toEqual({ n: 7 });
		expect(logs).toEqual([]);
	});

	it("is for administrators alone, whatever they ask", async () => {
		seedAccount();
		const body = { action: "pause" };
		await expect(
			act(body, { id: "user-1", role: "user" }),
		).rejects.toMatchObject({ status: 403 });
		await expect(act(body, null)).rejects.toMatchObject({ status: 302 });
		expect(
			app.prepare("SELECT paused_at AS at FROM memory_worker_lanes").get(),
		).toEqual({ at: null });
	});

	it("knows no such account", async () => {
		const response = await act({ action: "retry" }, ADMIN, "nobody");
		expect(response.status).toBe(404);
		expect(response.headers.get("cache-control")).toBe(NO_STORE);
		expect(logs).toEqual([]);
	});

	it("never talks to Hindsight", async () => {
		seedAccount();
		h.fixture.seedUser("admin-1");
		const { fetchPrivateMemory } = await import(
			"$lib/server/services/memory-profile/private-endpoint"
		);
		for (const action of ["pause", "resume", "clear", "repair", "retry"])
			expect((await act({ action })).status).toBe(200);
		expect(fetchPrivateMemory).not.toHaveBeenCalled();
	});

	it("says that it failed without the error's words", async () => {
		seedAccount();
		vi.spyOn(
			await import("$lib/server/services/memory-profile/worker-lanes"),
			"readWorkerStatus",
		).mockImplementation(() => {
			throw new Error(MARKER);
		});
		const response = await act({ action: "retry" });
		expect(response.status).toBe(500);
		expect(await response.text()).not.toContain(MARKER);
		expect(logs).toHaveLength(1);
		expect(logs.join()).not.toContain(MARKER);
	});
});

it("never shows or logs what stands in any text column", async () => {
	seedAccount();
	app.pragma("foreign_keys = OFF");
	app.pragma("ignore_check_constraints = ON");
	const names = (type: string) =>
		app
			.prepare<[string], { name: string }>(
				"SELECT name FROM sqlite_master WHERE type = ?",
			)
			.all(type)
			.map((row) => row.name);
	for (const trigger of names("trigger")) app.exec(`DROP TRIGGER "${trigger}"`);

	const tables = names("table").filter(
		(name) =>
			/^(memory_|messages$|message_|conversation|projects$|project_|artifacts$|artifact_|import_jobs$|usage_events$|activity_events$|normal_chat_|semantic_embeddings$|task_)/.test(
				name,
			) && !name.includes("_fts"),
	);
	for (const known of [
		"memory_delivery_jobs",
		"memory_source_revisions",
		"memory_actions",
		"memory_published_rows",
		"memory_overviews",
		"memory_fact_labels",
		"messages",
		"conversations",
		"projects",
		"artifacts",
	])
		expect(tables).toContain(known);

	interface Column {
		name: string;
		type: string;
		notnull: number;
		dflt_value: string | null;
	}
	const isText = (column: Column) => /text|char|clob|json/i.test(column.type);
	const planted: [table: string, column: string][] = [];
	for (const table of tables) {
		const columns = app.pragma(`table_info("${table}")`) as Column[];
		// A table the account has no row in gets one, the person's own.
		if (!app.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get())
			app
				.prepare(
					`INSERT INTO "${table}" (${columns.map((c) => `"${c.name}"`).join()}) VALUES (${columns.map(() => "?").join()})`,
				)
				.run(
					...columns.map((c) =>
						c.name === "user_id"
							? "user-1"
							: isText(c)
								? `${MARKER}-${c.name}`
								: 0,
					),
				);
		for (const column of columns.filter(isText))
			planted.push([table, column.name]);
	}
	expect(planted.length).toBeGreaterThan(200);

	// The one thing shown as it stands is a job's own id.
	const SHOWN = "memory_delivery_jobs.id";
	const seen = new Set<string>();
	const words = [
		`'${MARKER}-' || rowid`,
		`json_object('waits', 1, 'repairTry', '${MARKER}', 'nativeRetainResentFrom', '${MARKER}', 'text', '${MARKER}-' || rowid)`,
	];
	const failed: string[] = [];
	for (const [table, column] of planted)
		for (const word of words) {
			app.exec("BEGIN");
			try {
				app.exec(`UPDATE "${table}" SET "${column}" = ${word}`);
				for (const route of ["list", "summary", "account"] as const) {
					const response = await get(route);
					const body = await response.text();
					if (response.status !== 200)
						failed.push(`${table}.${column} ${route}: ${response.status}`);
					if (body.includes(MARKER)) seen.add(`${table}.${column}`);
				}
			} finally {
				app.exec("ROLLBACK");
			}
		}
	expect(failed).toEqual([]);
	expect([...seen]).toEqual([SHOWN]);
	expect(logs).toEqual([]);

	// An action may fail over a damaged row, but never quotes it.
	for (const [table, column] of planted) {
		if (!table.startsWith("memory_")) continue;
		app.exec("BEGIN");
		try {
			app.exec(`UPDATE "${table}" SET "${column}" = ${words[0]}`);
			for (const action of ["retry", "repair", "clear"]) {
				const body = await (await act({ action })).text();
				if (`${table}.${column}` !== SHOWN) expect(body).not.toContain(MARKER);
			}
		} finally {
			app.exec("ROLLBACK");
		}
	}
	expect(logs.join()).not.toContain(MARKER);
	logs = [];

	const hindsight = await get("hindsight");
	expect(await hindsight.text()).not.toContain(MARKER);
	expect(logs).toEqual([]);
}, 60_000);
