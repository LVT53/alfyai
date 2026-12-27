// Turns between users. A kind that sets `turns: "least-recent-user"` gives the
// next slot to the user served longest ago, so one account's backlog cannot
// hold up another's single job. Without it the order is priority, then age.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "./testing/harness";

const BASE = Date.parse("2026-03-01T12:00:00.000Z");

let h: EngineHarness;
let other: string;

beforeEach(async () => {
	h = await bootEngine("turns");
	h.control.config.global = 1;
	other = h.fixture.seedUser("user-2");
	vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
	h.engine.resetJobsForTests();
	vi.restoreAllMocks();
	h.cleanup();
});

/** A queued job made `second` seconds after BASE. */
function queued(userId: string, second: number, priority = 0): string {
	const createdAt = new Date(BASE + second * 1000);
	return h.fixture.seedJob({
		userId,
		priority,
		createdAt,
		updatedAt: createdAt,
	});
}

/** A settled job of the user's whose attempt began `second` seconds after BASE. */
function served(userId: string, second: number): void {
	const at = new Date(BASE + second * 1000);
	const jobId = h.fixture.seedJob({
		userId,
		status: "succeeded",
		createdAt: at,
		updatedAt: at,
	});
	const attemptId = h.fixture.seedAttempt({
		jobId,
		attemptNumber: 1,
		status: "succeeded",
		claimedAt: at,
		createdAt: at,
		updatedAt: at,
	});
	// As a claim leaves it: the job names its latest attempt.
	h.fixture.sqlite
		.prepare("update test_jobs set current_attempt_id = ? where id = ?")
		.run(attemptId, jobId);
}

function takeTurns(): void {
	h.control.definition.turns = "least-recent-user";
}

async function runOrder(): Promise<string[]> {
	await h.engine.drain(h.control.kind);
	return h.control.ran;
}

describe("turns: least-recent-user", () => {
	it("does not let one account's 200 jobs hold up another's later one", async () => {
		takeTurns();
		const backlog = Array.from({ length: 200 }, (_, index) =>
			queued(h.userId, index),
		);
		const single = queued(other, 1_000);

		const ran = await runOrder();

		// Neither was ever served, so age decides the first turn and the second
		// goes to the account that still has not had one.
		expect(ran.slice(0, 3)).toEqual([backlog[0], single, backlog[1]]);
		expect(ran).toHaveLength(201);
	});

	it("gives a user never served the first turn", async () => {
		takeTurns();
		served(h.userId, 0);
		const old = queued(h.userId, 10);
		const fresh = queued(other, 500);

		expect(await runOrder()).toEqual([fresh, old]);
	});

	it("gives the turn to whoever was served longest ago, not to the oldest job", async () => {
		takeTurns();
		served(other, 100);
		served(h.userId, 200);
		const oldest = queued(h.userId, 300);
		const newest = queued(other, 400);

		expect(await runOrder()).toEqual([newest, oldest]);
	});

	it("alternates between two backlogs, each in its own order, within one second", async () => {
		takeTurns();
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(BASE + 3_600_000);
		try {
			const mine = [1, 2, 3].map((second) => queued(h.userId, second));
			const theirs = [11, 12, 13].map((second) => queued(other, second));

			expect(await runOrder()).toEqual([
				mine[0],
				theirs[0],
				mine[1],
				theirs[1],
				mine[2],
				theirs[2],
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("puts priority before turns", async () => {
		takeTurns();
		served(h.userId, 100);
		const behind = queued(other, 0, 10);
		const ahead = queued(h.userId, 200, 0);

		expect(await runOrder()).toEqual([ahead, behind]);
	});

	it("orders all users before the claim's candidate limit cuts any off", async () => {
		takeTurns();
		for (let index = 0; index < 32; index += 1) {
			const user = h.fixture.seedUser(`served-${index}`);
			served(user, index);
			queued(user, 100 + index);
		}
		const last = queued(other, 900);

		const claimed = h.ledger.claimNext(h.control.kind, { workerId: "w" });

		expect(claimed?.row.id).toBe(last);
	});
});

describe("turns: the default", () => {
	it("keeps priority then age, whoever was served when", async () => {
		served(h.userId, 100);
		const first = queued(h.userId, 200);
		const second = queued(h.userId, 201);
		const third = queued(h.userId, 202);
		const later = queued(other, 900);
		const last = queued(other, 0, 5);

		expect(await runOrder()).toEqual([first, second, third, later, last]);
	});
});
