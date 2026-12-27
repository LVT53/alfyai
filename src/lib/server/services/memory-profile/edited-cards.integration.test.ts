import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	editedMemoryChat,
	keepsEverything,
	LATE,
	NEWER,
	type Payload,
	refused,
	saidAgo,
	valid,
} from "./testing/edited-memory";

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("edited-cards");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

type Edited = Awaited<ReturnType<typeof editedMemory>>;

/** Agrees with everything; a Remove or a changed message forgets what it names. */
const agreeing = (f: Edited, replace: string[] = []) =>
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		if ("new_assertion" in payload || "older_assertion" in payload)
			return keepsEverything(input as Payload);
		if (!("edit_plan" in payload))
			return { forget: replace.length ? [] : ["it"], replace, preserve: [] };
		if ("proposed_facts" in payload || "displayed_observations" in payload)
			return valid;
		return {
			facts: ((payload.facts ?? []) as Array<{ id: string }>).map(({ id }) => ({
				id,
				text: "",
			})),
		};
	});
const kayak = (f: Edited) => f.shown().filter((t) => t.includes("kayak"));
/** One observation a fact, but none for the edit a newer chat replaced. */
const alone = (f: Edited, but = "purple") => {
	f.hindsight.observations = [...f.hindsight.facts].flatMap(([id, { text }]) =>
		id === but ? [] : [{ id: `alone-${id}`, text, facts: [id] }],
	);
};

describe("a newer chat message that replaced an edit", () => {
	/** Message 1, then message 2 which replaces the edit. */
	const replacedByMessage = async () => {
		const c = await editedMemoryChat(h);
		agreeing(c.f);
		const first = await c.write("first", "Owns a green boat");
		saidAgo(c, "first", 50);
		await c.f.drain();
		// In the future of the edit and of the first message.
		const second = await c.write("second", "The kayak is blue now");
		saidAgo(c, "second", 40);
		c.f.hindsight.learns.set(second.source.id, () => {
			c.f.hindsight.facts.set("second", {
				text: "The kayak is blue now",
				document: second.source.id,
				at: new Date().toISOString(),
			});
			c.f.hindsight.observations = c.f.hindsight.observations.filter(
				(o) => o.id !== "o-kayak",
			);
			c.f.hindsight.observations.push({
				id: "o-kayak",
				text: "The kayak is blue now",
				facts: ["second"],
			});
		});
		await c.f.drain();
		expect(kayak(c.f)).toEqual(["The kayak is blue now"]);
		c.f.hindsight.learns.clear();
		return { c, first, second };
	};
	it("goes on replacing it when an earlier message's memory is removed", async () => {
		const { c } = await replacedByMessage();
		await c.f.act({ kind: "remove", rowId: "o-first" });
		alone(c.f);
		await c.f.say("maps", "Collects maps", NEWER);
		expect(c.f.shown()).toContain("Collects maps");
		expect(kayak(c.f)).toEqual(["The kayak is blue now"]);
	});
	it("goes on replacing it when an earlier message is edited", async () => {
		const { c } = await replacedByMessage();
		agreeing(c.f, ["boat"]);
		await c.write("first-b", "Owns a red boat", "first");
		await c.f.drain();
		alone(c.f);
		await c.f.say("maps", "Collects maps", NEWER);
		expect(c.f.shown()).toContain("Collects maps");
		expect(kayak(c.f)).toEqual(["The kayak is blue now"]);
	});
	it("shows its words or the edit's when it is sent again unchanged and that fails for good", async () => {
		const { c } = await replacedByMessage();
		const again = await c.write("second-b", "The kayak is blue now", "second");
		c.f.hindsight.learns.delete(again.source.id);
		c.f.model.mockImplementation(async () => refused);
		const original = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) =>
			String(url).endsWith("/memories") && init?.method === "POST"
				? new Response("{}", { status: 422 })
				: (original as NonNullable<typeof original>)(url, init),
		);
		await c.f.drain();
		expect(kayak(c.f).length).toBeGreaterThan(0);
	});
});

describe("an edit a newer chat replaced, once the person changed that chat's words", () => {
	const blue = async () => {
		const f = await editedMemory(h);
		agreeing(f);
		const chat = await f.say("blue", "The kayak is blue", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is blue",
				facts: ["purple", "blue"],
			};
		});
		alone(f);
		await f.say("maps", "Collects maps", NEWER);
		expect(kayak(f)).toEqual(["The kayak is blue"]);
		return { f, chat };
	};
	it("does not come back beside the chat when Hindsight shows the two apart", async () => {
		const { f } = await blue();
		alone(f, "");
		await f.say("tea", "Drinks green tea", NEWER);
		expect(kayak(f)).toEqual(["The kayak is blue"]);
	});
	it("does not come back beside their newest edit when that chat is deleted", async () => {
		const { f, chat } = await blue();
		agreeing(f, ["teal"]);
		await f.act({
			kind: "edit",
			rowId: "alone-blue",
			text: "The kayak is teal",
		});
		expect(kayak(f)).toEqual(["The kayak is teal"]);
		await f.forget(chat.source.id);
		expect(kayak(f)).toEqual(["The kayak is teal"]);
	});
	it("does not come back when that chat is deleted after they removed it", async () => {
		const { f, chat } = await blue();
		await f.act({ kind: "remove", rowId: "alone-blue" });
		expect(kayak(f)).toEqual([]);
		await f.forget(chat.source.id);
		expect(kayak(f)).toEqual([]);
	});
});

describe("a deletion that Hindsight takes only days later", () => {
	afterEach(() => vi.useRealTimers());
	/** Hindsight is away from here on; `back` ends it. Each day the worker ticks hourly. */
	const away = (f: Awaited<ReturnType<typeof editedMemory>>) => {
		vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
		const native = f.fetcher.getMockImplementation();
		if (!native) throw Error("missing fake Hindsight");
		f.fetcher.mockImplementation(async () => {
			throw new TypeError("fetch failed");
		});
		const days = async (count: number, each: () => void = () => {}) => {
			const { retryDeletions } = await import("./deletion-retry");
			const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
				"./delivery-job"
			);
			for (let hour = 0; hour < count * 24; hour++) {
				vi.setSystemTime(Date.now() + 3_600_000);
				await retryDeletions({
					kind: memoryDeliveryJob,
					enqueue: enqueueMemoryMutation,
				});
				await f.drain();
				each();
			}
		};
		return { days, back: () => f.fetcher.mockImplementation(native) };
	};
	const everyJobEnded = (f: Awaited<ReturnType<typeof editedMemory>>) =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.map(({ status }) => status)
			.every((status) => status === "succeeded");

	it("a Remove of an edited memory: gone at once, and its chat's cleanup or Hindsight's return bring nothing back", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		const { days, back } = away(f);
		await f.act({ kind: "remove", rowId: "o-kayak" });
		expect(kayak(f)).toEqual([]);
		// Over as soon as it was asked for, whatever becomes of the Remove.
		const [edit] = f.db.select().from(f.s.memoryActions).all();
		expect(JSON.parse(edit.intentJson ?? "{}").ended).toMatchObject({
			by: "remove",
		});
		await days(3, () => expect(kayak(f)).toEqual([]));
		expect(everyJobEnded(f)).toBe(false);
		back();
		await days(1, () => expect(kayak(f)).toEqual([]));
		expect(everyJobEnded(f)).toBe(true);
		await f.threeUnrelatedChats();
		expect(kayak(f)).toEqual([]);
	});

	it("the chat that replaced an edit: gone at once, and the edit stays ended when its cleanup is done", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		const chat = await f.say("blue", "The kayak is blue", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is blue",
				facts: ["purple", "blue"],
			};
		});
		expect(kayak(f)).toEqual(["The kayak is blue"]);
		const { days, back } = away(f);
		await f.forget(chat.source.id);
		await days(3, () => expect(kayak(f)).toEqual([]));
		expect(everyJobEnded(f)).toBe(false);
		back();
		await days(1, () => expect(kayak(f)).toEqual([]));
		expect(everyJobEnded(f)).toBe(true);
		alone(f);
		await f.threeUnrelatedChats();
		expect(kayak(f)).toEqual([]);
	});
});

describe("a newer fact Hindsight groups with an edit later (the stated limit)", () => {
	const waxed = async () => {
		const f = await editedMemory(h);
		agreeing(f);
		// Learned on its own: it touches no edit, so nothing is asked.
		await f.say("wax", "The kayak needs wax", NEWER);
		expect(kayak(f)).toEqual(["The kayak is purple", "The kayak needs wax"]);
		// Any later consolidation words the two by one of them.
		await f.say("maps", "Collects maps", NEWER, () => {
			f.hindsight.observations = [
				f.hindsight.observations[0],
				{ id: "o-both", text: "The kayak needs wax", facts: ["purple", "wax"] },
				{ id: "o-maps", text: "Collects maps", facts: ["maps"] },
			];
		});
		return f;
	};
	it("still says what the person corrected", async () => {
		const f = await waxed();
		expect(f.shown().join()).toContain("purple");
	});
	it("says it again at least once Hindsight cites the edit nowhere", async () => {
		const f = await waxed();
		f.hindsight.observations = [
			f.hindsight.observations[0],
			{ id: "o-wax2", text: "The kayak needs wax", facts: ["wax"] },
			{ id: "o-maps", text: "Collects maps", facts: ["maps"] },
		];
		await f.say("tea", "Drinks green tea", NEWER);
		await f.say("chess", "Plays chess", NEWER);
		// Asked once, about the chat at whose arrival it was cited no more: the
		// tea says nothing about the kayak, so nothing ended the edit.
		expect(f.model).toHaveBeenCalledTimes(1);
		expect(
			f.db
				.select()
				.from(f.s.memoryActions)
				.all()
				.map((a) => JSON.parse(a.intentJson ?? "{}").ended),
		).toEqual([undefined]);
		expect(f.shown().join()).toContain("purple");
	});
	it("does not let an older chat's value in under the unchecked wording", async () => {
		const f = await waxed();
		f.model.mockClear();
		await f.say("green", "The kayak is green", LATE);
		await f.say("tea", "Drinks green tea", NEWER, () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				(o) => o.id !== "o-green" && o.id !== "o-both",
			);
			f.hindsight.observations.push(
				{ id: "o-g", text: "The kayak is green", facts: ["green"] },
				{ id: "o-both", text: "The kayak needs wax", facts: ["purple", "wax"] },
				{ id: "o-tea", text: "Drinks green tea", facts: ["tea"] },
			);
		});
		// The page now says only the value the person corrected away.
		expect(kayak(f)).not.toEqual(["The kayak is green", "The kayak needs wax"]);
	});
});

describe("a newer chat that says it in other words", () => {
	it("replaces an edit Hindsight then cites nowhere", async () => {
		const f = await editedMemory(h);
		f.model.mockImplementation(async (_prompt, input) =>
			"new_assertion" in (input as object)
				? {
						relation: "different_value",
						saved_value: "purple",
						new_value: "blue",
					}
				: valid,
		);
		await f.say("canoe", "Repainted my boat, it is blue now", NEWER, () => {
			f.hindsight.observations = [
				f.hindsight.observations[0],
				{ id: "o-blue", text: "The boat is blue", facts: ["canoe"] },
			];
		});
		expect(f.model).toHaveBeenCalled();
		expect(f.shown()).toEqual(["Has a garden", "The boat is blue"]);
	});
});

describe("an edit whose fact Hindsight lost", () => {
	const lost = async () => {
		const f = await editedMemory(h);
		agreeing(f, ["teal"]);
		const answer = f.model.getMockImplementation() as NonNullable<
			ReturnType<typeof f.model.getMockImplementation>
		>;
		// Judges an arriving chat truly: what was shown must still be said.
		f.model.mockImplementation(async (prompt, input) =>
			"new_assertion" in (input as object)
				? keepsEverything(input as Payload)
				: answer(prompt, input),
		);
		f.hindsight.facts.delete("purple");
		f.hindsight.observations.splice(1);
		return f;
	};
	it("does not stop the account learning", async () => {
		const f = await lost();
		const first = await f.say("maps", "Collects maps", NEWER);
		expect(first.job()).toMatchObject({ status: "succeeded" });
	});
	it("lets a Remove of it end the block", async () => {
		const f = await lost();
		await f.act({ kind: "remove", rowId: "o-kayak" });
		const first = await f.say("maps", "Collects maps", NEWER);
		expect(first.job()).toMatchObject({ status: "succeeded" });
	});
	it("lets an Edit of it end the block", async () => {
		const f = await lost();
		await f.act({ kind: "edit", rowId: "o-kayak", text: "The kayak is teal" });
		const first = await f.say("maps", "Collects maps", NEWER);
		expect(first.job()).toMatchObject({ status: "succeeded" });
	});
});

describe("a Remove that ends unfinished", () => {
	it.each([1, 2, 3, 4, 5])(
		"brings nothing back and tells the model nothing when the model fails from its call %i on",
		async (working) => {
			const f = await editedMemory(h);
			const seen: string[] = [];
			const payloads = (calls: unknown[][]) => JSON.stringify(calls);
			agreeing(f);
			const oar = f.learned(
				"oar",
				"Owns a zebrine oar",
				new Date("2026-11-02"),
			);
			const pond = f.learned("pond", "Digs a pond", new Date("2026-11-03"));
			f.hindsight.observations = [
				{
					id: "o-both",
					text: "Has a garden and owns a zebrine oar",
					facts: ["garden", "oar"],
				},
				{ id: "o-kayak", text: "The kayak is purple", facts: ["purple"] },
				{
					id: "o-three",
					text: "Digs a pond near the zebrine oar",
					facts: ["pond", "oar"],
				},
			];
			f.publish([oar.id, pond.id]);
			const answer = f.model.getMockImplementation();
			let calls = 0;
			f.model.mockImplementation(async (prompt, input) => {
				if (++calls >= working) throw Error("down");
				return (answer as NonNullable<typeof answer>)(prompt, input);
			});
			await f.act({ kind: "remove", rowId: "o-both" });
			const page = () => {
				seen.push(...f.shown());
				expect(f.shown().join()).not.toContain("zebrine");
			};
			page();
			f.model.mockClear();
			agreeing(f);
			alone(f, "");
			await f.say(
				"maps",
				"Collects zebrine maps kayak".replace("zebrine ", ""),
				NEWER,
				() => {
					f.hindsight.observations.push({
						id: "o-mix",
						text: "The kayak is purple; collects maps",
						facts: ["purple", "maps"],
					});
				},
			);
			page();
			await f.say("tea", "Drinks green tea", NEWER, () => {
				f.hindsight.observations = f.hindsight.observations.slice(0, 1);
				f.hindsight.observations.push({
					id: "o-tea",
					text: "Drinks green tea",
					facts: ["tea"],
				});
			});
			page();
			await f.forget(pond.id);
			page();
			expect(payloads(f.model.mock.calls)).not.toContain("zebrine");
		},
	);
});

describe("what is left of a deleted chat's words", () => {
	it("is in no row, action or job once the cleanup ended", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		const green = await f.say("green", "The kayak was zebrine", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple; it was zebrine before",
				facts: ["purple", "green"],
			};
		});
		expect(f.shown().join()).toContain("zebrine");
		await f.forget(green.source.id);
		expect(f.shown().join()).not.toContain("zebrine");
		const where = (name: string, rows: unknown[]) =>
			JSON.stringify(rows).includes("zebrine") ? [name] : [];
		expect([
			...where(
				"published rows",
				f.db.select().from(f.s.memoryPublishedRows).all(),
			),
			...where("actions", f.db.select().from(f.s.memoryActions).all()),
			...where("jobs", f.db.select().from(f.s.memoryDeliveryJobs).all()),
		]).toEqual([]);
	});
});

describe("a changed message that is refused, with a later message in its chat", () => {
	it("leaves the later message's memory on the page", async () => {
		const c = await editedMemoryChat(h);
		agreeing(c.f, ["boat"]);
		await c.write("first", "Owns a green boat");
		saidAgo(c, "first", 50);
		await c.f.drain();
		await c.write("second", "Rows on Sundays");
		saidAgo(c, "second", 40);
		await c.f.drain();
		c.f.hindsight.learns.clear();
		expect(c.f.shown()).toContain("Rows on Sundays");
		const asked = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(async (prompt, input) => {
			const answer = await (asked as NonNullable<typeof asked>)(prompt, input);
			return "displayed_observations" in (input as object) &&
				JSON.stringify(input).includes("red boat")
				? refused
				: answer;
		});
		await c.write("first-b", "Owns a red boat", "first");
		await c.f.drain();
		expect(c.f.shown()).toContain("Rows on Sundays");
	});
});

describe("self-repair and an edit", () => {
	/** The worker's next minutes: the coordinator's tick, then the queue. */
	const repairing = async (f: Edited) => {
		vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
		const steps = await import("./bank-repair-steps");
		const jobs = await import("./delivery-job");
		const repair = await import("./bank-repair");
		// The harness learns a document again on its delete; a set-aside must not.
		const native = f.fetcher.getMockImplementation() as NonNullable<
			ReturnType<typeof f.fetcher.getMockImplementation>
		>;
		f.fetcher.mockImplementation(async (url, init) => {
			const path = String(url);
			if (!path.includes("/documents/") || init?.method !== "DELETE")
				return native(url, init);
			const id = decodeURIComponent(path.split("/documents/")[1]);
			const learn = f.hindsight.learns.get(id);
			f.hindsight.learns.delete(id);
			const answer = await native(url, init);
			if (learn) f.hindsight.learns.set(id, learn);
			return answer;
		});
		const pass = async (minutes = 3) => {
			for (let i = 0; i < minutes; i++) {
				vi.setSystemTime(Date.now() + 60_000);
				await steps.coordinateBankRepairs({
					kind: jobs.memoryDeliveryJob,
					enqueue: jobs.enqueueMemoryMutation,
				});
				await f.drain();
			}
		};
		const again = async (sourceId: string) => {
			const row = f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.all()
				.find((j) => j.sourceId === sourceId && j.kind === "source");
			const verdict = await repair.reopenChatDelivery({
				userId: h.userId,
				jobId: row?.id ?? "",
			});
			await f.drain();
			return verdict;
		};
		return { pass, again };
	};
	afterEach(() => vi.useRealTimers());

	it("sets nothing aside for an edit: a chat that joined it is learned beside it", async () => {
		const f = await editedMemory(h);
		const { pass } = await repairing(f);
		// The judge does not find that the one replaces the other.
		f.answer(() => refused);
		const chat = await f.say("blue", "The kayak is blue", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is blue",
				facts: ["purple", "blue"],
			};
		});
		await pass();
		expect(chat.job()).toMatchObject({ status: "succeeded" });
		expect(kayak(f)).toEqual(["The kayak is blue", "The kayak is purple"]);
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).toContain("Collects maps");
		expect(kayak(f)).toEqual(["The kayak is blue", "The kayak is purple"]);
	});

	it.each([false, true])(
		"learns a changed message on a Retry after it was refused and set aside (its first version edited on the page: %s)",
		async (curated) => {
			const c = await editedMemoryChat(h);
			const { pass, again } = await repairing(c.f);
			agreeing(c.f, ["boat"]);
			await c.write("first", "Owns a green boat");
			saidAgo(c, "first", 50);
			await c.f.drain();
			if (curated) {
				await c.f.act({
					kind: "edit",
					rowId: "o-first",
					text: "Owns a small boat",
				});
				expect(c.f.shown()).toContain("Owns a small boat");
			}
			const asked = c.f.model.getMockImplementation() as NonNullable<
				ReturnType<typeof c.f.model.getMockImplementation>
			>;
			c.f.model.mockImplementation(async (prompt, input) =>
				"displayed_observations" in (input as object) &&
				JSON.stringify(input).includes("drum")
					? refused
					: asked(prompt, input),
			);
			const second = await c.write("first-b", "Owns a drum", "first");
			await c.f.drain();
			await pass();
			c.f.model.mockImplementation(asked);
			const verdict = await again(second.source.id);
			expect(verdict).toMatchObject({ applies: true });
			expect(c.f.shown()).toContain("Owns a drum");
		},
	);

	it.each([false, true])(
		"learns the message once more changed after a refused one (set aside in between: %s)",
		async (aside) => {
			const c = await editedMemoryChat(h);
			const { pass } = await repairing(c.f);
			agreeing(c.f, ["boat"]);
			await c.write("first", "Owns a green boat");
			saidAgo(c, "first", 50);
			await c.f.drain();
			const asked = c.f.model.getMockImplementation() as NonNullable<
				ReturnType<typeof c.f.model.getMockImplementation>
			>;
			c.f.model.mockImplementation(async (prompt, input) =>
				"displayed_observations" in (input as object) &&
				JSON.stringify(input).includes("a drum")
					? refused
					: asked(prompt, input),
			);
			await c.write("first-b", "Owns a drum", "first");
			await c.f.drain();
			if (aside) await pass();
			c.f.model.mockImplementation(asked);
			const third = await c.write("first-c", "Owns a big harp", "first-b");
			await c.f.drain();
			await pass();
			expect(c.jobOf(third.source.id)).toMatchObject({ status: "succeeded" });
			expect(c.f.shown()).toContain("Owns a big harp");
		},
	);

	it.each(["changed", "unchanged"])(
		"learns a first message sent again %s after it was refused and set aside",
		async (how) => {
			const c = await editedMemoryChat(h);
			const { pass } = await repairing(c.f);
			// Hindsight takes the first version for no request it knows.
			const native = c.f.fetcher.getMockImplementation() as NonNullable<
				ReturnType<typeof c.f.fetcher.getMockImplementation>
			>;
			c.f.fetcher.mockImplementation(async (url, init) =>
				String(url).endsWith("/memories") && init?.method === "POST"
					? new Response("{}", { status: 422 })
					: String(url).includes("/operations/")
						? new Response("{}", { status: 404 })
						: native(url, init),
			);
			const first = await c.write("first", "The kayak is blue");
			saidAgo(c, "first", 1);
			c.f.hindsight.learns.set(first.source.id, () => {
				c.f.hindsight.facts.set("first", {
					text: "The kayak is blue",
					document: first.source.id,
					at: NEWER.toISOString(),
				});
				c.f.hindsight.observations[1] = {
					id: "o-kayak",
					text: "The kayak is blue",
					facts: ["purple", "first"],
				};
			});
			await c.f.drain();
			await pass();
			expect(c.jobOf(first.source.id)?.status).toBe("failed");
			c.f.fetcher.mockImplementation(native);
			c.f.answer(() => valid);
			const words = how === "changed" ? "Owns a drum" : "The kayak is blue";
			const again = await c.write("first-b", words, "first");
			await c.f.drain();
			await pass();
			expect(c.jobOf(again.source.id)).toMatchObject({ status: "succeeded" });
			expect(c.f.shown()).toContain(words);
		},
	);

	it("frees the account after a changed message whose first version's memory was removed is refused", async () => {
		const c = await editedMemoryChat(h);
		const { pass, again } = await repairing(c.f);
		agreeing(c.f);
		await c.write("first", "Owns a green boat");
		saidAgo(c, "first", 50);
		await c.f.drain();
		await c.f.act({ kind: "remove", rowId: "o-first" });
		expect(c.f.shown()).not.toContain("Owns a green boat");
		// The check of the changed message is refused, as a model may.
		c.f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["drum"], preserve: [] };
			if ("displayed_observations" in payload) return refused;
			if ("proposed_facts" in payload) return valid;
			return {
				facts: ((payload.facts ?? []) as Array<{ id: string }>).map(
					({ id }) => ({ id, text: "" }),
				),
			};
		});
		const second = await c.write("first-b", "Owns a drum", "first");
		await c.f.drain();
		agreeing(c.f, ["teal"]);
		await pass(200);
		const later = await c.f.say("maps", "Collects maps", NEWER);
		await pass(200);
		expect.soft(later.job()).toMatchObject({ status: "succeeded" });
		await c.f.act({
			kind: "edit",
			rowId: "o-kayak",
			text: "The kayak is teal",
		});
		expect.soft(kayak(c.f)).toEqual(["The kayak is teal"]);
		await again(second.source.id);
		for (const { id, kind } of c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all())
			if (kind === "action") await c.retryJob(id).catch(() => {});
		await pass(20);
		expect.soft(later.job()).toMatchObject({ status: "succeeded" });
	});

	it.each(["Owns a green boat", "The person has a green boat"])(
		"goes on learning after the person removes an entry (%s) and edits the message it came from",
		async (entry) => {
			const c = await editedMemoryChat(h);
			const { pass, again } = await repairing(c.f);
			agreeing(c.f, ["green"]);
			const first = await c.write("first", "Owns a green boat");
			c.f.hindsight.learns.set(first.source.id, () => {
				c.f.hindsight.facts.set("first", {
					text: "Owns a green boat",
					document: first.source.id,
					at: NEWER.toISOString(),
				});
				c.f.hindsight.observations.push({
					id: "o-first",
					text: entry,
					facts: ["first"],
				});
			});
			await c.f.drain();
			expect(c.f.shown()).toContain(entry);
			await c.f.act({ kind: "remove", rowId: "o-first" });
			expect(c.f.shown()).not.toContain(entry);
			agreeing(c.f);
			const second = await c.write("first-b", "Owns a drum", "first");
			await c.f.drain();
			await pass(60);
			const later = await c.f.say("maps", "Collects maps", NEWER);
			await pass(200);
			await again(second.source.id).catch(() => {});
			await pass(20);
			expect.soft(later.job()).toMatchObject({ status: "succeeded" });
			expect.soft(c.f.shown()).toContain("Collects maps");
			expect.soft(c.f.shown()).toContain("Owns a drum");
		},
	);
});

describe("an edited memory whose chat is learned again in the same words", () => {
	it("keeps all the person wrote when an earlier message's memory is removed", async () => {
		const c = await editedMemoryChat(h);
		agreeing(c.f);
		await c.write("first", "Owns a green boat");
		saidAgo(c, "first", 50);
		await c.f.drain();
		const second = await c.write("second", "Rows on Sundays");
		saidAgo(c, "second", 40);
		await c.f.drain();
		// The Edit adds something and leaves what the chat said; the Remove below
		// takes the boat.
		c.f.hindsight.takes = () => "Owns a drum";
		c.f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["drum"], preserve: ["Sundays"] };
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			return {
				facts: (payload.facts as Array<{ id: string; text: string }>).map(
					({ id, text }) => ({ id, text: text.includes("boat") ? "" : text }),
				),
			};
		});
		const whole = "Rows on Sundays; owns a drum";
		await c.f.act({ kind: "edit", rowId: "o-second", text: whole });
		expect(c.f.shown()).toContain(whole);
		// The second message was learned with the first as its context.
		c.f.hindsight.takes = (typed) => typed;
		await c.f.act({ kind: "remove", rowId: "o-first" });
		const again = [...c.f.hindsight.facts].find(
			([, { text }]) => text === "Rows on Sundays",
		);
		expect(again?.[0]).not.toBe("second");
		expect(again?.[1].document).not.toBe(second.source.id);
		expect(again).toBeDefined();
		expect(c.f.shown()).toEqual(["Has a garden", whole, "The kayak is purple"]);
	});

	it.each([
		["alone", "The kayak is green", ["Their kayak is green"], []],
		[
			"beside something else it says anew",
			"The kayak is green. The boat is red",
			["Their kayak is green", "Their boat is red"],
			["Their boat is red"],
		],
	])(
		"keeps out what it corrected once an older message is learned anew in other words, %s",
		async (_, text, anew, shown) => {
			const c = await editedMemoryChat(h);
			agreeing(c.f);
			await c.write("first", "Owns a harp");
			saidAgo(c, "first", 60 * 24 * 40);
			await c.f.drain();
			const teaching = (document: string, facts: string[]) =>
				facts.forEach((fact, index) => {
					const id = `${document}-${index}`;
					c.f.hindsight.facts.set(id, {
						text: fact,
						document,
						at: "2026-11-20T00:00:00.000Z",
					});
					c.f.hindsight.observations.push({
						id: `o-${id}`,
						text: fact,
						facts: [id],
					});
				});
			const second = await c.write("second", text);
			saidAgo(c, "second", 60 * 24 * 30);
			c.f.hindsight.learns.set(second.source.id, () => {
				c.f.hindsight.learns.delete(second.source.id);
				teaching(second.source.id, text.split(". "));
				const kayak = c.f.hindsight.observations.find(
					({ id }) => id === "o-kayak",
				);
				kayak?.facts.push(`${second.source.id}-0`);
			});
			c.f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as {
					older_assertion?: object;
					facts?: Array<{ id: string; text: string }>;
					edit_plan?: object;
					proposed_facts?: object;
				};
				if (payload.older_assertion) return refused;
				if (!payload.edit_plan)
					return { forget: ["harp"], replace: [], preserve: [] };
				return payload.proposed_facts
					? valid
					: {
							facts: payload.facts?.map(({ id, text }) => ({
								id,
								text: text.includes("harp") ? "" : text,
							})),
						};
			});
			await c.f.drain();
			const before = c.f.shown().join();
			expect(before).toContain("The kayak is purple");
			expect(before).not.toContain("green");
			// The Remove takes the first, which the second was learned with.
			c.f.hindsight.takes = () => {
				const source = c.f.db
					.select()
					.from(c.f.s.memorySourceRevisions)
					.all()
					.find(({ eventId }) => eventId.startsWith("dependency:"));
				teaching(source?.id ?? "", anew.slice(1));
				return anew[0];
			};
			expect(await c.f.act({ kind: "remove", rowId: "o-first" })).toMatchObject(
				{
					status: "applied",
				},
			);
			const expected = ["Has a garden", "The kayak is purple", ...shown].sort();
			expect(c.f.shown()).toEqual(expected);
			// And with the next chat, whatever is published then.
			agreeing(c.f);
			await c.f.say("tea", "Drinks green tea", NEWER);
			expect(c.f.shown()).toEqual([...expected, "Drinks green tea"].sort());
		},
	);

	it("never says what a Remove took of a fact in an old observation of it", async () => {
		const c = await editedMemoryChat(h);
		agreeing(c.f);
		await c.write("first", "Owns a harp");
		saidAgo(c, "first", 50);
		await c.f.drain();
		const { source } = await c.write("second", "Owns a drum. Owns a boat");
		saidAgo(c, "second", 40);
		c.f.hindsight.learns.set(source.id, () => {
			c.f.hindsight.learns.delete(source.id);
			for (const [id, text] of [
				["boat", "Owns a boat"],
				["drum", "Owns a drum"],
			]) {
				c.f.hindsight.facts.set(id, {
					text,
					document: source.id,
					at: NEWER.toISOString(),
				});
				c.f.hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
			}
		});
		await c.f.drain();
		const taking = (word: string) =>
			c.f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as Record<string, unknown>;
				if (!("edit_plan" in payload))
					return { forget: [word], replace: [], preserve: [] };
				if ("proposed_facts" in payload || "displayed_observations" in payload)
					return valid;
				return {
					facts: (payload.facts as Array<{ id: string; text: string }>).map(
						({ id, text }) => ({
							id,
							text: /^Owns a (harp|drum)$/.test(text)
								? ""
								: text.replace("Owns a drum. ", ""),
						}),
					),
				};
			});
		taking("drum");
		expect(await c.f.act({ kind: "remove", rowId: "o-drum" })).toMatchObject({
			status: "applied",
		});
		// Then the first goes, which it was learned with: it is learned anew, both
		// things in one fact, and Hindsight observes it so before the drum is
		// taken out again.
		c.f.hindsight.takes = (typed) => typed;
		taking("harp");
		expect(await c.f.act({ kind: "remove", rowId: "o-first" })).toMatchObject({
			status: "applied",
		});
		expect(c.f.shown()).toEqual([
			"Has a garden",
			"Owns a boat",
			"The kayak is purple",
		]);
		expect(
			c.f.hindsight.observations.some(({ text }) => text.includes("drum")),
		).toBe(true);
	});

	it("keeps it when the entry came from another chat too", async () => {
		const c = await editedMemoryChat(h);
		agreeing(c.f);
		await c.write("first", "Owns a green boat");
		saidAgo(c, "first", 50);
		await c.f.drain();
		await c.write("second", "Rows on Sundays");
		saidAgo(c, "second", 40);
		await c.f.drain();
		await c.f.say("maps", "Collects maps", NEWER, () => {
			c.f.hindsight.observations = c.f.hindsight.observations.filter(
				({ id }) => id !== "o-second",
			);
			c.f.hindsight.observations.push({
				id: "o-both",
				text: "Rows on Sundays and collects maps",
				facts: ["second", "maps"],
			});
		});
		c.f.hindsight.takes = () => "Owns a drum";
		c.f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["drum"], preserve: ["Sundays", "maps"] };
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			return {
				facts: (payload.facts as Array<{ id: string; text: string }>).map(
					({ id, text }) => ({ id, text: text.includes("boat") ? "" : text }),
				),
			};
		});
		const whole = "Rows on Sundays, collects maps and owns a drum";
		await c.f.act({ kind: "edit", rowId: "o-both", text: whole });
		expect(c.f.shown()).toContain(whole);
		c.f.hindsight.takes = (typed) => typed;
		const removal = await c.f.act({ kind: "remove", rowId: "o-first" });
		expect(removal).toMatchObject({ status: "applied" });
		expect(c.f.shown()).toEqual(["Has a garden", whole, "The kayak is purple"]);
	});
});

describe("something taken away that Hindsight had joined with something else", () => {
	it("does not take an edited memory with it when a changed message is refused", async () => {
		const c = await editedMemoryChat(h);
		await c.write("first", "Plays the harp");
		await c.f.drain();
		c.f.hindsight.observations = [
			c.f.hindsight.observations[0],
			{
				id: "o-both",
				text: "Plays the harp and has a purple kayak",
				facts: ["first", "purple"],
			},
		];
		c.f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: ["harp"], replace: ["drum"], preserve: [] };
			if ("displayed_observations" in payload) return refused;
			if ("proposed_facts" in payload) return valid;
			return {
				facts: (payload.facts as Array<{ id: string; text: string }>).map(
					({ id, text }) => ({ id, text: text.replace("harp", "drum") }),
				),
			};
		});
		const changed = await c.write("first-b", "Plays the drum", "first");
		c.f.hindsight.learns.set(changed.source.id, () => {});
		await c.f.drain();
		expect(c.jobOf(changed.source.id)).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		agreeing(c.f);
		await c.f.say("tea", "Drinks green tea", NEWER);
		// What the change took away stays away; the Edit it was joined with not.
		expect(c.f.shown()).toEqual([
			"Drinks green tea",
			"Has a garden",
			"The kayak is purple",
		]);
	});

	it("keeps what another entry says too when Hindsight shows it by itself, though the edited entry had it", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		await f.say("maps", "Collects maps", NEWER);
		await f.say("tea", "Drinks green tea", NEWER);
		// Hindsight joins the maps with both, and says them in one of them.
		await f.say("chess", "Plays chess", NEWER, () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-maps" && id !== "o-tea",
			);
			f.hindsight.observations.push(
				{ id: "o-chess", text: "Plays chess", facts: ["chess", "maps"] },
				{
					id: "o-tea",
					text: "Collects maps and drinks green tea",
					facts: ["tea", "maps"],
				},
			);
		});
		f.hindsight.takes = () => "Owns a drum";
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["drum"], preserve: ["chess"] };
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: { facts: payload.facts };
		});
		const whole = "Plays chess and owns a drum";
		await f.act({ kind: "edit", rowId: "o-chess", text: whole });
		expect(f.shown()).toEqual(
			[
				"Collects maps and drinks green tea",
				"Has a garden",
				whole,
				"The kayak is purple",
			].sort(),
		);
		agreeing(f);
		await f.say("harp", "Plays the harp", NEWER, () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-tea",
			);
			f.hindsight.observations.push(
				{ id: "o-green", text: "Drinks green tea", facts: ["tea"] },
				{ id: "o-paper", text: "Collects maps", facts: ["maps"] },
				{ id: "o-harp", text: "Plays the harp", facts: ["harp"] },
			);
		});
		const after = [
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			whole,
			"Plays the harp",
			"The kayak is purple",
		].sort();
		expect(f.shown()).toEqual(after);
		await f.say("oar", "Has an oar", NEWER);
		expect(f.shown()).toEqual([...after, "Has an oar"].sort());
	});

	it("never says again what an Edit took away, also once the person edited the entry again", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		// One fact says two things, and an older observation has it with another.
		await f.say("boat", "Owns a green boat and a harp", NEWER, () => {
			f.hindsight.observations.push(
				{
					id: "o-boat",
					text: "Owns a green boat and a harp",
					facts: ["boat"],
				},
				{
					id: "o-both",
					text: "Has a garden, a green boat and a harp",
					facts: ["garden", "boat"],
				},
			);
		});
		const editing = (plan: object, change: (text: string) => string) =>
			f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as Record<string, unknown>;
				if (!("edit_plan" in payload)) return plan;
				return "proposed_facts" in payload ||
					"displayed_observations" in payload
					? valid
					: {
							facts: (payload.facts as Array<{ id: string; text: string }>).map(
								({ id, text }) => ({ id, text: change(text) }),
							),
						};
			});
		editing({ forget: ["harp"], replace: [], preserve: ["boat"] }, (text) =>
			text.replace(" and a harp", ""),
		);
		await f.act({ kind: "edit", rowId: "o-boat", text: "Owns a green boat" });
		expect(f.hindsight.facts.get("boat")?.text).toBe("Owns a green boat");
		expect(f.shown().join()).not.toContain("harp");
		// It adds something and leaves what the first left.
		f.hindsight.takes = () => "Owns a drum";
		editing(
			{ forget: [], replace: ["drum"], preserve: ["boat"] },
			(text) => text,
		);
		const row = f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find(({ text }) => text === "Owns a green boat");
		await f.act({
			kind: "edit",
			rowId: row?.nativeId as string,
			text: "Owns a green boat and a drum",
		});
		// Hindsight may go on saying it in the old words.
		f.hindsight.observations = f.hindsight.observations.filter(
			({ id }) => id !== "o-both",
		);
		f.hindsight.observations.push({
			id: "o-both",
			text: "Has a garden, a green boat and a harp",
			facts: ["garden", "boat"],
		});
		agreeing(f);
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown()).toEqual([
			"Drinks green tea",
			"Has a garden",
			"Owns a green boat and a drum",
			"The kayak is purple",
		]);
	});

	it("lets the bank learn on after a Remove of an entry that did not say one of its facts", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		await f.say("maps", "Collects maps", NEWER);
		await f.say("chess", "Plays chess", NEWER, () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-maps",
			);
			f.hindsight.observations.push({
				id: "o-both",
				text: "Collects maps",
				facts: ["maps", "chess"],
			});
		});
		const asked = f.model.getMockImplementation() as NonNullable<
			ReturnType<typeof f.model.getMockImplementation>
		>;
		// It takes away what the entry says and keeps the fact it did not say.
		f.model.mockImplementation(async (prompt, input) => {
			const answer = (await asked(prompt, input)) as {
				facts?: Array<{ id: string; text: string }>;
			};
			return answer.facts
				? {
						facts: answer.facts.map(({ id, text }) => ({
							id,
							text: id === "chess" ? "Plays chess" : text,
						})),
					}
				: answer;
		});
		await f.act({ kind: "remove", rowId: "o-both" });
		expect(f.shown().join()).not.toContain("maps");
		// Hindsight has the fact it kept, and shows it on its own from now on.
		expect(f.hindsight.facts.has("chess")).toBe(true);
		await f.say("tea", "Drinks green tea", NEWER, () => {
			f.hindsight.observations.push(
				{ id: "o-chess", text: "Plays chess", facts: ["chess"] },
				{ id: "o-tea", text: "Drinks green tea", facts: ["tea"] },
			);
		});
		expect(f.shown()).toEqual([
			"Drinks green tea",
			"Has a garden",
			"The kayak is purple",
		]);
	});

	it("undoes a refused Edit of a chat that still holds a fact a Remove took unsaid", async () => {
		const f = await editedMemory(h);
		agreeing(f);
		await f.say("maps", "Collects maps", NEWER);
		// One chat with two facts; Hindsight joins one with the maps, unsaid.
		await f.say("boat", "Owns a green boat", NEWER, () => {
			f.hindsight.facts.set("harp", {
				...(f.hindsight.facts.get("boat") as { document: string; at: string }),
				text: "Plays the harp",
			});
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-maps",
			);
			f.hindsight.observations.push(
				{ id: "o-maps", text: "Collects maps", facts: ["maps", "harp"] },
				{ id: "o-boat", text: "Owns a green boat", facts: ["boat"] },
			);
		});
		const words = (input: unknown, change: (text: string) => string) => ({
			facts: (
				(input as { facts?: Array<{ id: string; text: string }> }).facts ?? []
			).map(({ id, text }) => ({ id, text: change(text) })),
		});
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: ["maps"], replace: [], preserve: [] };
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: words(input, (text) => (text.includes("maps") ? "" : text));
		});
		expect(await f.act({ kind: "remove", rowId: "o-maps" })).toMatchObject({
			status: "applied",
		});
		expect(f.hindsight.facts.has("harp")).toBe(true);
		expect(f.shown().join()).not.toMatch(/maps|harp/);
		// The next Edit's check refuses it, its undoing's does not.
		f.hindsight.takes = () => "Owns a drum";
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["drum"], preserve: ["boat"] };
			if ("displayed_observations" in payload)
				return payload.displayed_before === payload.user_saved_after
					? valid
					: refused;
			return "proposed_facts" in payload ? valid : words(input, (text) => text);
		});
		const edit = await f.act({
			kind: "edit",
			rowId: "o-boat",
			text: "Owns a green boat and a drum",
		});
		expect(edit).toMatchObject({ status: "failed" });
		expect(f.shown()).toContain("Owns a green boat");
		agreeing(f);
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown()).toEqual([
			"Drinks green tea",
			"Has a garden",
			"Owns a green boat",
			"The kayak is purple",
		]);
	});
});

it("takes what an earlier version said off the page once a later one is learned by itself", async () => {
	const c = await editedMemoryChat(h);
	agreeing(c.f, ["harp"]);
	await c.write("first", "Plays the harp");
	await c.f.drain();
	const again = await c.write("first-b", "Plays the harp", "first");
	c.f.hindsight.learns.delete(again.source.id);
	await c.f.drain();
	expect(c.f.shown()).toContain("Plays the harp");
	const asked = c.f.model.getMockImplementation() as NonNullable<
		ReturnType<typeof c.f.model.getMockImplementation>
	>;
	c.f.model.mockImplementation(async (prompt, input) => {
		const payload = input as Record<string, unknown>;
		if ("edit_plan" in payload && !("displayed_observations" in payload))
			return "proposed_facts" in payload ? valid : { facts: payload.facts };
		return JSON.stringify(input).includes("drum")
			? "edit_plan" in payload
				? refused
				: { forget: [], replace: ["drum"], preserve: ["harp"] }
			: asked(prompt, input);
	});
	// Only an addition, so its refusal takes nothing away.
	await c.write("first-c", "Plays the harp. Plays the drum", "first-b");
	await c.f.drain();
	const last = await c.write("first-d", "Rows on Sundays", "first-c");
	await c.f.drain();
	expect(c.jobOf(last.source.id)).toMatchObject({ status: "succeeded" });
	expect(c.f.shown()).toEqual([
		"Has a garden",
		"Rows on Sundays",
		"The kayak is purple",
	]);
	await c.f.say("tea", "Drinks green tea", NEWER);
	expect(c.f.shown().join()).not.toMatch(/harp|drum/);
	expect([...c.f.hindsight.facts.keys()]).not.toContain("first");
});

describe("what replaced an edit, filed where no entry says it", () => {
	const GREEN = "The kayak is green";
	/** Hindsight cites the edit no more, and puts what the chat says under the garden. */
	const replacedUnsaid = async (answer: object = valid) => {
		const c = await editedMemoryChat(h);
		const { f } = c;
		agreeing(f);
		await c.write("first", "Owns a harp");
		saidAgo(c, "first", 50);
		await f.drain();
		f.hindsight.observations = f.hindsight.observations.filter(
			({ facts }) => !facts.includes("purple"),
		);
		const second = await c.write("second", GREEN);
		saidAgo(c, "second", 40);
		const hides = (id: string, text: string, document: string) => {
			f.hindsight.facts.set(id, {
				text,
				document,
				at: new Date().toISOString(),
			});
			f.hindsight.observations
				.find(({ facts }) => facts.includes("garden"))
				?.facts.push(id);
		};
		f.hindsight.learns.set(second.source.id, () => {
			f.hindsight.learns.delete(second.source.id);
			hides("green", GREEN, second.source.id);
		});
		f.model.mockImplementation(async () => answer);
		await f.drain();
		agreeing(f);
		return { c, f, second, hides };
	};
	const recalled = async () => {
		const { recallMemory } = await import("../memory-context/native");
		const got = await recallMemory(h.userId, {
			conversationId: "garden-chat",
			query: "What colour is my kayak",
			tokenBudget: 2000,
		});
		return got.map(({ text }) => text).filter((text) => text.includes("kayak"));
	};
	const recalls = (f: Edited) => {
		const native = f.fetcher.getMockImplementation();
		f.fetcher.mockImplementation(async (url, init) =>
			String(url).endsWith("/memories/recall")
				? new Response(
						JSON.stringify({
							results: f.hindsight.observations.map(({ id, text, facts }) => ({
								id,
								text,
								type: "observation",
								source_fact_ids: facts,
							})),
						}),
					)
				: (native as NonNullable<typeof native>)(url, init),
		);
	};

	it("is the fact about the edited thing, also when the judge repeats the whole message", async () => {
		const f = await editedMemory(h);
		const both = "The boat is a small grey dinghy. The kayak is green";
		f.model.mockImplementation(async (_prompt, input) =>
			"new_assertion" in (input as object)
				? {
						relation: "different_value",
						saved_value: "The kayak is purple",
						new_value: both,
					}
				: valid,
		);
		const said = await f.say("boat", both, NEWER, () => {
			const { document, at } = f.hindsight.facts.get("boat") as {
				document: string;
				at: string;
			};
			f.hindsight.facts.set("boat", {
				text: "The boat is a small grey dinghy",
				document,
				at,
			});
			f.hindsight.facts.set("green", { text: GREEN, document, at });
			f.hindsight.observations = [
				{
					id: "o-garden",
					text: "Has a garden",
					facts: ["garden", "boat", "green"],
				},
			];
		});
		expect(said.source.id).toBeTruthy();
		// The boat stays unsaid, as any fact Hindsight files so.
		expect(f.shown()).toEqual(["Has a garden", GREEN]);
	});
	it("stands on its own line until an entry says it", async () => {
		const { f } = await replacedUnsaid();
		expect(kayak(f)).toEqual([GREEN]);
		expect(f.shown()).toContain("Has a garden");
		recalls(f);
		expect(await recalled()).toEqual([GREEN]);
		await f.say("tea", "Drinks green tea", NEWER);
		// That tea is green says nothing of a kayak filed elsewhere.
		expect(kayak(f)).toEqual([GREEN]);
		// Hindsight says it in other words: the line has done its work.
		const garden = f.hindsight.observations.find(({ facts }) =>
			facts.includes("garden"),
		);
		if (garden) garden.text = "Has a garden, and a kayak that is green";
		await f.say("maps", "Collects maps", NEWER);
		expect(kayak(f)).toEqual(["Has a garden, and a kayak that is green"]);
		expect(await recalled()).toEqual([
			"Has a garden, and a kayak that is green",
		]);
	});

	it("does so for a note too", async () => {
		const f = await editedMemory(h);
		f.hindsight.observations = f.hindsight.observations.filter(
			({ facts }) => !facts.includes("purple"),
		);
		f.model.mockImplementation(async () => valid);
		f.joinNext("o-garden", "Has a garden");
		expect(await f.act({ kind: "add", text: GREEN })).toMatchObject({
			status: "applied",
		});
		expect(f.shown()).toEqual(["Has a garden", GREEN]);
	});

	it("is what the message said before, when only a change of it was answered", async () => {
		const { c, f, hides } = await replacedUnsaid({ relation: "unclear" });
		expect(kayak(f)).toContain("The kayak is purple");
		const both = `${GREEN}. Owns a drum`;
		const changed = await c.write("second-b", both, "second");
		saidAgo(c, "second-b", 30);
		f.hindsight.learns.set(changed.source.id, () => {
			f.hindsight.learns.delete(changed.source.id);
			hides("drum", "Owns a drum", changed.source.id);
		});
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if ("new_assertion" in payload)
				return {
					relation: "different_value",
					saved_value: "The kayak is purple",
					new_value: both,
				};
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["a drum"], preserve: [GREEN] };
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			return { facts: payload.facts };
		});
		await f.drain();
		expect(c.jobOf(changed.source.id)).toMatchObject({ status: "succeeded" });
		expect(kayak(f)).toEqual([GREEN]);
	});

	it("brings nothing else that Hindsight files unsaid", async () => {
		const { c, f, hides } = await replacedUnsaid();
		const third = await c.write("third", "Owns a drum");
		saidAgo(c, "third", 30);
		f.hindsight.learns.set(third.source.id, () => {
			f.hindsight.learns.delete(third.source.id);
			hides("drum", "Owns a drum", third.source.id);
		});
		await f.drain();
		expect(c.jobOf(third.source.id)).toMatchObject({ status: "succeeded" });
		expect(f.shown()).not.toContain("Owns a drum");
		expect(kayak(f)).toEqual([GREEN]);
	});

	/** The first message goes, which the second was learned with. */
	const learnedAnew = async (
		made: Awaited<ReturnType<typeof replacedUnsaid>>,
	) => {
		const { f, hides } = made;
		f.hindsight.takes = () => {
			const source = f.db
				.select()
				.from(f.s.memorySourceRevisions)
				.all()
				.findLast(({ eventId }) => eventId.startsWith("dependency:"));
			hides("green-again", "Their kayak is green", source?.id ?? "");
			// Hindsight observes only what the fake is told to.
			return "Is awake early";
		};
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as {
				edit_plan?: object;
				facts?: Array<{ id: string; text: string }>;
				proposed_facts?: object;
			};
			if (!payload.edit_plan)
				return { forget: ["harp"], replace: [], preserve: [] };
			return payload.proposed_facts || !payload.facts
				? valid
				: {
						facts: payload.facts.map(({ id, text }) => ({
							id,
							text: text.includes("harp") ? "" : text,
						})),
					};
		});
		expect(await f.act({ kind: "remove", rowId: "o-first" })).toMatchObject({
			status: "applied",
		});
		agreeing(f);
		expect(kayak(f)).toContain("Their kayak is green");
		expect(f.shown()).not.toContain(GREEN);
	};

	describe.each([false, true])("learned anew: %s", (anew) => {
		const made = async () => {
			const all = await replacedUnsaid();
			if (anew) await learnedAnew(all);
			return all;
		};
		const greenRow = (f: Edited) =>
			f.pub
				.readPublishedMemory(h.userId, f.bank.id)
				.find(({ text }) => text.includes("green"))?.nativeId ?? "";
		const stays = async (f: Edited, unsaid: string[]) => {
			await f.say("maps", "Collects maps", NEWER);
			expect(f.shown()).toContain("Collects maps");
			for (const text of f.shown())
				for (const word of unsaid) expect(text).not.toContain(word);
			recalls(f);
			for (const text of await recalled())
				for (const word of unsaid) expect(text).not.toContain(word);
		};

		it("goes with its chat, and the edit does not come back", async () => {
			const { c, f } = await made();
			const { revokeDeletedMemoryMessages } = await import("./chat-delivery");
			const { deleteMessages } = await import("../messages");
			await revokeDeletedMemoryMessages(["second"]);
			expect(f.shown().join()).not.toContain("green");
			await deleteMessages(["second", "second-reply"]);
			await f.drain();
			expect(c.f.shown().join()).not.toContain("green");
			await stays(f, ["green", "purple"]);
		});

		it("goes when the person removes it", async () => {
			const { f } = await made();
			expect(await f.act({ kind: "remove", rowId: greenRow(f) })).toMatchObject(
				{ status: "applied" },
			);
			await stays(f, ["green", "purple"]);
		});

		it("gives way when the person edits it", async () => {
			const { f } = await made();
			agreeing(f, ["kayak"]);
			f.hindsight.takes = (typed) => typed;
			expect(
				await f.act({
					kind: "edit",
					rowId: greenRow(f),
					text: "The kayak is orange",
				}),
			).toMatchObject({ status: "applied" });
			expect(f.shown()).toContain("The kayak is orange");
			await stays(f, ["green", "purple"]);
			expect(f.shown()).toContain("The kayak is orange");
		});
	});
});
