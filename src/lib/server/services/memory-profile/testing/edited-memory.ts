import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { expect, vi } from "vitest";
import type { EngineHarness } from "../../jobs/testing/harness";
import { withDatedNativeFacts } from "../curation.test-support";

/**
 * An account with one memory its person edited, against a fake Hindsight that
 * holds exactly the facts and observations a test gives it.
 */
export type Observation = { id: string; text: string; facts: string[] };
export type Payload = {
	new_assertion?: { text: string };
	older_assertion?: { text: string };
	displayed_observations: Array<{ text: string }>;
	previous_displayed_observations: Array<{ text: string }>;
};

export const EDITED_AT = new Date("2026-12-20T10:00:00Z");
export const LATE = new Date("2026-12-10T10:00:00Z");
export const NEWER = new Date("2026-12-22T10:00:00Z");
export const valid = { valid: true, issues: [] };
export const refused = { valid: false, issues: ["refused"] };

/** An account whose person corrected their kayak to purple, beside another chat's fact. */
export async function editedMemory(h: EngineHarness) {
	const { db } = await import("$lib/server/db");
	const s = await import("$lib/server/db/schema");
	const rev = await import("../revisions");
	const pub = await import("../publication");
	const jobs = await import("../delivery-job");
	const contracts = await import("../contracts");
	const clientModule = await import("../hindsight-client");
	const config = await import("$lib/server/config-store");
	const curation = await import("../curation");
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	const bank = rev.ensureMemoryBank(h.userId, { kind: "personal" });
	db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();

	const hindsight = {
		facts: new Map<string, { text: string; document: string; at: string }>(),
		observations: [] as Observation[],
		/** What a chat's text becomes once retained. */
		learns: new Map<string, () => void>(),
		/** What it takes from the words the person types on the page (default: all). */
		takes: (typed: string) => typed,
	};
	let typed = 0;
	let joining: { id: string; text: string } | undefined;
	/** What the person types next joins this observation, reworded. */
	const joinNext = (id: string, text: string) => {
		joining = { id, text };
	};
	const archived = new Map<
		string,
		{ text: string; document: string; at: string }
	>();
	const items = () => [
		...[...hindsight.facts].map(([id, fact]) => ({
			id,
			text: fact.text,
			fact_type: "world",
			document_id: fact.document,
			mentioned_at: fact.at,
			consolidated_at: "2026-12-22T00:00:00Z",
		})),
		...hindsight.observations.map(({ id, text, facts }) => ({
			id,
			text,
			fact_type: "observation",
			source_memory_ids: facts,
		})),
	];
	const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
		const path = String(url);
		let data: unknown = {};
		if (path.endsWith("/config"))
			data = { config: contracts.nativeBankConfig("personal") };
		else if (path.endsWith("/memories") && init?.method === "POST") {
			const body = JSON.parse(String(init.body));
			const [item] = body.items;
			const learn = hindsight.learns.get(item.document_id);
			if (learn) learn();
			else {
				// What the person typed on the Memory page.
				const after = hindsight.takes(
					item.content.startsWith("{")
						? JSON.parse(item.content).after
						: item.content,
				);
				do typed++;
				while (hindsight.facts.has(`corrected-${typed}`));
				const id = `corrected-${typed}`;
				// Of words that say nothing new it learns nothing.
				if (after)
					hindsight.facts.set(id, {
						text: after,
						document: item.document_id,
						at: item.timestamp,
					});
				const joined = hindsight.observations.find(
					(row) => row.id === joining?.id,
				);
				if (!after) {
					// Nothing to show either.
				} else if (joined && joining) {
					joined.text = joining.text;
					joined.facts = [...joined.facts, id];
					joining = undefined;
				} else
					hindsight.observations.push({
						id: `o-${id}`,
						text: after,
						facts: [id],
					});
			}
			data = { operation_id: body.operation_id };
		} else if (path.endsWith("/consolidate"))
			data = { operation_id: "consolidation" };
		else if (path.includes("/operations?")) data = { operations: [] };
		else if (path.includes("/operations/")) data = { status: "completed" };
		else if (path.includes("/documents/") && init?.method === "DELETE") {
			const document = decodeURIComponent(path.split("/documents/")[1]);
			const gone = new Set(
				[...hindsight.facts]
					.filter(([, fact]) => fact.document === document)
					.map(([id]) => id),
			);
			for (const id of gone) hindsight.facts.delete(id);
			hindsight.observations = hindsight.observations.filter(
				(row) => !row.facts.some((id) => gone.has(id)),
			);
			hindsight.learns.get(document)?.();
		} else if (path.includes("/memories/") && init?.method === "PATCH") {
			const id = path.split("/").at(-1) ?? "";
			const patch = JSON.parse(String(init.body));
			const fact = hindsight.facts.get(id) ?? archived.get(id);
			if (patch.state === "invalidated" && fact) {
				archived.set(id, fact);
				hindsight.facts.delete(id);
				hindsight.observations = hindsight.observations.filter(
					(row) => !row.facts.includes(id),
				);
			} else if (patch.state === "valid" && fact) {
				// Hindsight does not have to observe a fact it gets back.
				archived.delete(id);
				hindsight.facts.set(id, fact);
			} else if (fact) fact.text = patch.text;
		} else if (path.endsWith("/observations") && init?.method === "DELETE") {
			// Asked for only where nothing cites the fact: Hindsight reads it again.
			const id = path.split("/").at(-2) ?? "";
			const cited = hindsight.observations.filter(({ facts }) =>
				facts.includes(id),
			);
			const fact = hindsight.facts.get(id);
			if (!cited.length && fact)
				hindsight.observations.push({
					id: `o-again-${id}`,
					text: fact.text,
					facts: [id],
				});
			data = { deleted_count: cited.length };
		} else if (/\/memories\/[^/?]+$/.test(path) && archived.size) {
			const id = path.split("/").at(-1) ?? "";
			const fact = archived.get(id);
			data = {
				id,
				text: fact?.text,
				document_id: fact?.document,
				state: "invalidated",
				type: "world",
			};
		} else if (path.includes("/memories/list")) {
			const rows = items();
			data = { items: rows, total: rows.length, offset: 0 };
		}
		return new Response(JSON.stringify(data));
	});
	vi.spyOn(clientModule, "configuredNativeBinding").mockReturnValue({
		baseUrl: "http://synthetic",
		credentialHash: "key-hash",
	});
	vi.spyOn(clientModule, "nativeMemoryClient").mockImplementation(
		() =>
			new clientModule.HindsightClient({
				baseUrl: "http://synthetic",
				apiKey: "key",
				bankId: bank.id,
				fetcher,
			}),
	);
	const model = vi.fn(
		async (_prompt: string, _payload: unknown): Promise<unknown> => {
			throw Error("unexpected model call");
		},
	);
	vi.spyOn(curation, "createCurationModel").mockReturnValue(
		withDatedNativeFacts(answeringEditQuestions(model)),
	);

	const publish = (sourceIds: string[] = []) =>
		db.transaction((tx) =>
			pub.publishNativeSnapshot(tx, {
				userId: h.userId,
				bankId: bank.id,
				epoch: 0,
				expectedRevision: tx.select().from(s.memoryBanks).get()?.revision ?? -1,
				memories: items(),
				sourceIds,
			}),
		);
	/** A chat Hindsight already learned and the page shows. */
	const learned = (
		id: string,
		text: string,
		at: Date,
		eventId = `event-${id}`,
	) => {
		const source = rev.recordMemorySource({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			eventId,
			lineageId: eventId.startsWith("manual:") ? eventId.slice(7) : id,
			text,
			context: "User statement",
			assertedAt: at,
		});
		hindsight.facts.set(id, {
			text,
			document: source.id,
			at: at.toISOString(),
		});
		db.update(s.memorySourceRevisions)
			.set({
				state: "staged",
				nativeSubmitted: true,
				nativeAcknowledged: true,
				acknowledgedFactsJson: JSON.stringify([{ id, text }]),
			})
			.where(eq(s.memorySourceRevisions.id, source.id))
			.run();
		return source;
	};
	const actionId = randomUUID();
	const gardenAt = new Date("2026-11-01");
	db.insert(s.conversations)
		.values({ id: "garden-chat", userId: h.userId, title: "Garden" })
		.run();
	db.insert(s.messages)
		.values({
			id: "garden-message",
			conversationId: "garden-chat",
			role: "user",
			content: "Has a garden",
			createdAt: gardenAt,
		})
		.run();
	const garden = learned("garden", "Has a garden", gardenAt);
	db.update(s.memorySourceRevisions)
		.set({ conversationId: "garden-chat", messageId: "garden-message" })
		.where(eq(s.memorySourceRevisions.id, garden.id))
		.run();
	const edit = learned(
		"purple",
		"The kayak is purple",
		EDITED_AT,
		`manual:${actionId}`,
	);
	hindsight.observations = [
		{ id: "o-garden", text: "Has a garden", facts: ["garden"] },
		{ id: "o-kayak", text: "The kayak is purple", facts: ["purple"] },
	];
	const generation = publish([garden.id, edit.id]);
	db.insert(s.memoryActions)
		.values({
			id: actionId,
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "edit",
			requestId: randomUUID(),
			requestHash: "hash",
			rowId: "o-old",
			resultRowId: "o-kayak",
			text: "The kayak is purple",
			exclusionAcknowledged: true,
			createdAt: EDITED_AT,
			intentJson: JSON.stringify({
				request: {
					kind: "edit",
					ref: {
						scope: { kind: "personal" },
						generation: "before",
						rowId: "o-old",
					},
					text: "The kayak is purple",
					requestId: actionId,
				},
				before: "The kayak is green",
				entryFactIds: ["green"],
				sourceIds: [],
				facts: [],
				plan: { forget: [], replace: ["The kayak is purple"], preserve: [] },
				proposal: [],
				nativeFacts: [{ id: "purple", text: "The kayak is purple" }],
				addedSourceId: edit.id,
				outcome: "accepted",
				resultGeneration: generation,
				resultSupport: pub.memorySupportFingerprint([
					{ id: "purple", text: "The kayak is purple" },
				]),
				resultPresentation: pub.memoryPresentationFingerprint(
					"The kayak is purple",
					"The kayak is purple",
				),
			}),
		} as typeof s.memoryActions.$inferInsert)
		.run();

	/**
	 * The person says something: its chat is delivered, and Hindsight then
	 * holds the fact `id` and whatever `then` makes of the observations
	 * (default: one of its own). With `wait` it only joins the queue.
	 */
	const say = async (
		id: string,
		text: string,
		at: Date,
		then?: () => void,
		wait = false,
	) => {
		const source = rev.recordMemorySource({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			eventId: `event-${id}`,
			lineageId: id,
			text,
			context: "User statement",
			assertedAt: at,
		});
		hindsight.learns.set(source.id, () => {
			hindsight.facts.set(id, {
				text,
				document: source.id,
				at: at.toISOString(),
			});
			if (then) then();
			else hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
		});
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "source",
			sourceId: source.id,
			requestId: `request-${id}`,
		});
		if (!wait) await drain();
		return { source, job: () => job(row.id) };
	};
	const job = (id: string) =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.id, id))
			.get();
	/** Runs every job until each succeeded or used up its tries. */
	const drain = async () => {
		for (let round = 0; round < 6; round++) {
			db.update(s.memoryDeliveryJobs)
				.set({ runAfter: null })
				.where(eq(s.memoryDeliveryJobs.status, "queued"))
				.run();
			await h.engine.drain(jobs.memoryDeliveryJob);
		}
	};
	/** The person deletes a chat; `then` is what Hindsight makes of what is left. */
	const forget = async (sourceId: string, then?: () => void) => {
		rev.revokeMemorySources(h.userId, [sourceId]);
		if (then) hindsight.learns.set(sourceId, then);
		else hindsight.learns.delete(sourceId);
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "source_cleanup",
			sourceId,
			requestId: `cleanup-${sourceId}`,
		});
		await drain();
		return () => job(row.id);
	};
	const shown = () =>
		pub
			.readPublishedMemory(h.userId, bank.id)
			.map((row) => row.text)
			.sort();
	const act = async (
		input:
			| { kind: "add"; text: string }
			| { kind: "remove"; rowId: string }
			| { kind: "edit"; rowId: string; text: string },
	) => {
		const actions = await import("../curation-actions");
		const generation = db.select().from(s.memoryBanks).get()?.generation;
		const requestId = randomUUID();
		const scope = { kind: "personal" as const };
		const ref = (rowId: string) => ({
			scope,
			generation: generation ?? "",
			rowId,
		});
		const { id } = await actions.submitMemoryAction(
			h.userId,
			input.kind === "add"
				? { kind: "add", scope, text: input.text, requestId }
				: input.kind === "edit"
					? {
							kind: "edit",
							ref: ref(input.rowId),
							text: input.text,
							requestId,
						}
					: { kind: "remove", ref: ref(input.rowId), requestId },
		);
		await drain();
		return actions.getMemoryOperation(h.userId, { id });
	};
	const threeUnrelatedChats = async () => {
		for (const [id, text] of [
			["maps", "Collects maps"],
			["tea", "Drinks green tea"],
			["chess", "Plays chess"],
		]) {
			const said = await say(id, text, NEWER);
			expect(said.job()).toMatchObject({
				status: "succeeded",
				errorCode: null,
			});
			expect(shown()).toContain(text);
		}
	};
	const answer = (judge: (payload: Payload, prompt: string) => unknown) =>
		model.mockImplementation(async (prompt, payload) =>
			judge(payload as Payload, prompt),
		);
	return {
		db,
		s,
		pub,
		bank,
		hindsight,
		model,
		answer,
		learned,
		publish,
		say,
		forget,
		shown,
		threeUnrelatedChats,
		act,
		joinNext,
		drain,
		fetcher,
		garden,
		edit,
	};
}

/** "The kayak is purple" and "The kayak is blue": the same thing, with another value. */
const statesOtherwise = (saved: string, said: string) => {
	const [, thing, value] = /(The \w+ is) (\w+)/.exec(saved) ?? [];
	const [, other] = (thing && RegExp(`${thing} (\\w+)`).exec(said)) || [];
	return !!other && other !== value;
};

/**
 * Judges truly. An arriving chat replaces an edited memory only with another
 * value for the same thing, and an older one that states such a value is
 * refused it; elsewhere every previous entry's words must still be shown.
 */
export const keepsEverything = ({
	displayed_observations,
	previous_displayed_observations,
	new_assertion,
	older_assertion,
}: Payload) => {
	if (new_assertion || older_assertion) {
		const differs = previous_displayed_observations.some((previous) =>
			displayed_observations.some((row) =>
				statesOtherwise(previous.text, row.text),
			),
		);
		return differs === !!new_assertion ? valid : refused;
	}
	return previous_displayed_observations.every((previous) =>
		displayed_observations.some((row) => row.text.includes(previous.text)),
	)
		? valid
		: refused;
};

/**
 * Lets a test judge every question the same way. The two questions about an
 * edited memory (`replacedSavedFacts`, `correctedBySavedMemory`) reach the
 * test's judge as `new_assertion` or `older_assertion` beside what is shown,
 * and its `valid` or `refused` is the clear answer: a newer chat replaces the
 * Edit or both stand; an older chat's facts stand or state what was corrected.
 * An answer in the question's own words is passed on as it is.
 */
function answeringEditQuestions(
	model: (prompt: string, payload: unknown) => Promise<unknown>,
) {
	return async (prompt: string, input: unknown) => {
		const payload = input as {
			saved_memory?: string;
			saved_facts?: Array<{ id: string; text: string }>;
			learned_facts: Array<{ id: string; text: string }> | string[];
			newer_message?: { text: string };
			older_message?: { text: string };
			still_remembered?: string[];
		};
		if (payload?.still_remembered) {
			// "Does it repeat what the person took away": `valid` is "no", and
			// `refused` cannot tell.
			const answer = (await model(prompt, {
				...payload,
				edit_plan: { forget: [], replace: [], preserve: [] },
			})) as { valid?: boolean };
			return typeof answer?.valid === "boolean"
				? { repeated_fact_ids: [], unclear: !answer.valid }
				: answer;
		}
		if (!payload?.saved_memory) return model(prompt, input);
		const { saved_memory, saved_facts, newer_message, older_message } = payload;
		const learned = payload.learned_facts.map((fact) =>
			typeof fact === "string" ? { id: "", text: fact } : fact,
		);
		const answer = (await model(prompt, {
			...payload,
			edit_plan: { forget: [], replace: [], preserve: [] },
			...(newer_message ? { new_assertion: newer_message } : {}),
			...(older_message ? { older_assertion: older_message } : {}),
			displayed_observations: learned,
			previous_displayed_observations: [{ text: saved_memory }],
		})) as {
			valid?: boolean;
			relation?: string;
			saved_value?: string;
			new_value?: string;
		};
		if (typeof answer?.valid !== "boolean") {
			// Short for "the facts that say this value".
			const { relation, saved_value, new_value } = answer ?? {};
			const saying = saved_facts?.filter(({ text }) =>
				text.toLowerCase().includes(saved_value?.toLowerCase() ?? ""),
			);
			return saved_facts && relation === "different_value" && saved_value
				? {
						replaced: (saying?.length ? saying : saved_facts).map(({ id }) => ({
							id,
							saved_value,
							new_value,
						})),
					}
				: answer;
		}
		return newer_message
			? {
					replaced: answer.valid
						? saved_facts?.map(({ id, text }) => ({
								id,
								saved_value: text,
								new_value: newer_message.text,
							}))
						: [],
				}
			: {
					answers: learned.map(({ id }) => ({
						id,
						relation: answer.valid ? "both_true" : "corrected_value",
					})),
				};
	};
}

/** A chat whose messages reach Memory the way the app delivers them. */
export async function editedMemoryChat(h: EngineHarness) {
	const f = await editedMemory(h);
	const chat = await import("../chat-delivery");
	const { deleteMessages } = await import("../../messages");
	const jobs = await import("../delivery-job");
	f.db
		.insert(f.s.memoryControlIntervals)
		.values({
			id: randomUUID(),
			userId: h.userId,
			epoch: 0,
			enabled: true,
			startedAt: new Date(Date.now() - 60_000),
		})
		.run();
	f.db
		.insert(f.s.conversations)
		.values({ id: "boat-chat", userId: h.userId, title: "Boat" })
		.run();
	let sequence = 0;
	/**
	 * Writes a message, `replaces` being the one it edits, and queues its delivery.
	 * One of another chat has only that chat's messages as its context.
	 */
	const write = async (
		id: string,
		text: string,
		replaces?: string,
		conversationId = "boat-chat",
	) => {
		f.db
			.insert(f.s.conversations)
			.values({ id: conversationId, userId: h.userId, title: "Boat" })
			.onConflictDoNothing()
			.run();
		if (replaces)
			await deleteMessages([replaces, `${replaces}-reply`], {
				editSourceMessageId: replaces,
			});
		const memoryAcceptance = chat.captureMemoryTurnAcceptance(
			h.userId,
			conversationId,
		);
		const createdAt = new Date(Date.now() + ++sequence * 10_000);
		for (const role of ["user", "assistant"] as const)
			f.db
				.insert(f.s.messages)
				.values({
					id: role === "user" ? id : `${id}-reply`,
					conversationId,
					role,
					content: role === "user" ? text : "Understood.",
					messageSequence: sequence * 2 + (role === "user" ? 0 : 1),
					createdAt,
				})
				.run();
		await chat.deliverCompletedMemoryTurn({
			memoryAcceptance,
			userId: h.userId,
			conversationId,
			userMessageId: id,
			assistantMessageId: `${id}-reply`,
			...(replaces && {
				turnOrigin: "edit_resend",
				editSourceMessageId: replaces,
			}),
		});
		const source = f.db
			.select()
			.from(f.s.memorySourceRevisions)
			.where(eq(f.s.memorySourceRevisions.messageId, id))
			.get();
		if (!source) throw Error("missing recorded source");
		const learn = () => {
			f.hindsight.learns.delete(source.id);
			f.hindsight.facts.set(id, {
				text,
				document: source.id,
				at: createdAt.toISOString(),
			});
			f.hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
		};
		f.hindsight.learns.set(source.id, learn);
		return { source, learn };
	};
	const jobOf = (sourceId: string, kind = "source") =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.find((job) => job.sourceId === sourceId && job.kind === kind);
	const retryJob = async (id = "") => {
		await h.engine.retry(jobs.memoryDeliveryJob, id, { userId: h.userId });
		await f.drain();
	};
	const retry = (sourceId: string) => retryJob(jobOf(sourceId)?.id);
	/** What was sent to Hindsight for a chat. */
	const sent = (sourceId: string) =>
		f.fetcher.mock.calls.flatMap(([url, init]) =>
			String(url).endsWith("/memories") && init?.method === "POST"
				? JSON.parse(String(init.body))
						.items.filter(
							(item: { document_id: string }) => item.document_id === sourceId,
						)
						.map((item: { content: string }) => item.content)
				: [],
		);
	return { f, write, jobOf, retry, retryJob, sent };
}

/**
 * The harness writes messages in the future, which no later message may take as
 * its context, so nothing in it ever depends on an earlier message. This says
 * the message `minutes` ago instead, as the app would.
 */
export function saidAgo(
	c: Awaited<ReturnType<typeof editedMemoryChat>>,
	id: string,
	minutes: number,
) {
	const at = new Date(Date.now() - minutes * 60_000);
	c.f.db
		.update(c.f.s.memoryControlIntervals)
		.set({ startedAt: new Date(Date.now() - 86_400_000) })
		.run();
	c.f.db
		.update(c.f.s.messages)
		.set({ createdAt: at })
		.where(inArray(c.f.s.messages.id, [id, `${id}-reply`]))
		.run();
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({ assertedAt: at })
		.where(eq(c.f.s.memorySourceRevisions.messageId, id))
		.run();
	// A changed one as well: the messages after it know it too.
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({ explicitEditAt: at })
		.where(
			and(
				eq(c.f.s.memorySourceRevisions.messageId, id),
				isNotNull(c.f.s.memorySourceRevisions.explicitEditAt),
			),
		)
		.run();
}
