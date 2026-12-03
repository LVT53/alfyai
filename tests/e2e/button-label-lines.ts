import { expect, type Locator } from "@playwright/test";

/** Count painted text lines, including a label split across nested spans.
 * Padding, SVG icons and the button's touch target do not add a text line. */
export async function expectSingleLineButtons(buttons: Locator) {
	await expect
		.poll(() =>
			buttons.evaluateAll((elements) =>
				elements.flatMap((button) => {
					const walker = document.createTreeWalker(
						button,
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
					return lines.length > 1
						? [`${button.textContent?.trim()} (${lines.length} lines)`]
						: [];
				}),
			),
		)
		.toEqual([]);
}
