// Browser fetchers for Administration's Memory page: everybody's Memory at a
// glance, one account's problems, what can be done about them, and whether
// Hindsight answers. Beside admin.ts and not in it, as admin-system-health.ts.

import {
	type HindsightStatusReport,
	MEMORY_ACCOUNT_STATES,
	type MemoryAccountDetail,
	type MemoryAccountHealth,
	type MemoryHealthAction,
	type MemoryHealthActionRequest,
	type MemoryHealthActionResponse,
	type MemoryHealthReport,
	type MemoryHealthSummary,
} from "$lib/memory-health-types";
import { type FetchLike, requestJson } from "./http";

const BASE = "/api/admin/memory-health";
const LOAD_FAILED = "Failed to load Memory health";

const accountPath = (userId: string) => `${BASE}/${encodeURIComponent(userId)}`;

/** An answer of another shape (another release, a proxy) is a failure, never "all is well". */
function checked<T>(value: T, valid: boolean): T {
	if (!valid) throw new Error(LOAD_FAILED);
	return value;
}

const isSummary = (value: MemoryHealthSummary | null) =>
	typeof value?.overall?.needsAttention === "number";

const isAccount = (value: MemoryAccountHealth | null) =>
	typeof value?.userId === "string" &&
	MEMORY_ACCOUNT_STATES.includes(value.state);

const isDetail = (value: MemoryAccountDetail | null) =>
	isAccount(value?.account ?? null) && Array.isArray(value?.problems);

export async function fetchMemoryHealth(
	fetchImpl: FetchLike = fetch,
): Promise<MemoryHealthReport> {
	const report = await requestJson<MemoryHealthReport>(
		BASE,
		undefined,
		LOAD_FAILED,
		fetchImpl,
	);
	return checked(
		report,
		isSummary(report) &&
			Array.isArray(report.accounts) &&
			report.accounts.every(isAccount),
	);
}

/** The overall numbers alone, for a badge or a band. */
export async function fetchMemoryHealthSummary(
	fetchImpl: FetchLike = fetch,
): Promise<MemoryHealthSummary> {
	const summary = await requestJson<MemoryHealthSummary>(
		`${BASE}?summary=1`,
		undefined,
		LOAD_FAILED,
		fetchImpl,
	);
	return checked(summary, isSummary(summary));
}

export async function fetchMemoryAccountHealth(
	userId: string,
	fetchImpl: FetchLike = fetch,
): Promise<MemoryAccountDetail> {
	const detail = await requestJson<MemoryAccountDetail>(
		accountPath(userId),
		undefined,
		LOAD_FAILED,
		fetchImpl,
	);
	return checked(detail, isDetail(detail));
}

/** `refresh` is Re-check: it goes past the server's kept answer. */
export async function fetchHindsightStatus(
	options: { refresh?: boolean } = {},
	fetchImpl: FetchLike = fetch,
): Promise<HindsightStatusReport> {
	const report = await requestJson<HindsightStatusReport>(
		`${BASE}/hindsight${options.refresh ? "?refresh=1" : ""}`,
		undefined,
		LOAD_FAILED,
		fetchImpl,
	);
	return checked(report, typeof report?.status === "string");
}

/** Retry, Repair, Clear, Pause or Resume; answers with the account as it is now. */
export async function runMemoryHealthAction(
	userId: string,
	action: MemoryHealthAction,
	fetchImpl: FetchLike = fetch,
): Promise<MemoryHealthActionResponse> {
	const response = await requestJson<MemoryHealthActionResponse>(
		`${accountPath(userId)}/actions`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action } satisfies MemoryHealthActionRequest),
		},
		"Failed to change this account's Memory",
		fetchImpl,
	);
	return checked(response, isDetail(response?.detail ?? null));
}
