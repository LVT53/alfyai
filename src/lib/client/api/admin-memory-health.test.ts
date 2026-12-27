// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
	fetchHindsightStatus,
	fetchMemoryAccountHealth,
	fetchMemoryHealth,
	fetchMemoryHealthSummary,
	runMemoryHealthAction,
} from "./admin-memory-health";

const overall = { needsAttention: 1 };
const account = { userId: "a/b", state: "failed" };
const detail = { account, problems: [], problemsTotal: 0 };

const answering = (body: unknown, status = 200) =>
	vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
		Response.json(body, { status }),
	);

describe("the Memory page's fetchers", () => {
	it("reads the list, the summary, one account and Hindsight's status", async () => {
		const list = answering({ overall, accounts: [account] });
		expect((await fetchMemoryHealth(list)).accounts).toEqual([account]);
		expect(list.mock.calls[0][0]).toBe("/api/admin/memory-health");

		const summary = answering({ overall });
		expect((await fetchMemoryHealthSummary(summary)).overall).toEqual(overall);
		expect(summary.mock.calls[0][0]).toBe("/api/admin/memory-health?summary=1");

		const one = answering(detail);
		expect(await fetchMemoryAccountHealth("a/b", one)).toEqual(detail);
		expect(one.mock.calls[0][0]).toBe("/api/admin/memory-health/a%2Fb");

		const status = answering({ status: "ok", checkedAt: "now" });
		await fetchHindsightStatus({}, status);
		await fetchHindsightStatus({ refresh: true }, status);
		expect(status.mock.calls.map(([url]) => url)).toEqual([
			"/api/admin/memory-health/hindsight",
			"/api/admin/memory-health/hindsight?refresh=1",
		]);
	});

	it("sends an action by name only", async () => {
		const post = answering({ action: "retry", affected: 2, detail });
		expect((await runMemoryHealthAction("a/b", "retry", post)).affected).toBe(
			2,
		);
		const [url, init] = post.mock.calls[0];
		expect(url).toBe("/api/admin/memory-health/a%2Fb/actions");
		expect(init?.method).toBe("POST");
		expect(init?.body).toBe('{"action":"retry"}');
	});

	it("never takes a refusal or another shape for an empty, healthy list", async () => {
		for (const fetcher of [
			answering({ error: "Forbidden" }, 403),
			answering({}),
			answering(null),
			answering({ overall, accounts: [{ userId: "a", state: "brand_new" }] }),
		])
			await expect(fetchMemoryHealth(fetcher)).rejects.toThrow();
		await expect(fetchMemoryHealthSummary(answering({}))).rejects.toThrow();
		await expect(
			fetchMemoryAccountHealth("a", answering({ account })),
		).rejects.toThrow();
		await expect(fetchHindsightStatus({}, answering({}))).rejects.toThrow();
	});
});
