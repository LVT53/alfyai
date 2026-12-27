// Is Hindsight there, and is it the one this release was built for? For the
// administrator's Memory page.
//
// One question to Hindsight (the client's own capability check, with the
// credentials of an account that is already on it), its answer kept for half a
// minute and shared by everyone who asks meanwhile. The answer is one word and
// a time: no address, key, tenant or error text leaves this file, and nothing
// is logged.

import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { HindsightStatusReport } from "$lib/memory-health-types";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { memoryAccounts, memoryBanks } from "$lib/server/db/schema";
import { errorClass } from "./delivery-errors";
import {
	configuredNativeBinding,
	NativeMemoryError,
	nativeMemoryClient,
} from "./hindsight-client";
import { isJsonRecord } from "./internal-json";

/** How long an answer is good for. */
const CACHE_MS = 30_000;
/** Re-check asks again, but never sooner than this after the last answer. */
const RECHECK_MS = 5_000;
/** An engine that has not said who it is by then counts as unreachable. */
const TIMEOUT_MS = 4_000;

type Status = HindsightStatusReport["status"];
type RuntimeConfig = ReturnType<typeof getConfig>;

/** Whether two configs ask the same Hindsight with the same credentials. */
function sameTarget(a: RuntimeConfig, b: RuntimeConfig): boolean {
	return (
		a.hindsightUrl === b.hindsightUrl &&
		a.hindsightAllowedUrls.join() === b.hindsightAllowedUrls.join() &&
		a.hindsightTenantKeys === b.hindsightTenantKeys &&
		a.hindsightTenantMasterKeys === b.hindsightTenantMasterKeys &&
		a.hindsightTenantActiveKey === b.hindsightTenantActiveKey
	);
}

/** Nobody filled this in. A value that cannot be read is a wrong setup, not an empty one. */
function emptyKeys(value: string): boolean {
	if (!value.trim()) return true;
	try {
		const keys: unknown = JSON.parse(value);
		return isJsonRecord(keys) && Object.keys(keys).length === 0;
	} catch {
		return false;
	}
}

/**
 * The account to ask with. One whose bank Hindsight already holds goes first: an
 * engine makes a tenant's storage at its first call, and a check should not be
 * that call when it can help it.
 */
function askingTenant(): string | null {
	const account = db
		.select({ tenantId: memoryAccounts.tenantId })
		.from(memoryAccounts)
		.leftJoin(
			memoryBanks,
			and(
				eq(memoryBanks.userId, memoryAccounts.userId),
				eq(memoryBanks.epoch, memoryAccounts.epoch),
				isNotNull(memoryBanks.nativeBaseUrl),
			),
		)
		.where(
			and(
				eq(memoryAccounts.authority, "hindsight"),
				eq(memoryAccounts.lifecycleState, "active"),
			),
		)
		.orderBy(sql`${memoryBanks.id} IS NULL`, asc(memoryAccounts.userId))
		.limit(1)
		.get();
	return account?.tenantId ?? null;
}

/** What a failed check says. Only the class and the code of the error are looked at. */
function statusOf(error: unknown): Status {
	if (error instanceof NativeMemoryError) {
		// Its commit or its extension is another one. (With static tenant keys it
		// can also be a key that opens another tenant: the client's one code
		// covers both.)
		if (error.code === "native_capability_mismatch") return "wrong_version";
		// 5xx is retryable: a proxy or an engine that is starting. Anything else
		// it refuses, 401 and 404 included, is about the setup.
		if (error.code === "native_capability_unavailable")
			return error.retryable ? "unreachable" : "wrong_setup";
		return "wrong_setup";
	}
	// It answered, but not as Hindsight does; or its name leads out of the
	// private network.
	return error instanceof SyntaxError ||
		errorClass(error) === "PrivateMemoryEndpointError"
		? "wrong_setup"
		: "unreachable";
}

async function ask(config: RuntimeConfig): Promise<Status> {
	if (
		!config.hindsightUrl.trim() ||
		(emptyKeys(config.hindsightTenantMasterKeys) &&
			emptyKeys(config.hindsightTenantKeys))
	)
		return "not_configured";
	let deadline: ReturnType<typeof setTimeout> | undefined;
	const abort = new AbortController();
	try {
		const tenantId = askingTenant();
		if (!tenantId) return "not_checked";
		const client = nativeMemoryClient(
			"status",
			tenantId,
			abort.signal,
			configuredNativeBinding(tenantId),
		);
		// The race as well as the signal: a name lookup does not listen to one.
		return await Promise.race([
			client.verifyCapabilities().then((): Status => "ok"),
			new Promise<Status>((resolve) => {
				deadline = setTimeout(() => {
					resolve("unreachable");
					abort.abort();
				}, TIMEOUT_MS);
			}),
		]);
	} catch (error) {
		return statusOf(error);
	} finally {
		clearTimeout(deadline);
	}
}

interface Kept {
	config: RuntimeConfig;
	at: number;
	report: HindsightStatusReport;
}
let kept: Kept | null = null;
let asking: {
	config: RuntimeConfig;
	answer: Promise<HindsightStatusReport>;
} | null = null;

/**
 * Hindsight's status, never an error. `refresh` (the page's Re-check) goes past
 * the kept answer, but not past one that is only seconds old, and a question
 * already on its way is shared, so pressing it repeatedly costs one request
 * every few seconds at most.
 */
export function readHindsightStatus(
	options: { refresh?: boolean } = {},
): Promise<HindsightStatusReport> {
	const config = getConfig();
	const age =
		kept && sameTarget(kept.config, config) ? Date.now() - kept.at : Infinity;
	if (kept && age < (options.refresh ? RECHECK_MS : CACHE_MS))
		return Promise.resolve(kept.report);
	if (asking && sameTarget(asking.config, config)) return asking.answer;
	const answer = ask(config).then((status) => {
		const report = { status, checkedAt: new Date().toISOString() };
		// An older question about another address must not replace this one's.
		if (asking?.answer === answer) {
			kept = { config, at: Date.now(), report };
			asking = null;
		}
		return report;
	});
	asking = { config, answer };
	return answer;
}
