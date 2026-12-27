// src/lib/server/services/title-generator.ts
import { APICallError, generateText } from "ai";
import {
	fetchLocalModel,
	isLocalModelUrl,
} from "$lib/server/outbound/private-model";
import { DEFAULT_CONVERSATION_TITLE } from "$lib/shared/conversation-title";
import { getConfig } from "../config-store";
import { normalizeAssistantOutput } from "./chat-turn/normalizer";
import {
	askWithThinkingRetry,
	isPlausibleShortText,
} from "./chat-turn/short-local-text";
import { afterReplyLanguage, readShortTextLanguage } from "./language";
import {
	isHelperProviderModelId,
	resolveLocalHelperProvider,
} from "./normal-chat-model/local-helper-provider";
import { createOpenAICompatibleProviderForNormalChatModelRun } from "./normal-chat-model/openai-compatible-provider";
import {
	buildShortLocalCallThinkingFields,
	shortLocalCallMaxTokensFloor,
} from "./normal-chat-model/provider-compatibility";
import { resolveModelCallSampling } from "./normal-chat-model/sampling";
import {
	DEFAULT_MODEL_MAX_RETRIES,
	TITLE_GEN_MAX_TOKENS,
	TITLE_GEN_TEMPERATURE,
} from "./normal-chat-model-config";

function createTitleGenProvider(
	config: ReturnType<typeof getConfig>,
	includeVllmControls: boolean,
	overrideProvider?: {
		baseUrl: string;
		apiKey?: string;
		modelName: string;
	} | null,
) {
	const apiKey = overrideProvider
		? overrideProvider.apiKey
		: config.titleGenApiKey || undefined;
	const modelName = overrideProvider?.modelName ?? config.titleGenModel;
	const provider = {
		name: "title-gen",
		displayName: "Title Generation",
		baseUrl: overrideProvider?.baseUrl ?? config.titleGenUrl,
		modelName,
		apiKey,
	};
	const thinkingFields = includeVllmControls
		? buildShortLocalCallThinkingFields(provider)
		: undefined;
	const extraBody = thinkingFields?.chat_template_kwargs
		? {
				extra_body: {
					chat_template_kwargs: thinkingFields.chat_template_kwargs,
				},
			}
		: undefined;
	return {
		openaiCompatible: createOpenAICompatibleProviderForNormalChatModelRun({
			provider,
			fetch: fetchLocalModel,
			includeUsage: false,
			normalizeStreaming: false,
			transformRequestBody: thinkingFields
				? (args: Record<string, unknown>) => ({
						...args,
						...thinkingFields,
						...(extraBody ?? {}),
					})
				: undefined,
		}),
		// A title is read by a person, so it takes the whole family profile
		// through the one sampling route (normal-chat-model/sampling.ts), the
		// chat turn's own; a family with no profile keeps the flat low
		// TITLE_GEN_TEMPERATURE. top_k reaches the wire via the provider
		// builder's transformRequestBody.
		sampling: resolveModelCallSampling(provider, {
			profilelessTemperature: TITLE_GEN_TEMPERATURE,
		}),
		// A title is a short call, but a reasoning-first model still spends
		// tokens before the title; leave enough room for both.
		maxOutputTokens: Math.max(
			TITLE_GEN_MAX_TOKENS,
			shortLocalCallMaxTokensFloor(provider) ?? 0,
		),
	};
}

async function generateTitleWithAiSdk(
	config: ReturnType<typeof getConfig>,
	messages: Array<{ role: string; content: string }>,
): Promise<string> {
	const usesProviderModel = isHelperProviderModelId(config.titleGenModel);
	const overrideProvider = usesProviderModel
		? await resolveLocalHelperProvider(config.titleGenModel, config)
		: null;
	if (
		(usesProviderModel && !overrideProvider) ||
		!isLocalModelUrl(overrideProvider?.baseUrl ?? config.titleGenUrl)
	) {
		return "";
	}
	const resolvedModelName = overrideProvider?.modelName ?? config.titleGenModel;

	const tryCall = async (includeVllmControls: boolean): Promise<string> => {
		const { openaiCompatible, sampling, maxOutputTokens } =
			createTitleGenProvider(config, includeVllmControls, overrideProvider);

		const systemContent = messages.find((m) => m.role === "system")?.content;
		const nonSystemMessages = messages.filter((m) => m.role !== "system");

		const result = await generateText({
			model: openaiCompatible(resolvedModelName),
			instructions: systemContent,
			messages: nonSystemMessages as Array<{
				role: "system" | "user" | "assistant";
				content: string;
			}>,
			temperature: sampling.temperature,
			topP: sampling.topP,
			maxOutputTokens,
			maxRetries: DEFAULT_MODEL_MAX_RETRIES,
		});
		return result.text;
	};

	const askOnce = async (): Promise<string> => {
		try {
			return await tryCall(true);
		} catch (error) {
			if (APICallError.isInstance(error) && error.statusCode === 400) {
				console.info(
					"[TITLE_GENERATE] Retrying with strict OpenAI-compatible request body",
				);
				return await tryCall(false);
			}
			throw error;
		}
	};

	// The model sometimes opens a think block although thinking is off (see
	// short-local-text.ts): a block it left empty costs nothing, one it left
	// unclosed gets one more request, then the caller's own fallback title.
	const answer = await askWithThinkingRetry(askOnce);
	return answer === null ? "" : normalizeAssistantOutput(answer);
}

// Common misspellings dictionary for post-processing correction. A Map, not a
// plain object: every word of every title is looked up here, and a word such as
// "constructor" or "__proto__" is a key on Object.prototype, so an object
// literal would answer with an inherited value that is not a correction (and
// `.charAt` on it threw). Map.get only ever sees the dictionary's own entries.
const COMMON_MISSPELLINGS = new Map<string, string>([
	["humantizing", "humanizing"],
	["humantize", "humanize"],
	["humantized", "humanized"],
	["recieve", "receive"],
	["recieved", "received"],
	["seperate", "separate"],
	["seperated", "separated"],
	["occured", "occurred"],
	["occurance", "occurrence"],
	["definately", "definitely"],
	["accomodate", "accommodate"],
	["acheive", "achieve"],
	["beleive", "believe"],
	["calender", "calendar"],
	["collegue", "colleague"],
	["concious", "conscious"],
	["existance", "existence"],
	["goverment", "government"],
	["independant", "independent"],
	["maintainance", "maintenance"],
	["neccessary", "necessary"],
	["noticable", "noticeable"],
	["occassion", "occasion"],
	["paralell", "parallel"],
	["persistant", "persistent"],
	["posession", "possession"],
	["prefered", "preferred"],
	["proffesional", "professional"],
	["publically", "publicly"],
	["recomend", "recommend"],
	["refering", "referring"],
	["relevent", "relevant"],
	["succesful", "successful"],
	["supercede", "supersede"],
	["tommorow", "tomorrow"],
	["untill", "until"],
	["wich", "which"],
]);

// Code-related keywords and patterns
const CODE_PATTERNS = [
	/```[\s\S]*?```/, // Code blocks
	/`[^`]+`/, // Inline code
	/\b(function|class|import|export|const|let|var|def|if|for|while|return)\b/,
	/\b(console|print|log|error|debug)\b/,
	/\b(html|css|javascript|python|java|typescript|react|vue|svelte)\b/i,
];

/**
 * Check if the conversation is code-related
 * @param userMessage The user's message
 * @param assistantResponse The assistant's response
 * @returns true if code-related
 */
function isCodeRelated(
	userMessage: string,
	assistantResponse: string,
): boolean {
	const combinedText = `${userMessage} ${assistantResponse}`;
	return CODE_PATTERNS.some((pattern) => pattern.test(combinedText));
}

/**
 * Correct common misspellings in the title
 * @param title The title to correct
 * @returns Title with corrected spellings
 */
function correctSpelling(title: string): string {
	if (!title || typeof title !== "string") {
		return title;
	}

	// Split into words and correct each one
	return title
		.split(/\s+/)
		.map((word) => {
			// Check for exact match (case-insensitive)
			const lowerWord = word.toLowerCase();
			const correction = COMMON_MISSPELLINGS.get(lowerWord);
			if (correction) {
				// Preserve original capitalization pattern
				if (word === word.toUpperCase()) {
					return correction.toUpperCase();
				} else if (word[0] === word[0]?.toUpperCase()) {
					return correction.charAt(0).toUpperCase() + correction.slice(1);
				}
				return correction;
			}
			return word;
		})
		.join(" ");
}

/**
 * Clean and normalize the generated title
 * - Removes surrounding quotes
 * - Removes prefixes like "Title:" or "Conversation:"
 * - Removes trailing periods
 * - Corrects common misspellings
 * - Trims whitespace
 * @param title The raw title from the model
 * @returns Cleaned title
 */
function cleanTitle(title: string): string {
	if (!title || typeof title !== "string") {
		return "";
	}

	let cleaned = title.trim();

	// Remove surrounding quotes (single and double)
	cleaned = cleaned.replace(/^["']+|["']+$/g, "");

	// Remove common prefixes (case-insensitive)
	const prefixes = [
		/^title[:\s-]+/i,
		/^conversation[:\s-]+/i,
		/^chat[:\s-]+/i,
		/^topic[:\s-]+/i,
		/^subject[:\s-]+/i,
		/^cím[:\s-]+/i,
		/^beszélgetés[:\s-]+/i,
	];

	for (const prefix of prefixes) {
		cleaned = cleaned.replace(prefix, "");
	}

	// Remove trailing periods (but keep other punctuation)
	cleaned = cleaned.replace(/\.+$/, "");

	// Trim again after all replacements
	cleaned = cleaned.trim();

	// Apply spell correction
	cleaned = correctSpelling(cleaned);

	return cleaned;
}

/**
 * Generate a fallback title from the user message
 * @param userMessage The user's message
 * @returns A fallback title
 */
function fallbackTitle(userMessage: string): string {
	const normalized = userMessage.replace(/\s+/g, " ").trim();
	if (!normalized) {
		return DEFAULT_CONVERSATION_TITLE;
	}

	const words = normalized.split(" ").slice(0, 8);
	return words.join(" ");
}

/**
 * Build few-shot examples for the prompt
 * @param language The detected language ('en' or 'hu')
 * @param isCodeRelated Whether the conversation is code-related
 * @returns The examples: a conversation's first exchange and its title
 */
type TitleExample = { user: string; assistant: string; title: string };

function buildFewShotExamples(
	language: "en" | "hu",
	isCodeRelated: boolean,
): TitleExample[] {
	if (language === "hu") {
		const examples = [
			{
				user: "Hogyan tudok React komponenst létrehozni?",
				assistant:
					"A React komponensek funkcionális komponensek vagy osztályok formájában hozhatók létre...",
				title: "React komponens létrehozási alapok",
			},
			{
				user: "Mi a különbség a let és const között?",
				assistant:
					"A let változó deklarálására szolgál, amelynek értéke megváltoztatható...",
				title: "Let és const használati különbségek",
			},
			{
				user: "Segítség a Python függvényekkel",
				assistant: "A Python függvények a def kulcsszóval definiálhatók...",
				title: "Python függvények gyakorlati áttekintése",
			},
			{
				user: "Szeretnék tanácsot adatbázis tervezéshez",
				assistant:
					"Az adatbázis tervezésnél fontos a normalizálás és a kapcsolatok...",
				title: "Adatbázis tervezési tanácsok kezdéshez",
			},
		];

		return examples;
	} else {
		const examples = [
			{
				user: "How do I create a React component?",
				assistant:
					"React components can be created as functional components or classes...",
				title: "How to Create React Components",
			},
			{
				user: "What's the difference between let and const?",
				assistant:
					"let is used for variable declarations that can be reassigned...",
				title: "Key Differences Between Let and Const",
			},
			{
				user: "Help with Python functions",
				assistant: "Python functions are defined using the def keyword...",
				title: "Help With Python Function Basics",
			},
			{
				user: "I need advice on database design",
				assistant:
					"Database design involves normalization and establishing relationships...",
				title: "Practical Database Design Advice",
			},
		];

		// Add code-specific example if code-related
		if (isCodeRelated) {
			examples.push({
				user: "How do I fix this JavaScript error?",
				assistant:
					"The error occurs because you are trying to access a property of undefined...",
				title: "Debugging a JavaScript Undefined Error",
			});
		}

		return examples;
	}
}

function buildTitleMessages(
	systemPrompt: string,
	language: "en" | "hu",
	isCodeRelated: boolean,
	userMessage: string,
	assistantResponse: string,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
	const messages: Array<{
		role: "system" | "user" | "assistant";
		content: string;
	}> = [];

	if (systemPrompt.trim()) {
		messages.push({ role: "system", content: systemPrompt.trim() });
	}

	// The examples ride in the one user message as text, never as earlier
	// assistant turns: the chat template renders every earlier assistant turn
	// with an empty think block, and with four of them in the request the real
	// model re-opened a block of its own as its first token for 19% of titles
	// (0 of 100 with the same examples as text, titles as good).
	const examples = buildFewShotExamples(language, isCodeRelated)
		.map(
			(example) =>
				`User: ${example.user}\nAssistant: ${example.assistant}\nTitle: ${example.title}`,
		)
		.join("\n\n");

	return [
		...messages,
		{
			role: "user",
			content: `Examples of the task (input, then the title):\n\n${examples}\n\nNow the real input.\nReturn only a concise conversation title, 3-8 words, with no explanation.\nUser: ${userMessage}\nAssistant: ${assistantResponse.slice(0, 200)}`,
		},
	];
}

function resolveConfiguredTitleSystemPrompt(
	language: "en" | "hu",
	isCodeRelated: boolean,
): string {
	const config = getConfig();
	const basePrompt =
		language === "hu"
			? config.titleGenSystemPromptHu
			: config.titleGenSystemPromptEn;
	const codeAppendix =
		language === "hu"
			? config.titleGenSystemPromptCodeAppendixHu
			: config.titleGenSystemPromptCodeAppendixEn;

	return [basePrompt.trim(), isCodeRelated ? codeAppendix.trim() : ""]
		.filter(Boolean)
		.join("\n");
}

export async function generateTitle(
	userMessage: string,
	assistantResponse: string,
	titleLanguage?: "auto" | "en" | "hu",
	uiLanguage?: "en" | "hu",
	conversationLanguage?: "en" | "hu" | null,
): Promise<string> {
	const config = getConfig();
	// The person's own setting wins; otherwise the title is in the language the
	// conversation is in for the person, the one the turn named after its reply
	// and recorded on it (chat-turn/reply-language.ts), so it agrees with the
	// chips; a caller that has none gets the deterministic chain on the texts
	// (language.ts's afterReplyLanguage), never a guess made before the reply.
	const language: "en" | "hu" =
		titleLanguage === "en" || titleLanguage === "hu"
			? titleLanguage
			: (conversationLanguage ??
				afterReplyLanguage({
					reply: assistantResponse,
					latestUserMessage: userMessage,
					uiLanguage,
				}));
	const codeRelated = isCodeRelated(userMessage, assistantResponse);
	const systemPrompt = resolveConfiguredTitleSystemPrompt(
		language,
		codeRelated,
	);

	console.info("[TITLE_GENERATE] Resolved generation params", {
		requestedLanguage: titleLanguage,
		resolvedLanguage: language,
		codeRelated,
		hasSystemPrompt: systemPrompt.trim().length > 0,
	});

	const aiMessages = buildTitleMessages(
		systemPrompt,
		language,
		codeRelated,
		userMessage,
		assistantResponse,
	).map((m) => ({ role: m.role, content: m.content }));

	const rawTitle = await generateTitleWithAiSdk(config, aiMessages);

	if (!rawTitle || !isPlausibleShortText(rawTitle)) {
		console.info("[TITLE_GENERATE] Fallback: empty rawTitle or thinking leak");
		return fallbackTitle(userMessage);
	}
	const cleanedTitle = cleanTitle(rawTitle);
	if (!isPlausibleShortText(cleanedTitle)) {
		console.info("[TITLE_GENERATE] Fallback: empty cleanedTitle");
		return fallbackTitle(userMessage);
	}
	// A title in the other language than the one asked for is replaced, but only
	// when it is plain about it (language.ts's readShortTextLanguage: a single
	// name or a line of content words says nothing).
	const titleRead = readShortTextLanguage(cleanedTitle);
	if (titleRead !== "unknown" && titleRead !== language) {
		console.info("[TITLE_GENERATE] Fallback: language mismatch", {
			expected: language,
			got: titleRead,
			cleanedTitle,
		});
		return fallbackTitle(userMessage);
	}

	return cleanedTitle;
}
