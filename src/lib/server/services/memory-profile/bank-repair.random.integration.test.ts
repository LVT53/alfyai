import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	type Chat,
	repairableAccount,
	status,
} from "./testing/repairable-account";

/**
 * Random histories of a bank: chats that Hindsight or their own check refuses,
 * deletions, Retry and Repair, workers that die or come back, Hindsight out of
 * reach, and Hindsight without its model, in any order. Some quiet days after
 * the last fault every chat is learned, but for one that failed by itself, and
 * every deletion is done.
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
		const chats: Chat[] = [];
		const withdrawn = new Set<string>();
		const everAccepted = new Set<string>();
		/** Failed at least once by themselves: these may stay unlearned. */
		const ownFault = new Set<string>();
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
		const steps = 14 + upTo(14);
		for (let step = 0; step < steps; step++) {
			const roll = random();
			chaosRate = random() < 0.5 ? 0 : 0.06;
			if (roll < 0.33 || chats.length < 2) {
				const chat = await f.say(
					`${pick(["oar", "kayak", "tent", "stove"])} fact${chats.length}`,
					new Date(START - upTo(20) * 3_600_000).toISOString(),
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
				if (withdrawn.has(chat.id)) continue;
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
				await f.repair.requestBankRepair({
					userId: h.userId,
					bankId: f.bank.id,
				});
				// What a person set aside is theirs to take up again.
				for (const chat of chats)
					if (
						f
							.repairs()
							.some(({ requestId }) => requestId.includes(`${chat.id}:p`))
					)
						ownFault.add(chat.id);
				log.push("repair");
			} else {
				const minutes = pick([1, 3, 8, 20, 60]);
				await f.pass(minutes);
				log.push(`pass ${minutes} chaos ${chaosRate}`);
			}
			for (const chat of chats)
				if (f.source(chat.id)?.state === "accepted") everAccepted.add(chat.id);
		}

		chaosRate = 0;
		f.hindsight.down = false;
		f.hindsight.givesUpAfterMs = 0;
		f.unhang();
		// A deletion that waits for its bank is repeated each hour; that is all right.
		const deletes = () =>
			f.hindsight.deleted.filter((id) => !withdrawn.has(id)).length;
		const deletesBefore = deletes();
		await f.quiet(5);

		const jobs = f.db.select().from(f.s.memoryDeliveryJobs).all();
		for (const job of jobs)
			if (job.status === "queued" || job.status === "running")
				wrong.push(`${job.kind} still ${job.status} ${job.errorCode}`);
		if (f.repairs().length > chats.length * 4) wrong.push("many set-asides");
		if (deletes() - deletesBefore > chats.length * 4)
			wrong.push("many deletes");
		for (const chat of theirs)
			if (
				f.source(chat.id)?.state !== "accepted" ||
				!f.hindsight.facts.some(({ document }) => document === chat.id)
			)
				wrong.push("the other person's Memory changed");
		for (const chat of chats) {
			const source = f.source(chat.id);
			const holds = f.hindsight.facts.some(
				({ document }) => document === chat.id,
			);
			const shown = f
				.shown()
				.some((text) => text.split(" / ").includes(chat.text));
			const say = (what: string) =>
				wrong.push(`${what}: ${chat.text}, ${status(f, chat)}`);
			if (withdrawn.has(chat.id)) {
				if (holds) say("withdrawn and still in Hindsight");
				if (shown) say("withdrawn and still shown");
				if (f.cleanupOf(chat)?.status !== "succeeded")
					say(`deletion unfinished (${f.cleanupOf(chat)?.errorCode})`);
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
