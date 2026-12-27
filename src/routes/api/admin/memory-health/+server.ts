import { json } from "@sveltejs/kit";
import type {
	MemoryHealthReport,
	MemoryHealthSummary,
} from "$lib/memory-health-types";
import { requireAdmin } from "$lib/server/auth/hooks";
import { readMemoryHealth } from "$lib/server/services/memory-profile/admin-health";
import { errorClass } from "$lib/server/services/memory-profile/delivery-errors";
import { MEMORY_HEALTH_HEADERS as headers } from "./_shared";
import type { RequestHandler } from "./$types";

/**
 * Everybody's Memory at a glance: the overall numbers and one state per
 * account. `?summary=1` leaves the accounts out, for a badge or a band that is
 * read on every page. Whether Hindsight answers is `./hindsight`, a route of
 * its own, so a slow engine never holds up this list.
 */
export const GET: RequestHandler = async (event) => {
	requireAdmin(event);
	try {
		const report: MemoryHealthReport = readMemoryHealth();
		if (event.url.searchParams.get("summary") !== "1")
			return json(report, { headers });
		const { accounts: _accounts, ...summary } = report;
		return json(summary satisfies MemoryHealthSummary, { headers });
	} catch (error) {
		console.error("[MEMORY] Health read failed", { error: errorClass(error) });
		return json(
			{ error: "Failed to load Memory health." },
			{ status: 500, headers },
		);
	}
};
