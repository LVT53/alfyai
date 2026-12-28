import { editedMemoryChat } from "./edited-memory";

/**
 * The parts of a random history that decide nothing about what is right: a
 * Hindsight that regroups and words its observations at random, and a judge
 * that answers truly, or vaguely, from the texts it is given. Everything the
 * person says is told apart by a word of its own ("The kayak is fizelum"), so
 * that any text can be asked what it says (`valuesIn`), however it is worded.
 */

/** mulberry32: the same history for the same seed. */
export function randomness(seed: number) {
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

const SYLLABLES = "bdfgklmnprstvz"
	.split("")
	.flatMap((consonant) => ["a", "e", "i", "o"].map((v) => consonant + v));

/** What a value is about; a thing has one value at a time, a possession is one of many. */
type Thing = string | null;

type Payload = Record<string, unknown> & {
	displayed_before?: string;
	user_saved_after?: string;
	edit_plan?: { forget: string[]; replace: string[] };
	facts?: Array<{ id: string; text: string }>;
	chronological_changes?: Array<{ before: string; after: string }>;
	original_facts?: Array<{ id: string; text: string }>;
	proposed_facts?: Array<{ id: string; text: string }>;
	displayed_observations?: Array<{ text: string }>;
	previous_displayed_observations?: Array<{ text: string }>;
	saved_memory?: string;
	saved_facts?: Array<{ id: string; text: string }>;
	learned_facts?: Array<{ id: string; text: string }>;
	newer_message?: { text: string } | string;
	older_message?: { text: string };
	earlier_messages?: string[];
	still_remembered?: string[];
	entry_facts?: Array<{ id: string; text: string }>;
};

/** What the judge was asked about the person's Edits and Removes, and answered. */
export type Answer =
	/** One fact of an Edit beside a newer message. */
	| { about: "newer"; saved: string; said: string; replaces: boolean }
	| { about: "older"; saved: string; factTexts: string[]; corrected: string[] }
	/** What each fact left out says, and what of it was taken away. */
	| {
			about: "taken away";
			isVague: boolean;
			leftOut: Array<{ said: string[]; taken: string[] }>;
	  };

export async function randomAccount(
	h: Parameters<typeof editedMemoryChat>[0],
	{ chance, pick }: ReturnType<typeof randomness>,
) {
	const chat = await editedMemoryChat(h);
	const { f } = chat;
	const things = new Map<string, Thing>([
		["garden", null],
		["purple", "kayak"],
	]);
	const valuesIn = (text: string) =>
		text.split(/[^a-z]+/i).filter((part) => things.has(part));
	/** A new thing to say, in the person's words. */
	const claim = (thing: Thing) => {
		const index = things.size;
		const value = `${SYLLABLES[index % 56]}${SYLLABLES[(index * 5 + 3) % 56]}lum`;
		things.set(value, thing);
		return {
			value,
			text: thing ? `The ${thing} is ${value}` : `Owns a ${value}`,
		};
	};
	/** A thing said before, in the person's words or in others of theirs. */
	const say = (value: string, otherwise = false) => {
		const thing = things.get(value);
		if (otherwise)
			return thing ? `My ${thing} is a ${value} one` : `Has got a ${value}`;
		return thing ? `The ${thing} is ${value}` : `Owns a ${value}`;
	};
	/** The same in Hindsight's words. */
	const learnedAs = (value: string) => {
		const thing = things.get(value);
		return thing
			? pick([
					`The ${thing} is ${value}`,
					`The user's ${thing} is ${value}`,
					`${value} is the ${thing} they have`,
				])
			: // The last one in words of its own, so that nobody can tell a card says it.
				pick([
					`Owns a ${value}`,
					`The user has a ${value}`,
					`The person was given a ${value}`,
				]);
	};

	/** The values each observation held at some time since `watchRefusals`. */
	let together: Array<Set<string>> = [];
	/** The same, since the last page was read. */
	let sincePage: Array<Set<string>> = [];
	const held = () =>
		hindsight.observations.map(
			({ facts }) => new Set(facts.flatMap((id) => valuesIn(factText(id)))),
		);
	const note = () => {
		together.push(...held());
		sincePage.push(...held());
	};

	/** Steady: one observation a fact, in the fact's own words. */
	let steady = false;
	let made = 0;
	const { hindsight } = f;
	const factText = (id: string) => hindsight.facts.get(id)?.text ?? "";
	/** All that an observation of these words has held, said or not. */
	const behind = new Map<string, Set<string>>();
	/** The same, one set for each observation that had these words. */
	const versions = new Map<string, Array<Set<string>>>();
	/** What Hindsight showed at every moment since `watchShown`. */
	let steadilyShown: Set<string> | null = null;
	const observe = (facts: string[]) => {
		// Now and then it forgets to say one of them, or says an old one as current.
		const text =
			steady || chance(0.75)
				? facts.map(factText).join("; ")
				: factText(pick(facts));
		versions.set(text, [
			...(versions.get(text) ?? []),
			new Set(facts.flatMap((id) => valuesIn(factText(id)))),
		]);
		behind.set(
			text,
			new Set([
				...(behind.get(text) ?? []),
				...facts.flatMap((id) => valuesIn(factText(id))),
			]),
		);
		return { id: `seen-${++made}`, facts, text };
	};
	/** What Hindsight makes of one fact: an entry, or one for each thing it says. */
	const observeOne = (id: string) => {
		const parts = factText(id).split("; ");
		if (parts.length < 2 || chance(0.5)) return [observe([id])];
		return parts.map((text) => {
			const all = new Set(valuesIn(factText(id)));
			versions.set(text, [...(versions.get(text) ?? []), all]);
			behind.set(text, new Set([...(behind.get(text) ?? []), ...all]));
			return { id: `seen-${++made}`, facts: [id], text };
		});
	};
	const shownNow = () =>
		new Set(
			hindsight.observations.flatMap(({ facts }) =>
				facts.flatMap((id) => valuesIn(factText(id))),
			),
		);
	const keepSteadilyShown = () => {
		const now = shownNow();
		steadilyShown = new Set(
			[...(steadilyShown ?? now)].filter((value) => now.has(value)),
		);
	};
	const consolidate = () => {
		const kept = hindsight.observations.filter(
			({ facts }) =>
				facts.every((id) => hindsight.facts.has(id)) && (steady || chance(0.7)),
		);
		const seen = new Set(kept.flatMap(({ facts }) => facts));
		for (const id of hindsight.facts.keys()) {
			if ((seen.has(id) && !chance(0.1)) || (!steady && chance(0.1))) continue;
			if (steady && seen.has(id)) continue;
			const joined = steady || !kept.length || chance(0.5) ? null : pick(kept);
			// Joined into one, or cited by another besides.
			if (joined && chance(0.8)) kept.splice(kept.indexOf(joined), 1);
			kept.push(
				...(joined
					? [observe([...new Set([...joined.facts, id])])]
					: observeOne(id)),
			);
		}
		hindsight.observations = kept;
		note();
		keepSteadilyShown();
	};
	const settle = (forGood: boolean) => {
		steady = true;
		hindsight.observations = [...hindsight.facts.keys()].map((id) =>
			observe([id]),
		);
		return () => {
			steady = forGood;
		};
	};

	let taught = 0;
	/** How many times Hindsight was taught each value. */
	const lessons = new Map<string, number>();
	/** What a document teaches: a fact a value, or two values in one. */
	const teach = (item: {
		document_id: string;
		content: string;
		timestamp: string;
	}) => {
		const typed = item.content.startsWith("{")
			? (JSON.parse(item.content) as { before: string; after: string })
			: { before: "", after: item.content };
		const known = new Set(valuesIn(typed.before));
		const values = [...new Set(valuesIn(typed.after))].filter(
			(value) => !known.has(value),
		);
		while (values.length) {
			const together = values.splice(
				0,
				values.length > 1 && chance(0.3) ? 2 : 1,
			);
			for (const value of together)
				lessons.set(value, (lessons.get(value) ?? 0) + 1);
			hindsight.facts.set(`fact-${++taught}`, {
				text: together.map(learnedAs).join("; "),
				document: item.document_id,
				at: item.timestamp,
			});
		}
	};
	const native = f.fetcher.getMockImplementation();
	if (!native) throw Error("missing fake Hindsight");
	f.fetcher.mockImplementation(async (url, init) => {
		const path = String(url);
		if (path.endsWith("/memories/recall")) {
			const results = [...hindsight.observations]
				.sort(() => (chance(0.5) ? 1 : -1))
				.map(({ id, text, facts }) => ({
					id,
					text,
					type: "observation",
					source_fact_ids: facts,
				}));
			return new Response(JSON.stringify({ results }));
		}
		const writes = init?.method === "POST" && path.endsWith("/memories");
		if (writes) {
			const [item] = JSON.parse(String(init?.body)).items;
			hindsight.learns.set(item.document_id, () => teach(item));
		}
		if (init?.method === "DELETE") hindsight.learns.clear();
		const response = await native(url, init);
		if (writes) hindsight.learns.clear();
		if (writes || ["PATCH", "DELETE"].includes(init?.method ?? ""))
			consolidate();
		return response;
	});

	const answers: Answer[] = [];
	/** Everything the judge was sent, in order. */
	const payloads: string[] = [];
	const judge = { down: false, vague: 0, refuses: false };
	/**
	 * Changes, by what they were to say, that the judge refuses since Hindsight no
	 * longer says something else the page showed: that would be lost with them.
	 * Not so for what a fact says that the Edit itself changed.
	 */
	const unsaidBeside = new Set<string>();
	/** What an observation held at some time with something a refused change was about. */
	const besideRefused = new Set<string>();
	/** What the judge would not say whether an Edit's text says it. */
	const unclear = new Set<string>();
	const all = (rows?: Array<{ text: string }>) =>
		new Set((rows ?? []).flatMap(({ text }) => valuesIn(text)));
	const without = (from: Iterable<string>, taken: ReadonlySet<string>) =>
		[...from].filter((value) => !taken.has(value));
	/** Whether one text gives a thing another value than the other does. */
	const contradicts = (saved: string, said: string) => {
		const other = valuesIn(said);
		return valuesIn(saved).some((value) =>
			other.some(
				(now) =>
					now !== value &&
					things.get(now) !== null &&
					things.get(now) === things.get(value) &&
					!valuesIn(saved).includes(now) &&
					!other.includes(value),
			),
		);
	};
	const textOf = (said: Payload["newer_message"]) =>
		typeof said === "string" ? said : (said?.text ?? "");

	/** What stood together with something of a text whose change is refused. */
	const goesWith = (before: ReadonlySet<string>) => {
		for (const held of [before, ...together])
			if ([...held].some((value) => before.has(value)))
				for (const value of held) besideRefused.add(value);
	};
	const question = (payload: Payload): unknown => {
		const vague = chance(judge.vague);
		if (payload.still_remembered) {
			const kept = new Set(payload.still_remembered.flatMap(valuesIn));
			const taken = new Set(
				(payload.earlier_messages ?? [])
					.flatMap(valuesIn)
					.filter((value) => !kept.has(value)),
			);
			const facts = payload.proposed_facts ?? [];
			const repeated = facts.filter(({ text }) =>
				valuesIn(text).some((value) => taken.has(value)),
			);
			answers.push({
				about: "taken away",
				isVague: vague,
				leftOut: (vague ? facts : repeated).map(({ text }) => ({
					said: valuesIn(text),
					taken: valuesIn(text).filter((value) => taken.has(value)),
				})),
			});
			// Unclear is no for all of them, so the change can be refused.
			if (vague)
				goesWith(new Set((payload.earlier_messages ?? []).flatMap(valuesIn)));
			return {
				repeated_fact_ids: repeated.map(({ id }) => id),
				unclear: vague,
			};
		}
		const saved = payload.saved_memory ?? "";
		const facts = payload.learned_facts ?? [];
		if (payload.newer_message) {
			const said = textOf(payload.newer_message);
			const asked = (payload.saved_facts ?? []).map((fact) => ({
				...fact,
				replaces: !vague && contradicts(fact.text, said),
			}));
			for (const { text, replaces } of asked)
				answers.push({ about: "newer", saved: text, said, replaces });
			if (vague && chance(0.5))
				return { replaced: asked.map(({ id }) => ({ id })) };
			return {
				replaced: asked
					.filter(({ replaces }) => replaces)
					.map(({ id, text }) => ({ id, saved_value: text, new_value: said })),
			};
		}
		const corrected = vague
			? []
			: facts.filter(({ text }) => contradicts(saved, text));
		answers.push({
			about: "older",
			saved,
			factTexts: facts.map(({ text }) => text),
			corrected: corrected.map(({ text }) => text),
		});
		return {
			answers: facts.map(({ id }) => ({
				id,
				relation: vague
					? "unclear"
					: corrected.some((fact) => fact.id === id)
						? "corrected_value"
						: "both_true",
			})),
		};
	};

	const review = (payload: Payload) => {
		const last = payload.chronological_changes?.at(-1);
		const before = new Set(
			valuesIn(last?.before ?? payload.displayed_before ?? ""),
		);
		const after = new Set(
			valuesIn(last?.after ?? payload.user_saved_after ?? ""),
		);
		const plan = payload.edit_plan;
		const changes =
			!!last || !plan || plan.forget.length > 0 || plan.replace.length > 0;
		const gone = new Set(changes ? without(before, after) : []);
		const added = changes ? without(after, before) : [];
		const proposed = all(payload.proposed_facts);
		const displayed = all(payload.displayed_observations);
		const lost = payload.displayed_observations
			? [...all(payload.previous_displayed_observations)].filter(
					(value) =>
						!displayed.has(value) && !gone.has(value) && proposed.has(value),
				)
			: [];
		const originals = new Map(
			payload.original_facts?.map(({ id, text }) => [id, text]),
		);
		const changed = all(
			payload.proposed_facts?.filter(
				({ id, text }) => originals.has(id) && originals.get(id) !== text,
			),
		);
		if (
			lost.length &&
			!lost.some((value) => before.has(value) || changed.has(value))
		)
			unsaidBeside.add(payload.user_saved_after ?? "");
		const holds =
			!lost.length &&
			(payload.displayed_observations
				? [...added].every((value) => displayed.has(value)) &&
					![...gone].some((value) => displayed.has(value))
				: true) &&
			![...gone].some((value) => proposed.has(value)) &&
			(last ||
				payload.displayed_observations ||
				without(all(payload.original_facts), gone).every((value) =>
					proposed.has(value),
				));
		if (holds && !judge.refuses) return { valid: true, issues: [] };
		goesWith(before);
		return { valid: false, issues: ["refused"] };
	};
	f.model.mockImplementation(async (_prompt, input) => {
		payloads.push(JSON.stringify(input));
		if (judge.down) throw Error("down");
		const payload = input as Payload;
		if (payload.saved_memory || payload.still_remembered)
			return question(payload);
		const before = new Set(valuesIn(payload.displayed_before ?? ""));
		const after = new Set(valuesIn(payload.user_saved_after ?? ""));
		if (!payload.edit_plan && !payload.chronological_changes) {
			// Of a fact it is vague about it says nothing, or both.
			const [said, unsaid]: string[][] = [[], []];
			for (const { id, text } of payload.entry_facts ?? []) {
				const isSaid = valuesIn(text).every((value) => after.has(value));
				const [clear, contrary] = isSaid ? [said, unsaid] : [unsaid, said];
				if (!chance(judge.vague)) {
					clear.push(id);
					continue;
				}
				for (const value of valuesIn(text)) unclear.add(value);
				if (chance(0.5)) {
					clear.push(id);
					contrary.push(id);
				}
			}
			return {
				forget: without(before, after),
				replace: without(after, before),
				preserve: without(before, new Set(without(before, after))),
				...(payload.entry_facts && { fully_said: said, not_said: unsaid }),
			};
		}
		if (!payload.facts) {
			const verdict = review(payload);
			const originals = new Map(
				payload.original_facts?.map(({ id, text }) => [id, text]),
			);
			return {
				...verdict,
				// Whatever a removal left of a fact, that fact still says.
				...(payload.earlier_preserved_facts
					? {
							changed_proposal_origins: (payload.proposed_facts ?? [])
								.filter(
									({ id, text }) =>
										originals.has(id) && originals.get(id) !== text,
								)
								.map(({ id, text }) => ({
									id,
									relation: text ? "same_source" : "empty",
									supporting_fact_ids: text ? [id] : [],
								})),
						}
					: {}),
			};
		}
		// Now and then it overlooks something at first, and mends it once told.
		if (!payload.repair_issues && chance(0.15))
			return {
				facts: payload.facts.map(({ id, text }) => ({
					id,
					text: chance(0.5) ? text : text.split("; ").slice(1).join("; "),
				})),
			};
		// Each fact without what the person took away; one that says nothing else goes.
		return {
			facts: payload.facts.map(({ id, text }) => ({
				id,
				text: text
					.split("; ")
					.filter(
						(part) =>
							!valuesIn(part).some(
								(value) => before.has(value) && !after.has(value),
							),
					)
					.join("; "),
			})),
		};
	});
	return {
		...chat,
		things,
		valuesIn,
		claim,
		say,
		answers,
		payloads,
		judge,
		settle,
		besideRefused,
		unclear,
		unsaidBeside,
		lessons: (value: string) => lessons.get(value) ?? 0,
		/** Once, before the action's write number `count` reaches Hindsight. */
		whileActing: (count: number, then: () => Promise<unknown>) => {
			const reaching = f.fetcher.getMockImplementation();
			let left = count;
			f.fetcher.mockImplementation(async (url, init) => {
				const isActing =
					["POST", "PATCH", "DELETE"].includes(init?.method ?? "") &&
					!String(url).endsWith("/recall") &&
					f.db
						.select()
						.from(f.s.memoryDeliveryJobs)
						.all()
						.some(
							({ status, kind }) => status === "running" && kind === "action",
						);
				if (isActing && --left === 0) await then();
				return (await reaching?.(url, init)) ?? new Response("{}");
			});
			return () => {
				if (reaching) f.fetcher.mockImplementation(reaching);
				return left <= 0;
			};
		},
		/** From here on, what a refusal takes along is told anew. */
		watchRefusals: () => {
			besideRefused.clear();
			together = [];
			note();
		},
		/** Hindsight puts what says one of these values into an entry of one of the others. */
		join: (values: string[], others: string[]) => {
			const about = (wanted: string[]) =>
				[...hindsight.facts.keys()].filter((id) =>
					valuesIn(factText(id)).some((value) => wanted.includes(value)),
				);
			const [joining, joined] = [about(values), about(others)];
			if (!joining.length || !joined.length) return;
			const facts = new Set([...joining, pick(joined)]);
			hindsight.observations = [
				...hindsight.observations.filter(
					(row) => !row.facts.some((id) => facts.has(id)),
				),
				observe([...facts]),
			];
			note();
			keepSteadilyShown();
		},
		/** What Hindsight showed all the time since this was last asked. */
		steadilyShown: () => {
			keepSteadilyShown();
			const values = steadilyShown ?? new Set<string>();
			steadilyShown = shownNow();
			return values;
		},
		/** What each observation held at some time since this was last asked. */
		heldSincePage: () => {
			const groups = [...sincePage, ...held()];
			sincePage = held();
			return groups;
		},
		/** What each observation of these words rested on, one set for each. */
		versions: (text: string) => versions.get(text) ?? [],
		/** What an entry of these words may hold besides, unsaid. */
		behind: (text: string) => [...(behind.get(text) ?? [])],
	};
}
