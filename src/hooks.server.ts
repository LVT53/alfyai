import * as Sentry from "@sentry/sveltekit";
import type { Handle, ServerInit } from "@sveltejs/kit";
import { json, redirect } from "@sveltejs/kit";
import { sequence } from "@sveltejs/kit/hooks";
import { eq } from "drizzle-orm";
import {
	cleanSentryEnvValue,
	filterSentryEvent,
	parseSentryTracePropagationTargets,
	parseSentryTracesSampleRate,
	withoutConversationTextIntegrations,
} from "$lib/sentry-config";
import { getConfig, refreshConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { ensureRuntimeSchemaCompatibility } from "$lib/server/db/compat";
import { users } from "$lib/server/db/schema";
import { prewarmSandboxImageInBackground } from "$lib/server/sandbox/config";
import {
	buildSecurityHeaders,
	isSecureRequest,
	parseCspModeEnv,
	sentryConnectSource,
} from "$lib/server/security-headers";
import { renderAppSessionExpiredResponse } from "$lib/server/services/artifacts/app/sandbox-response";
import { atlasResearchJob } from "$lib/server/services/atlas/research-job";
import { validateSession } from "$lib/server/services/auth";
import { startAuthSweep, stopAuthSweep } from "$lib/server/services/auth-sweep";
import { settleInterruptedImports } from "$lib/server/services/chatgpt-import/import-row";
import { extractionJob } from "$lib/server/services/extraction/extraction-job";
import { fileProductionJob } from "$lib/server/services/file-production/production-job";
import { imageJob } from "$lib/server/services/images/image-job";
import { videoJob } from "$lib/server/services/images/video/video-job";
import { startJobs, stopJobs } from "$lib/server/services/jobs";
import {
	ensureMemoryConsolidationScheduler,
	stopMemoryConsolidationScheduler,
} from "$lib/server/services/memory-consolidation";
import { stopMemoryJudgeRunner } from "$lib/server/services/memory-judge/runner";
import {
	ensureMemoryMaintenanceScheduler,
	stopMemoryMaintenanceScheduler,
} from "$lib/server/services/memory-maintenance";
import { memoryDeliveryJob } from "$lib/server/services/memory-profile/delivery-job";
import { installSdkWarningLog } from "$lib/server/services/normal-chat-model/sdk-warnings";
import { seedDefaultProviders } from "$lib/server/services/providers";
import {
	ensureRoutingRegionScheduler,
	stopRoutingRegionScheduler,
} from "$lib/server/services/routing/region-runtime";
import { assertSessionSecret } from "$lib/server/session-secret";
import {
	isAppPage,
	isUiLanguage,
	readUiLanguage,
	writeUiLanguage,
} from "$lib/server/ui-language";
import {
	SESSION_EXPIRED_CODE,
	SESSION_EXPIRED_HEADER,
	SESSION_EXPIRED_MESSAGE,
} from "$lib/session-expiry";
import {
	signInDestination,
	signInLocation,
} from "$lib/shared/sign-in-navigation";

const PUBLIC_PATHS = [
	"/login",
	"/api/auth/login",
	// The second step of a two-step sign-in (spec §5.3). The person is not
	// signed in yet — their session only exists once this route consumes the
	// five-minute attempt — so the global gate must let it through. Exact
	// match, like every entry here: no other auth path is added.
	"/api/auth/login/two-step",
	// D2 (ADR-0054): the deploy script drains via a bearer token equal to
	// ALFYAI_API_SIGNING_KEY, with no session cookie. The route itself still
	// requires either an admin session or that bearer token — this only
	// keeps the global session gate above from redirecting the service call
	// to /login before the route's own auth check runs.
	"/api/admin/drain",
	// Read by the deploy script with the same bearer token; the route answers
	// 401 or 403 itself to everyone else.
	"/api/admin/memory-workers",
	"/api/chat/files/produce",
	"/api/health",
	// Redesign R6 (ADR 0044 Decision 5): the privacy policy's single surface
	// is this public route (linked to from the Settings profile row), so it
	// must be reachable unauthenticated to be submitted as the Google OAuth
	// verification URL.
	"/privacy",
	"/about",
];

/**
 * The App's served routes ONLY — `/api/artifacts/<id>/app` and, for a saved
 * version History shows (ruling 76), `/api/artifacts/<id>/versions/<versionId>/app`
 * — never their `/kv`, `/download` or `/regenerate` children, and never the
 * family's `/api/artifacts/[id]` detail route. These are the ONLY places the
 * product ever loads inside a sandboxed, opaque-origin iframe (AppFrame.svelte;
 * `grep` over `src` confirms it), so an unauthenticated request with
 * `Sec-Fetch-Dest: iframe` for exactly this path shape can only be that frame.
 *
 * This path is never added to PUBLIC_PATHS above and auth is never skipped
 * for it — the branch below still requires `!event.locals.user` to fire, it
 * only changes the SHAPE of the refusal for this one route+destination
 * combination, the same way the API-vs-navigation branch already does below.
 *
 * The trailing `\/?` tolerates one trailing slash: this hook runs BEFORE
 * SvelteKit's own routing (`resolve()`, which is where the framework's
 * `trailingSlash` normalization would otherwise turn `/app/` into `/app`),
 * so an unauthenticated request never reaches that normalization at all — it
 * is decided here, from the raw pathname, or not at all. Without the `\/?`,
 * an iframe `src` with one extra "/" fell through to "unchanged behaviour"
 * (the real 303 to `/login`), which an attacker's page can embed just as
 * easily as the exact path — rendering the REAL login form inside this
 * route's opaque-origin sandboxed frame, exactly the phishing-shaped outcome
 * this whole branch exists to prevent.
 */
const APP_SERVED_ROUTE_PATTERN =
	/^\/api\/artifacts\/[^/]+(?:\/versions\/[^/]+)?\/app\/?$/;

/**
 * Every endpoint in this app lives under `/api/` — there is no `+server.ts`
 * anywhere else in `src/routes` — so the prefix is an exact test for "this
 * request wants data, not a screen". It deliberately covers the streaming
 * (`/api/chat/stream`), SSE, download and preview routes too: an `<img>` or an
 * `EventSource` that followed a 303 to `/login` got an HTML page where it
 * expected bytes or an event stream, which is no more useful than a 401 and is
 * much harder for the caller to detect.
 */
function isApiRequest(pathname: string): boolean {
	return pathname.startsWith("/api/");
}

/**
 * Is a PERSON looking at this response, rather than a program reading it?
 *
 * Some `/api/` URLs are reached by the address bar: the OAuth callbacks, which
 * the provider bounces the browser back to, and the download/preview routes,
 * which are opened in a tab (`window.open`) or pasted as a link. Answering
 * those with raw JSON in the viewport is worse than the login screen, so they
 * keep the 303.
 *
 * Fetch Metadata is the right signal because the browser sets it and page
 * script cannot: an in-page `fetch()` or XHR is stamped `Sec-Fetch-Mode:
 * cors`/`same-origin`, never `navigate`, so nothing the app itself calls can
 * talk its way into a redirect — `Accept` alone would have let it. `Sec-Fetch-
 * Dest: document`/`iframe` is treated the same as `navigate`; every other
 * destination (empty, image, script, …) is a subresource and gets the 401.
 *
 * Without those headers at all — an old browser, curl, a server-side client —
 * fall back to what the caller asked for, and only for the methods an address
 * bar can issue: an explicit `text/html` on a GET or HEAD redirects, anything
 * else (`application/json`, curl's `*&#47;*`, no Accept, any other method) gets
 * the 401.
 */
function isBrowserNavigation(request: Request): boolean {
	const mode = request.headers.get("sec-fetch-mode");
	const dest = request.headers.get("sec-fetch-dest");

	if (mode !== null || dest !== null) {
		return mode === "navigate" || dest === "document" || dest === "iframe";
	}

	const method = request.method.toUpperCase();
	if (method !== "GET" && method !== "HEAD") return false;
	return (request.headers.get("accept") ?? "")
		.toLowerCase()
		.includes("text/html");
}

// Before any model call: the SDK would otherwise print its warnings itself.
installSdkWarningLog();

const sentryDsn = cleanSentryEnvValue(
	process.env.SENTRY_DSN ?? process.env.PUBLIC_SENTRY_DSN,
);

Sentry.init({
	dsn: sentryDsn,
	enabled: Boolean(sentryDsn),
	environment: cleanSentryEnvValue(
		process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
	),
	tracesSampleRate: parseSentryTracesSampleRate(
		process.env.SENTRY_TRACES_SAMPLE_RATE,
	),
	tracePropagationTargets: parseSentryTracePropagationTargets(
		process.env.SENTRY_TRACE_PROPAGATION_TARGETS,
	),
	sendDefaultPii: false,
	beforeSend: filterSentryEvent,
	integrations: withoutConversationTextIntegrations,
	// Disable OpenTelemetry setup and the import-in-the-middle ESM loader hook.
	// @sentry/node v10 uses OpenTelemetry internally for performance tracing, which
	// registers `import-in-the-middle/hook.mjs` as a global ESM loader hook via
	// `module.register()`. This hook intercepts ALL ESM module resolution including
	// SvelteKit's dynamic route chunk imports, and has known compatibility issues
	// with Svelte's compiled export patterns (nodejs/import-in-the-middle#171).
	// Disabling these hooks preserves error reporting, breadcrumbs, user context,
	// sentryHandle(), and handleErrorWithSentry() — only performance tracing is lost.
	skipOpenTelemetrySetup: true,
	registerEsmLoaderHooks: false,
});

// The browser POSTs Sentry envelopes straight to the DSN's host, so that one
// origin has to be in connect-src. Resolved once, here, from the same DSN
// Sentry.init() above uses — rather than being baked into svelte.config.js at
// build time, which would put the DSN in the build output and make rotating it
// a rebuild.
const sentryConnectSources = [sentryConnectSource(sentryDsn)].filter(
	(origin): origin is string => origin !== null,
);

// Throttled lastSeenAt tracking: fire-and-forget writes with 5-minute TTL per user.
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;
const lastSeenWriteTimestamps = new Map<string, number>();
let runtimeConfigReady = false;
let runtimeConfigReadyPromise: Promise<void> | null = null;

async function ensureRuntimeConfigReady(): Promise<void> {
	if (runtimeConfigReady) return;

	if (!runtimeConfigReadyPromise) {
		runtimeConfigReadyPromise = (async () => {
			await ensureRuntimeSchemaCompatibility();
			await refreshConfig();
			runtimeConfigReady = true;
		})().catch((error) => {
			runtimeConfigReadyPromise = null;
			throw error;
		});
	}

	await runtimeConfigReadyPromise;
}

function touchLastSeenAt(userId: string): void {
	const now = Date.now();
	const lastWrite = lastSeenWriteTimestamps.get(userId);
	if (lastWrite !== undefined && now - lastWrite < LAST_SEEN_THROTTLE_MS) {
		return;
	}
	lastSeenWriteTimestamps.set(userId, now);
	db.update(users)
		.set({ lastSeenAt: new Date() })
		.where(eq(users.id, userId))
		.catch((err) => console.error("lastSeenAt update failed:", err));
}

export const init: ServerInit = async () => {
	// FIRST, before anything touches the database or the config: in production a
	// missing, empty, too-short or placeholder SESSION_SECRET throws here.
	// adapter-node awaits `init` at module scope, so the throw aborts module
	// evaluation and the process exits non-zero with the message — a refusal to
	// boot, not a 500 on the first request that happens to read the config.
	//
	// The deploy's health poll then fails and rolls `current` back to the
	// previous release, which is the correct outcome: a release that cannot
	// protect stored credentials should not take traffic.
	assertSessionSecret();

	// Keep a restored instance isolated until the operator reconciles privacy
	// decisions made after its backup. Even worker startup can replay old work.
	if (getConfig().hindsightRestoreHold) {
		const { purgeRestoredMemoryQuarantine } = await import(
			"$lib/server/services/memory-profile/quarantine"
		);
		purgeRestoredMemoryQuarantine();
		return;
	}
	await ensureRuntimeConfigReady();
	// A ChatGPT import runs inside its request, so a restart leaves its row
	// `processing` with nothing behind it. Settled here, before the first request.
	try {
		settleInterruptedImports();
	} catch (error) {
		console.error("Failed to settle interrupted ChatGPT imports:", error);
	}
	// No tool call survives a restart, so no take hold does either. Cleared here,
	// synchronously, before the first request: the deferred settle below must not
	// do it, or it would wipe the hold of a request already being served.
	try {
		const { clearTakeHolds } = await import(
			"$lib/server/services/images/cards"
		);
		clearTakeHolds();
	} catch (error) {
		console.error("Failed to clear image take holds:", error);
	}
	seedDefaultProviders().catch((error) =>
		console.error("Failed to seed default providers:", error),
	);
	ensureMemoryMaintenanceScheduler();
	ensureMemoryConsolidationScheduler();
	ensureRoutingRegionScheduler();
	prewarmSandboxImageInBackground();
	// The job engine: Atlas research, document extraction and file production run on
	// it. Deliberately not awaited: its boot sweeps (the dead-worker reclaim, the
	// stale-attempt sweep) and the first drain of each kind must never sit between
	// the process starting and it answering a health check. Extraction's status
	// words were rewritten to the engine's by `ensureRuntimeConfigReady`
	// (db/compat.ts), which is awaited above, before any kind starts.
	startJobs([
		memoryDeliveryJob,
		atlasResearchJob,
		extractionJob,
		fileProductionJob,
		imageJob,
		videoJob,
	])
		.then(async () => {
			// A take that landed (held or not) while the process was down
			// still becomes its card's version in use.
			const { settleCardsAfterRestart } = await import(
				"$lib/server/services/images/cards"
			);
			await settleCardsAfterRestart();
		})
		.catch((error) => console.error("Failed to start the job engine:", error));

	// The account tables' one sweep (R14): expired sessions and dead two-step
	// rows and expired connection proposals, every five minutes, from a single unref'd timer. It lives here
	// beside the job engine so a process has exactly one owner; memory
	// maintenance used to run the session half, and no longer does.
	startAuthSweep();

	// Graceful shutdown: adapter-node's graceful_shutdown handler calls
	// closeIdleConnections(), then server.close(), then after SHUTDOWN_TIMEOUT
	// (default 30s) calls closeAllConnections(), then emits sveltekit:shutdown.
	// Without this handler the process would linger until systemd's
	// TimeoutStopSec (90s) sends SIGKILL.
	process.on("sveltekit:shutdown", (_reason: string) => {
		console.log("[SHUTDOWN] Server closed, stopping background workers");
		stopAuthSweep();
		stopMemoryMaintenanceScheduler();
		stopMemoryConsolidationScheduler();
		stopRoutingRegionScheduler();
		stopMemoryJudgeRunner();
		// No new claims and every engine timer cleared; a running job is left to
		// heartbeat recovery (ADR-0005), which the next boot reclaims by worker id.
		stopJobs();
		// Give in-flight work (Atlas jobs, active responses) a grace period
		// to complete naturally. systemd TimeoutStopSec=90 is the hard cap.
		setTimeout(() => {
			console.log("[SHUTDOWN] Grace period expired, exiting");
			process.exit(0);
		}, 10_000);
	});
};

const appHandle: Handle = async ({ event, resolve }) => {
	if (getConfig().hindsightRestoreHold) {
		const response = json(
			{ error: "Restore verification is pending." },
			{ status: 503, headers: { "Cache-Control": "no-store" } },
		);
		applySecurityHeaders(event, response);
		return response;
	}
	await ensureRuntimeConfigReady();

	// Remembered so the gate below can tell "never signed in" (no cookie at
	// all) from "was signed in, and the session has since ended" — the second
	// one is the case that deserves a word on the login screen.
	let hadSessionCookie = false;

	try {
		const token = event.cookies.get("session");

		if (token) {
			hadSessionCookie = true;
			const sessionUser = await validateSession(token);
			event.locals.user = sessionUser ?? null;
		} else {
			event.locals.user = null;
		}
	} catch (err) {
		console.error("Session validation error:", err);
		event.locals.user = null;
	}

	// Fire-and-forget lastSeenAt update for authenticated users.
	if (event.locals.user) {
		touchLastSeenAt(event.locals.user.id);
		Sentry.setUser({ id: event.locals.user.id });
	} else {
		Sentry.setUser(null);
	}

	const path = event.url.pathname;

	// The native service has its own bearer check on exactly this GET.
	const isMemoryAdmission =
		path === "/api/internal/memory-admission" && event.request.method === "GET";
	if (
		!PUBLIC_PATHS.includes(path) &&
		!isMemoryAdmission &&
		!(
			(path === "/api/connections/bosch/sync" ||
				path === "/api/connections/bosch/poll") &&
			event.request.method === "POST"
		) &&
		!event.locals.user
	) {
		// Ruling 58: the App's served route, loaded in its own sandboxed
		// iframe, with no session left. A 303 here would follow through to
		// `/login` rendering INSIDE that same sandboxed browsing context —
		// sandbox flags apply to every document a frame loads, not only its
		// first — so the form would run opaque-origin too: no cookie, nothing
		// to submit it with, a dead form the user cannot explain. This
		// resolves NEITHER to the real route NOR to the redirect: a small,
		// static, localized notice, served with the App's own strict headers
		// because it renders in the same frame. Every other unauthenticated
		// request — a different path, or this same path NOT framed — falls
		// through to the unchanged behaviour below.
		if (
			APP_SERVED_ROUTE_PATTERN.test(path) &&
			event.request.headers.get("sec-fetch-dest") === "iframe"
		) {
			const notice = renderAppSessionExpiredResponse(
				event.request.headers.get("accept-language"),
			);
			applySecurityHeaders(event, notice);
			return notice;
		}

		// An API caller cannot be sent to a login page. `fetch` follows the 303
		// itself, the public /login route answers 200 with HTML, and the caller
		// is left parsing a web page as its payload — which is how an expired
		// session used to present: missing models, empty lists, and sends that
		// died on "invalid response from the server", with nothing anywhere
		// saying the session had ended. Answer the refusal in the API's own
		// language instead, so the browser can put the "sign in again" row on
		// screen and say so again the moment an action is refused.
		//
		// The exception is an `/api/` URL a PERSON is looking at — an OAuth
		// callback the provider bounced the address bar to, a preview link
		// opened in a tab. Those keep the 303, because raw JSON in the viewport
		// helps nobody. `isBrowserNavigation` reads the browser's own Fetch
		// Metadata for that, which page script cannot forge for its own
		// requests, so the app's fetches are always on the 401 side. (The
		// download affordances confirm the session in the client before they let
		// the browser navigate — see `$lib/client/downloads` — so a `<a download>`
		// landing here is a URL someone pasted, and the login screen is the
		// honest answer to it.)
		//
		// Access is unchanged either way — this is the shape of the refusal, not
		// whether it refuses. The public/allow list above still admits the
		// service-assertion routes (the drain bearer token, the produce-file
		// signing key) before this gate, so how those authenticate is untouched.
		// No `WWW-Authenticate`: this app has no HTTP auth scheme to name, and
		// nothing in the repo sends that header today.
		if (isApiRequest(path) && !isBrowserNavigation(event.request)) {
			const unauthorized = json(
				{ error: SESSION_EXPIRED_MESSAGE, code: SESSION_EXPIRED_CODE },
				{
					status: 401,
					headers: {
						// The discriminator the browser keys on. Readable without
						// consuming the body, so one check covers JSON endpoints,
						// SSE streams and the download probe alike, and it can
						// never be confused with this app's credential 401s (a
						// wrong password on the login form, a wrong current
						// password in Settings).
						[SESSION_EXPIRED_HEADER]: "1",
						// A refusal is true of one moment and one cookie. Signing
						// back in must not be able to hand anyone a stored copy of
						// it.
						"Cache-Control": "private, no-store",
					},
				},
			);
			applySecurityHeaders(event, unauthorized);
			return unauthorized;
		}

		// A page navigation keeps the redirect it always had — the browser
		// follows it and lands on a login form, which is the right outcome. It
		// carries a marker so that form can say why the user is looking at it.
		throw redirect(
			303,
			signInLocation(
				isApiRequest(path) ? null : path + event.url.search,
				event.url.origin,
				hadSessionCookie ? { session: "expired" } : {},
			),
		);
	}

	if (path === "/login" && event.locals.user) {
		throw redirect(
			303,
			signInDestination(event.url.searchParams.get("next"), event.url.origin),
		);
	}

	const isApp = isAppPage(event.route?.id ?? null);
	if (
		!isApp &&
		!isApiRequest(path) &&
		event.request.method === "GET" &&
		event.url.searchParams.has("lang")
	) {
		const choice = event.url.searchParams.get("lang");
		if (isUiLanguage(choice)) writeUiLanguage(event.cookies, choice);
		const destination = new URL(event.url);
		destination.searchParams.delete("lang");
		throw redirect(303, destination.href);
	}

	const accountLanguage = isApp ? event.locals.user?.uiLanguage : undefined;
	const language = isUiLanguage(accountLanguage)
		? accountLanguage
		: readUiLanguage(event.cookies);
	let renderedErrorStatus: number | undefined;
	let response = await resolve(event, {
		preload: ({ type }) => type === "js",
		transformPageChunk: ({ html }) => {
			// SvelteKit 2.70.4 drops the computed status when server load data
			// streams. The error boundary puts its status in the initial head,
			// before SvelteKit constructs the response and sends any bytes.
			const headEnd = html.indexOf("</head>");
			if (headEnd !== -1) {
				const status = html
					.slice(0, headEnd)
					.match(
						/<meta name="alfyai-route-error-status" content="([45]\d{2})"\s*\/?>/,
					)?.[1];
				if (status) renderedErrorStatus = Number(status);
			}
			return html.replace('<html lang="en">', `<html lang="${language}">`);
		},
	});
	if (
		renderedErrorStatus !== undefined &&
		response.status === 200 &&
		response.headers.get("x-sveltekit-page") === "true"
	) {
		response = new Response(response.body, {
			headers: response.headers,
			status: renderedErrorStatus,
		});
	}
	if (
		response.headers.get("content-type")?.includes("text/html") &&
		!event.url.pathname.startsWith("/api/")
	) {
		response.headers.set(
			"Cache-Control",
			"private, no-cache, no-store, must-revalidate",
		);
	}
	applySecurityHeaders(event, response);
	return response;
};

/**
 * Baseline security headers, plus whatever CSP_MODE says to do with the policy
 * SvelteKit built for this page (see the `csp` block in svelte.config.js).
 *
 * The `existingHeaders` set is the safety catch: a route that already set a
 * header keeps it. The generated-file preview responses ship a deliberately
 * tighter `Referrer-Policy: no-referrer` and a `default-src 'none'` CSP whose
 * exact text the preview runtime matches to decide whether a generated HTML
 * report may run scripts — overwriting either would downgrade every report to
 * the no-script renderer, and the failure would be silent.
 *
 * That last sentence is why the CSP is handed over ONLY for a SvelteKit page
 * response. `x-sveltekit-page: true` is set in the same `new Headers({...})`
 * literal that SvelteKit's `render_response` uses to attach the policy it
 * built, and it is set nowhere else — so it is an exact test for "this CSP is
 * ours to rewrite". Treating every CSP as SvelteKit's would hand the file
 * preview routes' own policy to the CSP_MODE machinery, and in the default
 * report-only mode that machinery DELETES `Content-Security-Policy`: the
 * preview's sandbox policy would stop being enforced and
 * `allowsTrustedHtmlPreviewRuntime` would see no header at all.
 */
function applySecurityHeaders(
	event: Parameters<Handle>[0]["event"],
	response: Response,
): void {
	const existingHeaders = new Set<string>();
	for (const [name] of response.headers) {
		existingHeaders.add(name.toLowerCase());
	}

	const isSvelteKitPage = response.headers.get("x-sveltekit-page") === "true";

	const plan = buildSecurityHeaders({
		pathname: event.url.pathname,
		contentType: response.headers.get("content-type"),
		isSecureRequest: isSecureRequest(event.url, event.request.headers),
		isProduction: process.env.NODE_ENV === "production",
		cspMode: parseCspModeEnv(process.env.CSP_MODE),
		csp: isSvelteKitPage
			? response.headers.get("content-security-policy")
			: null,
		extraConnectSources: sentryConnectSources,
		existingHeaders,
	});

	for (const name of plan.remove) response.headers.delete(name);
	for (const [name, value] of Object.entries(plan.set)) {
		response.headers.set(name, value);
	}
}

export const handle = sequence(Sentry.sentryHandle(), appHandle);

export const handleError = Sentry.handleErrorWithSentry();
