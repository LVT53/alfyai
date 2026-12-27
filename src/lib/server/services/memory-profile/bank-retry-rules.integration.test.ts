import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	NEWER,
	type Payload,
	refused,
	valid,
} from "./testing/edited-memory";

/**
 * An administrator's Retry with the real worker, where an Edit ended half done
 * and other work of the bank failed around it. A wrong order leaves two jobs
 * waiting for each other, and the account learns nothing more.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-retry");
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

async function setup() {
	const f = await editedMemory(h);
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	const { readBankBlockers } = await import("./bank-repair-rules");
	let onlyRemoves = false;
	let model: "down" | "refuses" | "agrees" = "agrees";
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Partial<Payload> & { facts?: { id: string }[] };
		if (model === "down") throw Error("down");
		if ("new_assertion" in payload && payload.new_assertion)
			return model === "refuses" ? refused : valid;
		// "Has a garden" to "Has": an Edit that only takes words away.
		if (!("edit_plan" in payload))
			return onlyRemoves
				? { forget: ["a garden"], replace: [], preserve: ["Has"] }
				: { forget: [], replace: ["new"], preserve: [] };
		if (payload.facts)
			return {
				facts: payload.facts.map(({ id }) => ({
					id,
					text: onlyRemoves ? "Has" : "",
				})),
			};
		return payload.displayed_observations && model === "refuses"
			? refused
			: valid;
	});
	const edit = async (rowId: string, text: string) => {
		onlyRemoves = text === "Has";
		const id = (await f.act({ kind: "edit", rowId, text }))?.id;
		return () =>
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.all()
				.find((job) => job.actionId === id);
	};
	/** Presses Retry, and lets the worker finish what it can. */
	const press = async () => {
		const answer = await runMemoryHealthAction({
			userId: h.userId,
			action: "retry",
			by: h.userId,
		});
		const { affected, later } = answer ?? {};
		await f.drain();
		return { affected, later };
	};
	return {
		...f,
		edit,
		press,
		blockers: () => readBankBlockers(h.userId),
		answers: (next: typeof model) => {
			model = next;
		},
	};
}

describe("Retry around an Edit that ended half done", () => {
	it("undoes the Edit first and leaves the refused chat alone until then, so neither holds the other", async () => {
		const f = await setup();
		f.answers("refuses");
		// Whatever may refuse a chat for its content; an Edit no longer does.
		const { NativeMemoryError } = await import("./contracts");
		vi.spyOn(
			await import("./curation-runner"),
			"askAboutEdits",
		).mockRejectedValueOnce(
			new NativeMemoryError("memory_dependency_check_rejected", false),
		);
		const chat = await f.say("oar", "The oar is red", NEWER);
		expect(chat.job()).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		// It adds nothing, so no note of its own keeps the chat back.
		const edit = await f.edit("o-garden", "Has");
		expect(edit()?.status).toBe("failed");
		expect(f.blockers()).toContainEqual(
			expect.objectContaining({ why: "unfinished_change", jobId: edit()?.id }),
		);

		f.answers("agrees");
		expect(await f.press()).toEqual({
			affected: 1,
			later: { byThemselves: 1, needRetry: 0 },
		});
		expect(f.blockers()).toEqual([]);
		expect(chat.job()?.status).toBe("failed");

		expect(await f.press()).toMatchObject({ affected: 1, later: undefined });
		expect(chat.job()).toMatchObject({ status: "succeeded", errorCode: null });
		await f.threeUnrelatedChats();
	});

	it("takes only that Edit, and leaves the one that met it to its person", async () => {
		const f = await setup();
		f.answers("down");
		const waited = await f.edit("o-garden", "Has a terrace");
		f.answers("refuses");
		const halfDone = await f.edit("o-kayak", "The kayak is orange");
		f.answers("agrees");
		const jobs = await import("./delivery-job");
		const again = async () => {
			await h.engine.retry(jobs.memoryDeliveryJob, waited()?.id ?? "", {
				userId: h.userId,
			});
			await f.drain();
			return waited()?.errorCode;
		};
		expect(await again()).toBe("memory_curation_publication_held");
		expect(f.blockers().map(({ jobId }) => jobId)).toContain(halfDone()?.id);
		expect(f.blockers().map(({ jobId }) => jobId)).not.toContain(waited()?.id);

		expect(await f.press()).toEqual({ affected: 1, later: undefined });
		expect(f.blockers()).toEqual([]);
		expect(waited()?.status).toBe("failed");
		expect(await f.press()).toEqual({ affected: 0, later: undefined });
		// Why a Retry would not help it: the page it was made on has changed.
		expect(await again()).toBe("stale_memory");
		await f.threeUnrelatedChats();
	});
});
