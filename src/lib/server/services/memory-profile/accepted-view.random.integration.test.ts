import { inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { EDITED_AT, LATE, NEWER, saidAgo } from "./testing/edited-memory";
import { randomAccount, randomness } from "./testing/random-account";

/**
 * What the page, recall and the judge's payloads promise, whatever Hindsight
 * makes of a bank. Each seed is one account's random history: chats said before
 * and after an edit, notes, edits that replace, add to or shorten an entry,
 * removals, deletions, a message sent again changed or not and one that depends
 * on it, with the model down, refusing or vague in between, and chats set aside.
 *
 * The oracle (`oracle`) keeps its own record of what the person said, edited,
 * removed and deleted, and of what the judge answered. It reads what a person
 * could see (the page, the answer to their edit, recall, what was sent to the
 * model) and nothing of the app's own bookkeeping.
 */
const SEEDS = process.env.ONLY
	? process.env.ONLY.split(",").map(Number)
	: Array.from(
			{ length: Number(process.env.SEEDS ?? 24) },
			(_, index) => index + 1 + Number(process.env.FROM ?? 0),
		);
const STEPS = 12;
/** How the Edits of all histories ended, and what only Hindsight could still say. */
const ends = new Map<string, number>();
const count = (end: string) => ends.set(end, (ends.get(end) ?? 0) + 1);
afterAll(() => {
	if (process.env.SEEDS)
		console.info(
			[...ends]
				.sort()
				.map(([end, times]) => `${times} ${end}`)
				.join("\n"),
		);
});

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-view");
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

type Account = Awaited<ReturnType<typeof randomAccount>>;

/** One Edit as the person made it. */
interface MadeEdit {
	id: string;
	/** What kind of change it is. */
	how: string;
	text: string;
	/** What it added, what it left of the entry, and what it took away. */
	added: string[];
	kept: string[];
	taken: string[];
	/** Of what it left, what Hindsight had learned in one with what it took away. */
	cut: string[];
	/** What the entry said before. */
	before: string[];
	/** Hindsight had these in the entry too, and did not say so. */
	unsaid: string[];
	/** When, and how many questions were answered before. */
	at: number;
	asked: number;
	/** A message it keeps something of was changed since. */
	reworded?: boolean;
	/** What Hindsight had learned, in its words, that says what it left or left unsaid. */
	learnedAs: string[];
	/** What of it newer messages stated otherwise, and what had been learned in one with that. */
	replaced: Set<string>;
	/** Whether the judge had a reason of its own to refuse it, or was away. */
	mayBeRefused: boolean;
	state: "asked" | "applied" | "undone" | "over";
}

function oracle({
	valuesIn,
	answers,
	payloads,
	things,
	unsaidBeside,
}: Account) {
	/** Everything said and still wanted; a value leaves it for good. */
	const wanted = new Set(["garden", "purple"]);
	/** Never to be seen again, and why. */
	const gone = new Map<string, string>();
	/** Said in a deleted chat, by how many payloads were sent before. */
	const deleted = new Map<string, number>();
	/** Values nobody can tell: the judge was vague, or a wording hid them. */
	const unsure = new Set<string>();
	const seen = new Set<string>();
	/** What the app said it learned, also where no entry of Hindsight says it yet. */
	const taken = new Set<string>();
	/** What a chat said instead of an Edit it replaced. */
	const instead = new Set<string>();
	/** In a message that is gone while nobody withdrew it yet. */
	const vanished = new Set<string>();
	/** What the last page's entries rested on: one set for each it may have been. */
	let entries: Array<Array<ReadonlySet<string>>> = [];
	/** Gone already when that page was read. */
	let goneThen = new Set<string>();
	const edits: MadeEdit[] = [
		{
			id: "",
			how: "",
			text: "The kayak is purple",
			added: ["purple"],
			kept: [],
			taken: [],
			cut: [],
			before: [],
			at: EDITED_AT.getTime(),
			asked: 0,
			unsaid: [],
			learnedAs: [],
			replaced: new Set(),
			mayBeRefused: false,
			state: "applied",
		},
	];
	const lose = (values: Iterable<string>, why: string) => {
		for (const value of values) {
			wanted.delete(value);
			if (!gone.has(value)) gone.set(value, why);
		}
	};
	const standing = () => edits.filter(({ state }) => state === "applied");
	/** What an Edit's card stands on: what it added or changed, else what it left. */
	const own = ({ added, cut, kept, replaced }: MadeEdit) => {
		const changed = [...new Set([...added, ...cut])];
		return (changed.length ? changed : kept).filter(
			(value) => !replaced.has(value),
		);
	};
	/** What a newer message says in place of a value it replaced. */
	const saidInstead = new Map<string, string[]>();
	/** Whether a text tells a replaced value together with what replaced it, as history. */
	const isHistory = (value: string, text: string) =>
		gone.get(value) === "replaced" &&
		(saidInstead.get(value) ?? []).some((now) => valuesIn(text).includes(now));
	/** What was learned in one with a value a newer message replaced: only Hindsight can say it apart. */
	const inOneWithReplaced = new Set<string>();

	/** The judge's last word on each Edit and what was said, once that was learned. */
	const applyAnswers = () => {
		const last = new Map(
			answers.map((answer) => [
				JSON.stringify([
					answer.about,
					"saved" in answer ? answer.saved : "",
					"said" in answer ? answer.said : "",
				]),
				answer,
			]),
		);
		for (const answer of last.values()) {
			if (answer.about !== "newer" || !answer.replaces) continue;
			const learned = valuesIn(answer.said).some(
				(value) => seen.has(value) || taken.has(value),
			);
			for (const edit of standing()) {
				if (
					answers.lastIndexOf(answer) < edit.asked ||
					!own(edit).some((value) => valuesIn(answer.saved).includes(value))
				)
					continue;
				const asked = own(edit).filter((value) =>
					valuesIn(answer.saved).includes(value),
				);
				if (!learned) {
					for (const value of asked) unsure.add(value);
					continue;
				}
				for (const value of asked) {
					edit.replaced.add(value);
					const thing = things.get(value);
					const now = valuesIn(answer.said).filter(
						(other) => thing && things.get(other) === thing,
					);
					if (now.length) {
						lose([value], "replaced");
						saidInstead.set(value, now);
						for (const other of now) instead.add(other);
					} else {
						inOneWithReplaced.add(value);
						unsure.add(value);
					}
				}
				if (!own(edit).length) edit.state = "over";
			}
		}
		for (const answer of answers) {
			if (answer.about === "taken away")
				for (const value of answer.leftOut) unsure.add(value);
			if (answer.about === "older")
				// The other half of such a fact goes with it.
				for (const text of answer.corrected)
					for (const value of valuesIn(text)) unsure.add(value);
		}
		const corrected = new Map<string, boolean>();
		for (const answer of answers)
			if (answer.about === "older")
				for (const text of answer.factTexts)
					corrected.set(
						JSON.stringify([answer.saved, text]),
						answer.corrected.includes(text),
					);
		for (const [key, holds] of corrected)
			if (holds) {
				const [saved, text] = JSON.parse(key) as [string, string];
				const about = new Set(valuesIn(saved).map((v) => things.get(v)));
				lose(
					valuesIn(text).filter((value) => {
						const thing = things.get(value);
						return thing && about.has(thing);
					}),
					"corrected",
				);
			}
	};

	return {
		wanted,
		gone,
		seen,
		edits,
		inOneWithReplaced,
		say: (values: string[]) => {
			for (const value of values) if (!gone.has(value)) wanted.add(value);
		},
		/** The person deletes a chat or message. */
		forget: (values: string[]) => {
			for (const value of values) deleted.set(value, payloads.length);
			lose(values, "deleted");
		},
		/** What the standing edits themselves say. */
		editedValues: () => edits.flatMap(own).filter((value) => wanted.has(value)),
		/** The app lost a message and has not withdrawn it yet. */
		vanish: (values: string[]) => {
			for (const value of values) {
				vanished.add(value);
				unsure.add(value);
			}
		},
		/** A changed message no longer says it. */
		reword: (said: string[], left: string[]) => {
			lose(
				said.filter((value) => !left.includes(value)),
				"changed",
			);
			for (const edit of edits)
				if (
					[...edit.kept, ...edit.unsaid].some((value) => said.includes(value))
				)
					edit.reworded = true;
		},
		doubt: (values: string[]) => {
			for (const value of values) unsure.add(value);
		},
		/** An older chat Hindsight joined with an Edit is judged before it is shown. */
		learned: (said: string[], at: number, joined: Array<Set<string>>) => {
			for (const value of said) taken.add(value);
			for (const edit of standing())
				if (at < edit.at)
					for (const value of said)
						if (
							joined.some(
								(held) =>
									held.has(value) && own(edit).some((mine) => held.has(mine)),
							)
						)
							expect(
								answers.some(
									(answer) =>
										answer.about === "older" &&
										answer.factTexts.flatMap(valuesIn).includes(value),
								),
								`"${value}" was judged beside "${edit.text}"`,
							).toBe(true);
		},
		/** A note the person was told is saved. */
		saved: (value: string) => void taken.add(value),
		/** A note the person was told is not saved. */
		refuse: (value: string) => lose([value], "refused"),
		remove: (values: string[], unsaid: string[]) => {
			lose(values, "removed");
			for (const value of unsaid) unsure.add(value);
			for (const edit of standing())
				if (own(edit).some((value) => values.includes(value)))
					edit.state = "over";
		},
		edit: (edit: MadeEdit) => {
			for (const earlier of standing())
				if (own(earlier).some((value) => edit.before.includes(value)))
					edit.unsaid.push(...earlier.unsaid);
			edits.push(edit);
			for (const value of [...edit.taken, ...edit.added, ...edit.kept])
				if (!gone.has(value)) unsure.add(value);
		},
		/** What the person is told of an Edit. */
		told: (
			edit: MadeEdit,
			{
				status,
				retryable,
				errorCode,
			}: { status: string; retryable: boolean; errorCode: string | null },
		) => {
			if (edit.state !== "asked") return;
			if (status === "applied") count(`${edit.how}: applied`);
			else if (status === "failed" && !retryable) {
				const cause = edit.mayBeRefused
					? "by the judge"
					: unsaidBeside.has(edit.text)
						? "since Hindsight no longer says something else"
						: "WITHOUT cause";
				count(`${edit.how}: refused ${cause} (${errorCode})`);
				expect(
					cause,
					`"${edit.text}" is refused (${errorCode}) for a reason`,
				).not.toBe("WITHOUT cause");
			}
			if (status === "applied") {
				for (const earlier of standing())
					if (
						own(earlier).some((value) =>
							[...edit.taken, ...edit.kept].includes(value),
						)
					)
						earlier.state = "over";
				edit.state = "applied";
				lose(edit.taken, "edited");
				for (const value of [...edit.added, ...edit.kept]) {
					unsure.delete(value);
					// Written by the person once more, whatever had become of it.
					if (gone.get(value) !== "deleted") {
						gone.delete(value);
						wanted.add(value);
					}
				}
				for (const value of edit.unsaid) unsure.add(value);
			} else if (status === "failed" && !retryable) {
				edit.state = "undone";
				lose(edit.added, "refused");
			}
		},
		/** What must never happen; `last` once everything ended and was retried. */
		verify: (
			view: {
				page: string[];
				before: string[];
				recalled: string[];
				entries: Array<Array<ReadonlySet<string>>>;
				/** What Hindsight had in the page's entries, said there or not. */
				held: ReadonlySet<string>;
				/** The words of the facts Hindsight holds. */
				learned: ReadonlySet<string>;
				/** What Hindsight went on showing since the last page. */
				cited: ReadonlySet<string>;
				/** What Hindsight showed together since the last page. */
				groups: Array<ReadonlySet<string>>;
				/** Everything stored for the page, in any generation. */
				stored: string[];
				/** Whether anything was published since the last page. */
				published: boolean;
				/** Whether every job ended well. */
				quiet: boolean;
				/** What an Edit or a Remove has not finished. */
				unfinished: string[];
			},
			last = false,
		) => {
			for (const value of view.page.flatMap(valuesIn)) seen.add(value);
			applyAnswers();
			const missing = (texts: string[]) => {
				const shown = new Set(texts.flatMap(valuesIn));
				return (values: Iterable<string>) =>
					[...values].filter((value) => !shown.has(value));
			};
			const why = (texts: string[]) =>
				texts
					.flatMap((text) =>
						valuesIn(text).filter((value) => !isHistory(value, text)),
					)
					.flatMap((value) =>
						gone.has(value) ? [`${value} was ${gone.get(value)}`] : [],
					);
			expect(why(view.page), "nothing taken away is on the page").toEqual([]);
			expect(why(view.before), "nor on the page before").toEqual([]);
			expect(why(view.recalled), "nor recalled").toEqual([]);
			expect(
				view.recalled.filter((text) => !view.page.includes(text)),
				"recall offers only what the page shows",
			).toEqual([]);
			for (const { text } of standing())
				expect(
					view.recalled.filter((other) => other === text).length,
					"no card is recalled twice",
				).toBeLessThan(2);
			expect(
				[...deleted].flatMap(([value, sent]) =>
					payloads.slice(sent).some((text) => valuesIn(text).includes(value))
						? [value]
						: [],
				),
				"no payload holds what a deleted chat said",
			).toEqual([]);
			for (const edit of standing()) {
				const values = own(edit).filter((value) => wanted.has(value));
				if (!values.length || values.some((value) => unsure.has(value)))
					continue;
				// Another card may say it too, where the person wrote it there.
				const others = standing().flatMap((other) =>
					other === edit || other.text === edit.text ? [] : [other.text],
				);
				const rows = view.page.filter(
					(text) =>
						!others.includes(text) &&
						valuesIn(text).some((value) => values.includes(value)),
				);
				// One card, in the person's words, or in what is left to say of them.
				// A message learned again may be learned in other words. Where nobody
				// can tell that they say the same, its line stands beside the card.
				const isLearnedAnew = edit.learnedAs.some(
					(text) =>
						!view.learned.has(text) &&
						valuesIn(text).every((value) => wanted.has(value)),
				);
				if (isLearnedAnew) expect(rows).not.toEqual([]);
				else expect(rows, `one card for "${edit.text}"`).toHaveLength(1);
				if (
					!edit.reworded &&
					!edit.replaced.size &&
					[...valuesIn(edit.text), ...edit.unsaid].every(
						(value) =>
							!gone.has(value) && !vanished.has(value) && !unsure.has(value),
					)
				)
					expect(rows, "in the person's words").toContain(edit.text);
			}
			if (view.published)
				expect(
					view.page.flatMap(valuesIn).filter(
						(value) =>
							vanished.has(value) &&
							// In an Edit they are the person's, until it is withdrawn.
							!edits.some(({ added, kept }) =>
								[...added, ...kept].includes(value),
							) &&
							!view.groups.some(
								(group) =>
									group.has(value) &&
									!edits.some(
										(edit) =>
											["applied", "over"].includes(edit.state) &&
											own(edit).some(
												(mine) =>
													group.has(mine) &&
													// The person's next Edit left it as it was.
													!standing().some(
														(next) =>
															next !== edit &&
															next.kept.includes(mine) &&
															!own(next).includes(mine),
													),
											),
									),
							),
					),
					"nothing of a vanished message is said again in its own words",
				).toEqual([]);
			if (view.quiet) {
				expect(
					view.stored
						.flatMap(valuesIn)
						.filter((value) => gone.get(value) === "deleted"),
					"no stored row says what a deleted chat did",
				).toEqual([]);
				const held = new Set(view.page.flatMap(valuesIn));
				for (const versions of view.entries)
					for (const version of versions)
						for (const value of version) held.add(value);
				expect(
					[...seen].filter(
						(value) =>
							wanted.has(value) &&
							!unsure.has(value) &&
							!held.has(value) &&
							(view.cited.has(value) ||
								entries.some(
									(versions) =>
										versions.length > 0 &&
										versions.every(
											(version) =>
												version.has(value) &&
												[...version].some(
													(other) => gone.has(other) && !goneThen.has(other),
												),
										),
								)),
					),
					"nothing leaves the page for the company it was in",
				).toEqual([]);
				entries = view.entries;
				goneThen = new Set(gone.keys());
			}
			// Its card went for these, so they are said, wherever Hindsight put them;
			// what a Remove holds comes back once it is done.
			if (view.quiet)
				expect(
					missing(view.page)(
						[...instead].filter(
							(value) => wanted.has(value) && !unsure.has(value),
						),
					),
					"what replaced an edit is on the page",
				).toEqual([]);
			// Every chat, note and message was learned, and no accepted fact leaves
			// the page by itself: an entry holds it, if it does not say so, or it
			// has its own line.
			if (view.quiet && view.published)
				expect(
					missing(view.page)(
						[...wanted].filter(
							(value) => !unsure.has(value) && !view.held.has(value),
						),
					),
					"everything said and still wanted is on the page",
				).toEqual([]);
			if (!last) return;
			expect(view.unfinished, "nothing is left half done").toEqual([]);
			expect(
				missing(view.page)([...wanted].filter((value) => !unsure.has(value))),
				"everything still wanted is on the page",
			).toEqual([]);
		},
	};
}

async function history(seed: number) {
	const random = randomness(seed);
	const { chance, pick } = random;
	const c = await randomAccount(h, random);
	const { f, valuesIn, claim, judge } = c;
	const person = oracle(c);
	const actions = await import("./curation-actions");
	const { recallMemory } = await import("../memory-context/native");
	const { deleteMessages } = await import("../messages");
	const log: string[] = [];
	judge.vague = 0.15;
	const THINGS = ["kayak", "boat", "tent"];
	const something = () => claim(chance(0.6) ? pick(THINGS) : null);
	/** One or two things said in one message. */
	const words = () => {
		const said = chance(0.3) ? [something(), something()] : [something()];
		// Two values of one thing in one breath say nothing clear.
		const things = said.map(({ value }) => c.things.get(value));
		return things[0] && things[0] === things[1] ? said.slice(0, 1) : said;
	};
	const textOf = (said: Array<{ text: string }>) =>
		said.map(({ text }) => text).join(". ");

	const rows = () =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.map(({ nativeId, text }) => ({ id: nativeId, text }))
			.sort((a, b) => (a.id < b.id ? -1 : 1));
	const jobs = () =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.filter(({ status }) => status !== "succeeded");
	/** Edits and Removes that did not end, and messages one of them still holds. */
	const unfinished = () => [
		...f.db
			.select()
			.from(f.s.memoryActions)
			.all()
			.filter(({ kind, cleanupPending, intentJson }) => {
				const { outcome, rollbackPending, proposal } = JSON.parse(
					intentJson ?? "{}",
				);
				return (
					["edit", "remove"].includes(kind) &&
					// One that was never planned changed nothing: it is asked for again.
					(cleanupPending || rollbackPending || (proposal && !outcome))
				);
			})
			.map(({ kind }) => kind),
		...f.db
			.select()
			.from(f.s.memorySourceRevisions)
			.all()
			.filter(({ state }) => state === "repair_held")
			.map(({ text }) => `held: ${text}`),
	];
	/** What each observation of Hindsight's rests on now. */
	const observed = () =>
		f.hindsight.observations.map(
			({ facts }) =>
				new Set(
					facts.flatMap((id) =>
						valuesIn(f.hindsight.facts.get(id)?.text ?? ""),
					),
				),
		);
	const notes: Array<{ id: string; value: string }> = [];
	/** Something was deleted since the last look at the page. */
	let deleted = false;
	let lastPublished: string | null | undefined;
	const verify = async (last = false) => {
		for (const { id, value } of notes) {
			const { status, retryable } = actions.getMemoryOperation(h.userId, {
				id,
			});
			if (status === "applied") person.saved(value);
			if (status === "failed" && !retryable) person.refuse(value);
		}
		for (const edit of person.edits)
			if (edit.id && edit.state === "asked") {
				person.told(
					edit,
					actions.getMemoryOperation(h.userId, { id: edit.id }),
				);
			}
		const bank = f.db.select().from(f.s.memoryBanks).get();
		const published = bank?.generation !== lastPublished;
		lastPublished = bank?.generation;
		const cited = c.steadilyShown();
		const page = rows().map(({ text }) => text);
		const recalled = await recallMemory(h.userId, {
			conversationId: "garden-chat",
			query: `What is my ${pick(THINGS)}`,
			tokenBudget: 2000,
		});
		log.push(
			`  shown: ${page.join(" | ")}`,
			`  open: ${jobs()
				.map(({ kind, status, errorCode }) => `${kind} ${status} ${errorCode}`)
				.join(", ")}`,
		);
		// Each of these would end a chat's delivery for something it cannot help.
		expect(
			jobs()
				.map(({ kind, errorCode }) => `${kind} ${errorCode}`)
				.filter((failure) =>
					[
						"source memory_action_corrupt",
						"source memory_candidate_unaccepted",
						"source memory_unchanged_source_unverified",
					].includes(failure),
				),
			"no chat is refused for what else the account holds",
		).toEqual([]);
		person.verify(
			{
				page,
				before: bank?.previousGeneration
					? f.pub
							.readPublishedMemory(h.userId, f.bank.id, bank.previousGeneration)
							.map(({ text }) => text)
					: [],
				recalled: recalled.map(({ text }) => text),
				entries: page.map((text) => c.versions(text)),
				// Only a publication looks at Hindsight again, and not a deletion's:
				// that one says what was accepted already.
				cited: published && !deleted ? cited : new Set(),
				held: new Set(page.flatMap((text) => [...c.behind(text)])),
				learned: new Set(
					[...f.hindsight.facts.values()].map(({ text }) => text),
				),
				groups: c.heldSincePage(),
				stored: f.db
					.select()
					.from(f.s.memoryPublishedRows)
					.all()
					.flatMap((row) => [
						row.text,
						row.nativeText,
						row.sourceFingerprintsJson,
					]),
				published,
				quiet: jobs().length === 0,
				unfinished: last ? unfinished() : [],
			},
			last,
		);
		deleted = false;
	};

	/** Retry on Administration's page, and now and then self-repair's day before it. */
	const settle = async (forGood = false) => {
		const done = c.settle(forGood);
		const before = { ...judge };
		Object.assign(judge, { down: false, refuses: false, vague: 0 });
		const { coordinateBankRepairs } = await import("./bank-repair-steps");
		const { retryDeletions } = await import("./deletion-retry");
		const { runMemoryHealthAction } = await import("./admin-health-actions");
		const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
			"./delivery-job"
		);
		/** The worker's tick some hours on, and what it sets going. */
		const tick = async () => {
			const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
			vi.setSystemTime(Date.now() + 6 * 3_600_000);
			await retryDeletions(queue);
			await coordinateBankRepairs(queue);
			await f.drain();
		};
		for (let round = 0; round < 6 && jobs().length; round++) {
			if (chance(0.5) || forGood)
				for (let minute = 0; minute < 4; minute++) await tick();
			const pressed = await runMemoryHealthAction({
				userId: h.userId,
				action: "retry",
				by: h.userId,
			});
			log.push(`retry takes ${pressed?.affected}`);
			await f.drain();
		}
		// What the last Retry left to be learned again is queued by a tick.
		await tick();
		Object.assign(judge, before);
		done();
	};
	const act = async (input: Parameters<typeof f.act>[0]) => {
		try {
			return await f.act(input);
		} catch (error) {
			// The app takes no new action while an Edit is half done: Retry it first.
			if (!String(error).includes("memory_action_pending")) throw error;
			judge.down = false;
			await settle();
			return null;
		}
	};

	const chats: Array<{ id: string; values: string[] }> = [];
	let count = 0;
	const learn = async (wait = false, at?: Date) => {
		const said = words();
		const when =
			at ??
			pick([
				new Date("2026-11-05"),
				LATE,
				NEWER,
				new Date(Date.now() + 86_400_000),
			]);
		const values = said.map(({ value }) => value);
		person.say(values);
		log.push(
			`learn ${textOf(said)} (${when.toISOString()})${wait ? " waits" : ""}`,
		);
		judge.down = chance(0.1);
		const chat = await f.say(
			`chat-${++count}`,
			textOf(said),
			when,
			undefined,
			wait,
		);
		judge.down = false;
		if (chat.job()?.status === "succeeded")
			person.learned(values, when.getTime(), observed());
		chats.push({ id: chat.source.id, values });
		return chat;
	};
	/**
	 * Every message has those before it as its context, and is learned again
	 * when what it was learned with is taken away: in half the histories from
	 * the first, in the others from when the clock moved on.
	 */
	const inThePast = chance(0.5);
	/** The conversation's last message: what it says, and its id. */
	let message: {
		id: string;
		said: Array<{ value: string; text: string }>;
	} | null = null;
	const write = async (
		said: Array<{ value: string; text: string }>,
		replaces = message?.id,
	) => {
		const id = `message-${++count}`;
		const kept = new Set(said.map(({ value }) => value));
		log.push(`write ${id}: ${textOf(said)}, replaces ${replaces ?? "nothing"}`);
		// Sent again in the same words it changes nothing, an Edit's card least.
		if (replaces && message && textOf(message.said) !== textOf(said))
			person.reword(
				message.said.map(({ value }) => value),
				[...kept],
			);
		person.say([...kept]);
		await c.write(id, textOf(said), replaces);
		if (inThePast) saidAgo(c, id, 600 - count);
		message = { id, said };
	};
	const steps: Record<string, () => Promise<void>> = {
		learn: async () => void (await learn()),
		forget: async () => {
			if (!chats.length) return;
			const [chat] = chats.splice(chats.indexOf(pick(chats)), 1);
			if (chance(0.5)) await learn(true);
			log.push(`forget ${chat.values}`);
			person.forget(chat.values);
			deleted = true;
			await f.forget(chat.id);
		},
		add: async () => {
			const said = something();
			log.push(`note ${said.text}`);
			const operation = await act({ kind: "add", text: said.text });
			if (operation) {
				person.say([said.value]);
				notes.push({ id: operation.id, value: said.value });
			}
		},
		change: async () => {
			const row = pick(rows());
			if (!row) return;
			judge.down = chance(0.12);
			judge.refuses = chance(0.12);
			const values = valuesIn(row.text);
			// An edited entry goes on holding what it held.
			const unsaid = [
				...c.behind(row.text),
				...person.edits.flatMap((edit) =>
					edit.text === row.text ? edit.unsaid : [],
				),
			].filter((value) => !values.includes(value));
			const how = pick([
				"remove",
				"replace",
				"correct one",
				"reword",
				"add one",
				"add two",
				"take one away",
				"swap one and add",
			] as const);
			if (how === "remove" || (how === "take one away" && values.length < 2)) {
				log.push(`remove ${row.text}${judge.down ? ", down" : ""}`);
				c.watchRefusals();
				if (await act({ kind: "remove", rowId: row.id }))
					person.remove(values, unsaid);
				// A refused Remove goes on holding the message that was rebuilt for it.
				if (c.besideRefused.size && message)
					person.doubt(message.said.map(({ value }) => value));
			} else {
				const parts = values.map((value) => c.say(value));
				const instead = () => claim(c.things.get(values[0]) ?? null).text;
				const text = {
					replace: () => [instead()],
					"correct one": () => [instead(), ...parts.slice(1)],
					reword: () => values.map((value) => c.say(value, true)),
					"add one": () => [...parts, claim(null).text],
					"add two": () => [...parts, claim("lamp").text, claim(null).text],
					"take one away": () => parts.slice(1),
					"swap one and add": () => [
						instead(),
						...parts.slice(1),
						claim(null).text,
					],
				}
					[how]()
					.join("; ");
				if (!values.length || text === row.text) return;
				const now = valuesIn(text);
				log.push(
					`${how} ${row.text} to ${text}${judge.down ? ", down" : ""}${judge.refuses ? ", refused" : ""}`,
				);
				const taken = values.filter((value) => !now.includes(value));
				const cut = [...f.hindsight.facts.values()]
					.map((fact) => valuesIn(fact.text))
					.filter((learned) => learned.some((value) => taken.includes(value)))
					.flat();
				const operation = await act({ kind: "edit", rowId: row.id, text });
				if (operation) {
					const edit: MadeEdit = {
						id: operation.id,
						how,
						text,
						added: now.filter((value) => !values.includes(value)),
						kept: now.filter((value) => values.includes(value)),
						taken,
						cut: now.filter((value) => cut.includes(value)),
						before: values,
						at: Date.now(),
						asked: c.answers.length,
						unsaid,
						learnedAs: [...f.hindsight.facts.values()]
							.map((fact) => fact.text)
							.filter((learned) =>
								valuesIn(learned).some(
									(value) =>
										[...now, ...unsaid].includes(value) && !cut.includes(value),
								),
							),
						replaced: new Set(),
						mayBeRefused: judge.down || judge.refuses,
						state: "asked",
					};
					person.edit(edit);
				}
			}
			judge.down = false;
			judge.refuses = false;
		},
		send: async () => {
			c.watchRefusals();
			if (chance(0.6)) await learn(true);
			// Several others publish between a message and the next version of it.
			if (chance(0.3)) for (const _ of [1, 2]) await learn(true);
			const old = message?.said ?? [];
			const how = message
				? pick(["new", "unchanged", "changed", "partly"])
				: "new";
			judge.refuses = chance(0.15);
			const before = new Set(old.map(({ value }) => value));
			const grouped = rows()
				.map(({ text }) => [...valuesIn(text), ...c.behind(text)])
				.filter((held) => held.some((value) => before.has(value)))
				.flat();
			if (how === "new") await write(words(), "");
			else if (how === "unchanged") await write(old);
			else if (how === "changed") await write(words());
			else await write([...old.slice(0, 1), something()]);
			await f.drain();
			// What stood in one entry with a changed text stays out with it when the
			// change is refused: its wording could still say what is gone.
			if (old.length && how !== "new" && c.besideRefused.size)
				person.doubt([...grouped, ...c.besideRefused]);
			judge.refuses = false;
		},
		unsend: async () => {
			if (!message) return;
			log.push(`delete ${message.id}`);
			const { revokeDeletedMemoryMessages } = await import("./chat-delivery");
			if (chance(0.4)) {
				// The app stopped between the two: the message is gone, and other
				// chats are learned before it is withdrawn.
				person.vanish(message.said.map(({ value }) => value));
				// The rows alone: `deleteMessages` withdraws in the same breath.
				f.db
					.delete(f.s.messages)
					.where(inArray(f.s.messages.id, [message.id, `${message.id}-reply`]))
					.run();
				const edited = person.editedValues();
				if (edited.length && chance(0.7))
					c.join(
						message.said.map(({ value }) => value),
						edited,
					);
				await learn();
				await verify();
			}
			person.forget(message.said.map(({ value }) => value));
			deleted = true;
			await revokeDeletedMemoryMessages([message.id]);
			await deleteMessages([message.id, `${message.id}-reply`]);
			message = null;
			await f.drain();
		},
	};
	return { log, verify, settle, steps, learn, jobs, chance, pick };
}

it.each(SEEDS)(
	"keeps its promises through a random history (%i)",
	async (seed) => {
		vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
		const { log, verify, settle, steps, learn, jobs, chance, pick } =
			await history(seed);
		try {
			for (let step = 0; step < STEPS; step++) {
				await steps[
					pick([
						"learn",
						"learn",
						"forget",
						"add",
						"change",
						"change",
						"change",
						"send",
						"send",
						"unsend",
					])
				]();
				await verify();
				if (jobs().length && chance(0.4)) {
					await settle();
					await verify();
				}
			}
			// Once Hindsight shows every fact somewhere and everything was retried,
			// one more chat is learned and the page shows all that is still wanted.
			await settle(true);
			const last = await learn(false, new Date(Date.now() + 86_400_000));
			expect(last.job()).toMatchObject({ status: "succeeded" });
			await verify(true);
		} catch (error) {
			console.error(`seed ${seed}\n${log.join("\n")}`);
			throw error;
		}
	},
	60_000,
);
