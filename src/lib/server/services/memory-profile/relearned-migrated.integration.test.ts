import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { everyReader, thatSay } from "./testing/memory-readers";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

// What the person had removed before Hindsight is a page change like any other:
// `migration.ts` writes it down as a `migration_remove`, or a `migration_edit`,
// which names the messages it rests on. It has no job of its own, and is done
// when those messages are learned. Learned again, they must not bring it back.

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-relearned-migrated");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.doUnmock("./relearned-facts");
	vi.restoreAllMocks();
	h.cleanup();
});

const RULES = ["ask", "accepted_words_only"] as const;
type Rule = (typeof RULES)[number];
const HOUR = 3_600_000;
const REPLAY = "11111111-1111-4111-8111-111111111111";

const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()].flatMap(({ text }) => c.valuesIn(text));
const versionsOf = (c: SteadyAccount, messageId: string) =>
	c.f.db
		.select()
		.from(c.f.s.memorySourceRevisions)
		.where(eq(c.f.s.memorySourceRevisions.messageId, messageId))
		.all();

/** A message from before Hindsight, which only the migration records. */
function oldMessage(c: SteadyAccount, id: string, said: string[], ago: number) {
	const { db, s } = c.f;
	const createdAt = new Date(Date.now() - ago * HOUR);
	for (const [role, content, own] of [
		["user", said.map((value) => `Owns a ${value}`).join(". "), id],
		["assistant", "Understood.", `${id}-reply`],
	] as const)
		db.insert(s.messages)
			.values({
				id: own,
				conversationId: "boat-chat",
				role,
				content,
				messageSequence: 1000 - ago * 10 + (role === "user" ? 0 : 1),
				createdAt,
			})
			.run();
}

/** An entry of the memory before Hindsight: removed by the person, or written by them. */
function oldEntry(
	c: SteadyAccount,
	value: string,
	is: "removed" | "written",
	from = "",
	statement = `Owns a ${value}`,
) {
	const { db, s } = c.f;
	const at = new Date(Date.now() - HOUR);
	db.insert(s.memoryProjectionState)
		.values({ id: "projection", userId: h.userId, resetGeneration: 0 })
		.onConflictDoNothing()
		.run();
	db.insert(s.memoryProfileItems)
		.values({
			id: `old-${value}`,
			userId: h.userId,
			projectionStateId: "projection",
			itemKey: value,
			category: "about_you",
			statement,
			updatedAt: at,
			...(is === "removed"
				? { status: "suppressed", suppressedAt: at }
				: { status: "active", metadataJson: '{"origin":"user_authored"}' }),
		})
		.run();
	if (is === "removed")
		db.insert(s.memoryProfileItemProvenance)
			.values({
				id: `from-${value}`,
				userId: h.userId,
				itemId: `old-${value}`,
				sourceType: "conversation",
				sourceId: from,
				label: "Chat",
			})
			.run();
}

/** From now on Hindsight words anew what it learns. */
function rewords(c: SteadyAccount) {
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const before = new Set(c.f.hindsight.facts.keys());
		const response = (await native?.(url, init)) ?? new Response("{}");
		if (init?.method === "POST" && String(url).endsWith("/memories"))
			for (const [id, fact] of c.f.hindsight.facts) {
				if (before.has(id)) continue;
				fact.text = fact.text.replace(
					/Owns a (\w+)/g,
					"There is a $1 among their things",
				);
				for (const row of c.f.hindsight.observations)
					if (row.facts.includes(id)) row.text = fact.text;
			}
		return response;
	});
}

/** An operator approves looking for what was removed in every older message. */
async function lookEverywhere() {
	const { createHash } = await import("node:crypto");
	const { approveUnlocatedMemoryCuration, inspectMemoryMigration } =
		await import("./migration");
	const { latestManifest } = await import("./migration-progress");
	const manifest = latestManifest(h.userId);
	await approveUnlocatedMemoryCuration(h.userId, {
		manifestId: manifest?.id ?? "",
		manifestHash: createHash("sha256")
			.update(manifest?.manifestJson ?? "")
			.digest("hex"),
		actionIds: inspectMemoryMigration(h.userId)
			.actions.filter(({ kind }) => kind === "remove")
			.map(({ id }) => id),
	});
}

/**
 * "mug" was removed before Hindsight, from a chat that also said "bell" and
 * "lamp", and "drum" is a note of the person's. `learned`: the migration is done.
 * Not `isLocated`: nobody knows any more which chat it came from, and each older
 * message has a `migration_remove` of its own that names it alone.
 */
async function migrated(rule: Rule, { learned = true, isLocated = true } = {}) {
	vi.doMock("./relearned-facts", async (original) => ({
		...(await original<typeof import("./relearned-facts")>()),
		RELEARNED_FACTS: rule,
	}));
	const c = await steadyAccount(h);
	await c.send("zero", ["bell"]);
	oldMessage(c, "one", ["mug", "lamp"], isLocated ? 3 : 24 * 365 * 5);
	if (isLocated) oldEntry(c, "mug", "removed", "boat-chat");
	// A message with the very words of such a removal is never learned at all.
	else oldEntry(c, "mug", "removed", "chat-that-is-gone", "Has got a mug");
	oldEntry(c, "drum", "written");
	const { prepareMemoryMigration } = await import("./migration");
	const authority = (is: "preparing" | "hindsight") =>
		c.f.db.update(c.f.s.memoryAccounts).set({ authority: is }).run();
	// It can only be approved while the account is still being prepared.
	if (!isLocated) authority("preparing");
	await prepareMemoryMigration(h.userId);
	if (!isLocated) {
		await lookEverywhere();
		await prepareMemoryMigration(h.userId);
	}
	const rows = c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.where(eq(c.f.s.memoryActions.kind, "migration_remove"))
		.all();
	const one = versionsOf(c, "one")[0].id;
	const named = rows.filter(({ intentJson }) => intentJson?.includes(one));
	expect(named).toHaveLength(1);
	expect(JSON.parse(named[0].intentJson ?? "{}")).toMatchObject({
		before: isLocated ? "Owns a mug" : "Has got a mug",
		facts: [],
		sourceIds: isLocated ? [versionsOf(c, "zero")[0].id, one] : [one],
	});
	if (learned) {
		await c.f.drain();
		if (!isLocated) authority("hindsight");
		expect(c.jobs()).toEqual([]);
		expect(c.page()).toEqual(["bell", "drum", "lamp"]);
		// As on production: it waits for nothing, and is never marked as done.
		expect(
			c.f.db.select().from(c.f.s.memoryActions).all().at(-1),
		).toMatchObject({ kind: "migration_remove", cleanupPending: true });
	}
	return c;
}

const WAYS = {
	"changed, and refused as a change": async (c: SteadyAccount) => {
		c.refuseResult.on = true;
		await c.send("one-now", ["mug", "lamp", "rug"], "one");
		expect(c.refuseResult.asked).toBeGreaterThan(0);
		c.refuseResult.on = false;
		return ["rug"];
	},
	"changed, and accepted": async (c: SteadyAccount) => {
		await c.send("one-now", ["mug", "lamp", "rug"], "one");
		return ["rug"];
	},
	"by the repair of another Remove": async (c: SteadyAccount) => {
		await c.change("remove", "bell");
		return [];
	},
	"by the way out of another Remove": async (c: SteadyAccount) => {
		const { NativeMemoryError } = await import("./contracts");
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const action = c.f.db
				.select()
				.from(c.f.s.memoryActions)
				.all()
				.find(({ kind }) => kind === "remove");
			if (
				action?.cleanupPending &&
				!JSON.parse(action.intentJson ?? "{}").wayOut &&
				init?.method === "PATCH"
			)
				throw new NativeMemoryError("memory_edit_readback_mismatch", false);
			return native?.(url, init) ?? new Response("{}");
		});
		await c.change("remove", "bell");
		return [];
	},
	"recorded once more by itself": async (c: SteadyAccount) => {
		const { recordAnew } = await import("./learn-again");
		const document = versionsOf(c, "one")[0];
		c.f.db.transaction((tx) => recordAnew(tx, [[document]]));
		return [];
	},
} as const;

describe.each(RULES)("by the rule %s", (rule) => {
	describe.each(Object.keys(WAYS) as Array<keyof typeof WAYS>)(
		"a message learned again: %s",
		(way) => {
			it.each(["in the same words", "in new words"])(
				"brings back nothing removed before Hindsight, %s",
				async (words) => {
					const c = await migrated(rule);
					const isNew = words === "in new words";
					if (isNew) rewords(c);
					const versions = versionsOf(c, "one").length;
					const added = await WAYS[way](c);
					await c.wait();
					await c.wait();
					expect(
						versionsOf(c, "one").length + versionsOf(c, "one-now").length,
					).toBeGreaterThan(versions);
					expect(c.jobs()).toEqual([]);
					expect(inHindsight(c)).not.toContain("mug");
					const removed = way.includes("another Remove") ? ["bell"] : [];
					// By the stricter rule an unchanged message keeps only words that
					// were accepted before.
					const unasked =
						rule === "accepted_words_only" && isNew && !added.length
							? ["lamp"]
							: [];
					expect(c.page()).toEqual(
						["bell", "drum", "lamp", ...added]
							.filter((value) => ![...removed, ...unasked].includes(value))
							.sort(),
					);
				},
			);
		},
	);

	it.each([
		"changed, and refused as a change",
		"changed, and accepted",
		"recorded once more by itself",
	] as const)(
		"nor where nobody knows any more which chat it came from: %s",
		async (way) => {
			const c = await migrated(rule, { isLocated: false });
			rewords(c);
			const added = await WAYS[way](c);
			await c.wait();
			await c.wait();
			expect(c.jobs()).toEqual([]);
			expect(inHindsight(c)).not.toContain("mug");
			expect(c.page()).toEqual(
				[
					"bell",
					"drum",
					...(rule === "ask" || added.length ? ["lamp"] : []),
					...added,
				].sort(),
			);
		},
	);

	// So stand many of them on production: learned once, withdrawn since, and
	// still in their chat, where the person can send them again.
	describe.each(["withdrawn", "withdrawn and cleaned up"])("%s", (how) => {
		it.each(
			["sent again unchanged", "changed"].flatMap((sent) =>
				["the same words", "new words"].map((words) => [sent, words] as const),
			),
		)("and %s, in %s: all but what was removed", async (sent, words) => {
			const c = await migrated(rule, { isLocated: false });
			const [one] = versionsOf(c, "one");
			const { revokeMemorySources } = await import("./revisions");
			revokeMemorySources(h.userId, [one.id]);
			if (how.endsWith("cleaned up")) {
				// As `prepareMemoryMigration` queues it.
				const { enqueueMemoryDelivery } = await import("./delivery-job");
				await enqueueMemoryDelivery({
					userId: h.userId,
					bankId: one.bankId,
					epoch: one.epoch,
					kind: "source_cleanup",
					sourceId: one.id,
					requestId: `source-cleanup:${one.id}`,
				});
				await c.f.drain();
				expect(inHindsight(c)).not.toContain("lamp");
			}
			expect(versionsOf(c, "one")[0]).toMatchObject({ state: "revoked" });
			expect(versionsOf(c, "one")[0].acceptedGeneration).toBeTruthy();
			expect(c.page()).toEqual(["bell", "drum"]);
			if (words === "new words") rewords(c);
			const said = ["mug", "lamp", ...(sent === "changed" ? ["rug"] : [])];
			await c.send("one-now", said, "one");
			await c.wait();
			await c.wait();
			expect(c.jobs()).toEqual([]);
			expect(inHindsight(c)).not.toContain("mug");
			const unasked =
				rule === "accepted_words_only" &&
				sent !== "changed" &&
				words === "new words";
			expect(c.page()).toEqual(
				["bell", "drum", ...said.slice(1)]
					.filter((value) => !(unasked && value === "lamp"))
					.sort(),
			);
			// The page and its search, the owner's export, recall and the rest.
			const read = await everyReader(h, c.f, ["bell"]);
			// The detail also quotes the message itself, as it stands in the chat.
			read.details = read.details.replace(/"quote":"[^"]*"/g, "");
			expect(thatSay(read, "mug")).toEqual([]);
			expect(thatSay(read, "lamp").includes("recall")).toBe(!unasked);
		});
	});

	it("a message changed before it was ever learned brings back only the rest", async () => {
		const c = await migrated(rule, { learned: false });
		await c.send("one-now", ["mug", "lamp", "rug"], "one");
		await c.wait();
		// The delivery of the message as it was, which nobody wants any more.
		expect(c.jobs()).toEqual(["source cancelled null"]);
		expect(inHindsight(c)).not.toContain("mug");
		expect(c.page()).toEqual(["bell", "drum", "lamp", "rug"]);
	});

	it("what an Edit of the migration corrected stays corrected", async () => {
		const c = await steadyAccount(h);
		const { memoryTextHash } = await import("./revisions");
		await c.send("one", ["mug", "lamp"]);
		const [said] = versionsOf(c, "one");
		const { db, s, hindsight } = c.f;
		// The row as `prepareMemoryMigration` writes it, and what its replay leaves.
		db.insert(s.memoryActions)
			.values({
				id: "corrected",
				userId: h.userId,
				bankId: said.bankId,
				epoch: said.epoch,
				requestId: REPLAY,
				kind: "migration_edit",
				previousText: "Owns a mug",
				text: "Owns a vase",
				exclusionAcknowledged: true,
				intentJson: JSON.stringify({
					request: {
						kind: "edit",
						text: "Owns a vase",
						requestId: REPLAY,
						ref: {
							scope: { kind: "personal" },
							generation: "migration",
							rowId: "origin",
						},
					},
					outcome: "accepted",
					replayOriginActionId: "origin",
					replayOrder: 1,
					before: "Owns a mug",
					sourceIds: [said.id],
					facts: [],
					plan: {
						forget: ["Owns a mug"],
						replace: ["Owns a vase"],
						preserve: [],
					},
				}),
			})
			.run();
		const facts = JSON.parse(said.acknowledgedFactsJson) as Array<{
			id: string;
			text: string;
		}>;
		const mug = facts.find(({ text }) => text === "Owns a mug");
		const native = hindsight.facts.get(mug?.id ?? "");
		if (!mug || !native) throw Error("nothing says mug");
		mug.text = native.text = "Owns a vase";
		db.update(s.memorySourceRevisions)
			.set({ acknowledgedFactsJson: JSON.stringify(facts) })
			.where(eq(s.memorySourceRevisions.id, said.id))
			.run();
		db.insert(s.memoryRevocations)
			.values({
				id: "revoked",
				userId: h.userId,
				bankId: said.bankId,
				epoch: said.epoch,
				nativeFactId: mug.id,
				nativeTextHash: memoryTextHash("Owns a mug"),
				actionId: "corrected",
			})
			.run();
		rewords(c);
		c.refuseResult.on = true;
		await c.send("one-now", ["mug", "lamp", "rug"], "one");
		c.refuseResult.on = false;
		await c.wait();
		await c.wait();
		expect(c.jobs()).toEqual([]);
		expect(inHindsight(c)).not.toContain("mug");
		expect(c.page()).toEqual(expect.arrayContaining(["lamp", "rug"]));
	});
});

it("a removal of the migration is no work left to do", async () => {
	const c = await migrated("ask");
	const { readMemoryAccountHealth } = await import("./admin-health");
	const { readBankBlockers } = await import("./bank-repair-rules");
	const { readRepairOutlook } = await import("./bank-retry-rules");
	const { deletionsGoingOn } = await import("./deletion-retry");
	const { assertCurationPublication } = await import("./publication");
	const { memoryBankStatus } = await import("./native-read");
	const { touchLanes } = await import("./worker-lanes");
	const { db, s } = c.f;
	const queued = db.select().from(s.memoryDeliveryJobs).all().length;
	// Days of the worker's ticks, then three hours with it there all the time.
	await c.wait();
	await c.wait();
	for (let minute = 0; minute < 180; minute++) {
		vi.setSystemTime(Date.now() + 60_000);
		touchLanes("memory:probe");
	}
	expect(db.select().from(s.memoryDeliveryJobs).all()).toHaveLength(queued);
	expect(readBankBlockers(h.userId)).toEqual([]);
	db.transaction((tx) => {
		expect(readRepairOutlook(tx, h.userId)).toMatchObject({
			retry: [],
			left: [],
			repair: [],
			blockers: [],
			goesOn: [],
		});
		expect([...deletionsGoingOn(tx)]).toEqual([]);
		expect(() => assertCurationPublication(tx, c.f.bank.id, 0)).not.toThrow();
	});
	expect(memoryBankStatus(h.userId, { id: c.f.bank.id, epoch: 0 })).toBe(
		"ready",
	);
	expect(readMemoryAccountHealth(h.userId)?.account).toMatchObject({
		state: "healthy",
		reason: null,
	});
});
