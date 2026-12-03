<script lang="ts">
/**
 * The landing surface — and, in project mode, the project page.
 *
 * Everything about the home screen that is not data loading lives here: the
 * greeting, the incognito arm, the composer and its draft/attachment plumbing,
 * the prepared conversation, and the board under the composer. It was moved
 * out of `src/routes/(app)/+page.svelte` verbatim (Workspaces Slice D) so the
 * project page could be the same surface in another mode rather than a fork
 * with its own send path, its own draft flow and its own incognito arm.
 *
 * The caller loads: the layout `data` fields below and the home summary. The
 * surface renders them and owns everything you can act on. `recent` and
 * `weekly` arrive as props rather than being read from a summary object
 * because the project page scopes them differently: it passes the project's
 * own chats and has no weekly bars at all.
 */
import { goto } from "$app/navigation";
import { spotlightTarget } from "$lib/actions/spotlight";
import PhotoMarkDialog from "$lib/components/chat/PhotoMarkDialog.svelte";
import { showToast } from "$lib/stores/toast";
import {
	type ComposerMarks,
	marksAfterDrawing,
	marksAfterUndo,
} from "$lib/components/chat/composer-pictures";
import type {
	ImageMark,
	ImageMarksRequest,
} from "$lib/shared/artifacts/image-body";
import { fade, fly } from "svelte/transition";
import { readDurationToken, reducedMotionAware } from "$lib/utils/motion";
import { INCOGNITO_GREETINGS } from "$lib/i18n/chat";
import { makeGrammarFormatters } from "$lib/client/connections/status-grammar";
import {
	cleanupPreparedConversation,
	consumeHomeComposerSeed,
	consumePreviousConversationId,
	createConversationDraftRecord,
	createDraftPersistence,
	getLandingDraftConversationId,
	hasMeaningfulDraft,
	readComposerMarks,
	setConversationPersonalitySelection,
	setLandingDraftConversationId,
	storeComposerMarks,
	storePendingConversationMessage,
} from "$lib/client/conversation-session";
import {
	fetchConversationDetail,
	setConversationMemoryIncognito,
} from "$lib/client/api/conversations";
import {
	uploadKnowledgeAttachment,
	uploadRefusalFromError,
} from "$lib/client/api/knowledge";
import { extractionFromUploadResponse } from "$lib/client/extraction-poll";
import { isAttachmentReadinessReason } from "$lib/shared/attachment-readiness";
import {
	conversations,
	createNewConversation,
	updateConversationMemoryIncognitoLocal,
	upsertConversationLocal,
} from "$lib/stores/conversations";
import { projects as sidebarProjects } from "$lib/stores/projects";
import {
	currentConversationId,
	landingIncognitoArmed,
	landingIncognitoArmVisible,
	landingResetRequested,
} from "$lib/stores/ui";
import { get } from "svelte/store";
import type {
	HomeProjectCard,
	HomeRecentConversation,
	HomeRunningJob,
	HomeWeeklyBucket,
} from "$lib/client/api/home";
import HomeProjects from "$lib/components/home/HomeProjects.svelte";
import HomeRecent from "$lib/components/home/HomeRecent.svelte";
import HomeRunning from "$lib/components/home/HomeRunning.svelte";
import HomeWeeklyBars from "$lib/components/home/HomeWeeklyBars.svelte";
import {
	dayKeyFor,
	greetingFirstName,
	pickGreeting,
	readGreetingMemory,
	type ResolvedGreetingMemory,
	resolveGreetingMemory,
	timeOfDayFor,
	writeGreetingMemory,
} from "$lib/client/home/greeting";
import {
	selectedModel,
	selectedReasoningDepth,
	setSelectedReasoningDepth,
	uiLanguage,
} from "$lib/stores/settings";
import { t } from "$lib/i18n";
import DegradedCapabilitiesBanner from "$lib/components/chat/DegradedCapabilitiesBanner.svelte";
import MessageInput from "$lib/components/chat/MessageInput.svelte";
import InstructionCommandDialog from "$lib/components/instructions/InstructionCommandDialog.svelte";
import { fetchPublicPersonalityProfiles } from "$lib/client/api/admin";
import { isOsFileDropEvent } from "$lib/utils/file-drag";
import type { ModelId } from "$lib/model-types";
import type { ReasoningDepth } from "$lib/reasoning-depth-types";
import type {
	AtlasAvailability,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { ConversationDetail } from "$lib/server/services/conversation-detail/types";
import { onDestroy, onMount, tick, untrack, type Snippet } from "svelte";
import type { ConversationDraft } from "$lib/server/services/conversations";
import type {
	ArtifactSummary,
	PendingAttachment,
} from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";

/**
 * `home` is the landing surface; `project` is the same surface for one
 * project, where the greeting is the project's name, the stats line counts its
 * chats and the composer starts a chat inside it.
 */
export type HomeMode =
	| { kind: "home" }
	| {
			kind: "project";
			project: { id: string; name: string };
			chatCount: number;
			lastActivityAt: number | null;
	  };

interface Props {
	mode: HomeMode;
	/** Already scoped by the caller: all conversations on home, this project's on the project page. */
	recent?: HomeRecentConversation[];
	weekly?: HomeWeeklyBucket[];
	weeklyTotal?: number;
	/**
	 * True from the moment this surface's send handler starts, and never false
	 * again. The route binds it to stop its summary poll during the hand-off to
	 * the chat page — the flag itself belongs to the surface that sends.
	 */
	sendStarted?: boolean;
	projectControls?: Snippet;
	projectTitle?: Snippet;
	/**
	 * Land the caret in the composer on mount — set when the page was opened by
	 * the sidebar's "New chat" item, whose whole point is "start typing here".
	 * Unset for every other way in, because focusing a phone's box raises the
	 * keyboard over a page the user may have opened to read.
	 */
	focusComposer?: boolean;
	/**
	 * The home board's summary, loaded by the route (`GET /api/home/summary`)
	 * and passed down one field at a time. None of it exists on the project
	 * page, which is why every field is optional and every strip that reads one
	 * hides itself when it is missing.
	 */
	running?: HomeRunningJob | null;
	/**
	 * The projects row's cards (Workspaces Slice G). Empty on the project page,
	 * which is a project rather than a list of them, and empty for a user with
	 * none — the row draws nothing at all in both cases.
	 */
	projects?: HomeProjectCard[];
	memoryReviewCount?: number;
	memoryReviewNoticeDismissed?: boolean;
	summaryLoaded?: boolean;
	/** The layout `data` fields this surface reads. */
	displayName?: string | null;
	userId?: string | null;
	isAdmin?: boolean;
	maxMessageLength?: number;
	composerCommandRegistryEnabled?: boolean;
	atlasAvailability?: AtlasAvailability | null;
	initialPersonalityId?: string | null;
}

let {
	mode,
	recent = [],
	weekly = [],
	weeklyTotal = 0,
	sendStarted = $bindable(false),
	running = null,
	projects = [],
	summaryLoaded = false,
	displayName = null,
	userId = null,
	isAdmin = false,
	maxMessageLength = 10000,
	composerCommandRegistryEnabled = false,
	atlasAvailability = null,
	initialPersonalityId = null,
	projectControls,
	projectTitle,
	focusComposer = false,
}: Props = $props();

const isProjectMode = $derived(mode.kind === "project");
const projectId = $derived(mode.kind === "project" ? mode.project.id : null);
const projectName = $derived(mode.kind === "project" ? mode.project.name : "");

// The same clock HomeRecent reads its "3 hours ago" against, so the project's
// stats line and the lines under it cannot disagree about how long ago
// something was.
const formatters = $derived(
	makeGrammarFormatters($uiLanguage, () => nowSeconds * 1000),
);

// "3 chats · active 3 hours ago". The count is the project's total (not the
// capped list's length) and the time is its newest *chat* activity — the same
// column the sidebar's ordering uses, so the two surfaces cannot disagree.
// A project with no chats has no last activity; it says "active now", which is
// true of the page the user just opened onto it.
const projectStats = $derived.by(() => {
	if (mode.kind !== "project") return "";
	const relative = formatters.relative(mode.lastActivityAt ?? nowSeconds);
	return $t(mode.chatCount === 1 ? "projects.statsOne" : "projects.stats", {
		count: mode.chatCount,
		relative,
	});
});

// The board is a server snapshot: the landing reads its summary on arrival
// and every 30 seconds, the project page reads its chats once per load. A
// rename lands in the sidebar's stores the moment it is saved, so each line
// takes its title, and each project card its name, from there whenever the
// store lists it, and the sidebar and the board never call one thing by two
// names.
const recentLines = $derived.by(() => {
	const titles = new Map(
		$conversations.map((conversation) => [conversation.id, conversation.title]),
	);
	return recent.map((line) => {
		const title = titles.get(line.id);
		return title === undefined || title === line.title
			? line
			: { ...line, title };
	});
});
const projectCards = $derived.by(() => {
	const names = new Map(
		$sidebarProjects.map((project) => [project.id, project.name]),
	);
	return projects.map((card) => {
		const name = names.get(card.id);
		return name === undefined || name === card.name ? card : { ...card, name };
	});
});

// The composer's empty box names the project it will start a chat in — the one
// place the box can belong to something before the chat exists. Home mode
// passes nothing, which leaves MessageInput on the ordinary placeholder.
const composerPlaceholder = $derived(
	isProjectMode
		? $t("projects.startChatPlaceholder", { name: projectName })
		: null,
);

// prefers-reduced-motion: the CSS reset in app.css cannot reach this
// JS-driven transition (see motion.ts), so wrap it explicitly.
const boardFly = reducedMotionAware(fly);
const statusFade = reducedMotionAware(fade);
const greetingFade = reducedMotionAware(fade);
// The home board's three strips under the composer arrive together once the
// summary lands, rather than popping in one at a time as each read returns.

function canReuseLandingPreparedConversation(
	detail: Pick<
		ConversationDetail,
		"conversation" | "messages" | "generatedFiles"
	>,
): boolean {
	return (
		detail.conversation.title === "New Conversation" &&
		(detail.messages?.length ?? 0) === 0 &&
		(detail.generatedFiles?.length ?? 0) === 0 &&
		// The draft must already belong where this surface would send it. A
		// draft prepared on the landing page has no project and a draft
		// prepared on a project's page has that project: adopting the other
		// one would send the first message into a folder the composer never
		// named, or out of the one it did.
		(detail.conversation.projectId ?? null) === projectId
	);
}

async function navigateToConversationFromLanding(params: {
	conversationId: string;
	goto: (href: string) => Promise<void>;
	hardNavigate?: ((href: string) => void) | null;
	bootstrap?: boolean;
}): Promise<void> {
	const href = `/chat/${params.conversationId}${params.bootstrap ? "?view=bootstrap" : ""}`;

	// The landing-to-chat bootstrap path is vulnerable to stale SPA state after deploys
	// or restarts. Prefer a full document navigation when available so the browser cannot
	// remain visually stuck on the landing surface while the new chat is already running.
	if (params.hardNavigate) {
		params.hardNavigate(href);
		return;
	}

	await params.goto(href);
}

type MessageInputSendPayload = {
	message: string;
	attachmentIds: string[];
	attachments: ArtifactSummary[];
	conversationId: string | null;
	linkedSources?: LinkedContextSource[];
	pendingSkill?:
		| import("$lib/server/services/skills/types").PendingSkillSelection
		| null;
	modelId?: ModelId;
	reasoningDepth?: ReasoningDepth;
	forceWebSearch?: boolean;
	// Issue 7.2 — composer connection capability selection for this turn.
	enabledConnectionCapabilities?: string[];
	atlasMode?: boolean;
	atlasProfile?: AtlasProfile | null;
	atlasAction?: "create";
	clientAtlasTurnId?: string | null;
	imageMarks?: ImageMarksRequest | null;
	markedPicture?: {
		artifactId: string;
		name: string;
		addedRef: boolean;
		version: number | null;
	} | null;
};

type MessageInputDraftPayload = {
	conversationId: string | null;
	draftText: string;
	selectedAttachmentIds: string[];
	selectedAttachments: PendingAttachment[];
	selectedLinkedSources: LinkedContextSource[];
	pendingSkill:
		| import("$lib/server/services/skills/types").PendingSkillSelection
		| null;
	atlasMode?: boolean;
	atlasProfile?: AtlasProfile | null;
	clientAtlasTurnId?: string | null;
	retainPreparedConversation?: boolean;
};

let creating = $state(false);
let error: string | null = $state(null);
let isFromChat = $state(false);
let animateIn = $state(false);
let pendingMessagePreview = $state("");
let preparedConversationId: string | null = $state(null);

// Handed up by the dialog host the moment it mounts. Null until then, so a
// command selected before hydration is a no-op rather than a crash — the tray
// cannot be opened before then either.
let openInstructionDialog: ((text: string) => void) | null = $state(null);
let preparedConversationPromise: Promise<string> | null = null;
let preparedConversationValidationPromise: Promise<void> | null = null;
// Moves every time this surface lets go of the conversation it was preparing —
// a scope change, "New chat". A creation still in flight when that happens is
// an answer for a composer that no longer exists, and must not be adopted
// afterwards (see `createPreparedConversationForScope`).
let preparedConversationEpoch = $state(0);
let conversationDraft: ConversationDraft | null = $state(null);
const draftPersistence = createDraftPersistence();

// Picked once per mount (not at arm time) so it is ready the instant the
// button is tapped, and stable for the rest of the page's life — no re-roll
// on reactive updates. Only ever shown after arming, so the SSR render (which
// never arms) is unaffected by the client-only Math.random() pick.
let incognitoGreetingIndex = $state(-1);
const incognitoGreeting = $derived.by(() => {
	if (incognitoGreetingIndex < 0) return "";
	const pool = INCOGNITO_GREETINGS[$uiLanguage] ?? INCOGNITO_GREETINGS.en;
	return (
		pool[incognitoGreetingIndex % pool.length] ?? INCOGNITO_GREETINGS.en[0]
	);
});
$effect(() => {
	landingIncognitoArmVisible.set(!sendStarted);
});

function toggleLandingIncognito() {
	landingIncognitoArmed.update((armed) => !armed);
}

/**
 * Drain the "New chat" signal (`stores/ui.ts`), once. Returns whether this
 * call is the one that got it, so the two places that can be standing when
 * it arrives — an already-mounted landing, and a landing mounting because of
 * the navigation that raised it — each do their own half and neither does
 * the other's.
 */
function consumeLandingResetRequest(): boolean {
	if (!get(landingResetRequested)) return false;
	landingResetRequested.set(false);
	return true;
}

/**
 * "New chat" pressed while this page was already the page on screen: the
 * navigation went to the URL it is already on and nothing remounted, so the
 * reset `onMount` would have done has to happen here instead.
 *
 * Letting go of the prepared conversation is the other half. A draft typed
 * on an armed landing has already created one, and it is incognito; leaving
 * it attached would put the next message into an incognito conversation
 * under a page that now says it is a normal one. What the user typed is
 * untouched — the composer's text is its own state, and the next keystroke
 * makes a fresh conversation for it.
 */
function resetLandingForNewChat() {
	landingIncognitoArmed.set(false);
	incognitoReconciliation = null;
	requestedIncognito = false;
	confirmedIncognito = false;

	const staleConversationId = preparedConversationId;
	preparedConversationId = null;
	preparedConversationPromise = null;
	preparedConversationEpoch += 1;
	setLandingDraftConversationId(null);
	draftPersistence.clear();
	conversationDraft = null;
	if (staleConversationId) {
		cleanupPreparedConversation({ conversationId: staleConversationId });
	}

	// A new chat gets a new line, as a fresh landing does.
	incognitoGreetingIndex = Math.floor(
		Math.random() * INCOGNITO_GREETINGS.en.length,
	);
}

$effect(() => {
	if (!$landingResetRequested) return;
	untrack(() => {
		if (!consumeLandingResetRequest()) return;
		resetLandingForNewChat();
	});
});

// `/projects/[projectId]` is one route, so the sidebar's door to another
// project is a client-side navigation that reuses this component and changes
// only `mode`. Everything this surface holds in `$state` survives that, and one
// of those — the prepared conversation — belongs to the project the user just
// left. Adopting it here would put the first message into that folder while the
// composer says it starts a chat in the project now on screen (2026-09-24
// review: a draft typed on the Vienna page, then the Lisbon page's Send, wrote
// the chat into Vienna). So a scope change forgets the draft the way "New chat"
// forgets one — including deleting the empty conversation it had already made,
// since it can never be filled from here. The composer's text is its own state
// and stays where it is; the next keystroke, or the send itself, prepares a
// conversation for the project on screen.
let scopedProjectId = $state(untrack(() => projectId));

$effect(() => {
	const scope = projectId;
	if (scopedProjectId === scope) return;
	scopedProjectId = scope;
	untrack(() => {
		const staleConversationId = preparedConversationId;
		preparedConversationId = null;
		preparedConversationPromise = null;
		preparedConversationEpoch += 1;
		incognitoReconciliation = null;
		setLandingDraftConversationId(null);
		draftPersistence.clear();
		conversationDraft = null;
		if (staleConversationId) {
			cleanupPreparedConversation({ conversationId: staleConversationId });
		}
	});
});

// Carry the choice through draft creation, and serialize rapid toggles.
let incognitoReconciliation: Promise<boolean> | null = null;
let requestedIncognito = false;
let confirmedIncognito = false;
$effect(() => {
	const armed = $landingIncognitoArmed;
	untrack(() => {
		if (requestedIncognito === armed) return;
		requestedIncognito = armed;
		const pending = preparedConversationPromise;
		const epoch = preparedConversationEpoch;
		if (!pending && !preparedConversationId) return;
		const previous = incognitoReconciliation;
		incognitoReconciliation = (async () => {
			try {
				await previous;
				if (!pending) await preparedConversationValidationPromise;
				const id = pending ? await pending : preparedConversationId;
				if (epoch !== preparedConversationEpoch || !id) return false;
				await setConversationMemoryIncognito(id, armed);
				if (epoch !== preparedConversationEpoch) return false;
				confirmedIncognito = armed;
				updateConversationMemoryIncognitoLocal(id, armed);
				return true;
			} catch {
				if (
					epoch === preparedConversationEpoch &&
					requestedIncognito === armed
				) {
					landingIncognitoArmed.set(confirmedIncognito);
					showToast({
						type: "error",
						message: $t("chat.incognitoChangeFailed"),
					});
				}
				return false;
			}
		})();
	});
});

// Resolve before MessageInput clears the draft. A failed or superseded choice
// leaves its text and attachments ready for the person to send again.
async function confirmIncognitoBeforeSend(): Promise<boolean> {
	const epoch = preparedConversationEpoch;
	const armed = $landingIncognitoArmed;
	await tick();
	const pending = incognitoReconciliation;
	const confirmed = pending ? await pending : true;
	return (
		confirmed &&
		epoch === preparedConversationEpoch &&
		pending === incognitoReconciliation &&
		armed === $landingIncognitoArmed
	);
}

// The first name or nothing — see greetingFirstName. The email is deliberately
// NOT a fallback: "Good morning, levente.alf." is an address read aloud, and
// the nameless line is a better sentence than that.
const greetingName = $derived(greetingFirstName(displayName));
let homeComposerLayer = $state<HTMLDivElement | null>(null);
// Auto margins settle the layout. Animate only the change in its resting
// position, continuing from the visible position if a second part arrives.
function glideHomeColumn(column: HTMLDivElement) {
	const layer = column.parentElement;
	if (
		!layer ||
		typeof ResizeObserver === "undefined" ||
		typeof matchMedia === "undefined"
	)
		return;
	const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
	let previousTop = column.offsetTop;
	let previousHeight = layer.parentElement?.clientHeight ?? layer.clientHeight;
	let motion: Animation | undefined;
	const observer = new ResizeObserver(() => {
		const top = column.offsetTop;
		const height = layer.parentElement?.clientHeight ?? layer.clientHeight;
		if (
			layer.classList.contains("home-composer-layer") &&
			!reducedMotion.matches &&
			height === previousHeight &&
			top !== previousTop
		) {
			const shownTop =
				column.getBoundingClientRect().top - layer.getBoundingClientRect().top;
			motion?.cancel();
			const style = getComputedStyle(column);
			motion = column.animate?.(
				[
					{ translate: `0 ${previousTop - top + shownTop - top}px` },
					{ translate: "0 0" },
				],
				{
					duration: readDurationToken(style, "emphasis"),
					easing: style.getPropertyValue("--ease-out").trim(),
				},
			);
		}
		previousTop = top;
		previousHeight = height;
	});
	observer.observe(column);
	const clearMotion = () => motion?.cancel();
	reducedMotion.addEventListener("change", clearMotion);
	return {
		destroy() {
			observer.disconnect();
			clearMotion();
			reducedMotion.removeEventListener("change", clearMotion);
		},
	};
}

let nowSeconds = $state(Math.floor(Date.now() / 1000));

// The greeting. The pool, the weights and the rule live in
// $lib/client/home/greeting.ts; this end only feeds it what the home screen
// already knows and renders the two forms it hands back.
//
// Fixed at mount rather than following `nowSeconds`: the pick is keyed on the
// time-of-day SLOT, so a ticking clock would change nothing four hours out of
// four and would re-run the pick every fifteen seconds to prove it. A page
// left open across a slot boundary keeps the line it was opened with, which is
// the behaviour you want from a heading somebody may be reading.
let greetingClock = $state(new Date());
// Defaults to "not the first visit": the line claiming otherwise must wait for
// localStorage, which only exists after mount, and claiming it on the server
// would make the first paint wrong for every reload of the day.
let greetingMemory = $state<ResolvedGreetingMemory>({
	firstVisitToday: false,
	excludeKey: null,
	firstSlot: timeOfDayFor(new Date().getHours()),
});
// The write below must never run before the read in onMount, or it would stamp
// today's date into storage and every later load would read itself back as the
// first visit of the day.
let greetingMemoryRead = $state(false);

// The summary-fed groups (quiet/busy week, back after a gap, running job) are
// gated on `summaryLoaded`, so the first paint draws from the
// generic, time-of-day and weekday lines and the greeting may change once when
// the summary lands a few tens of milliseconds later. That is the honest
// order: those lines assert something about the user's week, and asserting it
// before the read returns would mean asserting it from an empty summary.
const greeting = $derived(
	pickGreeting({
		name: greetingName,
		// The id, not the name: two people called Anna get different lines, and
		// a rename does not reshuffle yours.
		userKey: userId ?? "",
		now: greetingClock,
		language: $uiLanguage,
		summaryLoaded,
		week: {
			counts: weekly.map((week) => week.count),
			total: weeklyTotal,
		},
		running: running ? { kind: running.kind } : null,
		firstVisitToday: greetingMemory.firstVisitToday,
		excludeKey: greetingMemory.excludeKey,
		translate: $t,
	}),
);
const greetingPlain = $derived(greeting.plain);
const activeGreeting = $derived(greetingName ? greeting.named : greeting.plain);

// Remembers today's line so tomorrow's pick can avoid it. Runs in the browser
// only, and `writeGreetingMemory` swallows a storage that refuses to be
// written to.
$effect(() => {
	if (!greetingMemoryRead) return;
	writeGreetingMemory({
		day: dayKeyFor(greetingClock),
		firstSlot: greetingMemory.firstSlot,
		key: greeting.key,
	});
});

let fileDragActive = $state(false);
let personalityProfiles: Array<{
	id: string;
	name: string;
	description: string;
}> = $state([]);
let selectedPersonalityId: string | null = $state(
	untrack(() => initialPersonalityId) ?? null,
);
let dragEnterCount = 0;
let uploadFilesFn: ((files: FileList | null) => Promise<void>) | null = null;

function handleUploadReady(
	uploadFn: (files: FileList | null) => Promise<void>,
) {
	uploadFilesFn = uploadFn;
}

type UploadFileResult =
	| {
			success: true;
			/**
			 * The upload's extraction job rides INSIDE the attachment, on
			 * `PendingAttachment.extraction`. It used to travel beside it only
			 * because that field did not exist when this page was written.
			 */
			attachment: import("$lib/server/services/knowledge/types").PendingAttachment;
	  }
	| { success: false; fileName: string; error: string };

async function uploadSingleFile(
	file: File,
	conversationId: string,
): Promise<UploadFileResult> {
	try {
		const result = await uploadKnowledgeAttachment(file, conversationId);
		if (result?.artifact) {
			return {
				success: true,
				attachment: {
					artifact: result.artifact,
					promptReady: Boolean(result.promptReady),
					promptArtifactId:
						typeof result.promptArtifactId === "string"
							? result.promptArtifactId
							: null,
					readinessError:
						typeof result.readinessError === "string" &&
						result.readinessError.trim()
							? result.readinessError
							: null,
					// The code beside the sentence is what the composer renders,
					// so a Hungarian user reads Hungarian. The sentence stays for
					// a build whose server has not shipped the codes yet.
					readinessErrorCode: isAttachmentReadinessReason(
						result.readinessErrorCode,
					)
						? result.readinessErrorCode
						: null,
					extraction: extractionFromUploadResponse(result) ?? undefined,
				},
			};
		}
		return {
			success: false,
			fileName: file.name,
			error: $t("knowledge.uploadFailedFallback"),
		};
	} catch (err) {
		// A refused type answers with an i18n key; the `error` string beside it
		// is English whatever the user's language is.
		const refusal = uploadRefusalFromError(err, file);
		return {
			success: false,
			fileName: file.name,
			error: refusal
				? $t(refusal.key, refusal.params)
				: err instanceof Error
					? err.message
					: $t("knowledge.uploadFailedFallback"),
		};
	}
}

function handleUploadFiles(payload: {
	files: File[];
	conversationId: string;
	done: (result: UploadFileResult, index?: number) => void;
}) {
	payload.files.forEach((file, index) => {
		void uploadSingleFile(file, payload.conversationId).then((result) =>
			payload.done(result, index),
		);
	});
}

function handleDragEnter(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	dragEnterCount += 1;
	fileDragActive = true;
}

function handleDragOver(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	if (event.dataTransfer) {
		event.dataTransfer.dropEffect = "copy";
	}
}

function handleDragLeave(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	dragEnterCount -= 1;
	if (dragEnterCount <= 0) {
		dragEnterCount = 0;
		fileDragActive = false;
	}
}

function handleDrop(event: DragEvent) {
	dragEnterCount = 0;
	fileDragActive = false;
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	const files = event.dataTransfer?.files;
	if (!files || files.length === 0) return;
	void uploadFilesFn?.(files);
}

onMount(() => {
	// A previous landing visit's incognito state must not leak into this one.
	// The draft restore can re-arm this visit from the stored conversation.
	landingIncognitoArmed.set(false);

	const previousId = consumePreviousConversationId();
	if (previousId) {
		isFromChat = true;
		setTimeout(() => {
			animateIn = true;
		}, 50);
	} else {
		animateIn = true;
	}

	// Arriving because "New chat" was pressed somewhere else: do not resume
	// the landing draft's own conversation. It may be the incognito one the
	// user is walking away from, and "new" is the whole request. Drained
	// here, before the restore below reads it, so the effect above finds
	// nothing left to do on this mount.
	if (consumeLandingResetRequest()) {
		const staleConversationId = getLandingDraftConversationId();
		setLandingDraftConversationId(null);
		if (staleConversationId) {
			cleanupPreparedConversation({ conversationId: staleConversationId });
		}
	}

	const storedConversationId = getLandingDraftConversationId();
	if (storedConversationId) {
		preparedConversationId = storedConversationId;
		heldMarks = readComposerMarks(storedConversationId);
		preparedConversationValidationPromise = restorePreparedConversation(
			storedConversationId,
		).finally(() => {
			preparedConversationValidationPromise = null;
		});
	}

	// The Feature Guide's "Try it" left an example for Home's box; a project
	// page leaves it waiting. It goes in only after the restore above has had its
	// say, so that read's promise is handed over now, while the field still holds
	// it (the field clears itself when the read ends).
	if (mode.kind === "home") {
		const example = consumeHomeComposerSeed();
		if (example !== null) {
			void putWaitingExampleInBox(
				example,
				preparedConversationValidationPromise,
			);
		}
	}

	// Incognito greeting pick — client-only (see the field's own comment) and
	// independent of the picked-once-per-day memory below, on purpose: this
	// line is not trying to avoid repeating itself across visits the way the
	// normal greeting does, only within a single mount.
	incognitoGreetingIndex = Math.floor(
		Math.random() * INCOGNITO_GREETINGS.en.length,
	);

	// The browser's clock and the browser's memory of yesterday's line, neither
	// of which the server could have supplied.
	greetingClock = new Date();
	greetingMemory = resolveGreetingMemory(
		readGreetingMemory(),
		dayKeyFor(greetingClock),
		timeOfDayFor(greetingClock.getHours()),
	);
	greetingMemoryRead = true;

	void fetchPublicPersonalityProfiles()
		.then((p) => (personalityProfiles = p))
		.catch(() => {});

	// The clock the board's relative times are read against. It ticks every 15
	// seconds so the running line's elapsed time does not sit still between
	// summary polls; the polling itself is the route's (it owns the summary).
	const clockTimer = setInterval(() => {
		nowSeconds = Math.floor(Date.now() / 1000);
	}, 15_000);
	return () => {
		clearInterval(clockTimer);
	};
});

onDestroy(() => {
	void draftPersistence.flush();
	// Leaving the landing page — Header's phone mask button must not keep
	// showing (or keep armable) for a route that is no longer this page.
	landingIncognitoArmVisible.set(false);
	// And the armed flag goes with it. `onMount` resets it too, but on a
	// client-side return to "/" (arm, open Knowledge, come back) that reset
	// lands a beat after the first paint, which would otherwise be a landing
	// page dressed as incognito over a conversation that is not.
	landingIncognitoArmed.set(false);
});

async function ensurePreparedConversation(): Promise<string> {
	if (preparedConversationValidationPromise) {
		await preparedConversationValidationPromise;
	}
	if (preparedConversationId) {
		return preparedConversationId;
	}
	if (!preparedConversationPromise) {
		const creation = createPreparedConversationForScope();
		// Identity, not just "clear it": a scope change leaves a creation in
		// flight and lets the next one start (see the scope effect above), so a
		// late settle must not take the field away from the newer promise.
		const pending = creation.finally(() => {
			if (preparedConversationPromise === pending) {
				preparedConversationPromise = null;
			}
		});
		preparedConversationPromise = pending;
	}
	return preparedConversationPromise;
}

/**
 * Create the landing draft's conversation for the scope the composer is on
 * RIGHT NOW, and adopt it only if that is still where the answer lands.
 *
 * The creating POST can outlive the page's attention: the sidebar's project
 * door is a client-side navigation that reuses this component, so a keystroke
 * can have a creation in flight when the user walks to another project. That
 * answer belongs to the project the user has left — the composer on screen can
 * never fill it — so it is deleted, and the caller is answered with a
 * conversation for the scope on screen instead. Returning the stale id is what
 * let the bug survive its first fix: `ensureConversation` is a promise about
 * the composer as it is NOW, MessageInput adopts whatever it resolves with
 * into its own binding, and the draft it then emitted from that binding
 * re-attached the abandoned conversation and put the next message back into
 * the project the user had walked away from (2026-09-24 review, the in-flight
 * half of the draft-adoption bug).
 *
 * A send that was already waiting on the abandoned promise gets the same
 * answer as everyone else, and writes where the composer is looking when the
 * answer comes back — which is what the page under the user's eyes claims.
 */
async function createPreparedConversationForScope(): Promise<string> {
	const epoch = preparedConversationEpoch;
	const armedAtCreation = $landingIncognitoArmed;
	const scope = projectId;
	const id = await createNewConversation({
		memoryIncognito: armedAtCreation,
		projectId: scope,
	});
	if (epoch !== preparedConversationEpoch || scope !== projectId) {
		cleanupPreparedConversation({ conversationId: id });
		return ensurePreparedConversation();
	}
	confirmedIncognito = armedAtCreation;
	preparedConversationId = id;
	setLandingDraftConversationId(id);
	return id;
}

/** Memory words belong to the project where the command began. Unlike a draft
 * preparer, this barrier must never adopt a replacement project's chat. */
async function prepareMemoryNote(): Promise<string> {
	const epoch = preparedConversationEpoch;
	const originProject = projectId;
	if ($landingIncognitoArmed)
		throw new Error("Incognito does not accept memory notes");
	const id = await ensurePreparedConversation();
	if (incognitoReconciliation && !(await incognitoReconciliation)) {
		throw new Error("Could not confirm conversation memory mode");
	}
	if (
		epoch !== preparedConversationEpoch ||
		originProject !== projectId ||
		$landingIncognitoArmed
	)
		throw new Error("Memory command context changed");
	return id;
}

/** The photo open for marking: the landing page has no panel, so it gets its own screen. */
let markingPhoto = $state.raw<{ id: string; name: string } | null>(null);
let heldMarks = $state.raw<ComposerMarks | null>(null);
// Kept under the prepared conversation, as the chat page keeps its own: the photo
// comes back with the draft after a reload, and its boxes come back with it.
$effect(() => {
	if (preparedConversationId) {
		storeComposerMarks(preparedConversationId, heldMarks);
	}
});

function changeMarks(photo: { id: string; name: string }, marks: ImageMark[]) {
	if (marks.length === 0) {
		heldMarks = null;
		return;
	}
	const next: ComposerMarks = {
		uploadArtifactId: photo.id,
		marks,
		artifactId: photo.id,
		name: photo.name,
		version: null,
	};
	const { displaced } = marksAfterDrawing(heldMarks, next);
	heldMarks = next;
	if (displaced) {
		showToast({
			type: "success",
			message: $t("artifacts.image.panel.marksMoved", { name: photo.name }),
			actionLabel: $t("artifacts.image.panel.marksMovedUndo"),
			onAction: () => {
				heldMarks = marksAfterUndo(heldMarks, next, displaced);
			},
		});
	}
}

async function handleSend(payload: MessageInputSendPayload) {
	if (creating) return;
	const text = payload.message;

	sendStarted = true;
	creating = true;
	error = null;
	pendingMessagePreview = text;

	try {
		const id = payload.conversationId ?? (await ensurePreparedConversation());
		await tick();
		// Finish applying the draft's memory mode before the first send locks it.
		if (incognitoReconciliation) await incognitoReconciliation;
		currentConversationId.set(id);
		upsertConversationLocal(
			id,
			"New Conversation",
			Date.now() / 1000,
			undefined,
			$landingIncognitoArmed,
		);
		setConversationPersonalitySelection(id, selectedPersonalityId);
		setLandingDraftConversationId(null);
		conversationDraft = null;
		draftPersistence.clear();
		void draftPersistence.persist(
			{
				conversationId: id,
				draftText: "",
				selectedAttachmentIds: [],
				selectedLinkedSources: [],
				pendingSkill: null,
				atlasMode: false,
				atlasProfile: null,
				clientAtlasTurnId: null,
			},
			true,
		);
		storePendingConversationMessage(id, {
			message: text,
			attachmentIds: payload.attachmentIds,
			attachments: payload.attachments,
			// The project rides with the pending message as well as being set on
			// the creation above, so the first turn's home survives the hand-off
			// even when the conversation was already prepared.
			projectId,
			linkedSources: payload.linkedSources ?? [],
			pendingSkill: payload.pendingSkill ?? null,
			modelId: payload.modelId ?? $selectedModel,
			personalityProfileId: selectedPersonalityId,
			reasoningDepth: payload.reasoningDepth ?? $selectedReasoningDepth,
			forceWebSearch: payload.forceWebSearch === true,
			enabledConnectionCapabilities: payload.enabledConnectionCapabilities,
			atlasMode: payload.atlasMode === true,
			atlasProfile: payload.atlasProfile ?? null,
			atlasAction: payload.atlasAction ?? "create",
			clientAtlasTurnId: payload.clientAtlasTurnId ?? null,
			imageMarks: payload.imageMarks ?? null,
			markedPicture: payload.markedPicture ?? null,
		});
		// Now, not from the effect: the chat page opens on this id, and would read
		// the boxes the first message is carrying back into its composer.
		heldMarks = null;
		storeComposerMarks(id, null);
		await navigateToConversationFromLanding({
			conversationId: id,
			goto: (href) => goto(href),
			hardNavigate:
				typeof window !== "undefined"
					? (href) => window.location.assign(href)
					: null,
			bootstrap: true,
		});
	} catch {
		error = $t("chat.failedCreateConversation");
		sendStarted = false;
		pendingMessagePreview = "";
	} finally {
		creating = false;
	}
}

function forgetRestoredMarks(conversationId: string) {
	heldMarks = null;
	storeComposerMarks(conversationId, null);
}

async function restorePreparedConversation(conversationId: string) {
	try {
		const payload = await fetchConversationDetail(conversationId);
		if (!canReuseLandingPreparedConversation(payload)) {
			forgetRestoredMarks(conversationId);
			preparedConversationId = null;
			conversationDraft = null;
			setLandingDraftConversationId(null);
			return;
		}
		// Boxes belong to a tile: a photo the draft no longer holds takes them along.
		const markedPhoto = heldMarks?.uploadArtifactId;
		if (
			markedPhoto &&
			!payload.draft?.selectedAttachmentIds.includes(markedPhoto)
		) {
			forgetRestoredMarks(conversationId);
		}
		// The draft can return on reload. Restore its saved mode without another write.
		if (payload.conversation.memoryIncognito) {
			requestedIncognito = true;
			confirmedIncognito = true;
			landingIncognitoArmed.set(true);
		}
		conversationDraft = payload.draft ?? null;
	} catch {
		forgetRestoredMarks(conversationId);
		preparedConversationId = null;
		conversationDraft = null;
		setLandingDraftConversationId(null);
	}
}

/**
 * "Try it" on the Feature Guide left `example` for this box. It goes in
 * unsent, so the person changes it first, and it never replaces words the
 * person already has. The landing page's saved draft is read back first
 * (`restoring`), and what it holds decides:
 *
 * - Words: they are the person's. The example is dropped and a toast says so.
 * - No words but something else (`hasMeaningfulDraft`: files, linked sources, a
 *   skill, Atlas mode): the example becomes the draft's words and the rest
 *   stays. The composer takes a saved draft that arrives after it opened only
 *   when the draft has words, so one with none is not on screen yet, and a
 *   toast about a message in the box would be about nothing the person can see.
 *   With the example as its words the composer takes the draft and draws what
 *   Home hands it: the files, Atlas mode, and linked sources while the command
 *   registry is on. Home hands it no skill, so a saved skill is not drawn.
 * - Nothing: no draft, and the example goes in as if there were none.
 */
async function putWaitingExampleInBox(
	example: string,
	restoring: Promise<void> | null,
) {
	await restoring;
	// The page was left while the saved draft was read: a toast now would land
	// on whatever page the person went to.
	if (!homeComposerLayer) return;

	const saved = conversationDraft;
	if (
		saved &&
		hasMeaningfulDraft(
			saved.draftText,
			saved.selectedAttachmentIds,
			saved.selectedLinkedSources,
			saved.pendingSkill,
			saved.atlasMode === true,
		)
	) {
		if (saved.draftText.trim() !== "") {
			showToast({ type: "success", message: $t("guide.tryItDraftKept") });
			return;
		}
		// The new `updatedAt` is what makes the composer look at the draft again.
		conversationDraft = { ...saved, draftText: example, updatedAt: Date.now() };
	} else {
		const draft = createConversationDraftRecord({
			conversationId: preparedConversationId,
			draftText: example,
			selectedAttachmentIds: [],
			selectedAttachments: [],
		});
		if (!draft) return;
		conversationDraft = draft;
	}
	// The composer takes the draft when its effect has run, and the caret goes
	// in after it.
	await tick();
	homeComposerLayer?.querySelector("textarea")?.focus();
}

function handleDraftChange(payload: MessageInputDraftPayload) {
	const nextDraft = createConversationDraftRecord({
		conversationId: payload.conversationId,
		fallbackConversationId: preparedConversationId,
		draftText: payload.draftText,
		selectedAttachmentIds: payload.selectedAttachmentIds,
		selectedAttachments: payload.selectedAttachments,
		selectedLinkedSources: payload.selectedLinkedSources,
		pendingSkill: payload.pendingSkill,
		atlasMode: payload.atlasMode === true,
		atlasProfile: payload.atlasProfile ?? null,
		clientAtlasTurnId: payload.clientAtlasTurnId ?? null,
	});
	const stalePreparedConversationId =
		payload.conversationId ?? preparedConversationId ?? null;

	if (!nextDraft) {
		conversationDraft = null;
		if (sendStarted || creating) {
			return;
		}
		// During /clear Undo, remove the saved text while keeping the prepared
		// chat that owns its uploaded files. The toast's expiry can release it.
		if (payload.retainPreparedConversation) {
			if (stalePreparedConversationId) {
				void draftPersistence.persist(
					{
						conversationId: stalePreparedConversationId,
						draftText: "",
						selectedAttachmentIds: [],
					},
					true,
				);
			}
			return;
		}
		preparedConversationId = null;
		setLandingDraftConversationId(null);
		if (stalePreparedConversationId) {
			cleanupPreparedConversation({
				conversationId: stalePreparedConversationId,
			});
		}
		return;
	}

	conversationDraft = nextDraft;
	if (nextDraft.conversationId !== "draft") {
		preparedConversationId = nextDraft.conversationId;
		setLandingDraftConversationId(nextDraft.conversationId);
	}
	void draftPersistence.persist({
		conversationId: nextDraft.conversationId,
		draftText: payload.draftText,
		selectedAttachmentIds: payload.selectedAttachmentIds,
		selectedLinkedSources: payload.selectedLinkedSources,
		pendingSkill: payload.pendingSkill,
		atlasMode: payload.atlasMode === true,
		atlasProfile: payload.atlasProfile ?? null,
		clientAtlasTurnId: payload.clientAtlasTurnId ?? null,
	});
}
</script>

<div
	class="chat-page flex h-full min-w-0 flex-col bg-surface-page" class:composer-drop-active={fileDragActive}
	role="region"
	aria-label={$t('chat.landingRegionLabel')}
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
>
	<div
		class="chat-stage relative flex min-h-0 flex-1 overflow-hidden rounded-lg"
		class:stage--incognito={$landingIncognitoArmed}
		class:home-stage={!isProjectMode && !sendStarted}
	>
		<div
			bind:this={homeComposerLayer}
			class="composer-layer"
			class:home-composer-layer={!isProjectMode && !sendStarted}
			data-testid={!isProjectMode && summaryLoaded && !sendStarted && !$landingIncognitoArmed ? "home-board" : undefined}
			class:project-composer-layer={isProjectMode && !sendStarted}
			class:composer-layer-animate={isFromChat && animateIn}
			class:composer-layer-no-animate={!isFromChat}
			class:composer-layer-handoff={sendStarted}
		>
			<div class="home-column mx-auto flex w-full max-w-[780px] flex-col"
				class:px-1={isProjectMode}
				use:glideHomeColumn>
				{#if !sendStarted}
					{#if isProjectMode}
						<header class="project-header">
							{#if projectTitle}
								{@render projectTitle()}
							{:else}
								<h1 data-testid="project-greeting" class:home-greeting--incognito={$landingIncognitoArmed}>{projectName}</h1>
							{/if}
							{#if !$landingIncognitoArmed}
								<p class="project-stats" data-testid="project-stats">{projectStats}</p>
							{/if}
							{@render projectControls?.()}
						</header>
					{:else}
						<div class="home-band" use:spotlightTarget={"home.home"} in:greetingFade={{ duration: isFromChat ? 400 : 0, delay: isFromChat ? 100 : 0 }}>
							{#if $landingIncognitoArmed}
								<h1 class="home-greeting home-greeting--incognito" data-testid="home-greeting">
									{incognitoGreeting}
								</h1>
							{:else}
								<h1 class="home-greeting" data-testid="home-greeting">
									<span class="home-greeting-full">{activeGreeting}</span>
									<span class="home-greeting-plain">{greetingPlain}</span>
								</h1>
								<HomeWeeklyBars weeks={weekly} total={weeklyTotal} />
							{/if}
						</div>
					{/if}
				{/if}

				{#if creating && pendingMessagePreview}
					<div class="pending-message-preview" transition:statusFade={{ duration: 150 }}>
						<div class="pending-message-label">{$t('startingConversation')}</div>
						<p class="pending-message-body">{pendingMessagePreview}</p>
					</div>
				{/if}

				{#if error}
					<div class="w-full rounded-md border border-danger bg-surface-page p-md text-sm font-sans text-danger shadow-sm" role="alert">
						{error}
					</div>
				{/if}

				{#if creating}
					<div class="creating-indicator" transition:statusFade={{ duration: 150 }}>
						<div class="spinner"></div>
						<span class="text-sm text-text-muted">{$t('openingChat')}</span>
					</div>
				{/if}

				<MessageInput
					dropState={fileDragActive ? "ready" : undefined}
					onSend={handleSend}
					beforeSend={confirmIncognitoBeforeSend}
					onDraftChange={handleDraftChange}
					draftUndoScope={preparedConversationEpoch}
					disabled={creating}
					maxLength={maxMessageLength}
					showSlashHintProp={false}
					composerCommandRegistryEnabled={composerCommandRegistryEnabled}
					onInstructionCommand={(text) => openInstructionDialog?.(text)}
					conversationId={preparedConversationId}
					memoryIncognito={$landingIncognitoArmed}
					onToggleIncognito={sendStarted ? undefined : toggleLandingIncognito}
					onMemoryIncognitoChange={(value, id) =>
						updateConversationMemoryIncognitoLocal(id, value)}
					contextStatus={null}
					attachedArtifacts={[]}
					draftText={conversationDraft?.draftText ?? ''}
					draftAttachments={conversationDraft?.selectedAttachments ?? []}
					draftLinkedSources={conversationDraft?.selectedLinkedSources ?? []}
					draftAtlasMode={conversationDraft?.atlasMode === true}
					draftAtlasProfile={conversationDraft?.atlasProfile ?? null}
					draftClientAtlasTurnId={conversationDraft?.clientAtlasTurnId ?? null}
					draftVersion={conversationDraft?.updatedAt ?? 0}
					attachmentsEnabled={true}
					ensureConversation={ensurePreparedConversation}
 prepareMemoryNote={prepareMemoryNote}
					onOpenAttachment={(artifact) => (markingPhoto = artifact)}
					imageMarks={heldMarks}
					onClearMarks={() => (heldMarks = null)}
					onRestoreVisualDraft={(_, marks) => (heldMarks ??= marks)}
					onUploadReady={handleUploadReady}
					{personalityProfiles}
					{selectedPersonalityId}
					onPersonalityChange={(id) => selectedPersonalityId = id}
					reasoningDepth={$selectedReasoningDepth}
					onReasoningDepthChange={setSelectedReasoningDepth}
					atlasAvailability={atlasAvailability}
					onUploadFiles={handleUploadFiles}
					placeholder={composerPlaceholder}
					autofocus={focusComposer}
				/>

				{#if !sendStarted && !$landingIncognitoArmed}
					{#if isProjectMode}
						<div class="home-board" in:boardFly={{ y: 6, duration: 220, delay: 40 }} data-testid="home-board">
							{#key projectId}
								<HomeRecent recent={recentLines} {nowSeconds} />
							{/key}
						</div>
					{:else}
						{#if running}
							<HomeRunning {running} {nowSeconds} />
						{/if}
						<HomeProjects projects={projectCards} formatRelative={(seconds) => formatters.relative(seconds)} />
						<DegradedCapabilitiesBanner {isAdmin} variant="strip" />
					{/if}
				{/if}
			</div>
		</div>
	</div>

	<!-- The composer's `/instruction` handler, and nothing else: which scopes
	     it may offer is the project the composer is standing in — the same
	     `mode` the placeholder reads. -->
	<InstructionCommandDialog
		projectId={projectId}
		onOpenReady={(openWith) => (openInstructionDialog = openWith)}
	/>
</div>

{#if markingPhoto}
	{@const photo = markingPhoto}
	<PhotoMarkDialog
		artifactId={photo.id}
		name={photo.name}
		marks={heldMarks?.uploadArtifactId === photo.id ? heldMarks.marks : []}
		onChange={(marks) => changeMarks(photo, marks)}
		onClose={() => (markingPhoto = null)}
	/>
{/if}

<style>
	.home-band {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		padding: 0 2px;
	}

	.home-greeting {
		min-width: 0;
		margin: 0;
		font-family: var(--font-serif, Georgia, 'Times New Roman', serif);
		font-size: 1.75rem;
		font-weight: 500;
		line-height: 1.2;
		letter-spacing: -0.02em;
		text-wrap: balance;
		color: color-mix(in srgb, var(--text-primary) 60%, var(--accent) 40%);
	}

	.home-greeting-plain {
		display: none;
	}

	.project-header { margin-bottom: 24px; }
	.project-stats { margin: 2px 0 0; font-size: 0.875rem; color: var(--text-muted); }

	@media (max-width: 767px) {
		.project-header { margin-bottom: 16px; }
	}

	/* Incognito, one-way (spec §3) — the greeting is the cue once armed:
	   italic, in the serif face, a touch softer than the normal greeting's
	   accent-mixed colour (which would read as "still counting"). */
	.home-greeting--incognito {
		font-style: italic;
		color: color-mix(in srgb, var(--text-primary) 88%, transparent 12%);
	}

	.composer-layer {
		display: flex;
		flex-direction: column;
		max-height: 100%;
	}

	.home-column {
		min-height: 0;
	}

	/* Only the board gives way. The greeting and the composer keep their height
	   whatever the window does — a composer squeezed to half a textarea would be
	   a worse answer to a short window than a Recent list that scrolls. */
	.home-column > :global(*) {
		flex-shrink: 0;
	}

	.home-board {
		min-width: 0;
		min-height: 0;
		flex-shrink: 1;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}

	/* The status blocks between the greeting and the composer used to be spaced
	   by the column's own gap; the board's spacing is per-group, so they carry
	   their own. */
	.home-column > :global(.pending-message-preview),
	.home-column > :global(.creating-indicator),
	.home-column > :global([role='alert']) {
		margin-bottom: 1rem;
	}

	@media (max-width: 767px) {
		.home-band {
			flex-direction: column;
			align-items: flex-start;
			gap: 6px;
		}
		.home-greeting { font-size: 1.375rem; }
		.home-greeting-full { display: none; }
		.home-greeting-plain { display: inline; }
	}

	.composer-layer {
		position: absolute;
		left: 0;
		right: 0;
		top: 100%;
		transform: translateY(0);
		opacity: 0;
		transition:
			top 420ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 420ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	/* No animation - directly at center (for direct navigation to landing) */
	.composer-layer-no-animate {
		top: 50%;
		transform: translateY(-50%);
		opacity: 1;
		transition: none;
	}

	/* Animation class - animates from bottom (100%) to center (50%) */
	.composer-layer-animate {
		top: 50%;
		transform: translateY(-50%);
		opacity: 1;
	}

	.composer-layer-handoff {
		top: 100%;
		transform: translateY(calc(-100% - max(1.5rem, env(safe-area-inset-bottom))));
		opacity: 1;
		transition:
			top 320ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.home-stage {
		overflow-y: auto;
	}

	.home-composer-layer {
		position: relative;
		top: auto;
		opacity: 1;
		transform: none;
		transition: none;
		max-height: none;
		width: 100%;
		min-height: min-content;
		padding: 24px;
	}
	.home-composer-layer .home-column {
		container: notices / inline-size;
		margin-block: auto;
		gap: 14px;
	}
	@media (max-width: 767px) {
		/* Offset the center by half of the 60px phone header. */
		.home-composer-layer { padding: 24px 12px 84px; }
	}

	.project-composer-layer {
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		min-height: 0;
		top: auto;
		padding: 24px;
		transform: none;
		opacity: 1;
		overflow-y: auto;
	}

	.project-composer-layer .home-column {
		margin-block: auto;
		max-height: 100%;
	}

	.project-composer-layer .home-board {
		display: flex;
		flex-direction: column;
		flex-shrink: 1;
		overflow: visible;
	}

	@media (max-width: 767px) {
		.project-composer-layer { padding: 16px 12px; }
	}

	.creating-indicator {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-sm);
		padding: var(--space-md);
	}

	.pending-message-preview {
		align-self: flex-end;
		max-width: min(100%, 44rem);
		border: 1px solid color-mix(in srgb, var(--border-default) 55%, transparent 45%);
		background:
			linear-gradient(180deg, color-mix(in srgb, var(--surface-elevated) 92%, white 8%), var(--surface-elevated));
		border-radius: calc(var(--radius-lg) + 2px);
		padding: var(--space-md) var(--space-lg);
		box-shadow: var(--shadow-sm);
	}

	.pending-message-label {
		margin-bottom: var(--space-xs);
		font-family: 'Nimbus Sans L', sans-serif;
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.08em;

		color: var(--text-muted);
	}

	.pending-message-body {
		margin: 0;
		font-size: 1rem;
		line-height: 1.55;
		color: var(--text-primary);
		word-break: break-word;
	}

	.spinner {
		width: 16px;
		height: 16px;
		border: 2px solid var(--border-default);
		border-top-color: var(--accent);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}
</style>
