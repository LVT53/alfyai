import JSZip from "jszip";
import { expect, vi } from "vitest";
import type { EngineHarness } from "../../jobs/testing/harness";
import type { editedMemory } from "./edited-memory";

type Edited = Awaited<ReturnType<typeof editedMemory>>;
const personal = { kind: "personal" as const };

/**
 * What everything that reads the account's memories gives, by the reader's
 * name: the Memory page, its detail and history, subject pages, dates, the
 * overview's writer, the quality judge, workspace search, the owner's export
 * and recall, whose fake Hindsight finds every observation. `words` are what
 * search is asked for.
 */
export async function everyReader(
	h: EngineHarness,
	f: Edited,
	words: string[],
): Promise<Record<string, string>> {
	const native = await import("../native-read");
	const subjects = await import("../subject-read");
	const { judgeEntriesFor } = await import("../quality-judge");
	const { writeMemoryOverview } = await import("../overview");
	const { searchMemories } = await import("../../workspace-search/memories");
	const { createAccountDataArchive } = await import(
		"../../account-data-archive"
	);
	const { recallMemory } = await import("../../memory-context/native");
	const auth = await import("../../auth");
	vi.spyOn(auth, "checkCurrentPassword").mockResolvedValue({
		outcome: "ok",
	} as Awaited<ReturnType<typeof auth.checkCurrentPassword>>);
	const now = new Date();
	const read: Record<string, unknown> = {};

	const list = native.listMemory(h.userId, { scope: personal });
	read.list = list;
	read.filtered = words.map((query) =>
		native.listMemory(h.userId, { scope: personal, query }),
	);
	read.details = list.rows.map((row) =>
		native.getMemoryDetail(h.userId, row.ref),
	);
	expect(native.countVisiblePersonalMemory(h.userId)).toBe(list.rows.length);
	const bank = f.db.select().from(f.s.memoryBanks).get();
	// A page somebody still has open from before the last publication.
	read.previousGeneration = bank?.previousGeneration
		? native.rowsFor(h.userId, f.bank.id, bank.previousGeneration)
		: [];
	read.index = subjects.readMemorySubjectIndex(h.userId, personal, now);
	read.subjects = (["current", "earlier"] as const).map((state) =>
		subjects.listMemorySubject(
			h.userId,
			{ scope: personal, subject: "all", state },
			now,
		),
	);
	read.judged = judgeEntriesFor(h.userId, now);
	const writer = vi.fn(async () => ({ overview: "A person." }));
	await writeMemoryOverview(h.userId, personal, {
		rewrite: true,
		model: writer,
	});
	read.overview = writer.mock.calls;
	read.search = await Promise.all(
		words.map((word) =>
			searchMemories(h.userId, [word.toLowerCase()], word, {
				offset: 0,
				limit: 50,
			}),
		),
	);
	const archive = await createAccountDataArchive(h.userId, {
		password: "secret",
		db: f.db,
	});
	if (archive.status !== "ok") throw Error(archive.status);
	const zip = await JSZip.loadAsync(
		await new Response(archive.zipStream).arrayBuffer(),
	);
	read.export = await zip.file("Memory/Memory.html")?.async("string");
	expect(read.export).toBeTruthy();

	const original = f.fetcher.getMockImplementation() as NonNullable<
		ReturnType<typeof f.fetcher.getMockImplementation>
	>;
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
			: original(url, init),
	);
	read.recall = await recallMemory(h.userId, {
		conversationId: "garden-chat",
		query: words.join(" "),
		tokenBudget: 2_000,
		core: true,
	});
	f.fetcher.mockImplementation(original);
	return Object.fromEntries(
		Object.entries(read).map(([name, value]) => [name, JSON.stringify(value)]),
	);
}

/** The readers that give a word, however it is written. */
export const thatSay = (read: Record<string, string>, word: string) =>
	Object.keys(read).filter((name) =>
		read[name].toLowerCase().includes(word.toLowerCase()),
	);
