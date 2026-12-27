import type { Component } from "svelte";
import type { SpotlightId } from "$lib/app-places";

export type SectionIndexItem = {
	id: string;
	label: string;
	icon?: Component<{
		size?: number;
		strokeWidth?: number;
		"aria-hidden"?: "true";
	}>;
	count?: number;
	/** Something here needs looking at that no count can say, in words; drawn as a warning sign. */
	mark?: string;
	group?: string;
	href?: string;
	spotlight?: SpotlightId;
	testId?: string;
};

export function sectionFromHash(
	hash: string,
	ids: readonly string[],
): string | undefined {
	try {
		const id = decodeURIComponent(hash.slice(1));
		return ids.includes(id) ? id : undefined;
	} catch {
		return undefined;
	}
}

export function sectionAtScroll(
	sections: readonly { id: string; top: number }[],
	line: number,
	atBottom: boolean,
): string | undefined {
	if (atBottom) return sections.at(-1)?.id;
	return (sections.findLast((section) => section.top <= line) ?? sections[0])
		?.id;
}

export function focusedSectionIndex(
	key: string,
	index: number,
	length: number,
): number | undefined {
	if (key === "Home") return 0;
	if (key === "End") return length - 1;
	if (key === "ArrowDown") return (index + 1) % length;
	if (key === "ArrowUp") return (index + length - 1) % length;
	return undefined;
}
