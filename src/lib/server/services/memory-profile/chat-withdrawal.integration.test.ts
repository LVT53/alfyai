import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";

/**
 * Withdrawing what was said and never sent leaves no queued delivery behind:
 * nothing would ever run it, and it would sit in the queue for ever.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-withdrawal");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

async function setup() {
	const { db } = await import("$lib/server/db");
	const s = await import("$lib/server/db/schema");
	const { eq } = await import("drizzle-orm");
	const chat = await import("./chat-delivery");
	const jobs = await import("./delivery-job");
	const rev = await import("./revisions");
	const contracts = await import("./contracts");
	const clientModule = await import("./hindsight-client");
	const config = await import("$lib/server/config-store");
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	const bank = rev.ensureMemoryBank(h.userId, { kind: "personal" });
	db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();
	db.insert(s.projects)
		.values({ id: "p", userId: h.userId, name: "Project" })
		.run();
	db.insert(s.conversations)
		.values([
			{ id: "c", title: "Synthetic", userId: h.userId },
			{ id: "d", title: "Synthetic", userId: h.userId },
		])
		.run();

	let sequence = 0;
	/** One completed turn through the live intake; its delivery is queued. */
	async function say(
		id: string,
		text: string,
		edit?: { editSourceMessageId: string },
		conversationId = "c",
	) {
		const memoryAcceptance = chat.captureMemoryTurnAcceptance(
			h.userId,
			conversationId,
		);
		db.insert(s.messages)
			.values([
				{
					id,
					conversationId,
					role: "user",
					content: text,
					messageSequence: ++sequence,
				},
				{
					id: `${id}-reply`,
					conversationId,
					role: "assistant",
					content: "Noted.",
					messageSequence: ++sequence,
				},
			])
			.run();
		await chat.deliverCompletedMemoryTurn({
			userId: h.userId,
			conversationId,
			userMessageId: id,
			assistantMessageId: `${id}-reply`,
			memoryAcceptance,
			...(edit ? { turnOrigin: "edit_resend", ...edit } : {}),
		});
	}
	const sourceOf = (messageId: string) =>
		db
			.select()
			.from(s.memorySourceRevisions)
			.where(eq(s.memorySourceRevisions.messageId, messageId))
			.get();
	/** Every job of the message's source, as "kind:status". */
	const jobsOf = (messageId: string) =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.sourceId, sourceOf(messageId)?.id ?? ""))
			.all()
			.map((job) => `${job.kind}:${job.status}`)
			.sort();
	const markSent = (messageId: string) =>
		db
			.update(s.memorySourceRevisions)
			.set({ nativeSubmitted: true })
			.where(eq(s.memorySourceRevisions.messageId, messageId))
			.run();

	// A Hindsight that extracts one fact per document it was sent.
	const documents = new Map<string, string>();
	const calls: string[] = [];
	let onConfigure: (() => Promise<void>) | undefined;
	const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
		const path = String(url);
		const method = init?.method ?? "GET";
		calls.push(`${method} ${path}`);
		let data: unknown = {};
		if (path.endsWith("/config")) {
			if (method === "PATCH") await onConfigure?.();
			data = { config: contracts.nativeBankConfig("personal") };
		} else if (path.endsWith("/memories") && method === "POST") {
			const body = JSON.parse(String(init?.body));
			for (const item of body.items ?? [])
				documents.set(item.document_id, item.content);
			data = { operation_id: body.operation_id };
		} else if (path.includes("/documents/") && method === "DELETE")
			documents.delete(path.split("/documents/")[1]);
		else if (path.endsWith("/consolidate")) data = { operation_id: "op" };
		else if (path.includes("/operations?")) data = { operations: [] };
		else if (path.includes("/operations/")) data = { status: "completed" };
		else if (path.includes("/memories/list")) {
			const items = [...documents].flatMap(([id, text]) => [
				{
					id: `fact-${id}`,
					text,
					fact_type: "world",
					consolidated_at: "2026-11-18T00:00:00Z",
					document_id: id,
				},
				{
					id: `observation-${id}`,
					text,
					fact_type: "observation",
					source_memory_ids: [`fact-${id}`],
				},
			]);
			data = { total: items.length, offset: 0, items };
		}
		return new Response(JSON.stringify(data));
	});
	vi.spyOn(clientModule, "configuredNativeBinding").mockReturnValue({
		baseUrl: "http://synthetic",
		credentialHash: "synthetic-hash",
	});
	vi.spyOn(clientModule, "nativeMemoryClient").mockImplementation(
		() =>
			new clientModule.HindsightClient({
				baseUrl: "http://synthetic",
				apiKey: "synthetic",
				bankId: bank.id,
				fetcher,
			}),
	);
	return {
		db,
		s,
		eq,
		chat,
		jobs,
		rev,
		bank,
		say,
		sourceOf,
		jobsOf,
		markSent,
		documents,
		calls,
		onConfigure: (run: () => Promise<void>) => {
			onConfigure = run;
		},
		drain: () => h.engine.drain(jobs.memoryDeliveryJob),
	};
}

describe("withdrawing a chat that was never sent", () => {
	it("cancels the delivery of a deleted message, and keeps its cleanup", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.say("other", "My oar is red.");
		expect(f.jobsOf("m")).toEqual(["source:queued"]);
		const { deleteMessages } = await import("../messages");
		await deleteMessages(["m", "m-reply"]);
		expect(f.jobsOf("m")).toEqual([
			"source:cancelled",
			"source_cleanup:queued",
		]);
		expect(f.jobsOf("other")).toEqual(["source:queued"]);
	});

	it("cancels the deliveries of a deleted chat", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.say("n", "My oar is red.");
		const { deleteConversationWithCleanup } = await import("../cleanup");
		await deleteConversationWithCleanup(h.userId, "c");
		for (const message of ["m", "n"])
			expect(f.jobsOf(message)).toEqual([
				"source:cancelled",
				"source_cleanup:queued",
			]);
	});

	it("cancels an imported chat's delivery, whatever its request is called", async () => {
		const f = await setup();
		const source = f.rev.recordMemorySource({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			eventId: `migration-message:imported:${f.bank.id}:0`,
			lineageId: "imported",
			text: "My tent is blue.",
			context: "{}",
			assertedAt: new Date("2026-01-01"),
			conversationId: "c",
			messageId: "imported",
		});
		await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "source",
			sourceId: source.id,
			requestId: `source:${source.id}:hash`,
			priority: 10,
		});
		const { deleteConversationsWithCleanup } = await import("../cleanup");
		await deleteConversationsWithCleanup(h.userId, ["c"]);
		expect(f.jobsOf("imported")).toEqual([
			"source:cancelled",
			"source_cleanup:queued",
		]);
	});

	it("cancels the delivery of a chat moved to another scope", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		const { moveConversationToProject } = await import("../conversations");
		await moveConversationToProject(h.userId, "c", "p");
		expect(f.jobsOf("m")).toEqual([
			"source:cancelled",
			"source_cleanup:queued",
		]);
	});

	it("cancels nothing when the move does not commit", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		const chat = f.db.select().from(f.s.conversations).get();
		if (!chat) throw new Error("fixture");
		await expect(
			f.jobs.enqueueMemoryMutation((tx) => {
				f.chat.prepareConversationMemoryMove(tx, chat, "p");
				throw new Error("synthetic");
			}),
		).rejects.toThrow("synthetic");
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(f.jobsOf("m")).toEqual(["source:queued"]);
	});

	it.each(["erasing", "erasing_workspace", "erasing_account"] as const)(
		"leaves no delivery of any kind behind after %s",
		async (state) => {
			const f = await setup();
			await f.say("m", "My kayak is green.");
			await f.jobs.prepareNativeMemoryErasure(h.userId, state);
			expect(f.jobsOf("m")).toEqual([]);
		},
	);

	it("lets the next chat of the bank through, and sends nothing of the withdrawn one", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.say("next", "My oar is red.", undefined, "d");
		const withdrawn = f.sourceOf("m")?.id;
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"]);
		await f.drain();
		expect(f.sourceOf("next")?.state).toBe("accepted");
		expect([...f.documents.keys()]).toEqual([f.sourceOf("next")?.id]);
		expect(f.jobsOf("m")).toEqual([
			"source:cancelled",
			"source_cleanup:succeeded",
		]);
		expect(withdrawn).toBeDefined();
	});
});

describe("withdrawing a chat that Hindsight may hold", () => {
	it("keeps a sent chat's delivery, and its cleanup deletes the document", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		const id = f.sourceOf("m")?.id ?? "";
		f.markSent("m");
		f.documents.set(id, "My kayak is green.");
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"]);
		expect(f.jobsOf("m")).toEqual(["source:queued", "source_cleanup:queued"]);
		await f.drain();
		expect(f.documents.size).toBe(0);
		expect(f.jobsOf("m")).toEqual([
			"source:failed",
			"source_cleanup:succeeded",
		]);
	});

	it.each([
		{ nativeAcknowledged: true },
		{ acceptedGeneration: "g" },
		{ acknowledgedFactsJson: '[{"id":"f","text":"t"}]' },
	])("keeps a delivery whose message left a trace: %o", async (trace) => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		f.db.update(f.s.memorySourceRevisions).set(trace).run();
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"]);
		expect(f.jobsOf("m")).toEqual(["source:queued", "source_cleanup:queued"]);
	});

	it("keeps a resend whose repair already wrote for other messages", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		f.db
			.update(f.s.memoryDeliveryJobs)
			.set({ checkpoint: JSON.stringify({ dependencyRepair: { version: 1 } }) })
			.run();
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"]);
		expect(f.jobsOf("m")).toEqual(["source:queued", "source_cleanup:queued"]);
	});

	it("leaves a running delivery to its own fence, so the bank it is setting up is never stranded", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.say("next", "My oar is red.", undefined, "d");
		let during: string[] = [];
		f.onConfigure(async () => {
			await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"]);
			during = f.jobsOf("m");
		});
		await f.drain();
		expect(during).toEqual(["source:running", "source_cleanup:queued"]);
		expect(f.jobsOf("m")).toEqual([
			"source:failed",
			"source_cleanup:succeeded",
		]);
		expect([...f.documents.keys()]).toEqual([f.sourceOf("next")?.id]);
		expect(f.sourceOf("next")?.state).toBe("accepted");
	});
});

describe("an edited message", () => {
	it("cancels the unsent wording only; the new wording is still delivered", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"], {
			editSourceMessageId: "m",
		});
		await f.say("edited", "My kayak is blue.", { editSourceMessageId: "m" });
		expect(f.jobsOf("m")).toEqual([
			"source:cancelled",
			"source_cleanup:queued",
		]);
		expect(f.jobsOf("edited")).toEqual(["source:queued"]);
		expect(f.sourceOf("edited")?.predecessorSourceId).toBe(f.sourceOf("m")?.id);
	});

	it("resends an unsent message unchanged and learns it once", async () => {
		const f = await setup();
		await f.say("m", "My kayak is green.");
		await f.chat.revokeDeletedMemoryMessages(["m", "m-reply"], {
			editSourceMessageId: "m",
		});
		f.db.delete(f.s.messages).where(f.eq(f.s.messages.id, "m")).run();
		await f.say("again", "My kayak is green.", { editSourceMessageId: "m" });
		await f.drain();
		expect(f.sourceOf("again")?.state).toBe("accepted");
		expect([...f.documents.keys()]).toEqual([f.sourceOf("again")?.id]);
	});
});

describe("a deleted project", () => {
	it("cancels what was never sent to its bank, and nothing of another bank", async () => {
		const f = await setup();
		f.db
			.update(f.s.conversations)
			.set({ projectId: "p" })
			.where(f.eq(f.s.conversations.id, "d"))
			.run();
		await f.say("m", "My kayak is green.");
		await f.say("unsent", "The mast is oak.", undefined, "d");
		await f.say("sent", "The sail is white.", undefined, "d");
		f.markSent("sent");
		const { retireProjectMemory } = await import("./delivery-job");
		await retireProjectMemory(h.userId, "p", () => true);
		expect(f.jobsOf("unsent")).toEqual(["source:cancelled"]);
		expect(f.jobsOf("sent")).toEqual(["source:queued"]);
		expect(f.jobsOf("m")).toEqual(["source:queued"]);
	});
});
