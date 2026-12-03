import { expect, type Locator } from "@playwright/test";

/** Count painted text lines, including a label split across nested spans.
 * Padding, SVG icons and the button's touch target do not add a text line. */
export async function expectTextLineLimit(labels: Locator, maximum: number) {
	await expect
		.poll(() =>
			labels.evaluateAll(
				(elements, limit) =>
					elements.flatMap((label) => {
						const walker = document.createTreeWalker(
							label,
							NodeFilter.SHOW_TEXT,
						);
						const range = document.createRange();
						const lines: DOMRect[] = [];
						for (let node = walker.nextNode(); node; node = walker.nextNode()) {
							if (
								!node.textContent?.trim() ||
								node.parentElement?.closest("svg, .sr-only")
							)
								continue;
							range.selectNodeContents(node);
							for (const rect of range.getClientRects()) {
								if (
									rect.width &&
									rect.height &&
									!lines.some(
										(line) =>
											line.bottom > rect.top + 1 && line.top < rect.bottom - 1,
									)
								)
									lines.push(rect);
							}
						}
						return lines.length > limit
							? [`${label.textContent?.trim()} (${lines.length} lines)`]
							: [];
					}),
				maximum,
			),
		)
		.toEqual([]);
}

export function expectSingleLineButtons(buttons: Locator) {
	return expectTextLineLimit(buttons, 1);
}
