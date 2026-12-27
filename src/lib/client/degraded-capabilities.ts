// Browser-side helpers for the degraded-capabilities banner: session-scoped
// dismissal (keyed by the set of degraded tools, so a NEW degradation re-shows
// the banner; for Memory by the kind of trouble and how much of it, so another
// kind or one more re-shows it) and the words for a tool and for a trouble.

import type { DegradedCapability } from "$lib/client/api/system";
import type { I18nKey } from "$lib/i18n";

export const DEGRADED_CAPABILITIES_POLL_MS = 5 * 60_000;
const DISMISSED_STORAGE_KEY = "alfyai:degraded-capabilities:dismissed";
const MEMORY_DISMISSED_STORAGE_KEY = `${DISMISSED_STORAGE_KEY}:memory`;

export function degradedSignature(degraded: DegradedCapability[]): string {
	return Array.from(new Set(degraded.map((item) => item.tool)))
		.sort()
		.join(",");
}

function storage(): Storage | null {
	try {
		return typeof sessionStorage === "undefined" ? null : sessionStorage;
	} catch {
		return null;
	}
}

export function isDegradedBannerDismissed(
	degraded: DegradedCapability[],
): boolean {
	const signature = degradedSignature(degraded);
	if (!signature) return true;
	try {
		return storage()?.getItem(DISMISSED_STORAGE_KEY) === signature;
	} catch {
		return false;
	}
}

export function dismissDegradedBanner(degraded: DegradedCapability[]): void {
	try {
		storage()?.setItem(DISMISSED_STORAGE_KEY, degradedSignature(degraded));
	} catch {
		// sessionStorage unavailable (private mode, SSR) — banner simply re-shows.
	}
}

/** One thing to tell an administrator about people's Memory, and how much of it there is. */
export interface MemoryTrouble {
	/** Nobody learns (a restore hold, or the setting is off), accounts in trouble, or deletions left by deleted accounts. */
	kind: "hold" | "off" | "accounts" | "deletions";
	count: number;
}

export const MEMORY_TROUBLE_WORDS = {
	hold: {
		title: "chat.memoryBand.stopped.title",
		text: "chat.memoryBand.hold.description",
	},
	off: {
		title: "chat.memoryBand.stopped.title",
		text: "chat.memoryBand.off.description",
	},
	accounts: {
		title: "chat.memoryBand.accounts.title",
		text: "chat.memoryBand.accounts.description",
	},
	deletions: {
		title: "chat.memoryBand.deletions.title",
		text: "chat.memoryBand.deletions.description",
	},
} as const satisfies Record<
	MemoryTrouble["kind"],
	{ title: I18nKey; text: I18nKey }
>;

/** For each kind, the count it was dismissed at. */
export type MemoryDismissals = Partial<Record<MemoryTrouble["kind"], number>>;

export function readMemoryDismissals(): MemoryDismissals {
	try {
		return {
			...JSON.parse(storage()?.getItem(MEMORY_DISMISSED_STORAGE_KEY) ?? "{}"),
		};
	} catch {
		return {};
	}
}

export function storeMemoryDismissals(dismissals: MemoryDismissals): void {
	try {
		storage()?.setItem(
			MEMORY_DISMISSED_STORAGE_KEY,
			JSON.stringify(dismissals),
		);
	} catch {
		// As above: after a reload the band simply shows again.
	}
}

const TOOL_LABEL_KEYS: Record<string, I18nKey> = {
	research_web: "chat.degradedBanner.tool.research_web",
	fetch_url: "chat.degradedBanner.tool.fetch_url",
	image_search: "chat.degradedBanner.tool.image_search",
	memory_context: "chat.degradedBanner.tool.memory_context",
	map_route: "chat.degradedBanner.tool.map_route",
	produce_file: "chat.degradedBanner.tool.produce_file",
	location: "chat.degradedBanner.tool.location",
	run_python: "chat.degradedBanner.tool.run_python",
	document_extraction: "chat.degradedBanner.tool.document_extraction",
	make_image: "chat.degradedBanner.tool.make_image",
};

// Unique labels in report order; unknown backends get plain words as well.
export function degradedToolLabels(
	degraded: DegradedCapability[],
	translate: (key: I18nKey) => string,
): string[] {
	return Array.from(
		new Set(
			degraded.map(({ tool }) =>
				translate(TOOL_LABEL_KEYS[tool] ?? "chat.degradedBanner.tool.other"),
			),
		),
	);
}
