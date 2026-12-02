import { redirect } from "@sveltejs/kit";
import {
	getKnowledgeLibraryPage,
	type KnowledgeLibrarySortDirection,
	type KnowledgeLibrarySortKey,
} from "$lib/server/services/knowledge";
import { countVisiblePersonalMemory } from "$lib/server/services/memory";
import { isUserMemoryEnabled } from "$lib/server/services/memory-controls";
import { memoryPageLayout } from "$lib/server/services/memory-profile/labels-verified";
import {
	parseFileFamilyFilter,
	parseKnowledgeKindFilters,
} from "./_components/documents-table";
import type { PageServerLoad } from "./$types";

const SORT_KEYS = new Set<KnowledgeLibrarySortKey>([
	"name",
	"size",
	"type",
	"date",
]);
const SORT_DIRECTIONS = new Set<KnowledgeLibrarySortDirection>(["asc", "desc"]);

function parsePositiveInteger(value: string | null): number | null {
	if (!value) return null;
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseSortKey(value: string | null): KnowledgeLibrarySortKey | null {
	const sortKey = value as KnowledgeLibrarySortKey | null;
	return sortKey && SORT_KEYS.has(sortKey) ? sortKey : null;
}

function parseSortDirection(
	value: string | null,
): KnowledgeLibrarySortDirection | null {
	const direction = value as KnowledgeLibrarySortDirection | null;
	return direction && SORT_DIRECTIONS.has(direction) ? direction : null;
}

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) {
		throw redirect(302, "/login");
	}
	const [library, memoryEnabled] = await Promise.all([
		getKnowledgeLibraryPage(user.id, {
			query: event.url.searchParams.get("q"),
			sortKey: parseSortKey(event.url.searchParams.get("sort")),
			sortDirection: parseSortDirection(event.url.searchParams.get("dir")),
			page: parsePositiveInteger(event.url.searchParams.get("page")),
			pageSize: parsePositiveInteger(event.url.searchParams.get("pageSize")),
			kindFilters: parseKnowledgeKindFilters(event.url.searchParams),
			startPage: parsePositiveInteger(event.url.searchParams.get("more")),
			projectOnly: event.url.searchParams.get("project") === "1",
			fileFamilyFilter: parseFileFamilyFilter(
				event.url.searchParams.get("family"),
			),
		}),
		// The Memory tab says "Memory is off" in its first paint, so the page is
		// loaded knowing whether the person switched memory off in Settings.
		isUserMemoryEnabled(user.id),
	]);

	// An account whose labels are not verified yet keeps today's Memory list
	// (Memory part 3), decided before the first paint.
	let memoryCount: number | null = 0;
	if (memoryEnabled) {
		try {
			memoryCount = countVisiblePersonalMemory(user.id);
		} catch {
			// A count is secondary to opening the library, including while Memory is unavailable.
			memoryCount = null;
		}
	}
	return {
		library,
		memoryEnabled,
		memoryCount,
		memoryLayout: memoryPageLayout(user.id),
	};
};
