// The Parallel rule on the analytics pages, for the admin's and for a person's.
//
// Parallel (web search, page extraction, picture search) is a metered API with
// a free monthly allowance for the whole server. Its calls are usage_events
// rows with a `parallel:*` model id and NO provider, exactly like the built-in
// model's rows. Two things have to hold wherever the pages count or cost them:
//
//   1. Parallel is never the "Native Model". A call that is not a model answer
//      must not be counted in, costed in, or named after the native-model group.
//   2. A cost is the billed amount, which `recordParallelUsage` stores in
//      `cost_usd_micros`. Under the allowance that is $0; the list price (calls
//      times $0.001) is only ever derived, and only ever named as such.
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "$lib/server/db/schema";
import type { SessionUser } from "$lib/server/services/auth-types";

let dbPath: string;

function openSeedDatabase() {
	const sqlite = new Database(dbPath);
	sqlite.pragma("foreign_keys = ON");
	const database = drizzle(sqlite, { schema });
	migrate(database, { migrationsFolder: "./drizzle" });
	return { sqlite, database };
}

async function closeServiceDatabase() {
	try {
		const { sqlite } = await import("$lib/server/db");
		sqlite.close();
	} catch {
		// The service may not have opened the DB if a test failed early.
	}
}

function currentBillingMonth(): string {
	return new Date().toISOString().slice(0, 7);
}

function sessionUser(id: string, role: "admin" | "user"): SessionUser {
	return {
		id,
		email: `${id}@example.com`,
		displayName: id,
		role,
		profilePicture: null,
		titleLanguage: "auto",
		uiLanguage: "en",
	};
}

/** Writes the override the way the admin screen does, then reloads the config. */
async function setAllowanceUsd(usd: number): Promise<void> {
	const sqlite = new Database(dbPath);
	sqlite
		.prepare(
			"INSERT INTO admin_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
		)
		.run("PARALLEL_FREE_MONTHLY_USD", String(usd), Date.now(), "test");
	sqlite.close();
	const { refreshConfig } = await import("$lib/server/config-store");
	await refreshConfig();
}

/**
 * One answered turn on the built-in model: no provider row, no provider name,
 * $2.00. These are the rows the "Native Model" group is made of.
 */
function seedNativeModelTurn(): void {
	const { sqlite, database } = openSeedDatabase();
	database
		.insert(schema.usageEvents)
		.values({
			id: "native-turn-1",
			userId: "person-1",
			conversationId: "conversation-1",
			messageId: "message-native-1",
			modelId: "model1",
			modelDisplayName: "Model One",
			providerId: null,
			providerDisplayName: null,
			promptTokens: 100,
			completionTokens: 50,
			totalTokens: 150,
			billingMonth: currentBillingMonth(),
			costUsdMicros: 2_000_000,
		})
		.run();
	sqlite.close();
}

/** Three Parallel calls by the same person, booked the way the app books them. */
async function recordThreeParallelCalls(): Promise<void> {
	const { recordParallelUsage } = await import("./analytics");
	await recordParallelUsage({ userId: "person-1", tool: "research_web" });
	await recordParallelUsage({ userId: "person-1", tool: "fetch_url" });
	await recordParallelUsage({ userId: "person-1", tool: "image_search" });
}

async function readPages() {
	const { getAnalyticsDashboardReadModel } = await import("./analytics");
	const admin = await getAnalyticsDashboardReadModel({
		user: sessionUser("admin-1", "admin"),
	});
	const person = await getAnalyticsDashboardReadModel({
		user: sessionUser("person-1", "user"),
	});
	if (!admin.system) throw new Error("the admin page must carry a system view");
	return { system: admin.system, personal: person.personal };
}

describe("Parallel usage on the analytics pages", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-parallel-rule-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
	});

	afterEach(async () => {
		await closeServiceDatabase();
		vi.unstubAllEnvs();
		try {
			unlinkSync(dbPath);
		} catch {
			// Temporary DB cleanup is best-effort.
		}
	});

	it("keeps Parallel calls out of the Native Model group, whichever row comes first", async () => {
		openSeedDatabase().sqlite.close();
		// The Parallel rows are written FIRST: a provider breakdown that keys on
		// the provider id alone merges them with the native row and names the
		// merged group after the first row it meets.
		await recordThreeParallelCalls();
		seedNativeModelTurn();

		const { system, personal } = await readPages();

		for (const byProvider of [system.byProvider, personal.byProvider]) {
			const native = byProvider.filter(
				(row) => row.displayName === "Native Model",
			);
			expect(native).toHaveLength(1);
			// One answered turn: the three web calls are not in it.
			expect(native[0]).toMatchObject({
				providerId: null,
				msgCount: 1,
				totalCostUsd: 2,
			});
			const parallel = byProvider.filter(
				(row) => row.displayName === "Parallel",
			);
			expect(parallel).toHaveLength(1);
			expect(parallel[0]).toMatchObject({ providerId: null, msgCount: 3 });
		}
	});

	it("counts Parallel at its billed amount, $0 while the month is under the allowance", async () => {
		openSeedDatabase().sqlite.close();
		await recordThreeParallelCalls();
		seedNativeModelTurn();

		const { system, personal } = await readPages();

		// Three calls at the list price are $0.003 of usage and none of it is a
		// cost: no total, no provider and no model shows it.
		expect(system.parallel?.allowance.monthListMicros).toBe(3_000);
		expect(system.parallel?.allowance.monthBilledMicros).toBe(0);
		expect(system.parallel?.totalCostUsd).toBe(0);
		expect(system.totalCostUsd).toBe(2);
		expect(personal.totalCostUsd).toBe(2);
		for (const byProvider of [system.byProvider, personal.byProvider]) {
			expect(
				byProvider.find((row) => row.displayName === "Parallel")?.totalCostUsd,
			).toBe(0);
		}
		for (const byModel of [system.byModel, personal.byModel]) {
			const parallelModels = byModel.filter((row) =>
				row.model.startsWith("parallel:"),
			);
			expect(parallelModels).toHaveLength(3);
			expect(parallelModels.map((row) => row.totalCostUsd)).toEqual([0, 0, 0]);
		}
	});

	it("names the part of a month past the allowance Parallel, never Native Model", async () => {
		openSeedDatabase().sqlite.close();
		// 0.002 USD is two calls: the third is booked at $0.001, the only cost.
		await setAllowanceUsd(0.002);
		await recordThreeParallelCalls();
		seedNativeModelTurn();

		const { system, personal } = await readPages();

		expect(system.parallel?.allowance.monthListMicros).toBe(3_000);
		expect(system.parallel?.allowance.monthBilledMicros).toBe(1_000);
		for (const [scope, total] of [
			[system, 2.001],
			[personal, 2.001],
		] as const) {
			expect(scope.totalCostUsd).toBe(total);
			expect(
				scope.byProvider.find((row) => row.displayName === "Parallel")
					?.totalCostUsd,
			).toBe(0.001);
			// The native model keeps exactly its own $2.00.
			expect(
				scope.byProvider.find((row) => row.displayName === "Native Model")
					?.totalCostUsd,
			).toBe(2);
		}
	});
});
