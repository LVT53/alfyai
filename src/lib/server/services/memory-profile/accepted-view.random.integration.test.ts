import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { editedMemoryChat, LATE, NEWER } from "./edited-memory.test-support";

/**
 * What publication promises, whatever Hindsight makes of a bank. Each seed is
 * one account's random history: chats said before and after an edit, edits,
 * notes, removals, some while the model is down, deletions, and a message sent
 * again changed or not, often with another chat waiting to publish in between.
 * After every step Hindsight regroups its observations at random and may word
 * one by any fact in it, or show a fact nowhere.
 */
const SEEDS = Array.from({ length: 10 }, (_, index) => index + 1);
const STEPS = 12;

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-view");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

/** mulberry32: the same history for the same seed. */
function randomness(seed: number) {
	let state = seed;
	const next = () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		chance: (share: number) => next() < share,
		pick: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)],
	};
}

/** Every fact says one thing, in its last word, and no two share that word. */
const SYLLABLES = "bdfgklmnprstvz"
	.split("")
	.flatMap((consonant) => ["a", "e", "i", "o"].map((v) => consonant + v));
const word = (index: number) =>
	`${SYLLABLES[index % 56]}${SYLLABLES[(index * 5 + 3) % 56]}lum`;
const said = (text: string) => text.split(" ").at(-1) ?? "";
const aboutKayak = (text: string) => text.startsWith("The kayak");

type Judged = Record<string, unknown> & {
	facts?: Array<{ id: string }>;
	new_assertion?: { text: string };
	older_assertion?: { text: string };
	displayed_observations?: Array<{ text: string }>;
	previous_displayed_observations?: Array<{ text: string }>;
};

async function history(seed: number) {
	const { chance, pick } = randomness(seed);
	const c = await editedMemoryChat(h);
	const { f } = c;
	const log: string[] = [];
	let words = 0;
	const claim = (kayak: boolean) =>
		`${kayak ? "The kayak is" : "Owns a"} ${word(++words)}`;
	/** Every fact's text, also of facts gone since. */
	const texts = new Map(
		[...f.hindsight.facts].map(([id, { text }]) => [id, text]),
	);
	const wordsIn = (text: string) => {
		const known = new Set([...texts.values()].map(said));
		return text.split(/[^a-z]+/i).filter((part) => known.has(part));
	};

	// What Hindsight makes of its facts whenever it consolidates.
	let steady = false;
	let observed = 0;
	const observe = (facts: string[]) => {
		const own = facts.map((id) => f.hindsight.facts.get(id)?.text ?? "");
		return {
			id: `seen-${++observed}`,
			facts,
			text: chance(0.7) ? own.join("; ") : pick(own),
		};
	};
	const consolidate = () => {
		for (const [id, { text }] of f.hindsight.facts) texts.set(id, text);
		const kept = f.hindsight.observations.filter(
			({ facts }) =>
				facts.every((id) => f.hindsight.facts.has(id)) &&
				(steady || chance(0.75)),
		);
		const seen = new Set(kept.flatMap(({ facts }) => facts));
		for (const id of f.hindsight.facts.keys()) {
			if (seen.has(id) || (!steady && chance(0.1))) continue;
			const joined = steady || !kept.length || chance(0.5) ? null : pick(kept);
			if (joined) kept.splice(kept.indexOf(joined), 1);
			kept.push(observe([...(joined?.facts ?? []), id]));
		}
		f.hindsight.observations = kept;
	};
	const native = f.fetcher.getMockImplementation();
	if (!native) throw Error("missing fake Hindsight");
	f.fetcher.mockImplementation(async (url, init) => {
		const response = await native(url, init);
		if (
			["PATCH", "DELETE"].includes(init?.method ?? "") ||
			(init?.method === "POST" && String(url).endsWith("/memories"))
		)
			consolidate();
		return response;
	});

	// A model that judges truly, unless it is down.
	let down = false;
	let asked: { gone: string[]; added?: string } = { gone: [] };
	f.model.mockImplementation(async (_prompt, input) => {
		if (down) throw Error("down");
		const payload = input as Judged;
		if (!("edit_plan" in payload))
			return {
				forget: asked.added ? [] : asked.gone,
				replace: asked.added ? [asked.added] : [],
				preserve: [],
			};
		if (payload.facts)
			return { facts: payload.facts.map(({ id }) => ({ id, text: "" })) };
		if (!payload.displayed_observations) return { valid: true, issues: [] };
		const shown = payload.displayed_observations.map(({ text }) => text);
		const states = (value: string) =>
			shown.some((text) => wordsIn(text).includes(value));
		const { new_assertion: newer, older_assertion: older } = payload;
		// Putting a refused edit back asks for nothing new.
		const plan = payload.edit_plan as { forget: []; replace: [] };
		const taken = newer || older || plan.forget.length || plan.replace.length;
		const gone = taken ? asked.gone : [];
		const added = taken ? asked.added : undefined;
		// What was shown is still stated, but for what the person took away and
		// what a newer chat about the same thing says instead.
		const kept = (payload.previous_displayed_observations ?? []).every(
			({ text }) =>
				wordsIn(text).every(
					(value) =>
						states(value) ||
						(!newer && !older && gone.includes(value)) ||
						(newer &&
							aboutKayak(text) &&
							aboutKayak(newer.text) &&
							states(said(newer.text))),
				),
		);
		const holds =
			kept &&
			(newer ||
				older ||
				(!gone.some(states) && (!added || states(said(added)))));
		return holds
			? { valid: true, issues: [] }
			: { valid: false, issues: ["refused"] };
	});

	const accepted = () => f.pub.admittedNativeFacts(h.userId, f.bank.id);
	const rows = () =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.map((row) => ({
				id: row.nativeId,
				text: row.text,
				facts: JSON.parse(row.sourceIdsJson) as string[],
			}))
			.sort((a, b) => (a.id < b.id ? -1 : 1));
	const textHashOf = (sourceId: string) =>
		f.db
			.select()
			.from(f.s.memorySourceRevisions)
			.all()
			.find(({ id }) => id === sourceId)?.textHash;
	const edits = () => {
		const facts = accepted();
		const actions = f.db
			.select()
			.from(f.s.memoryActions)
			.all()
			.filter(({ kind }) => kind === "edit")
			.map((action) => ({
				...action,
				intent: JSON.parse(action.intentJson ?? "{}"),
			}))
			.filter(({ intent }) => intent.outcome === "accepted");
		const standing = f.db
			.select()
			.from(f.s.memorySourceRevisions)
			.all()
			.filter(({ state }) => state !== "revoked");
		return actions.flatMap(({ id: actionId, createdAt, intent }) =>
			facts
				.filter(({ source }) => source.eventId === `manual:${actionId}`)
				.map(({ id, text }) => ({
					id,
					text,
					at: createdAt.getTime(),
					replacedBy: standing.filter(
						({ id, textHash, messageId }) =>
							intent.supersededBySourceIds?.includes(id) ||
							// A message sent again unchanged stands for the one it repeats.
							(messageId &&
								intent.supersededBySourceIds?.some(
									(old: string) => textHashOf(old) === textHash,
								)),
					),
				})),
		);
	};

	/**
	 * Hindsight goes back to one observation a fact in the fact's own words, and
	 * the person Retries what ended unfinished.
	 */
	const settle = async (forGood = false) => {
		steady = true;
		f.hindsight.observations = [...f.hindsight.facts.keys()].map((id) =>
			observe([id]),
		);
		const failed = (kind: string) =>
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.all()
				.filter(
					(job) =>
						(job.kind === "action") === (kind === "action") &&
						job.status === "failed" &&
						job.retryable &&
						// A chat refused for what it says stays refused.
						(kind === "action" ||
							job.errorCode !== "memory_dependency_check_rejected"),
				);
		for (let round = 0; round < 3; round++)
			for (const job of failed("action")) {
				const action = f.db
					.select()
					.from(f.s.memoryActions)
					.all()
					.find(({ requestId }) => `action:${requestId}` === job.requestId);
				const intent = JSON.parse(action?.intentJson ?? "{}");
				asked = {
					gone: wordsIn(intent.before ?? ""),
					added: action?.text ?? undefined,
				};
				log.push(`retry ${action?.kind} ${action?.text ?? ""}`);
				await c.retryJob(job.id);
			}
		for (const job of failed("chat")) await c.retryJob(job.id);
		steady = forGood;
	};

	/** The app takes no new action while an Edit is half done: Retry it first. */
	const act = async (input: Parameters<typeof f.act>[0]) => {
		const wanted = { asked, down };
		try {
			await f.act(input);
		} catch (error) {
			if (!String(error).includes("memory_action_pending")) throw error;
			down = false;
			await settle();
			({ asked, down } = wanted);
		}
	};

	/** The facts that shared an observation with one an unfinished Remove took away. */
	const unfinishedRemovals = () =>
		f.db
			.select()
			.from(f.s.memoryActions)
			.all()
			.filter(({ kind }) => kind === "remove")
			.map(({ intentJson }) => JSON.parse(intentJson ?? "{}"))
			.filter(({ outcome }) => outcome !== "accepted")
			.flatMap(({ familyFactIds = [] }): string[] => familyFactIds);

	/** The deliveries that did not succeed. */
	const ended = () =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.filter(({ status }) => status !== "succeeded")
			.map(({ kind, status, errorCode }) => `${kind} ${status} ${errorCode}`)
			.join(", ");

	/** What must never happen, and which accepted facts the page does not show. */
	const verify = (published = false) => {
		const facts = new Map(accepted().map((fact) => [fact.id, fact]));
		const page = rows();
		for (const row of page) {
			// Nothing revoked, refused or unaccepted: every word shown is an accepted fact's.
			const standing = row.facts.map((id) => said(facts.get(id)?.text ?? ""));
			for (const id of row.facts) expect(facts.has(id)).toBe(true);
			for (const value of wordsIn(row.text)) expect(standing).toContain(value);
		}
		const excluded = f.db.transaction((tx) =>
			f.pub.excludedNativeEvidence(tx, f.bank),
		);
		const replaced = new Set<string>();
		for (const edit of edits()) {
			// Grouped with what a Remove that ended unfinished took away: hidden with
			// it at once, and for as long as that Remove holds it. And a deletion
			// puts back what it took along only once the account may publish.
			if (
				excluded.factIds.has(edit.id) ||
				(!published &&
					(unfinishedRemovals().includes(edit.id) ||
						ended().includes("source_cleanup failed")))
			)
				continue;
			type Said = { explicitEditAt: Date | null; assertedAt: Date };
			const isNewer = ({ explicitEditAt, assertedAt }: Said) =>
				(explicitEditAt ?? assertedAt).getTime() > edit.at;
			const saidLater = (id: string) => {
				const source = facts.get(id)?.source;
				return !!source && isNewer(source);
			};
			if (edit.replacedBy.length) {
				for (const source of edit.replacedBy)
					expect(isNewer(source)).toBe(true);
				replaced.add(edit.id);
				continue;
			}
			// An edited value is on the page, unless a newer chat's words replaced it.
			const holding = page.filter((row) => row.facts.includes(edit.id));
			expect(holding.length).toBeGreaterThan(0);
			for (const row of holding)
				expect(
					wordsIn(row.text).some(
						(value) =>
							value === said(edit.text) ||
							row.facts.some(
								(id) => saidLater(id) && said(texts.get(id) ?? "") === value,
							),
					),
				).toBe(true);
		}
		const shown = new Set(page.flatMap((row) => row.facts));
		const cited = new Set(f.hindsight.observations.flatMap((o) => o.facts));
		return [...facts.values()].filter(
			({ id, source }) =>
				!shown.has(id) &&
				// The named rules: a newer chat replaced the edit, a refused Remove
				// or resend holds it back, or Hindsight itself shows it nowhere.
				!replaced.has(id) &&
				!excluded.factIds.has(id) &&
				!excluded.sourceIds.has(source.id) &&
				cited.has(id),
		);
	};

	const chats: string[] = [];
	const learn = async (wait = false, neutral = false) => {
		const text = claim(!neutral && chance(0.5));
		const at = neutral
			? NEWER
			: pick([
					new Date("2026-11-05"),
					LATE,
					NEWER,
					new Date(Date.now() + 86_400_000),
				]);
		const id = `chat-${words}`;
		log.push(
			`learn ${id}: ${text} (${at.toISOString()}) ${wait ? "waits" : ""}`,
		);
		const chat = await f.say(id, text, at, undefined, wait);
		chats.push(chat.source.id);
		return chat;
	};
	let message: string | undefined;
	let written = 0;
	const steps: Record<string, () => Promise<void>> = {
		learn: async () => void (await learn()),
		forget: async () => {
			const [id] = chats.length
				? chats.splice(chats.indexOf(pick(chats)), 1)
				: [];
			if (!id) return;
			if (chance(0.5)) await learn(true);
			log.push(`forget ${id}`);
			await f.forget(id);
		},
		add: async () => {
			const text = claim(chance(0.3));
			asked = { gone: [], added: text };
			await act({ kind: "add", text });
		},
		change: async () => {
			const row = pick(rows());
			if (!row) return;
			down = chance(0.15);
			asked = { gone: wordsIn(row.text) };
			if (chance(0.6)) {
				const text = claim(aboutKayak(row.text));
				asked.added = text;
				log.push(
					`edit ${row.id} (${row.text}) to ${text}${down ? ", down" : ""}`,
				);
				await act({ kind: "edit", rowId: row.id, text });
			} else {
				log.push(`remove ${row.id} (${row.text})${down ? ", down" : ""}`);
				await act({ kind: "remove", rowId: row.id });
			}
			down = false;
		},
		send: async () => {
			const before = message && texts.get(message);
			const text = before && chance(0.5) ? before : claim(chance(0.5));
			if (chance(0.6)) await learn(true);
			if (chance(0.4)) await learn(true);
			asked = {
				gone: before && before !== text ? [said(before)] : [],
				added: text,
			};
			const id = `message-${++written}`;
			log.push(`send ${id}: ${text}, replaces ${message}`);
			await c.write(id, text, message);
			texts.set(id, text);
			message = id;
			await f.drain();
		},
	};
	return {
		log,
		ended,
		verify,
		learn,
		pick,
		steps,
		f,
		settle,
	};
}

it.each(SEEDS)(
	"keeps its promises through a random history (%i)",
	async (seed) => {
		const { log, ended, verify, learn, pick, steps, f, settle } =
			await history(seed);
		try {
			for (let step = 0; step < STEPS; step++) {
				await steps[
					pick(["learn", "learn", "forget", "add", "change", "change", "send"])
				]();
				log.push(`  shown: ${f.shown().join(" | ")}`, `  ended: ${ended()}`);
				verify();
				// An Edit that ended half done holds the account until its Retry.
				if (ended().includes("action failed") && pick([true, false])) {
					await settle();
					log.push(`  shown: ${f.shown().join(" | ")}`, `  ended: ${ended()}`);
					verify();
				}
			}
			// Once Hindsight shows every fact somewhere and one more chat publishes,
			// the page shows every accepted fact too.
			await settle(true);
			const last = await learn(false, true);
			log.push(`  shown: ${f.shown().join(" | ")}`);
			expect(last.job()).toMatchObject({ status: "succeeded" });
			expect(verify(true).map(({ text }) => text)).toEqual([]);
		} catch (error) {
			console.error(`seed ${seed}\n${log.join("\n")}`);
			throw error;
		}
	},
);
