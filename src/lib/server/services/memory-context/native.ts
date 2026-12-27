import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type {
	AdmittedMemoryEvidence,
	MemoryScope,
	MemorySource,
} from "$lib/memory-types";
import {
	getMemoryAgingThresholds,
	getMemoryEarlierRerank,
	getMemoryRecallShares,
} from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	conversations,
	memoryAccounts,
	memoryBanks,
	users,
} from "$lib/server/db/schema";
import { estimateTokenCount } from "$lib/utils/tokens";
import { isMemoryActiveForConversation } from "../memory-controls";
import {
	type NativeMemory,
	NativeMemoryError,
} from "../memory-profile/contracts";
import type { MemoryTimeState } from "../memory-profile/entry-time";
import { groupFactsById, memoryEntryView } from "../memory-profile/entry-view";
import { readFactLabels } from "../memory-profile/fact-labels";
import { nativeMemoryClient } from "../memory-profile/hindsight-client";
import {
	admittedNativeFacts,
	approvedMigrationRankFamily,
	curatedNativeRankKeys,
	isKeptRow,
	matchVerifiedObservationRows,
	nativeRankSupportKey,
	publishedSupportRankKeys,
	readAcknowledgedFacts,
	readPublishedMemory,
} from "../memory-profile/publication";
import { getMemoryAccount } from "../memory-profile/revisions";
import {
	type MentionBank,
	mentionBank,
	mentionsMemoryEntry,
	mentionWords,
} from "./earlier-mention";
import {
	type EarlierScores,
	earlierJoins,
	earlierScoreOf,
	type JudgedCandidate,
	scoreEarlierCandidates,
	scoresChangeADecision,
} from "./earlier-rerank";
import {
	allocateRecall,
	type RecallCandidate,
	type RecallLane,
} from "./recall-allocation";
import {
	parseEarlierStates,
	RECALL_EARLIER_NOTE,
	RECALL_PROJECT_HEADING,
	RECALL_TIMES_NOTE,
	recallLineTokens,
} from "./recall-format";
import {
	CORE_MEMORY_QUERY,
	messageRecallQuery,
	shouldPrioritizeRecallMatches,
} from "./recall-query";

/** An accepted row recall may offer, with what its entry is built from. */
interface OfferedRow {
	bankId: string;
	row: ReturnType<typeof readPublishedMemory>[number];
	scope: MemoryScope;
	facts: ReturnType<typeof admittedNativeFacts>;
	ids: unknown[];
	/** The entry as the model would read it, without its sources. */
	entry: AdmittedMemoryEvidence & { timeState: MemoryTimeState };
}

/**
 * An Earlier entry reaches a turn only from these top places of its bank's
 * message ranking, and only when the message is about it: the reranker's score,
 * with the word rule (`mentionsMemoryEntry`) as its second voice and, with no
 * score, as the whole decision (`earlierJoins`).
 */
const EARLIER_TOP_PLACES = 3;
/** And at most this many reach one turn. */
const EARLIER_PER_TURN = 3;

/** The handle recall reads the database through, inside one transaction. */
type RecallTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const shownFactIds = (row: { sourceFingerprintsJson: string }) =>
	readAcknowledgedFacts(row.sourceFingerprintsJson).map(({ id }) => id);

/** The searches recall runs on a bank: the message's, and the basics'. */
type RecallList = "message" | "core";

/** How one bank's searches ended, for its lists and its log line. */
interface BankSearch {
	/** The observations each answered search ranked. */
	rankings: Map<RecallList, NativeMemory[]>;
	outcomes: ("answered" | "timed_out" | "failed")[];
	slowestMs: number;
	/**
	 * The live evidence snapshot that confirms a migrated account's rankings:
	 * "none" when no ranking needed one, "taken" when it was read and used,
	 * "failed" when it could not be read or repeats an id, so the rankings
	 * stay unconfirmed and those rows are not offered.
	 */
	snapshot: "none" | "taken" | "failed";
}

/**
 * Native ranking can select only exact, still-admitted accepted observations.
 * Each bank is searched with the person's message and, with `core` (the
 * per-turn section), also for their basics; the tool searches with its query
 * alone. Makes no model call.
 */
export async function recallMemory(
	userId: string,
	input: {
		conversationId: string;
		query: string;
		tokenBudget: number;
		core?: boolean;
		/** The turn's one clock: it decides what is Earlier and each row's age. */
		now?: Date;
	},
): Promise<AdmittedMemoryEvidence[]> {
	const now = input.now ?? new Date();
	if (
		!(await isMemoryActiveForConversation({
			userId,
			conversationId: input.conversationId,
		}).catch(() => false))
	)
		return [];
	const account = getMemoryAccount(userId);
	if (account?.authority !== "hindsight") return [];
	const chat = db
		.select()
		.from(conversations)
		.where(
			and(
				eq(conversations.id, input.conversationId),
				eq(conversations.userId, userId),
			),
		)
		.get();
	if (!chat) return [];
	const scopeKeys = [
		"personal",
		...(chat.projectId ? [`project:${chat.projectId}`] : []),
	];
	const isStillActive = (database: Pick<typeof db, "select">) =>
		Boolean(
			database
				.select({ id: conversations.id })
				.from(conversations)
				.innerJoin(users, eq(users.id, conversations.userId))
				.innerJoin(memoryAccounts, eq(memoryAccounts.userId, users.id))
				.where(
					and(
						eq(conversations.id, input.conversationId),
						eq(conversations.userId, userId),
						eq(conversations.memoryIncognito, false),
						chat.projectId === null
							? isNull(conversations.projectId)
							: eq(conversations.projectId, chat.projectId),
						eq(users.memoryEnabled, true),
						eq(memoryAccounts.authority, "hindsight"),
						eq(memoryAccounts.lifecycleState, "active"),
						eq(memoryAccounts.tenantId, account.tenantId),
						eq(memoryAccounts.epoch, account.epoch),
						eq(memoryAccounts.controlRevision, account.controlRevision),
					),
				)
				.get(),
		);
	const readableBanks = (database: Pick<typeof db, "select">) =>
		database
			.select()
			.from(memoryBanks)
			.where(
				and(
					eq(memoryBanks.userId, userId),
					eq(memoryBanks.epoch, account.epoch),
					notInArray(memoryBanks.status, ["retired", "repair_blocked"]),
					inArray(memoryBanks.scopeKey, scopeKeys),
				),
			)
			.all();
	const banks = readableBanks(db);
	const budget = Math.max(0, Math.floor(input.tokenBudget));
	const message = messageRecallQuery(
		input.query,
		input.core ? chat.title : undefined,
	);
	// What an Earlier entry must be mentioned in to join a turn: the person's
	// message as written. The chat's title helps a short message's search, but
	// never makes a mention. Its words are read once per recall, and only when
	// an Earlier entry ranks at the top.
	let mentionedWords: string[] | undefined;
	const mentions = (entryText: string, bank: MentionBank) => {
		mentionedWords ??= mentionWords(input.query);
		return mentionsMemoryEntry(mentionedWords, entryText, bank);
	};
	const searches: { list: RecallList; query: string }[] = [
		...(message === null ? [] : [{ list: "message" as const, query: message }]),
		...(input.core
			? [{ list: "core" as const, query: CORE_MEMORY_QUERY }]
			: []),
	];
	const searched = new Map<string, BankSearch>();
	// One line per bank searched, with the rows it gave the model. Content-free
	// (services/AGENTS.md): no query, entry text or id.
	const logSearched = (
		returned: readonly { bankId: string; entry: AdmittedMemoryEvidence }[],
	) => {
		for (const bank of banks) {
			const search = searched.get(bank.id);
			if (!search) continue;
			const count = (outcome: BankSearch["outcomes"][number]) =>
				search.outcomes.filter((ended) => ended === outcome).length;
			console.info("[KNOWLEDGE_MEMORY] Recall", {
				mode: input.core ? "turn" : "tool",
				bank: bank.scopeKey === "personal" ? "personal" : "project",
				searches: searches.length,
				answered: count("answered"),
				timedOut: count("timed_out"),
				failed: count("failed"),
				slowestMs: search.slowestMs,
				fallback: count("answered") === 0,
				snapshot: search.snapshot,
				rows: returned.filter(({ bankId }) => bankId === bank.id).length,
				earlier: returned.filter(
					({ bankId, entry }) =>
						bankId === bank.id && entry.timeState === "earlier",
				).length,
			});
		}
	};
	const confirmedEvidence = new Map<string, Map<string, NativeMemory>>();
	for (const bank of banks) {
		if (!isStillActive(db)) {
			// Consent changed mid-recall: nothing is returned, and the banks
			// already searched still say so.
			logSearched([]);
			return [];
		}
		const search: BankSearch = {
			rankings: new Map(),
			outcomes: [],
			slowestMs: 0,
			snapshot: "none",
		};
		searched.set(bank.id, search);
		const signal = AbortSignal.timeout(2_000);
		let client: ReturnType<typeof nativeMemoryClient>;
		try {
			client = nativeMemoryClient(bank.id, account.tenantId, signal);
		} catch {
			search.outcomes = searches.map(() => "failed");
			continue;
		}
		const beforeDispatch = () => {
			// Capability verification and name resolution can outlast consent.
			if (
				!readableBanks(db).some(({ id }) => id === bank.id) ||
				!isStillActive(db)
			)
				throw new NativeMemoryError("native_cancelled", false);
		};
		// One client, so one capability check serves the bank's searches; each
		// ends on its own, and a search that fails after the bank's time is up
		// timed out.
		const results = await Promise.all(
			searches.map(async ({ list, query }) => {
				const started = performance.now();
				try {
					const matches = await client.recall(query, budget, beforeDispatch);
					search.rankings.set(
						list,
						matches.filter((m) => m.fact_type === "observation"),
					);
					return "answered" as const;
				} catch {
					return signal.aborted ? ("timed_out" as const) : ("failed" as const);
				} finally {
					search.slowestMs = Math.max(
						search.slowestMs,
						Math.round(performance.now() - started),
					);
				}
			}),
		);
		search.outcomes = results;
		const answeredRankings = [...search.rankings.values()];
		try {
			if (
				answeredRankings.some((ranking) => ranking.length) &&
				isStillActive(db)
			) {
				const { bridge, edited, family, rerendered, shown } = db.transaction(
					(tx) => {
						const shown = readPublishedMemory(userId, bank.id, undefined, tx);
						return {
							edited: new Set(
								shown.flatMap((row) =>
									row.editActionId ? shownFactIds(row) : [],
								),
							),
							bridge: curatedNativeRankKeys(tx, bank),
							rerendered: publishedSupportRankKeys(tx, bank),
							shown: new Map(shown.map((row) => [row.nativeId, row])),
							family: approvedMigrationRankFamily(tx, userId, bank.id, shown),
						};
					},
				);
				// A rank that is a published row as it was published needs no
				// confirmation; one that reaches a row only through its support
				// (a pinned statement, or an observation Hindsight re-rendered) does.
				const exactlyShown = (rank: NativeMemory, key: string) => {
					const row = shown.get(rank.id);
					return (
						!!row &&
						row.nativeText === rank.text &&
						key ===
							nativeRankSupportKey(
								readAcknowledgedFacts(row.sourceFingerprintsJson).map(
									(fact) => fact.id,
								),
							)
					);
				};
				if (
					answeredRankings.some((ranking) =>
						ranking.some((rank) => {
							const support = rank.source_memory_ids ?? [];
							const key = nativeRankSupportKey(support);
							// An edited memory is shown in its own words wherever one of
							// its facts ranks: nothing of the rank itself is read.
							if (support.some((id) => edited.has(id))) return false;
							return (
								support.some((id) => family?.ids.has(id)) ||
								(key &&
									(bridge.has(key) ||
										(rerendered.has(key) && !exactlyShown(rank, key))))
							);
						}),
					)
				) {
					// One evidence snapshot per bank, after its searches.
					const snapshot = await client.list();
					const unique = new Map(snapshot.map((row) => [row.id, row]));
					if (unique.size === snapshot.length) {
						confirmedEvidence.set(bank.id, unique);
						search.snapshot = "taken";
					} else search.snapshot = "failed";
				}
			}
		} catch {
			/* A failed snapshot keeps the answered rankings, unconfirmed. */
			search.snapshot = "failed";
		}
	}
	// Every eligible bank shares one live snapshot, including holds set during a native call.
	const thresholds = getMemoryAgingThresholds();
	const earlierFloors = getMemoryEarlierRerank();
	// The Earlier entries this turn must judge (each in its bank's top places),
	// and what the reranker scored them once it has.
	const earlierCandidates: (JudgedCandidate & {
		place: number;
		personal: boolean;
	})[] = [];
	let earlierScores: EarlierScores | undefined;
	const prioritizeMatches =
		input.core && shouldPrioritizeRecallMatches(input.query);
	const readEntries = (tx: RecallTransaction) => {
		if (!isStillActive(tx)) return [];
		const readableIds = new Set(readableBanks(tx).map(({ id }) => id));
		const offered = new Map<string, OfferedRow>();
		const answeredMessages = new Set<MemoryScope["kind"]>();
		// The per-turn path's Earlier rows, each at its place in its bank's
		// message ranking: at most `EARLIER_PER_TURN` of them stay.
		const earlier: { key: string; place: number; personal: boolean }[] = [];
		const rows: Record<
			MemoryScope["kind"],
			Record<RecallList, RecallCandidate[]>
		> = {
			personal: { message: [], core: [] },
			project: { message: [], core: [] },
		};
		for (const bank of banks) {
			if (!readableIds.has(bank.id)) continue;
			const search = searched.get(bank.id);
			const accepted = readPublishedMemory(userId, bank.id, undefined, tx);
			const facts = admittedNativeFacts(userId, bank.id, tx);
			const factsById = groupFactsById(facts);
			const labels = readFactLabels(tx, bank.id);
			const scope: MemoryScope =
				bank.scopeKey === "personal"
					? { kind: "personal" }
					: { kind: "project", projectId: bank.scopeKey.slice(8) };
			if (search?.rankings.has("message")) answeredMessages.add(scope.kind);
			// Only a row whose sources can be read is offered.
			// An entry in the very words of an edited memory only repeats it.
			const editedWords = new Set(
				accepted.flatMap((row) => (row.editActionId ? [row.text] : [])),
			);
			const offerable = accepted.flatMap((row) => {
				const ids: unknown = JSON.parse(row.sourceIdsJson);
				return Array.isArray(ids) &&
					(row.editActionId || !editedWords.has(row.text))
					? [{ row, ids }]
					: [];
			});
			// A bank whose every search failed offers every row in stored order.
			const answered = search?.outcomes.includes("answered") ?? false;
			let verifiedOrder = (_ranking: NativeMemory[]) =>
				new Map<string, number>();
			if (answered) {
				const byId = new Map(accepted.map((row) => [row.nativeId, row]));
				const current = accepted[0]?.generation === bank.generation;
				const bridge = current
					? curatedNativeRankKeys(tx, bank)
					: new Map<string, string>();
				// Any shown row, reached through its whole unique support when
				// Hindsight re-rendered its observation (follow-up B).
				const rerendered = current
					? publishedSupportRankKeys(tx, bank)
					: new Map<string, string>();
				const bridged = new Set(bridge.values());
				const evidence = confirmedEvidence.get(bank.id);
				const acceptedById = new Map(facts.map((fact) => [fact.id, fact]));
				const family = approvedMigrationRankFamily(
					tx,
					userId,
					bank.id,
					accepted,
				);
				const familyRows = new Set(family?.rows.map((row) => row.nativeId));
				const verifiedFamily =
					family &&
					evidence &&
					matchVerifiedObservationRows(
						family.rows,
						[...evidence.values()],
						family.approved,
					);
				const exactRankEvidence = (row: (typeof accepted)[number]) =>
					readAcknowledgedFacts(row.sourceFingerprintsJson).every((fact) => {
						const raw = evidence?.get(fact.id);
						const source = acceptedById.get(fact.id)?.source;
						return (
							!!raw &&
							raw.fact_type !== "observation" &&
							!!source &&
							raw.document_id === source.id &&
							raw.text === fact.text &&
							(raw.mentioned_at ?? null) === (fact.mentionedAt ?? null) &&
							fact.assertedAtMs ===
								(source.explicitEditAt ?? source.assertedAt).getTime()
						);
					});
				const liveCoverage = new Map<string, number>();
				for (const live of evidence?.values() ?? [])
					if (live.fact_type === "observation")
						for (const id of new Set(live.source_memory_ids ?? []))
							liveCoverage.set(id, (liveCoverage.get(id) ?? 0) + 1);
				verifiedOrder = (ranking) => {
					const order = new Map<string, number>();
					for (const [index, rank] of ranking.entries()) {
						const support = rank.source_memory_ids ?? [];
						const key = nativeRankSupportKey(support);
						if (!key) continue;
						const direct = byId.get(rank.id);
						const matchesDirect =
							direct &&
							direct.nativeText === rank.text &&
							key ===
								nativeRankSupportKey(
									readAcknowledgedFacts(direct.sourceFingerprintsJson).map(
										(fact) => fact.id,
									),
								);
						if (
							(direct && familyRows.has(direct.nativeId)) ||
							support.some((id) => family?.ids.has(id))
						) {
							const match = verifiedFamily?.get(rank.id);
							const live = evidence?.get(rank.id);
							if (
								match &&
								match.text === match.prior.text &&
								live?.text === rank.text &&
								nativeRankSupportKey(live.source_memory_ids ?? []) === key &&
								family?.rows.every(exactRankEvidence) &&
								!order.has(match.prior.nativeId)
							)
								order.set(match.prior.nativeId, index);
							continue;
						}
						if (matchesDirect && !bridged.has(direct.nativeId)) {
							if (!order.has(direct.nativeId))
								order.set(direct.nativeId, index);
							continue;
						}
						// Through its support, only as Hindsight's live list confirms it
						// and with every fact under the row as it was published.
						const mapped = bridge.get(key) ?? rerendered.get(key);
						const row = mapped ? byId.get(mapped) : undefined;
						const live = evidence?.get(rank.id);
						if (
							!row ||
							!live ||
							live.fact_type !== "observation" ||
							live.text !== rank.text ||
							nativeRankSupportKey(live.source_memory_ids ?? []) !== key ||
							order.has(row.nativeId) ||
							support.some((id) => liveCoverage.get(id) !== 1)
						)
							continue;
						if (exactRankEvidence(row)) order.set(row.nativeId, index);
					}
					return order;
				};
			}
			// How common each word is among the bank's entries, read once and only
			// for an Earlier entry at the top or a kept row no search reached.
			let bankWords: MentionBank | undefined;
			const mentioned = (text: string) => {
				bankWords ??= mentionBank(accepted.map((row) => row.text));
				return mentions(text, bankWords);
			};
			// An edited memory (`edited-cards.ts`) and a row publication kept on
			// the page (`acceptedView`): Hindsight may show their facts in no
			// observation, or in one left out, so a rank need not be the row. The
			// best place of an observation that holds one of its facts is the
			// row's; the others an edited memory was joined with come right behind
			// it. Without one, the message's own words give a place, just below
			// the top ones, and the basics list ends with it.
			const kept = answered
				? accepted.filter((row) => row.editActionId || isKeptRow(row))
				: [];
			const placeKept = (
				order: Map<string, number>,
				ranking: NativeMemory[],
				list: RecallList,
			) => {
				for (const row of kept) {
					const known = order.get(row.nativeId);
					if (known !== undefined && !row.editActionId) continue;
					const ids = new Set(shownFactIds(row));
					const place = ranking.findIndex((rank) =>
						rank.source_memory_ids?.some((id) => ids.has(id)),
					);
					if (place >= 0)
						order.set(
							row.nativeId,
							row.editActionId ? Math.min(place, known ?? place) : place + 0.5,
						);
					else if (known !== undefined) continue;
					else if (list === "core") order.set(row.nativeId, ranking.length);
					else if (mentioned(row.text))
						order.set(row.nativeId, EARLIER_TOP_PLACES - 0.5);
				}
				return order;
			};
			// Each list holds the verified rows of its own search, in its order:
			// none when that search failed while another answered.
			const listRows = (list: RecallList) => {
				if (!answered) return offerable;
				const ranking = search?.rankings.get(list);
				if (!ranking) return [];
				const order = placeKept(verifiedOrder(ranking), ranking, list);
				return offerable
					.filter(({ row }) => order.has(row.nativeId))
					.sort(
						(a, b) =>
							(order.get(a.row.nativeId) ?? 0) -
							(order.get(b.row.nativeId) ?? 0),
					);
			};
			// The entry as the model reads it: when it was last said (its newest
			// source), its kind once labelled, and whether it is Earlier now,
			// built as the Memory page builds it (`memoryEntryView`).
			const entryOf = (
				row: (typeof accepted)[number],
				ids: unknown[],
			): OfferedRow["entry"] => {
				const view = memoryEntryView(
					{ sourceIds: ids, factsById, labels },
					now,
					thresholds,
				);
				const states = input.core
					? []
					: parseEarlierStates(row.nativeText, row.text);
				return {
					ref: { scope, generation: row.generation, rowId: row.nativeId },
					text: row.text,
					sources: [],
					lastMentionedAt: view.lastMentionedAt,
					kind: view.kind,
					timeState: view.timeState,
					...(states.length ? { earlierStates: states } : {}),
				};
			};
			const lists: RecallList[] = input.core
				? ["message", "core"]
				: ["message"];
			for (const list of lists)
				for (const [place, { row, ids }] of listRows(list).entries()) {
					const key = `${bank.id}:${row.nativeId}`;
					const offer = offered.get(key) ?? {
						bankId: bank.id,
						row,
						scope,
						facts,
						ids,
						entry: entryOf(row, ids),
					};
					offered.set(key, offer);
					if (offer.entry.timeState === "earlier") {
						// Earlier entries never enter the core; in a turn one comes
						// only when it ranks at the top for the person's message and
						// the message is about it (rank alone brings old entries into
						// most turns of a small bank): by the reranker's score, which
						// the second read below holds, or by the words alone.
						if (list === "core") continue;
						if (input.core) {
							if (!answered || place >= EARLIER_TOP_PLACES) continue;
							const byWords = mentioned(offer.entry.text);
							if (!earlierScores)
								earlierCandidates.push({
									key,
									text: offer.entry.text,
									byWords,
									place,
									personal: scope.kind === "personal",
								});
							if (
								!earlierJoins(
									earlierScoreOf(earlierScores, {
										key,
										text: offer.entry.text,
									}),
									() => byWords,
									earlierFloors,
								)
							)
								continue;
							earlier.push({
								key,
								place,
								personal: scope.kind === "personal",
							});
						}
					}
					rows[scope.kind][list].push({
						key,
						tokens: recallLineTokens(offer.entry, now),
					});
				}
		}
		if (input.core) {
			const kept = new Set(
				[...earlier]
					.sort(
						(a, b) =>
							a.place - b.place || Number(b.personal) - Number(a.personal),
					)
					.slice(0, EARLIER_PER_TURN)
					.map(({ key }) => key),
			);
			// Once labels exist the core leads with lasting entries (spec, part 1):
			// a current temporary or ongoing entry the basics search ranked higher
			// waits behind them. Unlabelled entries count as lasting.
			const lasting = ({ key }: RecallCandidate) => {
				const kind = offered.get(key)?.entry.kind;
				return !kind || kind === "lasting" ? 0 : 1;
			};
			for (const kind of ["personal", "project"] as const) {
				rows[kind].message = rows[kind].message.filter(
					({ key }) =>
						kept.has(key) || offered.get(key)?.entry.timeState !== "earlier",
				);
				rows[kind].core = [...rows[kind].core].sort(
					(a, b) => lasting(a) - lasting(b),
				);
			}
		}
		// The section goes into the prompt whole, so the budget holds every
		// formatted line, the line on what the times mean, the line on Earlier
		// entries when one may come and, in a project chat, the project's heading.
		const marked = [
			...rows.personal.message,
			...rows.personal.core,
			...rows.project.message,
			...rows.project.core,
		].some(({ key }) => {
			const entry = offered.get(key)?.entry;
			return entry?.timeState === "earlier" || !!entry?.earlierStates;
		});
		const sectionBudget = Math.max(
			0,
			budget -
				estimateTokenCount(RECALL_TIMES_NOTE) -
				(marked ? estimateTokenCount(RECALL_EARLIER_NOTE) : 0) -
				(chat.projectId ? estimateTokenCount(RECALL_PROJECT_HEADING) : 0),
		);
		// The project's own entries get their share first, then the person's
		// basics theirs; what the message is about fills the rest, both banks
		// in turn, and a share left unused passes on.
		const { corePercent, projectPercent } = getMemoryRecallShares();
		const share = (percent: number) =>
			Math.floor((sectionBudget * percent) / 100);
		const lanes: RecallLane[] = [
			...(chat.projectId
				? [
						{
							lists: [[...rows.project.message, ...rows.project.core]],
							capTokens: share(projectPercent),
						},
					]
				: []),
			...(input.core
				? [{ lists: [rows.personal.core], capTokens: share(corePercent) }]
				: []),
			{
				lists: chat.projectId
					? [rows.personal.message, rows.project.message]
					: [rows.personal.message],
				capTokens: sectionBudget,
			},
		];
		const allocated = allocateRecall(lanes, sectionBudget);
		// Reorder only entries the allocator admitted. A bank's stored-order
		// fallback has no question ranking, so it keeps its existing order.
		let ordered = allocated;
		if (prioritizeMatches) {
			const selected = new Set(allocated);
			const leading = new Set<string>();
			for (const scope of answeredMessages) {
				const matches = rows[scope].message.filter(({ key }) =>
					selected.has(key),
				);
				for (const { key } of matches.slice(0, 3)) leading.add(key);
			}
			ordered = [...leading, ...allocated.filter((key) => !leading.has(key))];
		}
		const chosen = ordered.flatMap((key) => {
			const entry = offered.get(key);
			return entry ? [entry] : [];
		});
		// The person's entries first, then the project's, keeping each scope's presentation order.
		return [
			...chosen.filter(({ scope }) => scope.kind === "personal"),
			...chosen.filter(({ scope }) => scope.kind === "project"),
		].map(({ bankId, facts, ids, entry: offeredEntry }) => {
			const sources: MemorySource[] = [];
			const seen = new Set<string>();
			for (const fact of facts.filter((f) => ids.includes(f.id))) {
				const source = fact.source;
				if (seen.has(source.id)) continue;
				seen.add(source.id);
				const origin = source.conversationId
					? tx
							.select()
							.from(conversations)
							.where(
								and(
									eq(conversations.id, source.conversationId),
									eq(conversations.userId, userId),
								),
							)
							.get()
					: null;
				// Do not expand source text into recall; the accepted row is the entire model-facing text.
				sources.push({
					id: source.id,
					conversationId: origin?.id ?? null,
					messageId: origin ? source.messageId : null,
					title: origin?.title ?? "Memory",
					quote: "",
					assertedAt: source.assertedAt.toISOString(),
					available: source.conversationId === null || Boolean(origin),
				});
			}
			const entry: AdmittedMemoryEvidence = { ...offeredEntry, sources };
			return { bankId, entry };
		});
	};
	// The first read judges the Earlier entries by the words alone and lists the
	// ones the reranker may judge. When there are some, one call scores them.
	// Consent is checked again after it, whatever it answered; and when a score
	// moves an entry from the words' verdict, a second read (a fresh snapshot, so
	// edits made meanwhile count) judges them by score. Otherwise the first read
	// stands.
	let entries = db.transaction(readEntries);
	if (input.core && earlierCandidates.length) {
		const scores = await scoreEarlierCandidates(
			input.query,
			[...earlierCandidates].sort(
				(a, b) => a.place - b.place || Number(b.personal) - Number(a.personal),
			),
		);
		if (!isStillActive(db)) entries = [];
		else if (
			scores &&
			scoresChangeADecision(earlierCandidates, scores, earlierFloors)
		) {
			earlierScores = scores;
			entries = db.transaction(readEntries);
		}
	}
	logSearched(entries);
	return entries.map(({ entry }) => entry);
}
