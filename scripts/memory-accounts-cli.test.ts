// @always-run: runs the Memory account tools in subprocesses.
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createJobsFixture,
	type JobsFixture,
} from "../src/lib/server/services/jobs/testing/fixture";
import { NATIVE_BANK_CONFIG_1_VERSION as CONFIG_1 } from "../src/lib/server/services/memory-profile/contracts";
import type { AccountReport } from "../src/lib/server/services/memory-profile/operator-accounts";
import {
	type AccountToolArguments,
	checkAccountsBackup,
	checkFreshStartBackup,
	parseAccountToolArguments,
	runAccountTool,
} from "./memory-accounts-cli";

describe("the arguments", () => {
	it("are a dry run unless told to act", () => {
		expect(parseAccountToolArguments([])).toEqual({
			all: false,
			execute: false,
		});
		expect(parseAccountToolArguments(["--user", "u1"])).toEqual({
			all: false,
			execute: false,
			user: "u1",
		});
		expect(
			parseAccountToolArguments(["--execute", "--all", "--backup", "/b"]),
		).toEqual({ all: true, execute: true, backup: "/b" });
	});

	it.each([
		["user_or_all_required", ["--execute", "--backup", "/b"]],
		["user_or_all_required", ["--user", "u1", "--all"]],
		["backup_required", ["--execute", "--all"]],
		["invalid_arguments", ["--user"]],
		["invalid_arguments", ["--user", "--execute"]],
		["invalid_arguments", ["--force"]],
		["duplicate_argument", ["--user", "a", "--user", "b"]],
	])("refuse with %s", (code, args) => {
		expect(() => parseAccountToolArguments(args)).toThrow(code);
	});

	it("name one account for a tool that takes no more", () => {
		const one = { oneAccount: true };
		expect(() => parseAccountToolArguments([], one)).toThrow("user_required");
		expect(() =>
			parseAccountToolArguments(["--all", "--execute", "--backup", "/b"], one),
		).toThrow("invalid_arguments");
	});
});

describe("the run", () => {
	const look = (userId: string, ids: string[], refused?: string) => ({
		userId,
		...(refused && { refused }),
		counts: { found: ids.length },
		ids,
		left: [],
		notes: [],
	});
	const execute: AccountToolArguments = {
		all: true,
		execute: true,
		backup: "/b",
	};
	const paired = { name: "x", bytes: 1, modifiedAt: "then" };
	const good = {
		ok: true as const,
		sqlite: paired,
		postgres: paired,
		bundle: { ...paired, envFiles: 1 },
	};
	function setup(
		args: AccountToolArguments,
		{ backup = good as ReturnType<typeof checkAccountsBackup> } = {},
	) {
		const lines: string[] = [];
		const act = vi.fn(async (userId: string) => {
			if (userId === "breaks") throw new Error("a memory in an error");
			return { ...look(userId, ["job"]), counts: { did: 1 } } as AccountReport;
		});
		const checkBackup = vi.fn(() => backup);
		const run = () =>
			runAccountTool({
				name: "tool",
				args,
				tool: {
					accounts: () => ["idle", "excluded", "breaks", "busy"],
					look: (userId) =>
						userId === "idle"
							? look(userId, [])
							: userId === "excluded"
								? look(userId, [], "memory_migration_excluded")
								: look(userId, ["job"]),
					act,
				},
				notDone: ["the rest"],
				checkBackup,
				log: (line) => lines.push(line),
			});
		return { lines, act, checkBackup, run };
	}

	it("only looks in a dry run, and says what it did not do", async () => {
		const t = setup({ all: false, execute: false, backup: "/b" });
		expect(await t.run()).toBe(0);
		expect(t.act).not.toHaveBeenCalled();
		expect(t.checkBackup).not.toHaveBeenCalled();
		expect(t.lines).toEqual([
			"dry run:",
			"account idle: ok found=0",
			"account excluded: REFUSED memory_migration_excluded found=0",
			"account breaks: ok found=1 ids=job",
			"account busy: ok found=1 ids=job",
			"not done: the rest",
			"outcome: dry_run",
			expect.stringMatching(/^\{"tool":"tool","execute":false/),
		]);
	});

	it("acts on the accounts it found work in, and one failure stops no other", async () => {
		const t = setup(execute);
		expect(await t.run()).toBe(1);
		expect(t.checkBackup).toHaveBeenCalledWith("/b", ["breaks", "busy"]);
		expect(t.act.mock.calls.map(([userId]) => userId)).toEqual([
			"breaks",
			"busy",
		]);
		expect(t.lines).toContain("account breaks: REFUSED unexpected_error");
		expect(t.lines).toContain("account busy: ok did=1 ids=job");
		expect(t.lines).toContain("outcome: failed");
		expect(t.lines.join()).not.toContain("a memory");
	});

	it("does nothing without a good backup", async () => {
		const t = setup(execute, { backup: { ok: false, code: "backup_stale" } });
		expect(await t.run()).toBe(1);
		expect(t.act).not.toHaveBeenCalled();
		expect(t.lines).toContain("backup: REFUSED backup_stale");
		expect(t.lines).toContain("outcome: refused");
	});

	it("asks for no backup when there is nothing to do, and fails for one refused account", async () => {
		const idle = setup({ ...execute, all: false, user: "idle" });
		expect(await idle.run()).toBe(0);
		expect(idle.checkBackup).not.toHaveBeenCalled();
		expect(idle.lines).toContain("outcome: nothing_to_do");
		const refused = setup({ ...execute, all: false, user: "excluded" });
		expect(await refused.run()).toBe(1);
		expect(refused.lines).toContain("outcome: refused");
	});
});

describe("on a real database", () => {
	let app: JobsFixture;
	let dir: string;
	const now = Math.floor(Date.now() / 1000);

	beforeEach(() => {
		app = createJobsFixture("memory-accounts-cli");
		dir = mkdtempSync(join(tmpdir(), "memory-accounts-backup-"));
		for (const id of ["tester", "person"]) {
			app.seedUser(id);
			app.sqlite
				.prepare(
					"INSERT INTO memory_accounts (user_id, tenant_id, authority) VALUES (?, ?, ?)",
				)
				.run(id, `tenant-${id}`, id === "tester" ? "preparing" : "hindsight");
		}
		app.sqlite.exec(`
			UPDATE users SET memory_migration_excluded = 1 WHERE id = 'tester';
			INSERT INTO memory_migration_manifests (id, user_id, epoch, status, manifest_json)
				VALUES ('manifest', 'tester', 0, 'preparing', '{}');
			INSERT INTO memory_projection_state (id, user_id) VALUES ('projection', 'tester');
			INSERT INTO memory_profile_items (id, user_id, projection_state_id, item_key, category, statement)
				VALUES ('item', 'tester', 'projection', 'item', 'about_you', 'CANARY');
			INSERT INTO memory_banks (id, user_id, scope_key, epoch, native_config_version)
				SELECT 'bank', 'person', 'personal', 0, '${CONFIG_1}';
			INSERT INTO memory_source_revisions
				(id, bank_id, user_id, epoch, event_id, lineage_id, text, context, text_hash, asserted_at, state)
				VALUES ('dead', 'bank', 'person', 0, 'message:dead', 'dead', 'CANARY', '{}', 'h', ${now}, 'revoked'),
					('wanted', 'bank', 'person', 0, 'message:wanted', 'wanted', 'CANARY', '{}', 'h', ${now}, 'pending');
			INSERT INTO memory_delivery_jobs (id, user_id, bank_id, epoch, kind, status, source_id, request_id, error_message)
				VALUES ('dead-job', 'person', 'bank', 0, 'source', 'queued', 'dead', 'dead', NULL),
					('failed-job', 'person', 'bank', 0, 'source', 'failed', 'wanted', 'wanted', 'CANARY');`);
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
		app.cleanup();
	});

	/** The paired backup as it is on the box: the app's database, a dump, the settings. */
	function backUp(at = new Date()) {
		const files = {
			database: join(dir, "chat.db"),
			dump: join(dir, "hindsight.sql"),
			settings: join(dir, "settings"),
		};
		rmSync(files.database, { force: true });
		app.sqlite.exec(`VACUUM INTO '${files.database}'`);
		writeFileSync(files.dump, "--\n-- PostgreSQL database dump\n--\n");
		mkdirSync(files.settings, { recursive: true });
		writeFileSync(join(files.settings, "native.env"), "KEY=CANARY\n");
		for (const path of [
			files.database,
			files.dump,
			join(files.settings, "native.env"),
		])
			utimesSync(path, at, at);
	}
	const script = (name: string, ...args: string[]) => {
		const result = spawnSync(
			process.execPath,
			["--import", "tsx", resolve(`scripts/memory-${name}.ts`), ...args],
			{
				encoding: "utf8",
				env: {
					...process.env,
					DATABASE_PATH: app.dbPath,
					HINDSIGHT_WORKER_ENABLED: "false",
				},
			},
		);
		const output = `${result.stdout}${result.stderr}`;
		expect(output).not.toContain("CANARY");
		return { code: result.status, output };
	};
	const row = <T>(query: string) => app.sqlite.prepare(query).get() as T;
	const status = (id: string) =>
		row<{ status: string }>(
			`SELECT status FROM memory_delivery_jobs WHERE id = '${id}'`,
		).status;

	it("holds every account it will touch, though the banks went on since", () => {
		backUp();
		app.sqlite.exec("UPDATE memory_banks SET generation = 'later'");
		const check = (accounts: string[], live = app.dbPath) =>
			checkAccountsBackup(dir, accounts, live);
		expect(check(["person"])).toMatchObject({ ok: true });
		expect(check(["person", "new"])).toEqual({
			ok: false,
			code: "backup_missing_accounts",
		});
		expect(check(["person"], join(dir, "chat.db"))).toEqual({
			ok: false,
			code: "backup_is_live_database",
		});
		backUp(new Date(Date.now() - 5 * 3_600_000));
		expect(check(["person"])).toEqual({ ok: false, code: "backup_stale" });
	});

	it("must hold the old Memory as it is now, for the fresh start", () => {
		backUp();
		const check = () => checkFreshStartBackup(dir, "tester", app.dbPath);
		expect(check()).toMatchObject({ ok: true });
		app.sqlite.exec(
			"INSERT INTO memory_profile_items (id, user_id, projection_state_id, item_key, category, statement) VALUES ('new', 'tester', 'projection', 'new', 'about_you', 'x')",
		);
		expect(check()).toEqual({ ok: false, code: "backup_differs_from_live" });
		backUp();
		expect(check()).toMatchObject({ ok: true });
		// Written anew in its place: as many rows as before, and the same last one.
		app.sqlite.exec(
			"UPDATE memory_profile_items SET statement = 'CANARY y' WHERE id = 'new'",
		);
		expect(check()).toEqual({ ok: false, code: "backup_differs_from_live" });
		backUp();
		// Somebody else's changes are none of its business.
		app.sqlite.exec(
			"UPDATE memory_profile_items SET statement = 'z' WHERE user_id <> 'tester'",
		);
		expect(check()).toMatchObject({ ok: true });
		app.sqlite.exec("UPDATE memory_accounts SET epoch = 1");
		expect(check()).toEqual({ ok: false, code: "backup_differs_from_live" });
	});

	it("sees the worker as Administration switched it", () => {
		expect(script("lanes", "list").output).toContain("worker: switched off");
		app.sqlite.exec(
			"INSERT INTO admin_config (key, value, updated_by) VALUES ('HINDSIGHT_WORKER_ENABLED', 'true', 'person')",
		);
		expect(script("lanes", "list").output).toContain("worker: switched on");
	}, 60_000);

	it("runs each tool as the runbook writes it: dry, refused, done, done again", () => {
		const backup = ["--backup", dir];
		const execute = ["--execute", "--all", ...backup];

		// Nothing is written without --execute, or without the backup.
		for (const [name, ...args] of [
			["settle-dead"],
			["retry-failed"],
			["upgrade-banks"],
			["lanes", "list"],
			["lanes", "pause"],
			["lanes", "resume"],
			["fresh-start", "--user", "tester"],
		]) {
			const dry = script(name, ...args);
			expect([name, dry.code, dry.output]).toEqual([
				name,
				0,
				expect.stringContaining("outcome: dry_run"),
			]);
			expect(dry.output).toContain("not done: ");
		}
		const refused = script("settle-dead", ...execute);
		expect(refused.code).toBe(1);
		expect(refused.output).toContain("backup: REFUSED backup_sqlite_missing");
		expect(status("dead-job")).toBe("queued");
		expect(row("SELECT count(*) AS n FROM memory_worker_lanes")).toEqual({
			n: 0,
		});
		expect(script("settle-dead", "--execute").code).toBe(2);
		expect(script("lanes").code).toBe(2);

		backUp();
		const done = (name: string, ...args: string[]) => {
			const result = script(name, ...args);
			expect([name, result.code, result.output]).toEqual([
				name,
				0,
				expect.stringMatching(/outcome: (done|nothing_to_do)/),
			]);
			return result.output;
		};
		expect(done("settle-dead", ...execute)).toContain(
			"account person: ok cancelled=1 dead_now=0 ids=dead-job",
		);
		expect(status("dead-job")).toBe("cancelled");

		expect(
			done("fresh-start", "--user", "tester", "--execute", ...backup),
		).toContain("memory_profile_items=1");
		expect(
			row("SELECT authority FROM memory_accounts WHERE user_id = 'tester'"),
		).toEqual({ authority: "hindsight" });
		expect(script("fresh-start", "--user", "tester").output).toContain(
			"account tester: REFUSED account_not_flagged",
		);

		done("lanes", "pause", ...execute);
		expect(
			row(
				"SELECT count(*) AS n FROM memory_worker_lanes WHERE paused_at IS NOT NULL",
			),
		).toEqual({ n: 2 });
		done("lanes", "resume", "--execute", "--user", "person", ...backup);
		expect(done("retry-failed", ...execute)).toContain(
			"account person: ok retried=1",
		);
		expect(status("failed-job")).toBe("queued");
		expect(done("upgrade-banks", ...execute)).toContain(
			"account person: ok queued=1 worker_off ids=bank",
		);
		expect(done("upgrade-banks", ...execute)).toContain(
			"outcome: nothing_to_do",
		);
	}, 120_000);
});
