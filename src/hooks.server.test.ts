import type { Handle, ResolveOptions } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { standardReportPreviewCsp } from "$lib/server/services/file-serving-response-policy";

type HookEvent = Parameters<Handle>[0]["event"];

const mockValidateSession = vi.fn();
const mockRefreshConfig = vi.fn(async () => undefined);
const mockEnsureMemoryMaintenanceScheduler = vi.fn();
const mockPrewarmSandboxImageInBackground = vi.fn();
const mockEnsureRuntimeSchemaCompatibility = vi.fn(async () => undefined);
const mockStartJobs = vi.fn(async () => undefined);
const mockStopJobs = vi.fn();
const mockSettleInterruptedImports = vi.fn(() => 0);
const mockPurgeRestoredMemoryQuarantine = vi.fn();
const atlasResearchJobStub = { name: "atlas", logPrefix: "[ATLAS]" };
const extractionJobStub = { name: "extraction", logPrefix: "[EXTRACTION]" };
const imageJobStub = { name: "image", logPrefix: "[IMAGES]" };
const videoJobStub = { name: "video", logPrefix: "[VIDEO]" };
const mockSettleHeldCards = vi.fn(async () => undefined);
const mockClearTakeHolds = vi.fn();
const fileProductionJobStub = {
	name: "file-production",
	logPrefix: "[FILE_PRODUCTION]",
};
const mockSentryInit = vi.fn();
const mockSentrySetUser = vi.fn();
const mockSentryHandle = vi.fn<() => Handle>(
	() =>
		async ({ event, resolve }) => {
			return resolve(event);
		},
);
const mockHandleErrorWithSentry = vi.fn((handler) => handler ?? vi.fn());

vi.mock("@sentry/sveltekit", () => ({
	init: mockSentryInit,
	setUser: mockSentrySetUser,
	sentryHandle: mockSentryHandle,
	handleErrorWithSentry: mockHandleErrorWithSentry,
}));

vi.mock("@sveltejs/kit/hooks", () => ({
	sequence:
		(...handlers: Handle[]): Handle =>
		async ({ event, resolve }) => {
			const run = (
				index: number,
				currentEvent: HookEvent,
			): ReturnType<Handle> => {
				const handler = handlers[index];
				if (!handler) return resolve(currentEvent);

				return handler({
					event: currentEvent,
					resolve:
						index === handlers.length - 1
							? resolve
							: (nextEvent) => run(index + 1, nextEvent),
				});
			};

			return run(0, event);
		},
}));

vi.mock("$lib/server/services/memory-profile/quarantine", () => ({
	purgeRestoredMemoryQuarantine: mockPurgeRestoredMemoryQuarantine,
}));

vi.mock("$lib/server/services/auth", () => ({
	validateSession: mockValidateSession,
}));

vi.mock("$lib/server/config-store", () => ({
	refreshConfig: mockRefreshConfig,
	getConfig: vi.fn(() => ({ memoryConsolidationIntervalMinutes: 0 })),
}));

vi.mock("$lib/server/services/memory-maintenance", () => ({
	ensureMemoryMaintenanceScheduler: mockEnsureMemoryMaintenanceScheduler,
}));

vi.mock("$lib/server/sandbox/config", () => ({
	prewarmSandboxImageInBackground: mockPrewarmSandboxImageInBackground,
}));

vi.mock("$lib/server/db/compat", () => ({
	ensureRuntimeSchemaCompatibility: mockEnsureRuntimeSchemaCompatibility,
}));

vi.mock("$lib/server/services/file-production/production-job", () => ({
	fileProductionJob: fileProductionJobStub,
}));

vi.mock("$lib/server/services/atlas/research-job", () => ({
	atlasResearchJob: atlasResearchJobStub,
}));

vi.mock("$lib/server/services/extraction/extraction-job", () => ({
	extractionJob: extractionJobStub,
}));

vi.mock("$lib/server/services/images/image-job", () => ({
	imageJob: imageJobStub,
}));

vi.mock("$lib/server/services/images/video/video-job", () => ({
	videoJob: videoJobStub,
}));

vi.mock("$lib/server/services/images/cards", () => ({
	settleCardsAfterRestart: mockSettleHeldCards,
	clearTakeHolds: mockClearTakeHolds,
}));

vi.mock("$lib/server/services/jobs", async (importOriginal) => {
	// `defineJobKind` is the real one: hooks.server now imports the video job
	// kind, which builds itself with it at module load. Only the start/stop
	// boundary is stubbed, so these tests never start a worker.
	const { defineJobKind } =
		await importOriginal<typeof import("$lib/server/services/jobs")>();
	return {
		defineJobKind,
		startJobs: mockStartJobs,
		stopJobs: mockStopJobs,
	};
});

vi.mock("$lib/server/services/chatgpt-import/import-row", () => ({
	settleInterruptedImports: mockSettleInterruptedImports,
}));

function deferred<T = undefined>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

function makeHookEvent(
	path: string,
	sessionToken?: string,
	requestHeaders: Record<string, string> = {},
	method = "GET",
): HookEvent {
	const url = new URL(`http://localhost${path}`);
	return {
		cookies: {
			get: vi.fn((name) => (name === "session" ? sessionToken : undefined)),
			set: vi.fn(),
		},
		locals: {},
		url,
		// The security-header pass reads x-forwarded-proto off the request, so
		// the fake needs one now. The auth gate reads the Fetch Metadata headers
		// and the method off it too, to tell a navigation from a fetch.
		request: new Request(url, { headers: requestHeaders, method }),
	} as unknown as HookEvent;
}

/** What a browser sends for an in-page `fetch()` to the app's own origin. */
const FETCH_HEADERS = {
	"sec-fetch-mode": "same-origin",
	"sec-fetch-dest": "empty",
	accept: "*/*",
};

/** What a browser sends when the address bar goes somewhere. */
const NAVIGATION_HEADERS = {
	"sec-fetch-mode": "navigate",
	"sec-fetch-dest": "document",
	accept:
		"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,*/*;q=0.8",
};

describe("hooks.server.ts", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
		mockRefreshConfig.mockResolvedValue(undefined);
		mockEnsureRuntimeSchemaCompatibility.mockResolvedValue(undefined);
		mockStartJobs.mockResolvedValue(undefined);
		mockSettleInterruptedImports.mockReturnValue(0);
	});

	it("sets the public language and redirects without dropping other sign-in parameters", async () => {
		const { handle } = await import("./hooks.server");
		const event = makeHookEvent(
			"/login?next=%2Fguide&lang=hu&session=expired&step=two-step",
		);
		const resolve = vi.fn();

		await expect(handle({ event, resolve })).rejects.toMatchObject({
			status: 303,
			location:
				"http://localhost/login?next=%2Fguide&session=expired&step=two-step",
		});
		expect(event.cookies.set).toHaveBeenCalledWith(
			"alfyai-ui-language",
			"hu",
			expect.objectContaining({ path: "/" }),
		);
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each([
		[404, 200, true, true, 404],
		[503, 200, true, true, 503],
		[404, 418, true, true, 418],
		[404, 200, false, true, 200],
		[404, 200, true, false, 200],
		[null, 200, true, true, 200],
	])(
		"uses rendered error status %s only for an incorrect page response",
		async (metaStatus, frameworkStatus, kitPage, markerInHead, expected) => {
			const { handle } = await import("./hooks.server");
			const marker =
				metaStatus === null
					? ""
					: `<meta name="alfyai-route-error-status" content="${metaStatus}">`;
			const html = `<html lang="en"><head>${markerInHead ? marker : ""}</head><body>${markerInHead ? "" : marker}app page</body></html>`;
			const resolve = vi.fn(
				async (_event: HookEvent, options?: ResolveOptions) => {
					const rendered = await options?.transformPageChunk?.({
						html,
						done: true,
					});
					return new Response(
						new ReadableStream({
							start(controller) {
								controller.enqueue(new TextEncoder().encode(rendered));
								controller.close();
							},
						}),
						{
							status: frameworkStatus,
							headers: {
								"content-type": "text/html",
								"x-sveltekit-page": String(kitPage),
								"x-test-stream": "preserved",
							},
						},
					);
				},
			);

			const response = await handle({
				event: makeHookEvent("/about"),
				resolve,
			});
			expect(response.status).toBe(expected);
			expect(response.headers.get("x-test-stream")).toBe("preserved");
			expect(await response.text()).toBe(html);
		},
	);

	it("allows public routes without a session", async () => {
		const { handle } = await import("./hooks.server");
		const resolve = vi.fn(
			async ({ locals }: HookEvent, _options?: ResolveOptions) =>
				new Response(JSON.stringify({ user: locals.user })),
		);
		const event = makeHookEvent("/api/auth/login");

		await handle({ event, resolve });

		expect(resolve).toHaveBeenCalledOnce();
		expect(event.locals.user).toBeNull();
		expect("webhookBuffer" in event.locals).toBe(false);
		expect(mockSentrySetUser).toHaveBeenCalledWith(null);
	});

	it("lets only the machine admission GET reach its bearer-authenticated handler", async () => {
		const { handle } = await import("./hooks.server");
		const { GET } = await import(
			"./routes/api/internal/memory-admission/+server"
		);
		const { getConfig } = await import("$lib/server/config-store");
		const activity = await import(
			"./lib/server/services/chat-turn/request-activity"
		);
		const config = vi.mocked(getConfig);
		const original = config();
		config.mockReturnValue({ ...original, hindsightAdmissionKey: "synthetic" });
		const state = vi.spyOn(activity, "readForegroundActivity").mockReturnValue({
			active: true,
			healthy: true,
			idle: true,
			observedAt: 1,
		});
		try {
			const path = "/api/internal/memory-admission";
			for (const [authorization, expected] of [
				["Bearer synthetic", 200],
				["Bearer wrong", 401],
				["", 401],
			] as const) {
				const event = makeHookEvent(path, undefined, { authorization });
				const resolve = vi.fn(async () =>
					GET(event as Parameters<typeof GET>[0]),
				);
				const response = await handle({ event, resolve });
				expect(response.status).toBe(expected);
				expect(resolve).toHaveBeenCalledOnce();
			}
			expect(state).toHaveBeenCalledOnce();
			for (const [route, method] of [
				[path, "HEAD"],
				[path, "POST"],
				[`${path}/child`, "GET"],
			]) {
				const resolve = vi.fn();
				const event = makeHookEvent(
					route,
					undefined,
					{ authorization: "Bearer synthetic" },
					method,
				);
				expect((await handle({ event, resolve })).status).toBe(401);
				expect(resolve).not.toHaveBeenCalled();
			}
		} finally {
			config.mockReturnValue(original);
			state.mockRestore();
		}
	});

	it("keeps a restored app offline and refuses worker startup while the restore hold is set", async () => {
		const { handle, init } = await import("./hooks.server");
		const { getConfig } = await import("$lib/server/config-store");
		const config = vi.mocked(getConfig);
		const held = { ...config(), hindsightRestoreHold: true };
		config.mockReturnValueOnce(held);
		await init();
		expect(mockPurgeRestoredMemoryQuarantine).toHaveBeenCalledOnce();
		expect(mockStartJobs).not.toHaveBeenCalled();
		expect(mockEnsureMemoryMaintenanceScheduler).not.toHaveBeenCalled();
		for (const path of [
			"/api/health",
			"/api/knowledge/memory",
			"/api/chat/send",
		]) {
			config.mockReturnValueOnce(held);
			const resolve = vi.fn();
			const result = await handle({ event: makeHookEvent(path), resolve });
			expect(result.status).toBe(503);
			expect(result.headers.get("Cache-Control")).toBe("no-store");
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it("drops SvelteKit redirect captures from server-side Sentry events", async () => {
		await import("./hooks.server");

		const initOptions = mockSentryInit.mock.calls[0]?.[0];
		const beforeSend = initOptions?.beforeSend;

		expect(beforeSend).toBeTypeOf("function");
		expect(
			beforeSend(
				{
					exception: {
						values: [
							{
								type: "Error",
								value:
									"'Redirect' captured as exception with keys: location, status",
							},
						],
					},
				},
				{
					originalException: { status: 303, location: "/login" },
				},
			),
		).toBeNull();
		expect(
			beforeSend(
				{
					exception: {
						values: [{ type: "Error", value: "Database unavailable" }],
					},
				},
				{ originalException: new Error("Database unavailable") },
			),
		).toEqual({
			exception: {
				values: [{ type: "Error", value: "Database unavailable" }],
			},
		});
	});

	it("disables OpenTelemetry setup and ESM loader hooks to prevent import-in-the-middle crashes", async () => {
		await import("./hooks.server");

		const initOptions = mockSentryInit.mock.calls[0]?.[0];

		expect(initOptions?.skipOpenTelemetrySetup).toBe(true);
		expect(initOptions?.registerEsmLoaderHooks).toBe(false);
	});

	it("keeps conversation text out of Sentry and sends SDK warnings to the server log", async () => {
		const previous = globalThis.AI_SDK_LOG_WARNINGS;
		const { withoutConversationTextIntegrations } = await import(
			"$lib/sentry-config"
		);

		await import("./hooks.server");

		expect(mockSentryInit.mock.calls[0]?.[0]?.integrations).toBe(
			withoutConversationTextIntegrations,
		);
		const { logSdkWarnings } = await import(
			"$lib/server/services/normal-chat-model/sdk-warnings"
		);
		expect(globalThis.AI_SDK_LOG_WARNINGS).toBe(logSdkWarnings);
		globalThis.AI_SDK_LOG_WARNINGS = previous;
	});

	it("runs config-dependent startup work after runtime config is refreshed", async () => {
		const { init } = await import("./hooks.server");

		await init();

		expect(mockEnsureRuntimeSchemaCompatibility).toHaveBeenCalledOnce();
		expect(mockRefreshConfig).toHaveBeenCalledOnce();
		expect(mockEnsureMemoryMaintenanceScheduler).toHaveBeenCalledOnce();
		expect(mockPrewarmSandboxImageInBackground).toHaveBeenCalledOnce();
		expect(mockStartJobs).toHaveBeenCalledOnce();
		// Every kind that runs on the engine, in one call.
		expect(mockStartJobs).toHaveBeenCalledWith([
			expect.objectContaining({ name: "memory", logPrefix: "[MEMORY]" }),
			atlasResearchJobStub,
			extractionJobStub,
			fileProductionJobStub,
			imageJobStub,
			videoJobStub,
		]);
		// Once the engine is up, a take that landed while the process was down
		// becomes its card's version in use.
		await vi.waitFor(() => expect(mockSettleHeldCards).toHaveBeenCalledOnce());
		// The holds are cleared inside init itself, before the engine starts and
		// before any request: no tool call survives a restart, and a deferred
		// clear would wipe the hold of a request already being served.
		expect(mockClearTakeHolds).toHaveBeenCalledOnce();
		expect(mockClearTakeHolds.mock.invocationCallOrder[0]).toBeLessThan(
			mockStartJobs.mock.invocationCallOrder[0],
		);
		expect(
			mockEnsureRuntimeSchemaCompatibility.mock.invocationCallOrder[0],
		).toBeLessThan(mockRefreshConfig.mock.invocationCallOrder[0]);
		expect(mockRefreshConfig.mock.invocationCallOrder[0]).toBeLessThan(
			mockEnsureMemoryMaintenanceScheduler.mock.invocationCallOrder[0],
		);
		expect(
			mockEnsureRuntimeSchemaCompatibility.mock.invocationCallOrder[0],
		).toBeLessThan(mockStartJobs.mock.invocationCallOrder[0]);
	});

	it("settles the ChatGPT imports a restart interrupted, once the schema is ready", async () => {
		const { init } = await import("./hooks.server");

		await init();

		// An import runs inside its request, so after a restart nothing is left
		// to finish a row that still says `processing`.
		expect(mockSettleInterruptedImports).toHaveBeenCalledOnce();
		expect(
			mockEnsureRuntimeSchemaCompatibility.mock.invocationCallOrder[0],
		).toBeLessThan(mockSettleInterruptedImports.mock.invocationCallOrder[0]);
	});

	it("still boots when settling interrupted ChatGPT imports fails", async () => {
		mockSettleInterruptedImports.mockImplementation(() => {
			throw new Error("database is locked");
		});
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const { init } = await import("./hooks.server");

		try {
			await expect(init()).resolves.toBeUndefined();
			expect(mockStartJobs).toHaveBeenCalledOnce();
			expect(consoleError).toHaveBeenCalledWith(
				"Failed to settle interrupted ChatGPT imports:",
				expect.any(Error),
			);
		} finally {
			consoleError.mockRestore();
		}
	});

	it("waits for runtime config refresh before resolving the first request", async () => {
		const refresh = deferred();
		mockRefreshConfig.mockReturnValue(refresh.promise);
		const { handle } = await import("./hooks.server");
		const resolve = vi.fn(
			async (_event: HookEvent, _options?: ResolveOptions) =>
				new Response("ok"),
		);
		const event = makeHookEvent("/api/health");

		const handlePromise = handle({ event, resolve });

		try {
			await Promise.resolve();
			await Promise.resolve();
			expect(resolve).not.toHaveBeenCalled();
		} finally {
			refresh.resolve(undefined);
			await Promise.resolve(handlePromise).catch(() => undefined);
		}
	});

	it("allows the health check route without a session", async () => {
		const { handle } = await import("./hooks.server");
		const resolve = vi.fn(
			async (_event: HookEvent, _options?: ResolveOptions) =>
				new Response("ok"),
		);
		const event = makeHookEvent("/api/health");

		await handle({ event, resolve });

		expect(resolve).toHaveBeenCalledOnce();
		expect(event.locals.user).toBeNull();
	});

	it("allows the admin drain route without a session (D2 — deploy script's bearer-token auth)", async () => {
		const { handle } = await import("./hooks.server");
		const resolve = vi.fn(
			async (_event: HookEvent, _options?: ResolveOptions) =>
				new Response("ok"),
		);
		const event = makeHookEvent("/api/admin/drain");

		await handle({ event, resolve });

		expect(resolve).toHaveBeenCalledOnce();
		expect(event.locals.user).toBeNull();
	});

	it.each(["/privacy", "/about"])(
		"allows signed-out access to the public OAuth page %s",
		async (path) => {
			const { handle } = await import("./hooks.server");
			const resolve = vi.fn(
				async (_event: HookEvent, _options?: ResolveOptions) =>
					new Response("ok"),
			);
			const event = makeHookEvent(path);

			await handle({ event, resolve });

			expect(resolve).toHaveBeenCalledOnce();
			expect(event.locals.user).toBeNull();
		},
	);

	it.each([
		{ segments: ["api", "tools", "image-search"] },
		{ segments: ["api", "tools", "memory-context"] },
		{ segments: ["api", "tools", "research-web"] },
		{ segments: ["api", "webhook", "sentence"] },
		{ segments: ["api", "stream", "webhook", "session-1"] },
	])(
		"refuses retired public route %# without a session",
		async ({ segments }) => {
			const { handle } = await import("./hooks.server");
			const { SESSION_EXPIRED_HEADER } = await import("$lib/session-expiry");
			const path = `/${segments.join("/")}`;
			const resolve = vi.fn();
			const event = makeHookEvent(path);

			// Still gated, and as API paths they are now refused in the API's own
			// language rather than redirected to a login page.
			const response = await handle({ event, resolve });

			expect(resolve).not.toHaveBeenCalled();
			expect(response.status).toBe(401);
			expect(response.headers.get(SESSION_EXPIRED_HEADER)).toBe("1");
		},
	);

	it("redirects protected PAGE routes to /login when no user is present", async () => {
		const { handle } = await import("./hooks.server");
		const event = makeHookEvent("/");

		await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
			status: 303,
			location: "/login?next=%2F",
		});
	});

	it.each(["/chat/conversation-1", "/knowledge", "/settings", "/privacy/x"])(
		"redirects the page route %s to /login when no user is present",
		async (path) => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent(path);

			await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
				status: 303,
				location: `/login?next=${encodeURIComponent(path)}`,
			});
		},
	);

	// The contract bug this replaced: EVERY unauthenticated request, including
	// `/api/*`, was answered with a 303 to /login. `fetch` follows it, so an API
	// client with an expired session got a 200 and an HTML login page, and the
	// explicit `401` branch these routes all carry could never run.
	describe("unauthenticated API requests", () => {
		it.each([
			"/api/conversations",
			"/api/chat/send",
			"/api/chat/stream",
			"/api/chat/stream/status",
			"/api/knowledge/doc-1/preview",
			"/api/chat/files/file-1/download",
			"/api/favicon",
			"/api/auth/logout",
		])("answers %s with 401 instead of a redirect", async (path) => {
			const { handle } = await import("./hooks.server");
			const resolve = vi.fn();
			const event = makeHookEvent(path);

			const response = await handle({ event, resolve });

			expect(response.status).toBe(401);
			// The route handler never runs: the gate still denies access, it just
			// says so in the protocol the caller speaks.
			expect(resolve).not.toHaveBeenCalled();
		});

		// The same `{error}` shape the routes' own 401 branches return, through
		// the same `json()` helper — so a caller that only reads `error` handles
		// the gate's refusal exactly as it handles a route's. The sentence is
		// the server's own English rather than the bare word "Unauthorized",
		// because every error surface in the app shows this string verbatim when
		// it has nothing better; `code` and the header carry the machine-
		// readable half.
		it("uses the routes' own 401 body shape, with a sentence worth showing", async () => {
			const { handle } = await import("./hooks.server");
			const { SESSION_EXPIRED_CODE, SESSION_EXPIRED_MESSAGE } = await import(
				"$lib/session-expiry"
			);
			const event = makeHookEvent("/api/conversations");

			const response = await handle({ event, resolve: vi.fn() });

			expect(response.headers.get("content-type")).toContain(
				"application/json",
			);
			expect(await response.json()).toEqual({
				error: SESSION_EXPIRED_MESSAGE,
				code: SESSION_EXPIRED_CODE,
			});
		});

		it("does not advertise an HTTP auth scheme", async () => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent("/api/conversations");

			const response = await handle({ event, resolve: vi.fn() });

			// Nothing in this app authenticates with a WWW-Authenticate scheme, so
			// naming one would be a lie a client could act on.
			expect(response.headers.get("www-authenticate")).toBeNull();
		});

		it("carries the same baseline security headers as any other API response", async () => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent("/api/conversations");

			const response = await handle({ event, resolve: vi.fn() });

			expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		});

		it("still admits the public API routes without a session", async () => {
			const { handle } = await import("./hooks.server");

			for (const path of [
				"/api/auth/login",
				"/api/auth/login/two-step",
				"/api/health",
			]) {
				const resolve = vi.fn(async () => new Response("ok"));
				const response = await handle({
					event: makeHookEvent(path),
					resolve,
				});

				expect(resolve).toHaveBeenCalledOnce();
				expect(response.status).toBe(200);
			}
		});

		it("admits exactly the two-step route, not paths that merely start with it", async () => {
			const { handle } = await import("./hooks.server");

			for (const path of [
				"/api/auth/login/two-step/extra",
				"/api/auth/login/two-stepish",
			]) {
				const resolve = vi.fn(async () => new Response("ok"));
				const response = await handle({
					event: makeHookEvent(path),
					resolve,
				});

				expect(resolve).not.toHaveBeenCalled();
				expect([401, 303]).toContain(response.status);
			}
		});

		// The service-assertion routes authenticate on their own (a bearer
		// token equal to ALFYAI_API_SIGNING_KEY), which is why they are on the
		// public list. The 401 gate must not start intercepting them, or the
		// deploy's drain call, its Memory worker check and the file-production
		// callback would break.
		it.each([
			"/api/admin/drain",
			"/api/admin/memory-workers",
			"/api/chat/files/produce",
		])(
			"lets the service-assertion route %s reach its own auth check",
			async (path) => {
				const { handle } = await import("./hooks.server");
				const resolve = vi.fn(async () => new Response("ok"));

				const response = await handle({
					event: makeHookEvent(path, undefined, {
						authorization: "Bearer signing-key",
					}),
					resolve,
				});

				expect(resolve).toHaveBeenCalledOnce();
				expect(response.status).toBe(200);
			},
		);

		it("lets an authenticated API request through untouched", async () => {
			const { handle } = await import("./hooks.server");
			mockValidateSession.mockResolvedValue({
				id: "user-1",
				email: "test@example.com",
				displayName: "Test User",
				role: "user",
				profilePicture: null,
			});
			const resolve = vi.fn(async () => new Response("ok"));
			const event = makeHookEvent("/api/conversations", "session-token");

			const response = await handle({ event, resolve });

			expect(resolve).toHaveBeenCalledOnce();
			expect(response.status).toBe(200);
		});

		// `/api` itself is not a route; only the `/api/` prefix switches the
		// refusal. A page path that merely mentions api stays a page.
		it.each(["/apiary", "/docs/api/reference"])(
			"treats the page path %s as a page",
			async (path) => {
				const { handle } = await import("./hooks.server");
				const event = makeHookEvent(path);

				await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject(
					{
						status: 303,
						location: `/login?next=${encodeURIComponent(path)}`,
					},
				);
			},
		);
	});

	// An `/api/` path a PERSON is looking at, rather than a program. The OAuth
	// callbacks are reached by the provider bouncing the address bar back to
	// us, and a download or preview link is opened in a tab; answering those
	// with raw JSON in the viewport would be a worse experience than the login
	// screen. The browser's Fetch Metadata headers separate the two cases, and
	// a page script cannot forge them for its own requests.
	describe("unauthenticated API requests that are browser navigations", () => {
		it.each([
			"/api/oauth/google/callback",
			"/api/oauth/onedrive/callback",
			"/api/knowledge/doc-1/download",
			"/api/knowledge/doc-1/preview",
			"/api/chat/files/file-1/download",
		])("redirects the navigation to %s to /login", async (path) => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent(path, undefined, NAVIGATION_HEADERS);

			await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
				status: 303,
				location: "/login",
			});
		});

		it.each<{ label: string; headers: Record<string, string> }>([
			{ label: "a framed document", headers: { "sec-fetch-dest": "iframe" } },
			{
				label: "a top-level document",
				headers: { "sec-fetch-dest": "document" },
			},
			{
				label: "a declared navigation",
				headers: { "sec-fetch-mode": "navigate" },
			},
		])("redirects $label", async ({ headers }) => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent(
				"/api/knowledge/doc-1/preview",
				undefined,
				headers,
			);

			await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
				status: 303,
				location: "/login",
			});
		});

		// The app's own calls. `Sec-Fetch-Mode` is set by the browser, so this is
		// what every fetch/XHR from a page looks like — the client's 401
		// handling is untouched by the navigation exception.
		it.each<{ label: string; headers: Record<string, string> }>([
			{ label: "same-origin fetch", headers: FETCH_HEADERS },
			{
				label: "cors fetch",
				headers: { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" },
			},
			{
				label: "an image element",
				headers: { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" },
			},
			{
				label: "a fetch that asks for html anyway",
				headers: { "sec-fetch-mode": "cors", accept: "text/html" },
			},
		])("still answers $label with 401", async ({ headers }) => {
			const { handle } = await import("./hooks.server");
			const { SESSION_EXPIRED_HEADER } = await import("$lib/session-expiry");
			const resolve = vi.fn();
			const event = makeHookEvent("/api/conversations", undefined, headers);

			const response = await handle({ event, resolve });

			expect(response.status).toBe(401);
			expect(response.headers.get(SESSION_EXPIRED_HEADER)).toBe("1");
			expect(resolve).not.toHaveBeenCalled();
		});

		// Old browser, curl, a server-side client: no Fetch Metadata at all, so
		// fall back to what the caller says it wants.
		describe("without Fetch Metadata headers", () => {
			it.each(["GET", "HEAD"])(
				"redirects a %s that explicitly asks for html",
				async (method) => {
					const { handle } = await import("./hooks.server");
					const event = makeHookEvent(
						"/api/knowledge/doc-1/download",
						undefined,
						{
							accept:
								"text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
						},
						method,
					);

					await expect(
						handle({ event, resolve: vi.fn() }),
					).rejects.toMatchObject({ status: 303, location: "/login" });
				},
			);

			it.each([
				{ label: "application/json", accept: "application/json" },
				{ label: "*/* (curl's default)", accept: "*/*" },
				{ label: "no Accept at all", accept: undefined },
			])("answers a GET asking for $label with 401", async ({ accept }) => {
				const { handle } = await import("./hooks.server");
				const { SESSION_EXPIRED_HEADER } = await import("$lib/session-expiry");
				const event = makeHookEvent(
					"/api/conversations",
					undefined,
					accept === undefined ? {} : { accept },
				);

				const response = await handle({ event, resolve: vi.fn() });

				expect(response.status).toBe(401);
				expect(response.headers.get(SESSION_EXPIRED_HEADER)).toBe("1");
			});

			// A person's address bar only ever issues GET or HEAD. Anything else
			// asking for html is a program, however it fills in Accept.
			it.each(["POST", "PUT", "PATCH", "DELETE"])(
				"answers a %s asking for html with 401",
				async (method) => {
					const { handle } = await import("./hooks.server");
					const event = makeHookEvent(
						"/api/conversations",
						undefined,
						{ accept: "text/html" },
						method,
					);

					const response = await handle({ event, resolve: vi.fn() });

					expect(response.status).toBe(401);
				},
			);
		});

		it("does not change anything for an authenticated navigation", async () => {
			const { handle } = await import("./hooks.server");
			mockValidateSession.mockResolvedValue({
				id: "user-1",
				email: "test@example.com",
				displayName: "Test User",
				role: "user",
				profilePicture: null,
			});
			const resolve = vi.fn(async () => new Response("ok"));
			const event = makeHookEvent(
				"/api/oauth/google/callback",
				"session-token",
				NAVIGATION_HEADERS,
			);

			const response = await handle({ event, resolve });

			expect(resolve).toHaveBeenCalledOnce();
			expect(response.status).toBe(200);
		});

		it("does not change anything for the service-assertion paths", async () => {
			const { handle } = await import("./hooks.server");
			const resolve = vi.fn(async () => new Response("ok"));

			const response = await handle({
				event: makeHookEvent(
					"/api/admin/drain",
					undefined,
					NAVIGATION_HEADERS,
					"POST",
				),
				resolve,
			});

			expect(resolve).toHaveBeenCalledOnce();
			expect(response.status).toBe(200);
		});
	});

	// Ruling 58: this route is the ONE place the product ever loads inside a
	// sandboxed, opaque-origin iframe (AppFrame.svelte), so `Sec-Fetch-Dest:
	// iframe` here can only mean the App's own frame. A redirect to /login
	// would land the login form INSIDE that same sandboxed browsing context —
	// dead, with no cookie to submit it with — so this one route+destination
	// combination gets a small localized notice instead.
	describe("the App's served route, framed, with no session left", () => {
		it("answers a localized notice instead of a redirect, with the App's own strict CSP", async () => {
			const { handle } = await import("./hooks.server");
			const { APP_SANDBOX_CSP } = await import(
				"$lib/server/services/artifacts/app/sandbox-response"
			);
			const resolve = vi.fn();
			const event = makeHookEvent("/api/artifacts/app-1/app", undefined, {
				"sec-fetch-dest": "iframe",
			});

			const response = await handle({ event, resolve });

			expect(response.status).toBe(401);
			expect(response.headers.get("content-type")).toBe(
				"text/html; charset=utf-8",
			);
			expect(response.headers.get("content-security-policy")).toBe(
				APP_SANDBOX_CSP,
			);
			expect(response.headers.get("cache-control")).toBe("no-store");
			const body = await response.text();
			expect(body).toContain("Your session ended");
		});

		// The hard rule: this path is NEVER added to PUBLIC_PATHS and auth is
		// NEVER skipped for it. The route itself (its own requireApiUser) is a
		// second, independent gate, but the hook must not even reach it — an
		// unauthenticated framed request gets ONLY the small notice, never any
		// part of the real served route (its actual artifact body, its
		// bootstrap script, or a fall-through to whatever `resolve` would have
		// answered).
		it("never reaches the route handler and never serves any part of the App itself", async () => {
			const { handle } = await import("./hooks.server");
			const realAppHtml =
				"<!doctype html><html><head><script>window.alfy={storage:{}}</script></head><body>Trip cost splitter</body></html>";
			const resolve = vi.fn(async () => new Response(realAppHtml));
			const event = makeHookEvent("/api/artifacts/app-1/app", undefined, {
				"sec-fetch-dest": "iframe",
			});

			const response = await handle({ event, resolve });

			expect(resolve).not.toHaveBeenCalled();
			const body = await response.text();
			expect(body).not.toContain("window.alfy");
			expect(body).not.toContain("Trip cost splitter");
			expect(body).not.toContain("app-1");
		});

		it("answers in Hungarian when the frame's Accept-Language ranks it first", async () => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent("/api/artifacts/app-1/app", undefined, {
				"sec-fetch-dest": "iframe",
				"accept-language": "hu-HU,hu;q=0.9,en;q=0.1",
			});

			const response = await handle({ event, resolve: vi.fn() });

			const body = await response.text();
			expect(body).toContain("Lejárt a munkameneted");
		});

		it("still redirects the SAME route when it is not loaded as a frame (e.g. pasted into the address bar)", async () => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent(
				"/api/artifacts/app-1/app",
				undefined,
				NAVIGATION_HEADERS,
			);

			await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
				status: 303,
			});
		});

		// A trailing slash is not a different route to the browser embedding the
		// iframe, or to the App's own frame (which never adds one) — but until
		// this is fixed it IS a different string to APP_SERVED_ROUTE_PATTERN's
		// exact `$` anchor, so it falls through to "unchanged behaviour": the
		// real 303 to /login. Loaded inside the App's own opaque-origin,
		// sandboxed iframe, that renders the REAL login form in a hostile
		// framing context — exactly the "dead form the user cannot explain"
		// scenario this whole branch exists to prevent, reachable by an
		// attacker who simply appends "/" to the src they put in their iframe.
		it("still answers the localized notice for a trailing slash on the served route", async () => {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent("/api/artifacts/app-1/app/", undefined, {
				"sec-fetch-dest": "iframe",
			});

			const response = await handle({ event, resolve: vi.fn() });

			expect(response.status).toBe(401);
			const body = await response.text();
			expect(body).toContain("Your session ended");
		});

		it.each([
			"/api/artifacts/app-1/app/kv",
			"/api/artifacts/app-1/app/download",
			"/api/artifacts/app-1/app/regenerate",
			"/api/artifacts/app-1",
		])(
			"does not intercept %s, even framed — only the served route itself",
			async (path) => {
				const { handle } = await import("./hooks.server");
				const event = makeHookEvent(path, undefined, {
					"sec-fetch-dest": "iframe",
				});

				await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject(
					{
						status: 303,
					},
				);
			},
		);

		// Ruling 76 (Q7): an old App version runs in the same kind of frame, so
		// it is the same phishing shape without the same answer: a 303 to /login
		// would put the real login form inside a sandboxed frame.
		describe("an old version's served route (History's preview frame)", () => {
			it.each([
				"/api/artifacts/app-1/versions/version-1/app",
				"/api/artifacts/app-1/versions/version-1/app/",
			])(
				"answers the localized notice for %s, never reaching the route",
				async (path) => {
					const { handle } = await import("./hooks.server");
					const { APP_SANDBOX_CSP } = await import(
						"$lib/server/services/artifacts/app/sandbox-response"
					);
					const resolve = vi.fn();
					const event = makeHookEvent(path, undefined, {
						"sec-fetch-dest": "iframe",
					});

					const response = await handle({ event, resolve });

					expect(resolve).not.toHaveBeenCalled();
					expect(response.status).toBe(401);
					expect(response.headers.get("content-security-policy")).toBe(
						APP_SANDBOX_CSP,
					);
					expect(await response.text()).toContain("Your session ended");
				},
			);

			it("still redirects the same route when it is not loaded as a frame", async () => {
				const { handle } = await import("./hooks.server");
				const event = makeHookEvent(
					"/api/artifacts/app-1/versions/version-1/app",
					undefined,
					NAVIGATION_HEADERS,
				);

				await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject(
					{
						status: 303,
					},
				);
			});

			it.each([
				"/api/artifacts/app-1/versions/version-1",
				"/api/artifacts/app-1/versions/version-1/restore",
				"/api/artifacts/app-1/versions/app",
				"/api/artifacts/app-1/versions/version-1/app/kv",
				"/api/artifacts/app-1/versions/version-1/extra/app",
				"/api/artifacts/app-1/history",
			])("does not intercept %s, even framed", async (path) => {
				const { handle } = await import("./hooks.server");
				const event = makeHookEvent(path, undefined, {
					"sec-fetch-dest": "iframe",
				});

				await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject(
					{
						status: 303,
					},
				);
			});
		});

		it("does not apply to an authenticated request for the same route", async () => {
			const { handle } = await import("./hooks.server");
			mockValidateSession.mockResolvedValue({
				id: "user-1",
				email: "test@example.com",
				displayName: "Test User",
				role: "user",
				profilePicture: null,
			});
			const resolve = vi.fn(async () => new Response("<html></html>"));
			const event = makeHookEvent("/api/artifacts/app-1/app", "session-token", {
				"sec-fetch-dest": "iframe",
			});

			const response = await handle({ event, resolve });

			expect(resolve).toHaveBeenCalledOnce();
			expect(response.status).toBe(200);
		});
	});

	it("marks the login redirect when the browser arrived with a dead session", async () => {
		const { handle } = await import("./hooks.server");
		// A cookie was sent and the session behind it is gone: the user was
		// signed in a moment ago, so the login screen gets to say why it is
		// showing.
		mockValidateSession.mockResolvedValue(null);
		const event = makeHookEvent("/chat/abc", "stale-token");

		await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
			status: 303,
			location: "/login?session=expired&next=%2Fchat%2Fabc",
		});
	});

	it("answers an API path with 401 instead of redirecting it to the login page", async () => {
		const { handle } = await import("./hooks.server");
		const { SESSION_EXPIRED_CODE, SESSION_EXPIRED_HEADER } = await import(
			"$lib/session-expiry"
		);
		mockValidateSession.mockResolvedValue(null);
		const resolve = vi.fn();
		const event = makeHookEvent("/api/conversations", "stale-token");

		// Not a redirect: `fetch` would follow it, the public login route would
		// answer 200 with HTML, and the caller would parse a web page as its
		// payload — the silent failure this gate exists to avoid.
		const response = await handle({ event, resolve });

		expect(resolve).not.toHaveBeenCalled();
		expect(response.status).toBe(401);
		expect(response.headers.get(SESSION_EXPIRED_HEADER)).toBe("1");
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(await response.json()).toMatchObject({
			code: SESSION_EXPIRED_CODE,
		});
	});

	it("answers an API path with 401 even when no cookie was sent at all", async () => {
		const { handle } = await import("./hooks.server");
		const { SESSION_EXPIRED_HEADER } = await import("$lib/session-expiry");
		const event = makeHookEvent("/api/models");

		const response = await handle({ event, resolve: vi.fn() });

		expect(response.status).toBe(401);
		expect(response.headers.get(SESSION_EXPIRED_HEADER)).toBe("1");
	});

	it("puts the baseline security headers on the gate's 401, and keeps it out of caches", async () => {
		const { handle } = await import("./hooks.server");
		const event = makeHookEvent("/api/conversations");

		const response = await handle({ event, resolve: vi.fn() });

		expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
	});

	it("loads the session user when a valid token is present", async () => {
		const { handle } = await import("./hooks.server");
		const sessionUser = {
			id: "user-1",
			email: "test@example.com",
			displayName: "Test User",
			role: "user",
			profilePicture: null,
		};
		mockValidateSession.mockResolvedValue(sessionUser);
		const resolve = vi.fn(
			async (_event: HookEvent, _options?: ResolveOptions) =>
				new Response("ok"),
		);
		const event = makeHookEvent("/", "session-token");

		await handle({ event, resolve });

		expect(mockEnsureRuntimeSchemaCompatibility).toHaveBeenCalledOnce();
		expect(
			mockEnsureRuntimeSchemaCompatibility.mock.invocationCallOrder[0],
		).toBeLessThan(mockValidateSession.mock.invocationCallOrder[0]);
		expect(mockValidateSession).toHaveBeenCalledWith("session-token");
		expect(event.locals.user).toEqual(sessionUser);
		expect(mockSentrySetUser).toHaveBeenCalledWith({ id: "user-1" });
		expect(resolve).toHaveBeenCalledOnce();
	});

	it("only preloads javascript chunks from server-rendered pages", async () => {
		const { handle } = await import("./hooks.server");
		mockValidateSession.mockResolvedValue({
			id: "user-1",
			email: "test@example.com",
			displayName: "Test User",
			role: "user",
			profilePicture: null,
		});
		const resolve = vi.fn(
			async (_event: HookEvent, _options?: ResolveOptions) =>
				new Response("ok"),
		);
		const event = makeHookEvent("/chat/conversation-1", "session-token");

		await handle({ event, resolve });

		const resolveOptions = resolve.mock.calls[0]?.[1] as
			| {
					preload?: (asset: { type: string; path: string }) => boolean;
			  }
			| undefined;
		expect(
			resolveOptions?.preload?.({
				type: "js",
				path: "/_app/immutable/chunks/app.js",
			}),
		).toBe(true);
		expect(
			resolveOptions?.preload?.({
				type: "css",
				path: "/_app/immutable/assets/DocumentWorkspace.css",
			}),
		).toBe(false);
		expect(
			resolveOptions?.preload?.({
				type: "font",
				path: "/_app/immutable/assets/nimbus.woff2",
			}),
		).toBe(false);
	});

	it("redirects authenticated users away from /login", async () => {
		const { handle } = await import("./hooks.server");
		mockValidateSession.mockResolvedValue({
			id: "user-1",
			email: "test@example.com",
			displayName: "Test User",
			role: "user",
			profilePicture: null,
		});
		const event = makeHookEvent("/login", "session-token");

		await expect(handle({ event, resolve: vi.fn() })).rejects.toMatchObject({
			status: 303,
			location: "/",
		});
	});

	// adapter-node awaits `init` at module scope (build/handler.js), so a throw
	// here is a refusal to boot: the process exits non-zero with the message
	// rather than serving requests that would encrypt credentials under a
	// public key. The deploy's health poll then rolls `current` back.
	describe("SESSION_SECRET startup gate", () => {
		const originalEnv = process.env;

		beforeEach(() => {
			process.env = { ...originalEnv };
		});

		afterEach(() => {
			process.env = originalEnv;
		});

		it("refuses to start in production without a real SESSION_SECRET", async () => {
			process.env.NODE_ENV = "production";
			delete process.env.PLAYWRIGHT_TEST;
			delete process.env.VITEST;
			delete process.env.SESSION_SECRET;

			const { init } = await import("./hooks.server");

			await expect(init?.()).rejects.toThrow(/refusing to start/i);
			// And it gives up before touching anything: no schema compatibility
			// pass, no config refresh, no background workers started against a
			// deployment that is about to be declared unfit.
			expect(mockEnsureRuntimeSchemaCompatibility).not.toHaveBeenCalled();
			expect(mockRefreshConfig).not.toHaveBeenCalled();
			expect(mockStartJobs).not.toHaveBeenCalled();
		});

		// The dev/test path (warn once, fall back, carry on) is covered in
		// src/lib/server/session-secret.test.ts against the pure function.
		// Calling the real `init` for it here would start the memory,
		// consolidation and routing schedulers for real, which no other test in
		// this file does and which would leave timers behind.
	});

	describe("security headers", () => {
		const originalEnv = process.env;

		beforeEach(() => {
			process.env = { ...originalEnv };
			mockValidateSession.mockResolvedValue({
				id: "user-1",
				email: "test@example.com",
				displayName: "Test User",
				role: "user",
				profilePicture: null,
			});
		});

		afterEach(() => {
			process.env = originalEnv;
		});

		async function handleHtml(
			options: {
				path?: string;
				requestHeaders?: Record<string, string>;
				responseHeaders?: Record<string, string>;
				/**
				 * SvelteKit stamps `x-sveltekit-page: true` on page responses, in
				 * the same Headers literal that carries the CSP it generated. It
				 * is how the hook tells its own policy from a policy an endpoint
				 * set for itself, so the harness models it.
				 */
				sveltekitPage?: boolean;
			} = {},
		): Promise<Response> {
			const { handle } = await import("./hooks.server");
			const event = makeHookEvent(
				options.path ?? "/",
				"session-token",
				options.requestHeaders,
			);
			return handle({
				event,
				resolve: vi.fn(
					async () =>
						new Response("<html></html>", {
							headers: {
								"content-type": "text/html; charset=utf-8",
								...(options.sveltekitPage === false
									? {}
									: { "x-sveltekit-page": "true" }),
								...options.responseHeaders,
							},
						}),
				),
			});
		}

		it("adds the baseline headers to a rendered page", async () => {
			const response = await handleHtml();

			expect(response.headers.get("x-content-type-options")).toBe("nosniff");
			expect(response.headers.get("referrer-policy")).toBe(
				"strict-origin-when-cross-origin",
			);
			expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
			expect(response.headers.get("cross-origin-opener-policy")).toBe(
				"same-origin",
			);
			expect(response.headers.get("permissions-policy")).toContain("camera=()");
		});

		it("does not send HSTS over plain HTTP", async () => {
			process.env.NODE_ENV = "production";
			const response = await handleHtml({
				requestHeaders: { "x-forwarded-proto": "http" },
			});
			expect(response.headers.get("strict-transport-security")).toBeNull();
		});

		it("sends HSTS over HTTPS in production", async () => {
			process.env.NODE_ENV = "production";
			const response = await handleHtml({
				requestHeaders: { "x-forwarded-proto": "https" },
			});
			expect(response.headers.get("strict-transport-security")).toContain(
				"max-age=",
			);
		});

		it("does not send HSTS outside production", async () => {
			process.env.NODE_ENV = "development";
			const response = await handleHtml({
				requestHeaders: { "x-forwarded-proto": "https" },
			});
			expect(response.headers.get("strict-transport-security")).toBeNull();
		});

		it("ships the CSP report-only by default", async () => {
			const response = await handleHtml({
				responseHeaders: {
					"content-security-policy": "default-src 'self'; connect-src 'self'",
				},
			});

			expect(response.headers.get("content-security-policy")).toBeNull();
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toContain("default-src 'self'");
		});

		// A model-written App runs in a frame of this page and can navigate it out
		// to any address; the page's frame-src is the only thing that stops that,
		// so it is enforced even while the rest of the policy is only observed.
		const PAGE_POLICY =
			"default-src 'self'; script-src 'self' 'nonce-abc'; connect-src 'self'; frame-src 'self'; object-src 'none'";

		it("enforces the page's frame-src beside the report-only policy by default", async () => {
			const response = await handleHtml({
				responseHeaders: { "content-security-policy": PAGE_POLICY },
			});

			expect(response.headers.get("content-security-policy")).toBe(
				"frame-src 'self'",
			);
			expect(response.headers.get("content-security-policy-report-only")).toBe(
				PAGE_POLICY,
			);
		});

		it("enforces the frame rule on an unrecognised CSP_MODE too, which means report-only", async () => {
			process.env.CSP_MODE = "enforced";
			const response = await handleHtml({
				responseHeaders: { "content-security-policy": PAGE_POLICY },
			});

			expect(response.headers.get("content-security-policy")).toBe(
				"frame-src 'self'",
			);
		});

		it("sends the full policy enforcing, frame-src included, when CSP_MODE=enforce", async () => {
			process.env.CSP_MODE = "enforce";
			const response = await handleHtml({
				responseHeaders: { "content-security-policy": PAGE_POLICY },
			});

			expect(response.headers.get("content-security-policy")).toBe(PAGE_POLICY);
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toBeNull();
		});

		it("sends no CSP at all when CSP_MODE=off, the frame rule included", async () => {
			process.env.CSP_MODE = "off";
			const response = await handleHtml({
				responseHeaders: { "content-security-policy": PAGE_POLICY },
			});

			expect(response.headers.get("content-security-policy")).toBeNull();
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toBeNull();
		});

		it("never adds a frame rule to an endpoint response that carries its own policy", async () => {
			// The App's own document: its own CSP, a sandbox, no x-sveltekit-page.
			const appCsp =
				"sandbox allow-scripts allow-forms; default-src 'none'; frame-ancestors 'self'";
			const response = await handleHtml({
				path: "/api/artifacts/a-1/app",
				sveltekitPage: false,
				responseHeaders: { "content-security-policy": appCsp },
			});

			expect(response.headers.get("content-security-policy")).toBe(appCsp);
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toBeNull();
		});

		it("enforces the CSP when CSP_MODE=enforce", async () => {
			process.env.CSP_MODE = "enforce";
			const response = await handleHtml({
				responseHeaders: {
					"content-security-policy": "default-src 'self'; connect-src 'self'",
				},
			});

			expect(response.headers.get("content-security-policy")).toContain(
				"default-src 'self'",
			);
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toBeNull();
		});

		it("drops the CSP entirely when CSP_MODE=off", async () => {
			process.env.CSP_MODE = "off";
			const response = await handleHtml({
				responseHeaders: {
					"content-security-policy": "default-src 'self'",
				},
			});

			expect(response.headers.get("content-security-policy")).toBeNull();
			expect(
				response.headers.get("content-security-policy-report-only"),
			).toBeNull();
		});

		// What /api/knowledge/[id]/preview actually returns for a generated report: a
		// tighter referrer policy and a default-src 'none' CSP naming the report's own
		// scripts by their hashes, whose shape `allowsTrustedHtmlPreviewRuntime`
		// checks to decide whether the report may run them. It is an endpoint
		// response, so it carries no x-sveltekit-page stamp.
		const previewCsp = standardReportPreviewCsp();

		function handlePreview(): Promise<Response> {
			return handleHtml({
				path: "/api/knowledge/doc-1/preview",
				sveltekitPage: false,
				responseHeaders: {
					"referrer-policy": "no-referrer",
					"x-content-type-options": "nosniff",
					"content-security-policy": previewCsp,
				},
			});
		}

		it("leaves a file preview's own hardened headers untouched", async () => {
			const response = await handlePreview();

			expect(response.headers.get("referrer-policy")).toBe("no-referrer");
			expect(response.headers.get("x-frame-options")).toBeNull();
			expect(response.headers.get("cross-origin-opener-policy")).toBeNull();
		});

		// The regression these three guard: CSP_MODE owns the policy SvelteKit
		// generates for a PAGE, and nothing else. Handing an endpoint's own
		// policy to it would, in the default report-only mode, delete the
		// enforcing header — un-sandboxing model-generated HTML and, because
		// the trust check then sees no header at all, silently downgrading
		// every generated report to the no-script renderer.
		it.each(["report-only", "enforce", "off"] as const)(
			"leaves a file preview's own CSP enforcing when CSP_MODE=%s",
			async (mode) => {
				process.env.CSP_MODE = mode;
				const response = await handlePreview();

				expect(response.headers.get("content-security-policy")).toBe(
					previewCsp,
				);
				expect(
					response.headers.get("content-security-policy-report-only"),
				).toBeNull();
			},
		);
	});
});
