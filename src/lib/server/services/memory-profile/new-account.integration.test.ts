import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-new-account");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

async function createAccount(email: string) {
	const { createManagedUser } = await import("../user-admin");
	return createManagedUser({ email, password: "synthetic-password-123" });
}

function accountOf(userId: string) {
	return h.fixture.sqlite
		.prepare(
			"SELECT authority, lifecycle_state AS lifecycleState, tenant_id AS tenantId FROM memory_accounts WHERE user_id = ?",
		)
		.get(userId) as
		| { authority: string; lifecycleState: string; tenantId: string }
		| undefined;
}

describe("a new account's Memory", () => {
	it("starts on native Memory by default, with an opaque tenant, an open known interval and a personal bank", async () => {
		const created = await createAccount("new-native@test.invalid");
		expect(accountOf(created.id)).toMatchObject({
			authority: "hindsight",
			lifecycleState: "active",
		});
		expect(accountOf(created.id)?.tenantId).not.toContain("@");
		expect(
			h.fixture.sqlite
				.prepare(
					"SELECT enabled, ended_at AS endedAt, epoch FROM memory_control_intervals WHERE user_id = ?",
				)
				.all(created.id),
		).toEqual([{ enabled: 1, endedAt: null, epoch: 0 }]);
		expect(
			h.fixture.sqlite
				.prepare(
					"SELECT scope_key AS scopeKey FROM memory_banks WHERE user_id = ?",
				)
				.all(created.id),
		).toEqual([{ scopeKey: "personal" }]);
	});

	it("leaves every existing account as it was, and needs no native service to be made", async () => {
		await createAccount("another-new@test.invalid");
		expect(accountOf(h.userId)).toBeUndefined();
	});

	it("keeps a new account out of native Memory only when the pause is explicit", async () => {
		const config = await import("$lib/server/config-store");
		vi.spyOn(config, "getConfig").mockReturnValue({
			...config.getConfig(),
			hindsightNewAccountsEnabled: false,
		});
		const created = await createAccount("paused@test.invalid");
		expect(accountOf(created.id)).toBeUndefined();
	});

	it("delivers the first chat with no other step", async () => {
		const created = await createAccount("first-chat@test.invalid");
		const { db } = await import("$lib/server/db");
		const schema = await import("$lib/server/db/schema");
		const chat = await import("./chat-delivery");
		const jobs = await import("./delivery-job");
		const runner = await import("./delivery-runner");
		const client = await import("./hindsight-client");
		const config = await import("$lib/server/config-store");
		// The worker switch belongs to the machine, not to the account.
		vi.spyOn(config, "getConfig").mockReturnValue({
			...config.getConfig(),
			hindsightWorkerEnabled: true,
			hindsightConcurrency: 1,
		});
		vi.spyOn(client, "configuredNativeBinding").mockReturnValue({
			baseUrl: "http://synthetic",
			credentialHash: "synthetic-hash",
		});
		const run = vi
			.spyOn(runner, "runMemoryDelivery")
			.mockResolvedValue(undefined as never);
		db.insert(schema.conversations)
			.values({ id: "c", title: "chat", userId: created.id })
			.run();
		const memoryAcceptance = chat.captureMemoryTurnAcceptance(created.id, "c");
		db.insert(schema.messages)
			.values([
				{
					id: "m",
					conversationId: "c",
					role: "user",
					content: "My kayak is green.",
					messageSequence: 1,
				},
				{
					id: "a",
					conversationId: "c",
					role: "assistant",
					content: "Noted.",
					messageSequence: 2,
				},
			])
			.run();

		await chat.deliverCompletedMemoryTurn({
			memoryAcceptance,
			userId: created.id,
			conversationId: "c",
			userMessageId: "m",
			assistantMessageId: "a",
		});
		expect(db.select().from(schema.memoryDeliveryJobs).all()).toMatchObject([
			{ userId: created.id, kind: "source", status: "queued" },
		]);
		await h.engine.drain(jobs.memoryDeliveryJob);
		expect(run).toHaveBeenCalledTimes(1);
	});
});

/** A row-less account gets one when its Memory setting is first touched. */
describe("the account row made later for an account that has none", () => {
	async function touch(userId: string) {
		const { setMemoryEnabled } = await import("./migration-policy");
		await setMemoryEnabled(userId, false);
		return accountOf(userId)?.authority;
	}

	it("is native", async () => {
		expect(await touch(h.userId)).toBe("hindsight");
	});

	it("stays out of native Memory under an explicit pause", async () => {
		const config = await import("$lib/server/config-store");
		vi.spyOn(config, "getConfig").mockReturnValue({
			...config.getConfig(),
			hindsightNewAccountsEnabled: false,
		});
		expect(await touch(h.userId)).toBe("legacy");
	});

	it("never changes a row that is already there, the excluded account's included", async () => {
		h.fixture.sqlite
			.prepare("UPDATE users SET memory_migration_excluded = 1 WHERE id = ?")
			.run(h.userId);
		h.fixture.sqlite
			.prepare(
				"INSERT INTO memory_accounts (user_id, tenant_id, authority) VALUES (?, 'synthetic-tenant', 'preparing')",
			)
			.run(h.userId);
		expect(await touch(h.userId)).toBe("preparing");
		expect(accountOf(h.userId)?.tenantId).toBe("synthetic-tenant");
	});
});

/** The other place a row can be made: the first bank of an account that has none. */
describe("the account row made with an account's first bank", () => {
	async function firstBank(userId: string) {
		const { ensureMemoryBank } = await import("./revisions");
		ensureMemoryBank(userId, { kind: "personal" });
		return accountOf(userId)?.authority;
	}
	const existing = (authority: string) =>
		h.fixture.sqlite
			.prepare(
				"INSERT INTO memory_accounts (user_id, tenant_id, authority) VALUES (?, 'synthetic-tenant', ?)",
			)
			.run(h.userId, authority);

	it("is native", async () => {
		expect(await firstBank(h.userId)).toBe("hindsight");
	});

	it("stays out of native Memory under an explicit pause", async () => {
		const config = await import("$lib/server/config-store");
		vi.spyOn(config, "getConfig").mockReturnValue({
			...config.getConfig(),
			hindsightNewAccountsEnabled: false,
		});
		expect(await firstBank(h.userId)).toBe("legacy");
	});

	it.each(["legacy", "preparing", "hindsight"])(
		"never changes a %s row that is already there",
		async (authority) => {
			existing(authority);
			expect(await firstBank(h.userId)).toBe(authority);
			expect(accountOf(h.userId)?.tenantId).toBe("synthetic-tenant");
		},
	);

	it("still prepares an existing legacy account before it is native", async () => {
		existing("legacy");
		const { prepareMemoryMigration } = await import("./migration");
		await prepareMemoryMigration(h.userId);
		expect(accountOf(h.userId)?.authority).toBe("preparing");
	});

	it("still refuses a Memory action from an existing legacy account", async () => {
		existing("legacy");
		const { submitMemoryAction } = await import("./curation-actions");
		await expect(
			submitMemoryAction(h.userId, {
				requestId: "11111111-1111-4111-8111-111111111111",
				kind: "add",
				scope: { kind: "personal" },
				text: "Synthetic",
			} as never),
		).rejects.toThrow();
		expect(accountOf(h.userId)?.authority).toBe("legacy");
	});
});
