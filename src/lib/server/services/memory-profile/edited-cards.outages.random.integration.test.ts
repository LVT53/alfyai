import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { editingJudge, replaces, valuesIn } from "./testing/editing-judge";
import {
	accepted,
	type Chat,
	repairableAccount,
} from "./testing/repairable-account";

/**
 * What the person said, edited and removed, while Hindsight, its model, the
 * model that judges or the worker go away and come back in any order. The
 * record below is the test's own: it knows what the person did and what they
 * were told, never what the app wrote down about it.
 *
 * More of them: `SEEDS=200 FROM=0 npx vitest run <this file>`.
 */
const SEEDS = Array.from(
	{ length: Number(process.env.SEEDS ?? 12) },
	(_, index) => index + 1 + Number(process.env.FROM ?? 0),
);
const START = Date.parse("2026-12-27T08:00:00Z");
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edits-outages");
	vi.useFakeTimers({ toFake: ["Date"], now: START });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/** Mulberry32. */
function randomFrom(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface MadeEdit {
	id: string;
	text: string;
	value: string;
	/** What the entry said before. */
	taken: string[];
	state: "asked" | "stands" | "refused" | "over";
}

/** Written by SQLite's own clock, which the fake one does not move. */
const madeNow = (
	f: Awaited<ReturnType<typeof repairableAccount>>,
	id: string,
) =>
	f.db
		.update(f.s.memoryActions)
		.set({ createdAt: new Date() })
		.where(eq(f.s.memoryActions.id, id))
		.run();

/** The person on the Memory page. */
async function editing(f: Awaited<ReturnType<typeof repairableAccount>>) {
	const { getMemoryOperation, submitMemoryAction } = await import(
		"./curation-actions"
	);
	const { readPublishedMemory } = await import("./publication");
	const page = () => readPublishedMemory(h.userId, f.bank.id);
	const act = async (
		from: string,
		input: { kind: "remove" } | { kind: "edit"; text: string },
	) => {
		const row = page().find((row) => row.text === from);
		if (!row) throw Error(`not shown: ${from}`);
		const operation = await submitMemoryAction(h.userId, {
			...input,
			ref: {
				scope: { kind: "personal" },
				generation: row.generation,
				rowId: row.nativeId,
			},
			requestId: crypto.randomUUID(),
		});
		madeNow(f, operation.id);
		return operation;
	};
	return {
		shown: () => page().map(({ text }) => text),
		status: (id: string) => getMemoryOperation(h.userId, { id }).status,
		edit: (from: string, text: string) => act(from, { kind: "edit", text }),
		remove: (from: string) => act(from, { kind: "remove" }),
	};
}

it("a newer chat replaces an edited memory", async () => {
	const f = await repairableAccount(h);
	await editingJudge();
	const { edit, shown, status } = await editing(f);
	await f.say("kayak fact1", "2026-12-01T10:00:00Z");
	await f.drain();
	const { id } = await edit("kayak fact1", "kayak edit2");
	await f.pass(3);
	expect(status(id)).toBe("applied");
	expect(shown()).toEqual(["kayak edit2"]);
	await f.say("kayak fact3 instead of edit2", new Date().toISOString());
	await f.pass(3);
	// Hindsight's own entry, which tells the new value beside the old one.
	expect(shown()).toEqual(["kayak edit2 / kayak fact3 instead of edit2"]);
});

/** A chat about this whose worker died: its facts are in Hindsight and were never published. */
const interrupted = async (
	f: Awaited<ReturnType<typeof repairableAccount>>,
	text: string,
) => {
	await f.say("kayak fact1", "2026-12-01T10:00:00Z");
	await f.say("tent fact2", "2026-12-01T11:00:00Z");
	await f.drain();
	const chat = await f.say(text, "2026-12-02T10:00:00Z");
	f.landed(chat, "memory_worker_lost", true);
	return chat;
};

it.each([
	["a chat whose worker died", true],
	["such a chat the release before called unsent", false],
])(
	"an Edit refused beside %s is undone, and both go on",
	async (_name, sent) => {
		const f = await repairableAccount(h);
		const judge = await editingJudge();
		const { edit, shown, status } = await editing(f);
		const chat = await interrupted(f, "tent fact3");
		if (!sent)
			f.db
				.update(f.s.memorySourceRevisions)
				.set({ nativeSubmitted: false })
				.where(eq(f.s.memorySourceRevisions.id, chat.id))
				.run();
		const { id } = await edit("kayak fact1", "kayak edit4");
		judge.asked.length = 0;
		await f.drain();
		expect(status(id)).toBe("failed");
		expect(shown().sort()).toEqual(["kayak fact1", "tent fact2"]);
		// The page put back is judged without what was never on it.
		expect(judge.asked.at(-1)).not.toContain("fact3");
		await f.pass(30);
		expect(accepted(f, chat)).toEqual(["accepted"]);
		expect(shown().sort()).toEqual(["kayak fact1", "tent fact2 / tent fact3"]);
	},
);

it("an Edit of what such a chat is about is saved, and the chat learned beside it", async () => {
	const f = await repairableAccount(h);
	await editingJudge();
	const { edit, shown, status } = await editing(f);
	const chat = await interrupted(f, "kayak fact3");
	const { id } = await edit("kayak fact1", "kayak edit4");
	await f.drain();
	expect(status(id)).toBe("applied");
	expect(shown().sort()).toEqual(["kayak edit4", "tent fact2"]);
	await f.pass(30);
	expect(accepted(f, chat)).toEqual(["accepted"]);
	expect(shown().sort()).toEqual(["kayak edit4", "kayak fact3", "tent fact2"]);
});

it("a Remove stays removed when one of its chats is deleted before Hindsight took it", async () => {
	const f = await repairableAccount(h);
	await editingJudge();
	const { edit, remove, shown, status } = await editing(f);
	await f.say("kayak fact1", "2026-12-01T10:00:00Z");
	const second = await f.say("kayak fact2", "2026-12-01T11:00:00Z");
	const tent = await f.say("tent fact3", "2026-12-01T12:00:00Z");
	await f.pass(3);
	f.hindsight.down = true;
	await remove("kayak fact1 / kayak fact2");
	await f.withdraw(second);
	expect(shown()).toEqual(["tent fact3"]);
	await f.quiet(3);
	f.hindsight.down = false;
	await f.quiet(1);
	expect(shown()).toEqual(["tent fact3"]);
	// The bank learns on, and takes the person's next Edit.
	const later = await f.say("oar fact4", new Date().toISOString());
	await f.pass(3);
	expect(accepted(f, tent, later)).toEqual(["accepted", "accepted"]);
	const { id } = await edit("oar fact4", "oar edit5");
	await f.pass(3);
	expect(status(id)).toBe("applied");
	expect(shown().sort()).toEqual(["oar edit5", "tent fact3"]);
});

it.each(SEEDS)(
	"keeps the person's edits and removals through every outage (seed %i)",
	async (seed) => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const f = await repairableAccount(h);
		const actions = await import("./curation-actions");
		const { retryFailedMemory } = await import("./admin-health-actions");
		const { readPublishedMemory } = await import("./publication");
		const random = randomFrom(seed);
		const upTo = (count: number) => Math.floor(random() * count);
		const pick = <T>(list: readonly T[]) => list[upTo(list.length)];
		const log: string[] = [];
		const wrong: string[] = [];

		const judge = await editingJudge();

		const chats: Array<Chat & { value: string }> = [];
		const edits: MadeEdit[] = [];
		/** Never to be seen again, and why. */
		const gone = new Map<string, string>();
		const lose = (values: string[], why: string) => {
			for (const value of values) if (!gone.has(value)) gone.set(value, why);
		};
		const withdrawn = new Set<string>();
		/** Refused at least once by its own check: it may stay unlearned. */
		const ownFault = new Set<string>();
		let made = 0;
		let chaosRate = 0;
		f.hindsight.chaos = () =>
			random() < chaosRate
				? pick(["die", "zombie", "timeout", "timeout"] as const)
				: null;
		const rows = () => readPublishedMemory(h.userId, f.bank.id);
		const statusOf = (id: string) =>
			actions.getMemoryOperation(h.userId, { id });

		const verify = () => {
			const say = (what: string) => wrong.push(`${what} after: ${log.at(-1)}`);
			const page = rows().map(({ text }) => text);
			for (const edit of edits) {
				if (edit.state !== "asked") continue;
				const { status, retryable } = statusOf(edit.id);
				if (status === "applied") {
					edit.state = "stands";
					// Edited again: the newer Edit's card is the one to be seen.
					for (const older of edits)
						if (edit.taken.includes(older.value)) older.state = "over";
					lose(edit.taken, `edited away by ${edit.value}`);
				} else if (status === "stale" || (status === "failed" && !retryable)) {
					edit.state = "refused";
					lose([edit.value], "a refused edit");
				}
			}
			for (const edit of edits) {
				if (edit.state !== "stands") continue;
				const cards = page.filter(
					(text) =>
						!replaces(text, edit.text) &&
						valuesIn(text.split(" instead of ")[0]).includes(edit.value),
				);
				if (cards.length === 1 && cards[0] === edit.text) continue;
				const over = page.some((text) => replaces(text, edit.text));
				if (!cards.length && over) {
					edit.state = "over";
					lose([edit.value], "replaced by a newer chat");
				} else say(`"${edit.text}" is shown as [${cards.join(" | ")}]`);
			}
			for (const value of page.flatMap((text) =>
				text
					.split(" / ")
					.flatMap((part) => valuesIn(part.split(" instead")[0]))
					// Told as history, beside what replaced it.
					.filter((value) => !replaces(text, value)),
			))
				if (gone.has(value)) say(`${value} is back, ${gone.get(value)}`);
		};
		/** The page's own Retry is the same request, sent again. */
		const requests = new Map<string, unknown>();
		const retryActions = async () => {
			for (const [id, request] of requests) {
				const { status, retryable } = statusOf(id);
				if (status === "failed" && retryable)
					await actions.submitMemoryAction(h.userId, request);
			}
		};
		const act = async (
			input: { kind: "remove" } | { kind: "edit"; text: string },
			row: { nativeId: string; generation: string },
		) => {
			const ref = {
				scope: { kind: "personal" as const },
				generation: row.generation,
				rowId: row.nativeId,
			};
			const request = { ...input, ref, requestId: crypto.randomUUID() };
			try {
				const operation = await actions.submitMemoryAction(h.userId, request);
				requests.set(operation.id, request);
				madeNow(f, operation.id);
				return operation;
			} catch (error) {
				// The page says so: another change is being made, or the entry moved on.
				log.push(`refused at once: ${error}`);
				return null;
			}
		};

		const steps = 16 + upTo(14);
		for (let step = 0; step < steps; step++) {
			const roll = random();
			chaosRate = random() < 0.6 ? 0 : 0.05;
			const topic = pick(["oar", "kayak", "tent"]);
			if (roll < 0.28 || chats.length < 2) {
				const value = `fact${++made}`;
				const old = edits.filter(({ state }) => state === "stands");
				const replaced = old.length && random() < 0.5 ? pick(old) : null;
				const text = replaced
					? `${replaced.text.split(" ")[0]} ${value} instead of ${replaced.value}`
					: `${topic} ${value}`;
				const chat = await f.say(
					text,
					new Date(
						replaced ? Date.now() : Date.now() - upTo(20) * 3_600_000,
					).toISOString(),
				);
				chats.push({ ...chat, value });
				if (random() < 0.2) {
					ownFault.add(chat.id);
					f.refuses.set(chat.id, {
						code: pick([
							"memory_dependency_check_rejected",
							"memory_preparation_failed",
						]),
						times: 1 + upTo(3),
					});
				}
				log.push(`say ${text}${ownFault.has(chat.id) ? ", refused" : ""}`);
			} else if (roll < 0.35) {
				const chat = pick(chats);
				if (withdrawn.has(chat.id)) continue;
				withdrawn.add(chat.id);
				log.push(`withdraw ${chat.text}`);
				lose([chat.value], "in a deleted chat");
				await f.withdraw(chat);
			} else if (roll < 0.52) {
				// An Edit made while chats are queued ahead of it ends stale.
				if (random() < 0.7) await f.pass(4);
				verify();
				const row = pick(rows());
				if (!row) continue;
				const value = `edit${++made}`;
				const text = `${row.text.split(" ")[0]} ${value}`;
				log.push(`edit ${row.text} to ${text}`);
				const operation = await act({ kind: "edit", text }, row);
				if (operation)
					edits.push({
						id: operation.id,
						text,
						value,
						taken: valuesIn(row.text.replaceAll(/ instead of \w+/g, "")),
						state: "asked",
					});
			} else if (roll < 0.58) {
				const row = pick(rows());
				if (!row) continue;
				log.push(`remove ${row.text}`);
				if (await act({ kind: "remove" }, row)) {
					const values = valuesIn(row.text.replaceAll(/ instead of \w+/g, ""));
					lose(values, "removed");
					for (const edit of edits)
						if (values.includes(edit.value)) edit.state = "over";
				}
			} else if (roll < 0.64) {
				f.hindsight.down = !f.hindsight.down;
				log.push(`down ${f.hindsight.down}`);
			} else if (roll < 0.7) {
				if (f.hindsight.hang) f.unhang();
				else f.hindsight.hang = true;
				log.push(`hang ${f.hindsight.hang}`);
			} else if (roll < 0.77) {
				judge.away = !judge.away;
				log.push(`judge away ${judge.away}`);
			} else if (roll < 0.81) {
				await retryFailedMemory(h.userId);
				log.push("retry");
			} else {
				const minutes = pick([1, 3, 8, 20, 60]);
				await f.pass(minutes);
				log.push(`pass ${minutes} chaos ${chaosRate}`);
			}
			verify();
		}

		// Everything works again; an edit that failed is the person's to retry.
		chaosRate = 0;
		f.hindsight.down = false;
		judge.away = false;
		f.unhang();
		for (let day = 0; day < 3; day++) {
			await f.quiet(1);
			await retryFailedMemory(h.userId);
			// One after the other: a Remove tried again holds an Edit back.
			await f.quiet(1);
			await retryActions();
			log.push(`day ${day}`);
			verify();
		}
		await f.quiet(3);
		log.push("the end");
		verify();

		for (const job of f.db.select().from(f.s.memoryDeliveryJobs).all())
			if (job.status === "queued" || job.status === "running")
				wrong.push(`${job.kind} still ${job.status} ${job.errorCode}`);
		for (const edit of edits)
			if (edit.state === "asked")
				wrong.push(
					`"${edit.text}" never ended: ${JSON.stringify(statusOf(edit.id))}`,
				);
		const page = rows().flatMap(({ text }) => valuesIn(text));
		for (const chat of chats) {
			if (withdrawn.has(chat.id) || ownFault.has(chat.id)) continue;
			if (f.source(chat.id)?.state !== "accepted")
				wrong.push(
					`never learned: ${chat.text}, ${f.job(chat.jobId)?.errorCode}`,
				);
			else if (!gone.has(chat.value) && !page.includes(chat.value))
				wrong.push(`learned and not shown: ${chat.text}`);
		}
		expect(wrong, log.join("\n")).toEqual([]);
	},
	120_000,
);
