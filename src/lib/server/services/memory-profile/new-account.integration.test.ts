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
});
