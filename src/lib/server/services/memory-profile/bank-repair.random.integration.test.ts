import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	type Chat,
	repairableAccount,
	status,
} from "./testing/repairable-account";

/**
 * Random histories of a bank: chats that Hindsight or their own check refuses,
 * deletions, Retry and Repair, Memory switched off and on, Clear Memory, two
 * banks, workers that die or come back, Hindsight out of reach, without its
 * model, or failing what it took, in any order. Some quiet days after the last
 * fault every chat is learned, but for one that failed by itself, and every
 * deletion is done. At no time is anything of a deleted chat in Hindsight with
 * nobody at work on it.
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
	h = await bootEngine("memory-bank-repair-random");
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

it.each(SEEDS)(
	"learns what it can and deletes what it must (seed %i)",
	async (seed) => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const f = await repairableAccount(h);
		const actions = await import("./admin-health-actions");
		const random = randomFrom(seed);
		const upTo = (count: number) => Math.floor(random() * count);
		const pick = <T>(list: readonly T[]) => list[upTo(list.length)];
		const wrong: string[] = [];
		let chats: Chat[] = [];
		const withdrawn = new Set<string>();
		const everAccepted = new Set<string>();
		/** Failed at least once by themselves: these may stay unlearned. */
		const ownFault = new Set<string>();
		const { setMemoryEnabled } = await import("./migration-policy");
		const { deletionsGoingOn } = await import("./deletion-retry");
		const { readMemoryHealth } = await import("./admin-health");
		const { clearMemoryAndKnowledgeForUser } = await import(
			"../account-lifecycle"
		);
		f.db
			.insert(f.s.projects)
			.values({ id: "p", userId: h.userId, name: "Synthetic" })
			.run();
		const ownBanks = () => [
			f.rev.ensureMemoryBank(h.userId, { kind: "personal" }).id,
			f.rev.ensureMemoryBank(h.userId, { kind: "project", projectId: "p" }).id,
		];
		let banks = ownBanks();
		/** The banks before a Clear Memory: nothing of them may stay. */
		const cleared = new Set<string>();
		let memoryOn = true;
		const switchMemory = async (on: boolean) => {
			memoryOn = on;
			await setMemoryEnabled(h.userId, on);
			// What was not learned yet is not wanted any more.
			for (const chat of chats)
				if (f.source(chat.id)?.state === "revoked") withdrawn.add(chat.id);
		};
		const lostWorkers = (chat: Chat): number =>
			JSON.parse(f.job(chat.jobId)?.retryState ?? "{}").lost ?? 0;
		const cleanupsOf = (chat: Chat) =>
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.where(
					and(
						eq(f.s.memoryDeliveryJobs.sourceId, chat.id),
						eq(f.s.memoryDeliveryJobs.kind, "source_cleanup"),
					),
				)
				.all();
		/** What Hindsight has of deleted chats that no deletion will take out. */
		const forgotten = () => {
			const goesOn = new Set(f.db.transaction(deletionsGoingOn));
			return chats
				.filter(
					(chat) =>
						withdrawn.has(chat.id) &&
						(f.hindsight.documents.has(chat.id) ||
							f.hindsight.facts.some(({ document }) => document === chat.id)) &&
						!cleanupsOf(chat).some(
							({ id, status }) =>
								["queued", "running"].includes(status) || goesOn.has(id),
						),
				)
				.map(({ text }) => text);
		};
		let chaosRate = 0;
		f.hindsight.chaos = (when, path, method) => {
			if (method === "DELETE" && when === "before") {
				const document = decodeURIComponent(path.split("/documents/")[1] ?? "");
				if (f.source(document)?.state === "accepted")
					wrong.push("deletes an accepted chat");
			}
			return random() < chaosRate
				? pick(["die", "zombie", "timeout", "timeout"] as const)
				: null;
		};
		// Somebody else, whose Memory nothing here may touch. Said first, so they
		// prove nothing about what comes later.
		const said = f.neighbour();
		const theirs = [
			await said("canoe is blue", "2026-12-01T10:00:00Z"),
			await said("paddle is blue", "2026-12-02T10:00:00Z"),
		];
		const log: string[] = [];
		let saidSoFar = 0;
		const endFaults = () => {
			f.hindsight.down = false;
			f.hindsight.givesUpAfterMs = 0;
			f.hindsight.endsRetains = null;
			f.unhang();
		};
		const steps = 14 + upTo(14);
		for (let step = 0; step < steps; step++) {
			const roll = random();
			chaosRate = random() < 0.5 ? 0 : 0.06;
			if (memoryOn && (roll < 0.33 || chats.length < 2)) {
				const chat = await f.say(
					`${pick(["oar", "kayak", "tent", "stove"])} fact${++saidSoFar}`,
					new Date(START - upTo(20) * 3_600_000).toISOString(),
					{ bankId: random() < 0.75 ? banks[0] : banks[1] },
				);
				chats.push(chat);
				if (random() < 0.4) {
					ownFault.add(chat.id);
					f.refuses.set(chat.id, {
						code: pick([
							"memory_candidate_unaccepted",
							"memory_dependency_check_rejected",
							"native_operation_failed",
							"memory_preparation_failed",
						]),
						times: 1 + upTo(3),
					});
				}
				if (random() < 0.1) f.hindsight.silent.add(chat.id);
				log.push(`say ${chat.text}`);
			} else if (roll < 0.45) {
				const chat = pick(chats);
				if (!chat || withdrawn.has(chat.id)) continue;
				withdrawn.add(chat.id);
				await f.withdraw(chat);
				log.push(`withdraw ${chat.text}`);
			} else if (roll < 0.52) {
				f.hindsight.down = !f.hindsight.down;
				log.push(`down ${f.hindsight.down}`);
			} else if (roll < 0.62) {
				if (f.hindsight.hang) f.unhang();
				else f.hindsight.hang = true;
				f.hindsight.givesUpAfterMs =
					f.hindsight.hang && random() < 0.6 ? 35 * 60_000 : 0;
				log.push(`hang ${f.hindsight.hang} ${f.hindsight.givesUpAfterMs}`);
			} else if (roll < 0.66) {
				await actions.retryFailedMemory(h.userId);
				log.push("retry");
			} else if (roll < 0.69) {
				for (const bankId of banks)
					await f.repair.requestBankRepair({ userId: h.userId, bankId });
				// What a person set aside is theirs to take up again.
				for (const chat of chats)
					if (
						f
							.repairs()
							.some(({ requestId }) => requestId.includes(`${chat.id}:p`))
					)
						ownFault.add(chat.id);
				log.push("repair");
			} else if (roll < 0.74) {
				await switchMemory(!memoryOn);
				log.push(`memory ${memoryOn}`);
			} else if (roll < 0.755) {
				await clearMemoryAndKnowledgeForUser(h.userId);
				for (const bankId of banks) cleared.add(bankId);
				banks = ownBanks();
				chats = [];
				log.push("clear");
			} else if (roll < 0.8) {
				f.hindsight.endsRetains = f.hindsight.endsRetains
					? null
					: {
							as: pick(["failed", "cancelled"] as const),
							withFacts: random() < 0.5,
						};
				log.push(`ends retains ${JSON.stringify(f.hindsight.endsRetains)}`);
			} else if (roll < 0.82) {
				theirs.push(
					await said(
						`canoe fact${theirs.length}`,
						new Date(START - upTo(20) * 3_600_000).toISOString(),
					),
				);
				log.push("the other person says");
			} else {
				const minutes = pick([1, 3, 8, 20, 60]);
				await f.pass(minutes);
				log.push(`pass ${minutes} chaos ${chaosRate}`);
			}
			for (const chat of chats)
				if (f.source(chat.id)?.state === "accepted") everAccepted.add(chat.id);
			for (const text of forgotten())
				wrong.push(`in Hindsight, and no deletion at work: ${text}, ${step}`);
			// Its facts would be held against the next chat that is published.
			for (const chat of [...theirs, ...chats])
				if (
					f.source(chat.id)?.state === "pending" &&
					!f.source(chat.id)?.nativeSubmitted &&
					f.hindsight.facts.some(({ document }) => document === chat.id)
				)
					wrong.push(`called unsent, its facts there: ${chat.text}, ${step}`);
		}

		if (!memoryOn) {
			// Off for good, it is over too: nobody is asked to look at anything.
			chaosRate = 0;
			endFaults();
			await f.quiet(2);
			for (const text of forgotten())
				wrong.push(`left with Memory off: ${text}`);
			const mine = readMemoryHealth().accounts.find(
				({ userId }) => userId === h.userId,
			);
			if (mine?.needsAttention)
				wrong.push(`Memory off, but ${mine.state} ${mine.reason}`);
			await switchMemory(true);
		}
		chaosRate = 0;
		endFaults();
		// A deletion that waits for its bank is repeated each hour; that is all right.
		const deletes = () =>
			f.hindsight.deleted.filter((id) => !withdrawn.has(id)).length;
		const deletesBefore = deletes();
		await f.quiet(6);
		// Chats that lost their worker too often are sent only once another one is
		// learned: if everybody's are, the next thing anybody says is that one.
		const resting = theirs.filter(
			(chat) =>
				f.source(chat.id)?.state !== "accepted" &&
				f.job(chat.jobId)?.errorCode === "memory_worker_lost" &&
				lostWorkers(chat) >= 17,
		);
		if (resting.length) {
			theirs.push(await said("anorak fact", new Date(START).toISOString()));
			await f.quiet(3);
		}

		const jobs = f.db.select().from(f.s.memoryDeliveryJobs).all();
		for (const job of jobs)
			if (job.status === "queued" || job.status === "running")
				wrong.push(`${job.kind} still ${job.status} ${job.errorCode}`);
		if (f.repairs().length > (saidSoFar + theirs.length) * 4)
			wrong.push("many set-asides");
		if (deletes() - deletesBefore > (saidSoFar + theirs.length) * 4)
			wrong.push("many deletes");
		for (const chat of theirs)
			if (
				f.source(chat.id)?.state !== "accepted" ||
				!f.hindsight.facts.some(({ document }) => document === chat.id)
			)
				wrong.push(
					`the other person's, not learned: ${chat.text}, ${status(f, chat)}, ${JSON.stringify(f.tries(chat.jobId))}`,
				);
		for (const [document, { bankId, text }] of f.hindsight.documents)
			if (cleared.has(bankId) && f.hindsight.documents.has(document))
				wrong.push(`left after Clear Memory: ${text}`);
		for (const chat of chats) {
			const source = f.source(chat.id);
			const holds = f.hindsight.facts.some(
				({ document }) => document === chat.id,
			);
			const shown = banks
				.flatMap((bankId) => f.shown(bankId))
				.some((text) => text.split(" / ").includes(chat.text));
			const say = (what: string) =>
				wrong.push(`${what}: ${chat.text}, ${status(f, chat)}`);
			if (withdrawn.has(chat.id)) {
				if (holds) say("withdrawn and still in Hindsight");
				if (f.hindsight.documents.has(chat.id))
					say("withdrawn, its document still in Hindsight");
				if (
					f.hindsight.posted.some(({ document }) => document === chat.id) &&
					!f.hindsight.deleted.includes(chat.id)
				)
					say("sent, withdrawn, and never deleted");
				if (shown) say("withdrawn and still shown");
				for (const { status, errorCode } of cleanupsOf(chat))
					if (status !== "succeeded") say(`deletion ${status} (${errorCode})`);
			} else if (source?.state === "accepted") {
				if (holds === f.hindsight.silent.has(chat.id)) say("facts not as said");
				if (shown === f.hindsight.silent.has(chat.id)) say("not shown right");
			} else {
				if (everAccepted.has(chat.id)) say("lost its acceptance");
				if (holds && !source?.nativeSubmitted) say("unsent, but in Hindsight");
				if (!ownFault.has(chat.id)) say("innocent and not learned");
			}
		}
		expect(wrong, log.join("\n")).toEqual([]);
	},
	120_000,
);
