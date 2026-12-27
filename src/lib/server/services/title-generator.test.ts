import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every env mock below keeps the real `getDatabasePath`: the db singleton opens
// that path at import time, and the real resolver points at the migrated
// throwaway database provisioned by src/vitest-global-setup.ts rather than a
// hard-coded ./data path (gitignored local state, absent on a fresh clone).
type EnvModule = typeof import("../env");

vi.mock("../env", async (importOriginal) => {
	const { getDatabasePath } = await importOriginal<EnvModule>();
	return {
		getDatabasePath,
		config: {
			titleGenUrl: "http://localhost:30001/v1",
			titleGenApiKey: "",
			titleGenModel: "nemotron-nano",
			titleGenSystemPromptEn: "",
			titleGenSystemPromptHu: "",
			titleGenSystemPromptCodeAppendixEn: "",
			titleGenSystemPromptCodeAppendixHu: "",
			requestTimeoutMs: 5000,
			maxMessageLength: 10000,
			sessionSecret: "test-secret",
			databasePath: getDatabasePath(),
		},
	};
});

import { generateTitle } from "./title-generator";

describe("generateTitle", () => {
	beforeEach(() => {
		vi.stubGlobal("fetch", vi.fn());
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("generates title from user message + assistant response", async () => {
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({
				choices: [
					{
						message: {
							content: '  "A Great Conversation Title"  ',
						},
					},
				],
			}),
			{
				status: 200,
				headers: { "Content-Type": "application/json" },
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		const title = await generateTitle(
			"Hello",
			"Hi there! How can I help you today?",
		);
		expect(title).toBe("A Great Conversation Title");
		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		expect(
			body.messages.some(
				(message: { role: string }) => message.role === "system",
			),
		).toBe(false);
		expect(body.max_tokens).toBe(120);
		expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
		expect(body.extra_body).toEqual({
			chat_template_kwargs: { enable_thinking: false },
		});
		expect(mockFetch).toHaveBeenCalledWith(
			expect.stringContaining("/chat/completions"),
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					"content-type": "application/json",
				}) as unknown,
				body: expect.stringContaining("User: Hello"),
			}),
		);
	});

	it("sends bearer auth when a title gen api key is configured", async () => {
		vi.doMock("../env", async (importOriginal) => {
			const { getDatabasePath } = await importOriginal<EnvModule>();
			return {
				getDatabasePath,
				config: {
					titleGenUrl: "http://localhost:30001/v1",
					titleGenApiKey: "secret-key",
					titleGenModel: "nemotron-nano",
					titleGenSystemPromptEn: "Write titles only.",
					titleGenSystemPromptHu: "",
					titleGenSystemPromptCodeAppendixEn: "",
					titleGenSystemPromptCodeAppendixHu: "",
					requestTimeoutMs: 5000,
					maxMessageLength: 10000,
					sessionSecret: "test-secret",
					databasePath: getDatabasePath(),
				},
			};
		});

		vi.resetModules();
		const { generateTitle: generateTitleWithAuth } = await import(
			"./title-generator"
		);
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "Secure Title" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await generateTitleWithAuth("User", "Assistant");

		expect(mockFetch).toHaveBeenCalledWith(
			expect.stringContaining("/chat/completions"),
			expect.objectContaining({
				headers: expect.objectContaining({
					"content-type": "application/json",
					authorization: "Bearer secret-key",
				}) as unknown,
			}),
		);
	});

	it("applies the qwen family's whole sampling profile to the outbound title request", async () => {
		vi.doMock("../env", async (importOriginal) => {
			const { getDatabasePath } = await importOriginal<EnvModule>();
			return {
				getDatabasePath,
				config: {
					titleGenUrl: "http://192.168.1.96:30000/v1",
					titleGenApiKey: "",
					titleGenModel: "qwen3-6-27b",
					titleGenSystemPromptEn: "Write titles only.",
					titleGenSystemPromptHu: "",
					titleGenSystemPromptCodeAppendixEn: "",
					titleGenSystemPromptCodeAppendixHu: "",
					requestTimeoutMs: 5000,
					maxMessageLength: 10000,
					sessionSecret: "test-secret",
					databasePath: getDatabasePath(),
				},
			};
		});

		vi.resetModules();
		const { generateTitle: generateQwenTitle } = await import(
			"./title-generator"
		);
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "Qwen Title" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await generateQwenTitle("User", "Assistant");

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		// A title is read by a person, so it takes the whole family profile,
		// temperature included (the flat 0.2 is only for a family with none).
		expect(body.temperature).toBe(0.6);
		expect(body.top_p).toBe(0.95);
		expect(body.top_k).toBe(20);
	});

	it("resolves an 'auto' title language to the user's uiLanguage when the message is ambiguous", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "Rövid Cím" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		// "ok" and "Rendben, segítek." carry too little to name a language: the
		// account's UI language is the last fallback.
		await generateTitle("ok", "Rendben, segítek.", "auto", "hu");

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		// The Hungarian few-shot examples carry distinctive Hungarian text; their
		// presence proves the ambiguous message resolved through uiLanguage
		// ("hu"), not a fallback to English.
		expect(JSON.stringify(body.messages)).toContain(
			"React komponens létrehozási alapok",
		);
	});

	it("logs a title in the wrong language without the title", async () => {
		vi.mocked(fetch).mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [
						{ message: { content: "How the Zq7marked garden is planned" } },
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);
		const log = vi.spyOn(console, "info").mockImplementation(() => {});

		await generateTitle("Kert", "Rendben.", "hu", "hu");

		const lines = JSON.stringify(log.mock.calls);
		log.mockRestore();
		expect(lines).toContain("language mismatch");
		expect(lines).not.toContain("Zq7marked");
	});

	it("resolves an 'auto' title language to English when the message is ambiguous and uiLanguage is English", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "Short Title" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await generateTitle("ok", "Sure, I can help.", "auto", "en");

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		expect(JSON.stringify(body.messages)).not.toContain(
			"React komponens létrehozási alapok",
		);
	});

	// What is written after a reply is in the language the conversation is in for
	// the person, which the turn names after its reply and records (reply-language.ts):
	// the title is in it, whatever the reply is written in and whatever the account
	// is shown in, unless the person set a title language of their own. A caller
	// with none recorded gets the deterministic chain on the texts.
	it("writes the title in the language the turn named, else the language of the reply, whatever the account is shown in", async () => {
		const mockFetch = vi.mocked(fetch);
		const answer = () =>
			new Response(
				JSON.stringify({ choices: [{ message: { content: "Short Title" } }] }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		const sentPrompt = () => {
			const callArgs = mockFetch.mock.calls.at(-1)?.[1];
			return JSON.stringify(
				JSON.parse(typeof callArgs?.body === "string" ? callArgs.body : "{}")
					.messages,
			);
		};
		const HU_MARKER = "React komponens létrehozási alapok";
		const hungarianReply =
			"Természetesen segítek. Először gyűjtsd össze, hogy mi az, ami nem fér bele a határidőbe, aztán döntsd el, hogy melyiket lehet kihagyni, mert nem minden egyformán fontos.";
		const englishReply =
			"Of course. First list everything that does not fit the deadline, then decide which of the items can be left out, because they are not all equally important.";

		mockFetch.mockResolvedValue(answer());
		await generateTitle("Tell me what to do", hungarianReply, "auto", "en");
		expect(sentPrompt()).toContain(HU_MARKER);

		mockFetch.mockResolvedValue(answer());
		await generateTitle("Mondd meg, mit tegyek", englishReply, "auto", "hu");
		expect(sentPrompt()).not.toContain(HU_MARKER);

		// The person's own title language wins over the reply's.
		mockFetch.mockResolvedValue(answer());
		await generateTitle("Tell me what to do", hungarianReply, "en", "hu");
		expect(sentPrompt()).not.toContain(HU_MARKER);

		// The turn named the language of the conversation for the person: that is
		// the title's, not the reply's (a requested piece in another language, a
		// translation, a model that answered in the wrong one).
		mockFetch.mockResolvedValue(answer());
		await generateTitle(
			"Write an email to my colleague in Hungarian",
			hungarianReply,
			"auto",
			"en",
			"en",
		);
		expect(sentPrompt()).not.toContain(HU_MARKER);

		mockFetch.mockResolvedValue(answer());
		await generateTitle(
			"Írj egy e-mailt angolul a kollégámnak",
			englishReply,
			"auto",
			"hu",
			"hu",
		);
		expect(sentPrompt()).toContain(HU_MARKER);

		// And the person's own title language still wins over that.
		mockFetch.mockResolvedValue(answer());
		await generateTitle("Tell me", englishReply, "hu", "en", "en");
		expect(sentPrompt()).toContain(HU_MARKER);
	});

	it("replaces a title written in the other language than the one asked for, and keeps the English ones that look Hungarian", async () => {
		const mockFetch = vi.mocked(fetch);
		const titled = async (
			model: string,
			language: "en" | "hu",
			message = "How do I choose between a heat pump and a gas boiler for a small flat",
		) => {
			mockFetch.mockResolvedValue(
				new Response(
					JSON.stringify({ choices: [{ message: { content: model } }] }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			);
			return generateTitle(message, "Some reply.", language, "en");
		};

		// A Hungarian title of content words where English was asked for: the
		// fallback (the start of the person's message) stands in.
		expect(await titled("Hőszivattyú vagy gázkazán", "en")).toBe(
			"How do I choose between a heat pump",
		);
		// An English title where Hungarian was asked for.
		expect(await titled("Choosing a heating system for a flat", "hu")).toBe(
			"How do I choose between a heat pump",
		);
		// English titles that look Hungarian pass.
		for (const title of [
			"Van Gogh Biography",
			"Chevy Volt Review",
			"Zürich weekend",
		]) {
			expect(await titled(title, "en"), title).toBe(title);
		}
		// And so does a title in the language asked for.
		expect(await titled("Hőszivattyú vagy gázkazán", "hu")).toBe(
			"Hőszivattyú vagy gázkazán",
		);
	});

	// Every word of a generated title goes through the misspellings lookup. A
	// word that happens to be a key on Object.prototype is not a misspelling, and
	// the lookup must never reach the prototype chain: "constructor" once made
	// the cleanup call .charAt on Object.prototype.constructor and throw, so the
	// title route answered { title: null } and the conversation stayed "New
	// Conversation". Each case keeps the word exactly as the model wrote it.
	it.each([
		["constructor", "Java Employee Constructor UML"],
		["toString", "JavaScript toString Method Override"],
		["valueOf", "JavaScript valueOf Type Coercion"],
		["__proto__", "JavaScript __proto__ Chain Explained"],
	])(
		"passes the prototype-key word %s through a generated title unchanged",
		async (_key, title) => {
			const mockFetch = vi.mocked(fetch);
			mockFetch.mockResolvedValue(
				new Response(
					JSON.stringify({ choices: [{ message: { content: title } }] }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			);

			await expect(
				generateTitle(
					"Explain this JavaScript code",
					"Here is the explanation.",
				),
			).resolves.toBe(title);
		},
	);

	it("still corrects a real misspelling and preserves the word's capitalization", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: "How to recieve RECIEVE Recieve data",
							},
						},
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		await expect(
			generateTitle("Explain this JavaScript code", "Here is the explanation."),
		).resolves.toBe("How to receive RECEIVE Receive data");
	});

	it("truncates assistant response to 200 chars", async () => {
		const longResponse = "x".repeat(300);
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({
				choices: [
					{
						message: {
							content: "Title",
						},
					},
				],
			}),
			{
				status: 200,
				headers: { "Content-Type": "application/json" },
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		await generateTitle("User message", longResponse);
		const callArgs = mockFetch.mock.calls[0]?.[1];
		if (!callArgs) throw new Error("Expected fetch call arguments");
		const body = JSON.parse(
			typeof callArgs.body === "string" ? callArgs.body : "",
		);
		const lastMessage = body.messages[body.messages.length - 1];
		expect(lastMessage.content).toContain(`Assistant: ${"x".repeat(200)}`);
		expect(lastMessage.content).not.toContain("x".repeat(201));
	});

	it("removes surrounding quotes from generated title", async () => {
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({
				choices: [
					{
						message: {
							content: '"Quoted Title"',
						},
					},
				],
			}),
			{
				status: 200,
				headers: { "Content-Type": "application/json" },
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		const title = await generateTitle("User", "Assistant");
		expect(title).toBe("Quoted Title");
	});

	it("falls back to user message when content is null (ignores reasoning)", async () => {
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({
				choices: [
					{
						message: {
							content: null,
							reasoning:
								"Reasoning content that should never be used as a title",
						},
					},
				],
			}),
			{
				status: 200,
				headers: { "Content-Type": "application/json" },
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		await expect(
			generateTitle("User asks about deployment", "Assistant"),
		).resolves.toBe("User asks about deployment");
	});

	it("falls back to user message when content is leaked thinking process", async () => {
		const thinkingTitles = [
			'Here\'s a thinking process: 1. **Analyze User Input:** - User says: "Hello!"',
			"Here's a thinking process: 1. **Identify the topic** 2. **Summarize**",
			"Let me think about this: the user is asking about Python",
			"Let me work through this step by step",
			"Okay, let me think about how to summarize this conversation",
			"Let me break this down into parts and analyze",
			'The user is asking "How do I test Firepass?" and the assistant response is very brief. I need to determine a concise title for this internal workflow.',
		];

		for (const thinkingTitle of thinkingTitles) {
			const mockFetch = vi.mocked(fetch);
			const mockResponse = new Response(
				JSON.stringify({
					choices: [{ message: { content: thinkingTitle } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			);
			mockFetch.mockResolvedValue(mockResponse);

			await expect(
				generateTitle("User message here", "Assistant"),
			).resolves.toBe("User message here");
		}
	});

	it("sends the few-shot examples as text in the one user message, never as assistant turns", async () => {
		// The chat template renders every earlier assistant turn with an empty think
		// block, and with four of them in the request the real model re-opened a
		// block of its own as its first token for 19% of titles (0 of 100 when the
		// same examples ride in the system or the user message).
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({ choices: [{ message: { content: "Heti étrend" } }] }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);

		await generateTitle(
			"Szia! Segítenél összeállítani egy heti étrendet?",
			"Természetesen! Íme egy egyszerű heti étrend.",
			"hu",
		);

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		) as { messages: Array<{ role: string; content: string }> };
		expect(body.messages.map((message) => message.role)).toEqual(["user"]);
		const content = body.messages[0].content;
		expect(content).toContain("Examples of the task");
		expect(content).toContain("Title: React komponens létrehozási alapok");
		// The real conversation comes last, after the instruction.
		expect(
			content.lastIndexOf("Return only a concise conversation title"),
		).toBeGreaterThan(
			content.lastIndexOf("Title: Adatbázis tervezési tanácsok kezdéshez"),
		);
		expect(
			content.endsWith(
				"Assistant: Természetesen! Íme egy egyszerű heti étrend.",
			),
		).toBe(true);
	});

	describe("a stray think block (the model re-opens one although thinking is off)", () => {
		const HU_USER =
			"Hogyan tudnék havi százezer forintot félretenni a fizetésemből?";
		const HU_REPLY =
			"Érdemes az 50-30-20 szabállyal kezdeni: a nettó jövedelem felét a fix költségekre szánd.";
		const answerWith = (content: string) =>
			new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		// The two shapes the real model returned (17.5% of 416 title requests): an
		// empty block whose closer the server dropped, and cut-off reasoning.
		const EMPTY_BLOCK =
			"<think>\n\n\n\nHavi százezer forint megtakarítási tippek";
		const CUT_OFF_REASONING =
			"<think>\nThe user wants me to generate a concise conversation title (3-8 words) based on the conversation about saving 100,000 HUF monthly from a salary. The conversation is in Hungarian. I need to";

		it("keeps the title the model wrote behind an empty block, with one request", async () => {
			const mockFetch = vi.mocked(fetch);
			mockFetch.mockResolvedValueOnce(answerWith(EMPTY_BLOCK));

			await expect(generateTitle(HU_USER, HU_REPLY, "hu")).resolves.toBe(
				"Havi százezer forint megtakarítási tippek",
			);
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});

		it("asks once more when the first answer is reasoning that was never closed, and uses the second", async () => {
			const mockFetch = vi.mocked(fetch);
			mockFetch
				.mockResolvedValueOnce(answerWith(CUT_OFF_REASONING))
				.mockResolvedValueOnce(
					answerWith("Havi százezer forint megtakarítása"),
				);

			await expect(generateTitle(HU_USER, HU_REPLY, "hu")).resolves.toBe(
				"Havi százezer forint megtakarítása",
			);
			expect(mockFetch).toHaveBeenCalledTimes(2);
		});

		it("falls back to the user message when the second answer is unclosed too, after exactly two requests", async () => {
			const mockFetch = vi.mocked(fetch);
			mockFetch
				.mockResolvedValueOnce(answerWith(CUT_OFF_REASONING))
				.mockResolvedValueOnce(answerWith(CUT_OFF_REASONING));

			await expect(generateTitle(HU_USER, HU_REPLY, "hu")).resolves.toBe(
				HU_USER,
			);
			expect(mockFetch).toHaveBeenCalledTimes(2);
		});
	});

	it("handles title generation service being unreachable (throws)", async () => {
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({ error: "Internal Server Error" }),
			{
				status: 500,
				statusText: "Internal Server Error",
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		await expect(generateTitle("User", "Assistant")).rejects.toThrow(
			"Internal Server Error",
		);
	});

	it("retries with a strict OpenAI-compatible body when extended title fields are rejected", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ error: "unsupported field" }), {
					status: 400,
				}),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						choices: [{ message: { content: "Firepass Smoke Testing" } }],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		await expect(
			generateTitle("How do I test Firepass?", "Use local smoke tests."),
		).resolves.toBe("Firepass Smoke Testing");

		expect(mockFetch).toHaveBeenCalledTimes(2);
		const firstBody = JSON.parse(
			typeof mockFetch.mock.calls[0]?.[1]?.body === "string"
				? mockFetch.mock.calls[0][1].body
				: "{}",
		);
		const secondBody = JSON.parse(
			typeof mockFetch.mock.calls[1]?.[1]?.body === "string"
				? mockFetch.mock.calls[1][1].body
				: "{}",
		);
		expect(firstBody.chat_template_kwargs).toEqual({ enable_thinking: false });
		expect(firstBody.extra_body).toEqual({
			chat_template_kwargs: { enable_thinking: false },
		});
		expect(secondBody).not.toHaveProperty("chat_template_kwargs");
		expect(secondBody).not.toHaveProperty("extra_body");
		expect(secondBody.model).toBe("nemotron-nano");
		expect(secondBody.max_tokens).toBe(120);
	});

	it("falls back to the user message when the model returns no title", async () => {
		const mockFetch = vi.mocked(fetch);
		const mockResponse = new Response(
			JSON.stringify({
				choices: [
					{
						message: {
							content: "",
						},
					},
				],
			}),
			{
				status: 200,
				headers: { "Content-Type": "application/json" },
			},
		);
		mockFetch.mockResolvedValue(mockResponse);

		await expect(
			generateTitle("User asks for server deployment help", "Assistant"),
		).resolves.toBe("User asks for server deployment help");
	});

	it("uses the latest user-message language even if the assistant text is Hungarian", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "English Debug Summary" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await generateTitle(
			"Please summarize what this file is about in English.",
			"A feltöltött fájl magyar nyelvű.",
		);

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		expect(
			body.messages.some(
				(message: { role: string }) => message.role === "system",
			),
		).toBe(false);
	});

	it("falls back to the user message when the model returns a title plainly in the wrong language", async () => {
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: "Telepítési jegyzetek és hibák, amit nem értek",
							},
						},
					],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await expect(
			generateTitle(
				"Please explain the attached deployment notes in English",
				"Rendben.",
			),
		).resolves.toBe("Please explain the attached deployment notes in English");
	});

	it("uses the configured language-specific title generation system prompt when present", async () => {
		vi.doMock("../env", async (importOriginal) => {
			const { getDatabasePath } = await importOriginal<EnvModule>();
			return {
				getDatabasePath,
				config: {
					titleGenUrl: "http://localhost:30001/v1",
					titleGenApiKey: "",
					titleGenModel: "nemotron-nano",
					titleGenSystemPromptEn: "Return terse, descriptive titles only.",
					titleGenSystemPromptHu: "Adj vissza rovid cimket.",
					titleGenSystemPromptCodeAppendixEn:
						"Mention the language or framework when known.",
					titleGenSystemPromptCodeAppendixHu:
						"Emlitsd a technológiát ha ismert.",
					requestTimeoutMs: 5000,
					maxMessageLength: 10000,
					sessionSecret: "test-secret",
					databasePath: getDatabasePath(),
				},
			};
		});

		vi.resetModules();
		const { generateTitle: generateTitleWithConfiguredPrompt } = await import(
			"./title-generator"
		);
		const mockFetch = vi.mocked(fetch);
		mockFetch.mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: "Configured Prompt Title" } }],
				}),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);

		await generateTitleWithConfiguredPrompt(
			"How do I fix this JavaScript error?",
			"Assistant",
		);

		const callArgs = mockFetch.mock.calls[0]?.[1];
		const body = JSON.parse(
			typeof callArgs?.body === "string" ? callArgs.body : "{}",
		);
		expect(body.messages[0]).toEqual({
			role: "system",
			content:
				"Return terse, descriptive titles only.\nMention the language or framework when known.",
		});
	});
});
