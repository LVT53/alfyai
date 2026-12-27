// The seed scripts make accounts without the admin pages, so they have to start
// each account's Memory themselves: an account without it silently gets none.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createJobsFixture,
	type JobsFixture,
} from "../src/lib/server/services/jobs/testing/fixture";

let fixture: JobsFixture;
const originalEnv = { ...process.env };
const originalArgv = process.argv;

beforeEach(() => {
	fixture = createJobsFixture("seed-memory-account");
	process.env.DATABASE_PATH = fixture.dbPath;
	process.env.SESSION_SECRET = "test-secret-that-is-long-enough-for-validation";
	delete process.env.HINDSIGHT_NEW_ACCOUNTS_ENABLED;
});

afterEach(async () => {
	(await import("$lib/server/db")).sqlite.close();
	fixture.cleanup();
	process.env = { ...originalEnv };
	process.argv = originalArgv;
	vi.restoreAllMocks();
});

// By name: a path built from a variable reads as an import of every script here.
const load = {
	"seed-user": () => import("./seed-user"),
	"seed-admin": () => import("./seed-admin"),
};

/** Runs a seed script against the fixture database, with a synthetic `.env`. */
async function runScript(
	script: keyof typeof load,
	args: string[],
	dotenv: Record<string, string> = {},
) {
	vi.resetModules();
	vi.doMock("dotenv", () => ({
		config: () => Object.assign(process.env, dotenv),
	}));
	// The fixture is already migrated; `npm run db:prepare` is not under test.
	vi.doMock("node:child_process", async (importOriginal) => {
		const actual = await importOriginal<typeof import("node:child_process")>();
		return { ...actual, default: actual, execSync: vi.fn() };
	});
	const log = vi.spyOn(console, "log").mockImplementation(() => {});
	const exit = vi
		.spyOn(process, "exit")
		.mockImplementation(() => undefined as never);
	process.argv = ["node", `${script}.ts`, ...args];
	await load[script]();
	await vi.waitFor(() => expect(log).toHaveBeenCalled());
	exit.mockRestore();
	log.mockRestore();
}

function memoryOf(email: string) {
	const user = fixture.sqlite
		.prepare("SELECT id FROM users WHERE email = ?")
		.get(email) as { id: string } | undefined;
	expect(user).toBeDefined();
	const all = (sql: string) => fixture.sqlite.prepare(sql).all(user?.id);
	return {
		accounts: all(
			"SELECT authority, lifecycle_state AS state FROM memory_accounts WHERE user_id = ?",
		),
		intervals: all(
			"SELECT enabled, ended_at AS endedAt, epoch FROM memory_control_intervals WHERE user_id = ?",
		),
		banks: all(
			"SELECT scope_key AS scopeKey FROM memory_banks WHERE user_id = ?",
		),
	};
}

const native = {
	accounts: [{ authority: "hindsight", state: "active" }],
	intervals: [{ enabled: 1, endedAt: null, epoch: 0 }],
	banks: [{ scopeKey: "personal" }],
};
const none = { accounts: [], intervals: [], banks: [] };

const scripts = [
	["seed-user", ["--email=seeded@test.invalid", "--password=synthetic-pass"]],
	["seed-admin", ["--email=seeded@test.invalid", "--password=synthetic-pass"]],
] as const;

describe.each(scripts)("%s and the new account's Memory", (script, args) => {
	it("starts the account on native Memory with no setting present", async () => {
		await runScript(script, [...args]);
		expect(memoryOf("seeded@test.invalid")).toEqual(native);
	});

	it("honours a pause written only in .env", async () => {
		await runScript(script, [...args], {
			HINDSIGHT_NEW_ACCOUNTS_ENABLED: "false",
		});
		expect(memoryOf("seeded@test.invalid")).toEqual(none);
	});
});

describe("seed-admin on an account that already exists", () => {
	it("promotes it and leaves its Memory as it was", async () => {
		fixture.sqlite
			.prepare(
				"INSERT INTO users (id, email, password_hash) VALUES ('old', 'old@test.invalid', 'x')",
			)
			.run();
		await runScript("seed-admin", [
			"--email=old@test.invalid",
			"--password=synthetic-pass",
			"--admin",
		]);
		expect(memoryOf("old@test.invalid")).toEqual(none);
	});
});
