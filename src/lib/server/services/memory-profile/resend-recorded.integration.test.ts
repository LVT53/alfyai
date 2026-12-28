import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

// A message the person changes is theirs, said now, whatever became of what
// Memory had recorded of the message before it.

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-resend-recorded");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const memory = async (on: boolean) => {
	const { setMemoryEnabled } = await import("./migration-policy");
	await setMemoryEnabled(h.userId, on);
};
const versions = (c: SteadyAccount, messageId: string) =>
	c.f.db
		.select()
		.from(c.f.s.memorySourceRevisions)
		.where(eq(c.f.s.memorySourceRevisions.messageId, messageId))
		.all();
/** What Memory had recorded of the message is withdrawn, and not by a change of it. */
const withdrawn = async (c: SteadyAccount, messageId: string) => {
	const { revokeMemorySources } = await import("./revisions");
	revokeMemorySources(
		h.userId,
		versions(c, messageId).map(({ id }) => id),
	);
};
const account = async () => {
	const c = await steadyAccount(h);
	for (const value of ["cup", "jug"]) c.things.set(value, null);
	await c.send("one", ["mug", "lamp"]);
	await c.send("two", ["drum"]);
	return c;
};

describe("a message changed after its earlier version", () => {
	it("was learned while Memory was off and on again", async () => {
		const c = await account();
		await memory(false);
		await c.f.drain();
		await memory(true);
		await c.f.drain();
		await c.send("one-b", ["mug", "cup"], "one");
		await c.wait();
		expect(c.page()).toContain("mug");
		expect(c.f.shown().join()).toContain("cup");
		expect(c.f.shown().join()).not.toContain("lamp");
	});

	it("was withdrawn by something else", async () => {
		const c = await account();
		await withdrawn(c, "one");
		await c.send("one-b", ["mug", "cup"], "one");
		await c.wait();
		expect(c.page()).toEqual(["drum", "mug"]);
		expect(c.f.shown().join()).toContain("cup");
		expect(c.f.shown().join()).not.toContain("lamp");
	});

	it("went into a project with its chat, and came back", async () => {
		const c = await account();
		const { projects } = await import("$lib/server/db/schema");
		const { moveConversationToProject } = await import("../conversations");
		c.f.db
			.insert(projects)
			.values({ id: "boats", userId: h.userId, name: "Boats" })
			.run();
		await moveConversationToProject(h.userId, "boat-chat", "boats");
		await moveConversationToProject(h.userId, "boat-chat", null);
		await c.send("one-b", ["mug", "cup"], "one");
		await c.wait();
		expect(c.page()).toContain("mug");
		expect(c.f.shown().join()).toContain("cup");
		expect(c.f.shown().join()).not.toContain("lamp");
	});

	it("was removed in part, and then withdrawn", async () => {
		const c = await account();
		await c.change("remove", "lamp");
		await withdrawn(c, "one");
		await c.send("one-b", ["mug", "lamp", "cup"], "one");
		await c.wait();
		expect(c.f.shown().join()).toContain("cup");
		expect(c.page()).toEqual(["drum", "mug"]);
	});

	it("was cleaned up while the reply took its time", async () => {
		const c = await account();
		await c.change("remove", "lamp");
		const { deleteMessages } = await import("../messages");
		await deleteMessages(["one", "one-reply"], { editSourceMessageId: "one" });
		vi.setSystemTime(Date.now() + 45 * 60_000);
		await c.f.drain();
		expect(c.page()).toEqual(["drum"]);
		await c.send("one-b", ["mug", "lamp", "cup"], "one");
		await c.wait();
		expect(c.f.shown().join()).toContain("cup");
		expect(c.page()).toEqual(["drum", "mug"]);
	});

	it("is being cleaned up", async () => {
		const c = await account();
		const { memoryDeliveryJobs: jobs } = c.f.s;
		const insert = c.f.db.insert.bind(c.f.db);
		let cleaning = false;
		// The reply took so long that the cleanup of the message before runs.
		vi.spyOn(c.f.db, "insert").mockImplementation(((table: never) => {
			if (!cleaning) {
				const done = c.f.db
					.update(jobs)
					.set({ status: "running" })
					.where(eq(jobs.kind, "source_cleanup"))
					.run();
				cleaning = done.changes > 0;
			}
			return insert(table);
		}) as never);
		await c.write("one-b", ["mug", "cup"], "one");
		vi.mocked(c.f.db.insert).mockRestore();
		expect(cleaning).toBe(true);
		expect(versions(c, "one-b")).toHaveLength(1);
		c.f.db
			.update(jobs)
			.set({ status: "queued" })
			.where(eq(jobs.kind, "source_cleanup"))
			.run();
		await c.f.drain();
		await c.wait();
		expect(c.page()).toEqual(["drum", "mug"]);
		expect(c.f.shown().join()).toContain("cup");
	});
});
