// @vitest-environment jsdom
// @always-run: exercises file or process inputs outside Vitest’s import graph.
//
// The composer's chip row. jsdom lays nothing out, so the width contracts are
// asserted where they live: the chip owner's stylesheet (kit/60-feedback.css)
// and the row's own classes. What a real browser adds is the measured fold at
// 390/320 and the model chip's ellipsis; those stay a browser check.
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { describe, expect, it, vi } from "vitest";
import ComposerToolbar from "./ComposerToolbar.svelte";

const CHIP_CSS = "src/lib/styles/kit/60-feedback.css";
const BUTTON_CSS = "src/lib/styles/kit/20-buttons.css";
const DOCUMENT_CSS = "src/lib/styles/kit/91-document.css";
const TOOLBAR = "src/lib/components/chat/ComposerToolbar.svelte";

function read(path: string): string {
	return readFileSync(`${process.cwd()}/${path}`, "utf-8");
}

/** The body of one selector's rule, or "" when the stylesheet has none. */
function rule(css: string, selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

/** The body of one `@container composer-toolbar (max-width: Nrem)` block. */
function containerRule(css: string, width: string): string {
	const start = css.indexOf(
		`@container composer-toolbar (max-width: ${width})`,
	);
	if (start < 0) return "";
	const open = css.indexOf("{", start);
	const close = css.indexOf("\n}", open);
	return open < 0 || close < 0 ? "" : css.slice(open + 1, close);
}

function stubSnippet() {
	return createRawSnippet(() => ({ render: () => "<span></span>" }));
}

function renderToolbar(overrides: Record<string, unknown> = {}) {
	return render(ComposerToolbar, {
		disabled: false,
		editing: false,
		toolsOpen: false,
		onTools: vi.fn(),
		attachDisabled: false,
		attachOn: false,
		attachLabel: "Attach file",
		onAttach: vi.fn(),
		modelName: "Alfy 2 Pro Max Ultra",
		modelIcon: null,
		modelOpen: false,
		onModel: vi.fn(),
		connectionsNeedSetup: false,
		accountsOn: true,
		connectionCount: 3,
		connectionsLabel: "Connections · 3 on",
		connectionsOpen: false,
		onConnections: vi.fn(),
		onToggleIncognito: vi.fn(),
		incognitoOn: false,
		incognitoOpen: false,
		onIncognito: vi.fn(),
		longPressLabel: null,
		onLongPress: vi.fn(),
		onRelease: vi.fn(),
		onContextMenu: vi.fn(),
		toolsMenuTrigger: null,
		connectionsTrigger: undefined,
		incognitoFaceTrigger: undefined,
		tools: stubSnippet(),
		connections: stubSnippet(),
		incognito: stubSnippet(),
		ring: stubSnippet(),
		...overrides,
	});
}

describe("ComposerToolbar — the model chip's width", () => {
	it("keeps the model's icon and chevron around a name that can truncate", () => {
		renderToolbar();
		const chip = screen.getByTestId("model-chip");
		expect(chip.querySelector(".model-icon")).not.toBeNull();
		expect(chip.querySelector(".chip-label")).toHaveTextContent(
			"Alfy 2 Pro Max Ultra",
		);
		// The chevron is the label's neighbour, and both keep their place when
		// the name is ellipsised.
		expect(chip.querySelector("svg")).not.toBeNull();
		expect(chip.querySelector(".chip-label")?.nextElementSibling?.tagName).toBe(
			"svg",
		);
	});

	it("is content-sized, shrinks first, and has no 12rem cap of its own", () => {
		renderToolbar();
		const css = read(CHIP_CSS);
		const model = rule(css, ".chip.chip--toolbar.model-chip");
		// The mockup's model chip is `flex: 0 1 auto`: it keeps its content
		// width and is the only chip that gives it back, it does not stretch a
		// short name across the row. Removing the old cap only lets a long name
		// show whole while the space allows.
		expect(model).toMatch(/flex:\s*0 1 auto/);
		expect(model).not.toMatch(/flex:\s*1 1 auto/);
		expect(model).toMatch(/min-width:\s*0/);
		// The row's other chips keep their size; only this one gives way.
		expect(rule(css, ".chip.chip--toolbar")).toMatch(/flex:\s*none/);
		expect(read(TOOLBAR)).not.toMatch(/max-width:\s*12rem/);
		expect(css).not.toMatch(/max-width:\s*12rem/);
		// No second local rule may re-cap the chip in the row's component.
		expect(read(TOOLBAR)).not.toMatch(/\.model-chip\s*\{/);
	});
});

describe("ComposerToolbar — folding by the row's own width", () => {
	it("names the fold slots the kit's chip owner provides", () => {
		renderToolbar();
		expect(screen.getByTestId("connections-toggle")).toHaveClass(
			"chip--fold-1",
		);
		expect(screen.getByTestId("incognito-arm")).toHaveClass("chip--fold-1");
		expect(screen.getByTestId("attach-toggle")).toHaveClass("chip--fold-2");
	});

	it("folds Connections, then Attach, then the model name in the kit", () => {
		const css = read(CHIP_CSS);
		expect(containerRule(css, "28rem")).toContain(
			".chip--fold-1 > .chip-label",
		);
		expect(containerRule(css, "24rem")).toContain(
			".chip--fold-2 > .chip-label",
		);
		expect(containerRule(css, "20rem")).toContain(
			".chip.model-chip > .chip-label",
		);
		// Order, not just presence: Connections goes before Attach, and Attach
		// before the model name.
		expect(css.indexOf("max-width: 28rem")).toBeLessThan(
			css.indexOf("max-width: 24rem"),
		);
		expect(css.indexOf("max-width: 24rem")).toBeLessThan(
			css.indexOf("max-width: 20rem"),
		);
		// The rule is the container's, never the device's, and it lives in the
		// chip owner rather than scattered through the component.
		const toolbar = read(TOOLBAR);
		expect(toolbar).toMatch(/flex-wrap:\s*nowrap/);
		expect(toolbar).not.toContain("@container composer-toolbar");
		expect(toolbar).not.toMatch(/@media[^{]*max-width[^{]*\{[^}]*chip-label/);
	});

	it("leaves the words in the page and the accessible name on the button", () => {
		renderToolbar();
		const attach = screen.getByTestId("attach-toggle");
		const incognito = screen.getByTestId("incognito-arm");
		const connections = screen.getByTestId("connections-toggle");
		// The fold hides the label with CSS only; the span (and its word) stays.
		expect(attach.querySelector(".chip-label")).toHaveTextContent("Attach");
		expect(incognito.querySelector(".chip-label")).toHaveTextContent(
			"Incognito",
		);
		expect(connections.querySelector(".chip-label")).toHaveTextContent(
			"Connections",
		);
		expect(attach).toHaveAccessibleName("Attach file");
		expect(incognito).toHaveAccessibleName("Incognito");
		expect(connections).toHaveAccessibleName("Connections · 3 on");
	});

	it("keeps the phone controls 44px targets", () => {
		renderToolbar();
		expect(screen.getByTestId("attach-toggle")).toHaveClass("btn-touch");
		expect(screen.getByTestId("model-chip")).toHaveClass("btn-touch");
		// The chips without btn-touch take their 44px from the kit instead: the
		// chip's own touch height, and the incognito chip's phone width.
		expect(read(BUTTON_CSS)).toMatch(
			/@media \(max-width: 767px\), \(pointer: coarse\)[\s\S]*?min-width:\s*44px/,
		);
		expect(rule(read(CHIP_CSS), ".chip")).toMatch(
			/min-height:\s*max\(var\(--chip-face-height\), var\(--hit\)\)/,
		);
		expect(
			rule(read(DOCUMENT_CSS), ".chip.chip--toolbar.incognito-chip"),
		).toMatch(/min-width:\s*44px/);
		// A folded chip stays an icon-sized face, not a smaller target: the
		// fold slots take the touch size when the pointer is coarse.
		expect(read(CHIP_CSS)).toMatch(
			/\.chip--fold-1,\s*\n\.chip--fold-2\s*\{[^}]*min-width:\s*var\(--hit\)/,
		);
	});
});
