// The Tester's fresh start on the state the Tester was found in: what it
// deletes, what it leaves, what it refuses, and that the account then learns
// like anybody's while nothing of the past ever comes back.

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const now = Math.floor(NOW.getTime() / 1000);
const DAY = 86_400;
const TESTER = "tester";

let h: EngineHarness;
/** What reached the fake Hindsight. */
let hindsight: {
	banks: Set<string>;
	facts: Array<{ id: string; bank: string; document: string; text: string }>;
	deletedBanks: string[];
	requests: number;
};

type Value = string | number | null;
function insert(table: string, row: Record<string, Value>): void {
	const columns = Object.keys(row);
	h.fixture.sqlite
		.prepare(
			`INSERT INTO ${table} (${columns.join()}) VALUES (${columns.map(() => "?").join()})`,
		)
		.run(...Object.values(row));
}
const all = <T = Record<string, Value>>(query: string, ...values: Value[]) =>
	h.fixture.sqlite.prepare(query).all(...values) as T[];
const one = <T = Record<string, Value>>(query: string, ...values: Value[]) =>
	h.fixture.sqlite.prepare(query).get(...values) as T;
const run = (query: string, ...values: Value[]) =>
	h.fixture.sqlite.prepare(query).run(...values);
const count = (table: string, where = "1") =>
	one<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).n;

function chat(
	id: string,
	text: string,
	at: number,
	extra: Record<string, Value> = {},
) {
	insert("conversations", {
		id,
		user_id: TESTER,
		title: id,
		created_at: extra.import_source ? now - 1 : at,
	});
	const message = { conversation_id: id, created_at: at, ...extra };
	insert("messages", {
		id: `${id}-user`,
		role: "user",
		content: text,
		message_sequence: 1,
		...message,
	});
	insert("messages", {
		id: `${id}-assistant`,
		role: "assistant",
		content: "Noted.",
		message_sequence: 2,
		...message,
	});
}

/** The Tester as production has it (legacy.md, section 5), and somebody else beside. */
function seedTester() {
	h.fixture.seedUser(TESTER);
	run("UPDATE users SET memory_migration_excluded = 1 WHERE id = ?", TESTER);
	insert("memory_accounts", {
		user_id: TESTER,
		tenant_id: "tester-tenant",
		authority: "preparing",
		epoch: 0,
	});
	insert("memory_banks", {
		id: "old-bank",
		user_id: TESTER,
		scope_key: "personal",
		epoch: 0,
	});
	insert("memory_migration_manifests", {
		id: "manifest",
		user_id: TESTER,
		epoch: 0,
		status: "preparing",
		manifest_json: "{}",
	});
	const job = (id: string, row: Record<string, Value>) =>
		insert("memory_delivery_jobs", {
			id,
			user_id: TESTER,
			bank_id: "old-bank",
			epoch: 0,
			request_id: id,
			...row,
		});
	for (let n = 0; n < 6; n++) {
		chat(`old-${n}`, `kayak ${n} is green`, now - (10 + n) * DAY);
		insert("memory_source_revisions", {
			id: `source-${n}`,
			bank_id: "old-bank",
			user_id: TESTER,
			epoch: 0,
			event_id: `message:old-${n}-user`,
			lineage_id: `old-${n}-user`,
			conversation_id: `old-${n}`,
			message_id: `old-${n}-user`,
			text: `kayak ${n} is green`,
			context: "{}",
			text_hash: "hash",
			asserted_at: now - (10 + n) * DAY,
		});
		job(`job-${n}`, { kind: "source", source_id: `source-${n}` });
	}
	job("job-provision", { kind: "provision" });
	chat("imported", "canoe is yellow", now - 400 * DAY, {
		import_source: "chatgpt",
	});
	insert("memory_projection_state", { id: "projection", user_id: TESTER });
	for (let n = 0; n < 116; n++)
		insert("memory_profile_items", {
			id: `item-${n}`,
			user_id: TESTER,
			projection_state_id: "projection",
			reset_generation: 0,
			item_key: `item-${n}`,
			category: "about_you",
			statement: "old",
			status: n < 3 ? "suppressed" : "active",
			scope_type: "global",
		});
	insert("semantic_embeddings", {
		id: "vector-old",
		user_id: TESTER,
		subject_type: "memory_profile_item",
		subject_id: "item-1",
		model_name: "m",
		source_text_hash: "h",
		dimensions: 1,
		embedding_json: "[1]",
	});
	insert("semantic_embeddings", {
		id: "vector-file",
		user_id: TESTER,
		subject_type: "artifact",
		subject_id: "file",
		model_name: "m",
		source_text_hash: "h",
		dimensions: 1,
		embedding_json: "[1]",
	});
	// Somebody else, on the same tables.
	insert("memory_projection_state", { id: "other", user_id: h.userId });
	insert("memory_accounts", {
		user_id: h.userId,
		tenant_id: "other-tenant",
		authority: "hindsight",
	});
	insert("memory_banks", {
		id: "other-bank",
		user_id: h.userId,
		scope_key: "personal",
		epoch: 0,
	});
}

/** As if two of its chats had been sent after all. */
function sent() {
	run(
		"UPDATE memory_banks SET native_base_url = 'http://synthetic', native_credential_hash = 'synthetic-hash', native_config_version = 'alfyai-bank-config-3' WHERE id = 'old-bank'",
	);
	run(
		"UPDATE memory_source_revisions SET native_submitted = 1, native_acknowledged = 1, native_operation_id = 'operation-' || id WHERE id IN ('source-0', 'source-1')",
	);
	hindsight.banks.add("old-bank");
}

async function bootHindsight() {
	const { db } = await import("$lib/server/db");
	const { memoryBanks } = await import("$lib/server/db/schema");
	const contracts = await import("./contracts");
	const native = await import("./hindsight-client");
	const config = await import("$lib/server/config-store");
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	hindsight = {
		banks: new Set(),
		facts: [],
		deletedBanks: [],
		requests: 0,
	};
	const operations = new Set<string>();
	let made = 0;
	const respond = (bank: string, path: string, init?: RequestInit) => {
		const rest = path.split(`/banks/${bank}`)[1];
		if (init?.method === "DELETE" && !rest) {
			hindsight.banks.delete(bank);
			hindsight.deletedBanks.push(bank);
			return {};
		}
		if (rest === "/config") {
			if (init?.method) hindsight.banks.add(bank);
			if (!hindsight.banks.has(bank)) return null;
			const row = db
				.select()
				.from(memoryBanks)
				.where(eq(memoryBanks.id, bank))
				.get();
			return {
				config: contracts.nativeBankConfigForScopeKey(
					row?.scopeKey ?? "personal",
				),
			};
		}
		if (rest === "/memories" && init?.method === "POST") {
			const body = JSON.parse(String(init.body));
			operations.add(body.operation_id);
			for (const item of body.items)
				hindsight.facts.push({
					id: `fact-${++made}`,
					bank,
					document: item.document_id,
					text: item.content,
				});
			return { operation_id: body.operation_id };
		}
		if (rest === "/consolidate") {
			const id = `consolidation-${++made}`;
			operations.add(id);
			return { operation_id: id };
		}
		if (rest.startsWith("/operations?")) return { operations: [] };
		if (rest.startsWith("/operations/"))
			return {
				status:
					operations.has(decodeURIComponent(rest.split("/operations/")[1])) ||
					rest.includes("operation-source")
						? "completed"
						: "not_found",
			};
		if (rest.startsWith("/memories/list")) {
			const items = hindsight.facts
				.filter((fact) => fact.bank === bank)
				.flatMap((fact) => [
					{
						id: fact.id,
						text: fact.text,
						fact_type: "world",
						document_id: fact.document,
						consolidated_at: "2026-12-27T00:00:00Z",
					},
					{
						id: `observation-${fact.id}`,
						text: fact.text,
						fact_type: "observation",
						source_memory_ids: [fact.id],
					},
				]);
			return { total: items.length, offset: 0, items };
		}
		return {};
	};
	vi.spyOn(native, "configuredNativeBinding").mockReturnValue({
		baseUrl: "http://synthetic",
		credentialHash: "synthetic-hash",
	});
	vi.spyOn(native, "nativeMemoryClient").mockImplementation(
		(bankId) =>
			new native.HindsightClient({
				baseUrl: "http://synthetic",
				apiKey: "synthetic",
				bankId,
				fetcher: async (url: RequestInfo | URL, init?: RequestInit) => {
					hindsight.requests += 1;
					const answer = respond(bankId, String(url), init);
					return answer
						? new Response(JSON.stringify(answer))
						: new Response("{}", { status: 404 });
				},
			}),
	);
}

beforeEach(async () => {
	h = await bootEngine("memory-fresh-start");
	vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	await bootHindsight();
	seedTester();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const tool = async () => (await import("./fresh-start")).freshStartTool;
async function start() {
	const freshStart = await tool();
	return freshStart.act(TESTER, freshStart.look(TESTER));
}
/** Every row of every table, to see that nothing moved. */
function everything() {
	return JSON.stringify(
		all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE '%VIRTUAL%' AND name NOT LIKE '%_fts%' ORDER BY name",
		).map(({ name }) => [name, all(`SELECT * FROM "${name}"`)]),
	);
}

async function drain() {
	const { memoryDeliveryJob } = await import("./delivery-job");
	await h.engine.drain(memoryDeliveryJob);
}

/** One whole turn as the chat route runs it. */
async function say(id: string, text: string) {
	const { captureMemoryTurnAcceptance, deliverCompletedMemoryTurn } =
		await import("./chat-delivery");
	insert("conversations", {
		id,
		user_id: TESTER,
		title: id,
		created_at: Math.floor(Date.now() / 1000),
	});
	const acceptance = captureMemoryTurnAcceptance(TESTER, id);
	for (const [n, role] of ["user", "assistant"].entries())
		insert("messages", {
			id: `${id}-${role}`,
			conversation_id: id,
			role,
			content: role === "user" ? text : "Noted.",
			message_sequence: n + 1,
			created_at: Math.floor(Date.now() / 1000),
		});
	return () =>
		deliverCompletedMemoryTurn({
			memoryAcceptance: acceptance,
			userId: TESTER,
			conversationId: id,
			userMessageId: `${id}-user`,
			assistantMessageId: `${id}-assistant`,
		});
}

describe("the dry run", () => {
	it("names every table with its rows, and writes nothing", async () => {
		const before = everything();
		const look = (await tool()).look(TESTER);
		expect(look.refused).toBeUndefined();
		expect(look.counts).toEqual({
			memory_profile_items: 116,
			memory_profile_item_provenance: 0,
			memory_review_items: 0,
			memory_review_resolutions: 0,
			memory_projection_state: 1,
			conversation_memory_watermarks: 0,
			memory_consolidation_reports: 0,
			memory_dirty_ledger: 0,
			memory_rework_telemetry: 0,
			semantic_embeddings: 1,
			memory_delivery_jobs: 7,
			memory_delivery_attempts: 0,
			memory_migration_manifests: 1,
			memory_banks: 1,
			memory_source_revisions: 6,
			memory_published_rows: 0,
			memory_overviews: 0,
			memory_fact_labels: 0,
			memory_label_relabels: 0,
			memory_revocations: 0,
			memory_actions: 0,
			chats_sent_before: 0,
			banks_to_erase_in_hindsight: 0,
		});
		expect(look.notes).toContain("kept_messages=14");
		expect(everything()).toBe(before);
	});
});

describe("the fresh start", () => {
	it("deletes exactly what it named, and nothing of anybody else's or of the chats", async () => {
		const tables = all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE '%VIRTUAL%' AND name NOT LIKE '%_fts%'",
		).map(({ name }) => name);
		const sizes = () => new Map(tables.map((name) => [name, count(name)]));
		const before = sizes();
		const report = await start();
		expect(report).toMatchObject({
			userId: TESTER,
			counts: { epoch: 1, erasures_queued: 0 },
		});
		expect(report.refused).toBeUndefined();

		const added: Record<string, number> = {
			memory_banks: 1,
			memory_control_intervals: 2,
			memory_history_choices: 1,
			memory_reset_generations: 1,
		};
		const after = sizes();
		for (const name of tables)
			expect([name, after.get(name)]).toEqual([
				name,
				(before.get(name) ?? 0) -
					(report.counts[name] ?? 0) +
					(added[name] ?? 0),
			]);
		expect(count("conversations")).toBe(7);
		expect(all("SELECT id FROM semantic_embeddings")).toEqual([
			{ id: "vector-file" },
		]);
		expect(count("memory_banks", "id = 'other-bank'")).toBe(1);
		expect(count("memory_projection_state", "id = 'other'")).toBe(1);

		expect(
			one("SELECT * FROM memory_accounts WHERE user_id = ?", TESTER),
		).toMatchObject({
			authority: "hindsight",
			lifecycle_state: "active",
			epoch: 1,
			tenant_id: "tester-tenant",
			history_choice: "decline",
			history_cutoff: now,
		});
		expect(
			one(
				"SELECT memory_migration_excluded AS excluded, memory_enabled AS enabled FROM users WHERE id = ?",
				TESTER,
			),
		).toEqual({ excluded: 0, enabled: 1 });
		expect(hindsight.requests).toBe(0);
	});

	it("does nothing the second time", async () => {
		await start();
		const after = everything();
		expect(await start()).toMatchObject({ refused: "account_not_flagged" });
		expect(everything()).toBe(after);
	});

	it("keeps a pause, and then learns a new chat on Hindsight, and only that one", async () => {
		const lanes = await import("./worker-lanes");
		lanes.pauseLane(TESTER, null);
		await start();
		vi.setSystemTime(NOW.getTime() + 5_000);
		await (await say("new", "tent is blue"))();
		await drain();
		expect(hindsight.requests).toBe(0);

		lanes.resumeLane(TESTER);
		await drain();
		const { readPublishedMemory } = await import("./publication");
		const { id } = one<{ id: string }>(
			"SELECT id FROM memory_banks WHERE user_id = ?",
			TESTER,
		);
		expect(hindsight.facts.map(({ text, bank }) => [text, bank])).toEqual([
			["tent is blue", id],
		]);
		expect(readPublishedMemory(TESTER, id).map((row) => row.text)).toEqual([
			"tent is blue",
		]);
		expect(all("SELECT state FROM memory_source_revisions")).toEqual([
			{ state: "accepted" },
		]);
		const { readMemoryHealth } = await import("./admin-health");
		lanes.touchLanes("memory:probe");
		expect(
			readMemoryHealth().accounts.find((row) => row.userId === TESTER)?.state,
		).toBe("healthy");
	});

	it("never takes up a chat of before, imported ones included, also after Memory was off and on", async () => {
		await start();
		vi.setSystemTime(NOW.getTime() + 60_000);
		const { recordImportedHistory } = await import("./imported-history");
		const { setMemoryEnabled } = await import("./migration-policy");
		expect(await recordImportedHistory(TESTER)).toBe(0);
		await setMemoryEnabled(TESTER, false);
		vi.setSystemTime(NOW.getTime() + 120_000);
		await setMemoryEnabled(TESTER, true);
		vi.setSystemTime(NOW.getTime() + 180_000);
		expect(await recordImportedHistory(TESTER)).toBe(0);
		// An export brought in later, of a time before the start.
		chat("imported-later", "raft is brown", now - 20 * DAY, {
			import_source: "chatgpt",
		});
		expect(
			await recordImportedHistory(TESTER, {
				conversationIds: ["imported-later"],
			}),
		).toBe(0);
		await drain();
		expect(count("memory_source_revisions")).toBe(0);
		expect(hindsight.facts).toEqual([]);

		// What holds them back is the closed history: without it they would come.
		run("DELETE FROM memory_control_intervals WHERE user_id = ?", TESTER);
		run("DELETE FROM memory_reset_generations WHERE user_id = ?", TESTER);
		run(
			"UPDATE memory_accounts SET history_choice = NULL WHERE user_id = ?",
			TESTER,
		);
		expect(await recordImportedHistory(TESTER)).toBe(2);
	});

	it("does not take in a turn that was under way when it ran", async () => {
		const finish = await say("under-way", "raft is brown");
		await start();
		await finish();
		expect(count("memory_source_revisions")).toBe(0);
	});

	it("erases a bank in Hindsight that chats were sent to after all", async () => {
		sent();
		expect((await tool()).look(TESTER).counts).toMatchObject({
			chats_sent_before: 2,
			banks_to_erase_in_hindsight: 1,
		});
		expect(await start()).toMatchObject({ counts: { erasures_queued: 1 } });
		expect(hindsight.requests).toBe(0);
		expect(
			all("SELECT kind, status, bank_id, user_id FROM memory_delivery_jobs"),
		).toEqual([
			{
				kind: "cleanup",
				status: "queued",
				bank_id: "old-bank",
				user_id: "tester-tenant",
			},
		]);
		vi.setSystemTime(NOW.getTime() + 5_000);
		await (await say("new", "tent is blue"))();
		await drain();
		expect(hindsight.deletedBanks).toEqual(["old-bank"]);
		expect(hindsight.facts.map(({ text }) => text)).toEqual(["tent is blue"]);
	});

	it("reads the account again in its write: work queued since the look goes too", async () => {
		const freshStart = await tool();
		const seen = freshStart.look(TESTER);
		await (await say("since", "raft is brown"))();
		expect(count("memory_delivery_jobs")).toBe(8);
		expect(await freshStart.act(TESTER, seen)).toMatchObject({
			counts: { memory_delivery_jobs: 8, memory_source_revisions: 7 },
		});
		expect(count("memory_delivery_jobs")).toBe(0);
	});

	it("writes nothing at all when its write breaks half way", async () => {
		h.fixture.sqlite.exec(
			"CREATE TRIGGER broken BEFORE UPDATE OF memory_migration_excluded ON users BEGIN SELECT raise(ABORT, 'broken'); END",
		);
		const before = everything();
		await expect(start()).rejects.toThrow();
		expect(everything()).toBe(before);
	});
});

describe("what it refuses", () => {
	const cases: Array<[string, string, () => void]> = [
		[
			"an account the rule does not name",
			"account_not_flagged",
			() => run("UPDATE users SET memory_migration_excluded = 0"),
		],
		[
			"an account without a Memory account",
			"no_memory_account",
			() => run("DELETE FROM memory_accounts WHERE user_id = ?", TESTER),
		],
		[
			"an account on Hindsight already",
			"authority_hindsight",
			() => run("UPDATE memory_accounts SET authority = 'hindsight'"),
		],
		[
			"an account still on the old system",
			"authority_legacy",
			() => run("UPDATE memory_accounts SET authority = 'legacy'"),
		],
		[
			"an account being erased",
			"account_erasing",
			() => run("UPDATE memory_accounts SET lifecycle_state = 'erasing'"),
		],
		[
			"an account with Memory off",
			"memory_off",
			() => run("UPDATE users SET memory_enabled = 0"),
		],
		[
			"an account without a manifest",
			"unexpected_manifests",
			() => run("DELETE FROM memory_migration_manifests"),
		],
		[
			"a manifest of another epoch",
			"unexpected_manifests",
			() => run("UPDATE memory_migration_manifests SET epoch = 3"),
		],
		[
			"a migration that was cut over once",
			"migration_past_preparing",
			() =>
				run(
					`UPDATE memory_migration_manifests SET checkpoint_json = '{"cutoverAt":"2026-12-01T00:00:00.000Z"}'`,
				),
		],
		[
			"a note, an edit or a removal by the person",
			"actions_present",
			() =>
				insert("memory_actions", {
					id: "action",
					user_id: TESTER,
					bank_id: "old-bank",
					epoch: 0,
					request_id: "action",
					kind: "add",
					intent_json: "{}",
				}),
		],
		[
			"a delivery that is running",
			"job_running",
			() =>
				run(
					"UPDATE memory_delivery_jobs SET status = 'running' WHERE id = 'job-0'",
				),
		],
		[
			"an erasure that is running",
			"job_running",
			() =>
				insert("memory_delivery_jobs", {
					id: randomUUID(),
					user_id: "tester-tenant",
					tenant_id: "tester-tenant",
					bank_id: "gone",
					epoch: 0,
					kind: "cleanup",
					status: "running",
					request_id: "erase:gone",
				}),
		],
		[
			"a chat sent to a bank whose address is not known",
			"sent_without_address",
			() =>
				run(
					"UPDATE memory_source_revisions SET native_submitted = 1 WHERE id = 'source-0'",
				),
		],
	];

	it.each(cases)("%s", async (_name, code, change) => {
		const freshStart = await tool();
		const seen = freshStart.look(TESTER);
		change();
		const before = everything();
		expect(freshStart.look(TESTER)).toMatchObject({ refused: code, ids: [] });
		// It changed after the look: the write finds out for itself.
		expect(await freshStart.act(TESTER, seen)).toMatchObject({
			refused: code,
		});
		expect(everything()).toBe(before);
	});

	it("an account it cannot find", async () => {
		expect((await tool()).look("nobody")).toMatchObject({
			refused: "unknown_account",
		});
	});

	it.each([
		["a row gone", "DELETE FROM memory_profile_items WHERE id = 'item-7'"],
		[
			"a row written anew in place",
			"UPDATE memory_profile_items SET statement = 'CANARY said since' WHERE id = 'item-50'",
		],
		[
			"a row put in another's place",
			"UPDATE semantic_embeddings SET embedding_json = '[2]' WHERE id = 'vector-old'",
		],
	])(
		"an old Memory that changed since the look, which no backup holds: %s",
		async (_name, change) => {
			const freshStart = await tool();
			const seen = freshStart.look(TESTER);
			run(change);
			const before = everything();
			const answer = await freshStart.act(TESTER, seen);
			expect(answer).toMatchObject({
				refused: "old_memory_changed_since_the_look",
			});
			expect(everything()).toBe(before);
			// Only that it changed, never what: no text, and no hash of it either.
			expect(JSON.stringify([seen, answer])).not.toMatch(
				/CANARY|[0-9a-f]{32}|kayak/,
			);
		},
	);

	it("a look it did not make itself", async () => {
		const freshStart = await tool();
		const copied = structuredClone(freshStart.look(TESTER));
		expect(await freshStart.act(TESTER, copied)).toMatchObject({
			refused: "old_memory_changed_since_the_look",
		});
	});
});
