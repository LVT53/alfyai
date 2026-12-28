import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	keepsEverything,
	NEWER,
	valid,
} from "./testing/edited-memory";

/**
 * Hindsight learns a sentence as one fact and can show it in several lines. An
 * Edit of one of them changes that fact, and what the others said has to stay.
 */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edit-shared");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

const applied = { status: "applied" };
const ENTRY = "The user is allergic to hazelnuts.";
const OTHER = "The user wants the hazelnut allergy kept in mind for recipes.";
const EDITED = "The user is allergic to walnuts.";
const LEFT = "User is allergic and wants the allergy kept in mind for recipes.";
const later = () => new Date(Date.now() + 60_000);

/** The person edits one of the two lines; Hindsight then joins all it holds of them. */
async function edited(left = LEFT, lines = [ENTRY, OTHER], text = EDITED) {
	const f = await editedMemory(h);
	f.answer(keepsEverything);
	const chat = await f.say(
		"raw",
		"User is allergic to hazelnuts and wants the allergy kept in mind for recipes. | Involving: user",
		NEWER,
		() => {
			for (const [index, line] of lines.entries())
				f.hindsight.observations.push({
					id: `line-${index}`,
					text: line,
					facts: ["raw"],
				});
		},
	);
	const page = () =>
		f
			.shown()
			.filter(
				(line) => !["Has a garden", "The kayak is purple"].includes(line),
			);
	expect(page()).toEqual([...lines].sort());
	const judged: Array<{ text: string }[]> = [];
	/** The judge makes this of the facts, and finds the page right. */
	const judge = (facts: Record<string, string>) =>
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as {
				facts?: Array<{ id: string; text: string }>;
				displayed_observations?: Array<{ text: string }>;
			};
			if (payload.displayed_observations)
				judged.push(payload.displayed_observations);
			if (!("edit_plan" in payload))
				return { forget: ["hazelnuts"], replace: ["walnuts"], preserve: [] };
			if (!payload.facts) return { ...valid, changed_proposal_origins: [] };
			return {
				facts: payload.facts.map(({ id, text }) => ({
					id,
					text: facts[id] ?? text,
				})),
			};
		});
	const joinAll = () => {
		f.hindsight.observations = [
			...f.hindsight.observations.filter(({ id }) => !id.startsWith("line-")),
			{
				id: "line-0",
				text,
				facts: ["raw", "corrected-1"].filter((id) => f.hindsight.facts.has(id)),
			},
		];
	};
	const rowOf = (line: string) =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find((row) => row.text === line)?.nativeId ?? expect.fail(line);
	judge({ raw: left });
	f.hindsight.takes = (typed) => {
		queueMicrotask(joinAll);
		return typed;
	};
	expect(
		await f.act({ kind: "edit", rowId: rowOf(ENTRY), text }),
	).toMatchObject(applied);
	f.hindsight.takes = (typed) => typed;
	return { f, chat, page, judge, judged, rowOf };
}

describe("a fact that another line of the page rested on too", () => {
	it("keeps a line for what the Edit left of it, whatever Hindsight joins", async () => {
		const { f, page, judged } = await edited();
		expect(page()).toEqual([EDITED, LEFT].sort());
		expect(judged.at(-1)?.map(({ text }) => text)).toEqual(
			expect.arrayContaining([EDITED, LEFT]),
		);
		f.answer(keepsEverything);
		await f.say("tea", "Drinks tea", later());
		expect(page()).toEqual(["Drinks tea", EDITED, LEFT].sort());
		expect(page().join()).not.toContain("hazelnut");
	});

	it("is named to the last check as an entry beside the edited one", async () => {
		const { f } = await edited();
		const last = f.model.mock.calls.findLast(
			([, input]) =>
				(input as object) && "displayed_observations" in (input as object),
		);
		expect(last?.[1]).toMatchObject({ other_entries: [OTHER] });
		expect(last?.[0]).toContain("other_entries are entries");
		expect(last?.[0]).toContain("must still not remain in any of them");
	});

	it("is not named where there is none, and to no Remove", async () => {
		const { f, judge, rowOf } = await edited(LEFT, [ENTRY]);
		const named = () =>
			f.model.mock.calls.filter(([, input]) =>
				JSON.stringify(input).includes("other_entries"),
			);
		expect(named()).toEqual([]);
		judge({ raw: "", "corrected-1": "" });
		await f.act({ kind: "remove", rowId: rowOf(EDITED) });
		expect(named()).toEqual([]);
	});

	it("has none when the card says all that is left of it", async () => {
		const { page } = await edited("User is allergic to walnuts.");
		expect(page()).toEqual([EDITED]);
	});

	it("has none when no other line had rested on it, as before", async () => {
		const { page } = await edited(LEFT, [ENTRY]);
		expect(page()).toEqual([EDITED]);
	});

	it("goes with its chat, and the card stays in the words of its own", async () => {
		const { f, chat, page } = await edited();
		await f.forget(chat.source.id);
		expect(page()).toEqual([EDITED]);
	});

	it("can be removed or edited without ending the card", async () => {
		for (const kind of ["remove", "edit"] as const) {
			const { f, page, judge, rowOf } = await edited();
			judge({ raw: "" });
			const text = "The user cooks for guests.";
			expect(
				await f.act(
					kind === "edit"
						? { kind, rowId: rowOf(LEFT), text }
						: { kind, rowId: rowOf(LEFT) },
				),
			).toMatchObject(applied);
			expect(page()).toEqual([...(kind === "edit" ? [text] : []), EDITED]);
			h.cleanup();
			h = await bootEngine("memory-edit-shared");
		}
	});

	it("leaves what a Remove of the card says of it to Hindsight again", async () => {
		const { f, page, judge, rowOf } = await edited();
		const rest = "User wants the allergy kept in mind for recipes.";
		judge({ "corrected-1": "", raw: rest });
		expect(await f.act({ kind: "remove", rowId: rowOf(EDITED) })).toMatchObject(
			applied,
		);
		expect(page().join()).not.toMatch(/allergic|nuts/);
		f.answer(keepsEverything);
		await f.say("tea", "Drinks tea", later(), () => {
			f.hindsight.observations.push({ id: "rest", text: rest, facts: ["raw"] });
		});
		expect(page()).toEqual(["Drinks tea", rest]);
	});
});
