/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/svelte";
import { afterEach, expect, it, vi } from "vitest";
import SectionIndex from "./SectionIndex.svelte";

vi.mock("$app/navigation", () => ({
	pushState: vi.fn(),
	replaceState: vi.fn(),
}));
vi.mock("$app/state", () => ({ page: { state: {} } }));

afterEach(cleanup);

const items = [
	{ id: "first", label: "First", count: 0 },
	{ id: "second", label: "Second", count: 1000 },
	{ id: "external", label: "Other page", href: "/elsewhere" },
];

it("shows counts, follows keyboard focus, and allows choosing an internal link", async () => {
	const onSelect = vi.fn();
	render(SectionIndex, {
		props: {
			items,
			mode: "switch",
			current: "first",
			ariaLabel: "Example",
			hash: "none",
			onSelect,
		},
	});
	const first = screen.getByRole("link", { name: "First" });
	const second = screen.getByRole("link", { name: "Second" });
	expect(first).toHaveAttribute("aria-current", "true");
	expect(first).toHaveTextContent("0");
	expect(second).toHaveTextContent("999+");
	expect(screen.getByRole("link", { name: "Other page" })).toHaveAttribute(
		"href",
		"/elsewhere",
	);
	first.focus();
	await fireEvent.keyDown(first, { key: "ArrowDown" });
	expect(second).toHaveFocus();
	expect(first).toHaveAttribute("aria-current", "true");
	await fireEvent.click(second);
	expect(onSelect).toHaveBeenCalledWith("second");
	expect(second).toHaveAttribute("aria-current", "true");
});

it("marks a section in words and an icon, with or without a count", () => {
	render(SectionIndex, {
		props: {
			items: [
				{ id: "one", label: "One", mark: "Has stopped" },
				{ id: "two", label: "Two", mark: "Has stopped", count: 2 },
				{ id: "three", label: "Three" },
			],
			mode: "switch",
			ariaLabel: "Example",
			hash: "none",
		},
	});
	const link = (name: string) => screen.getByRole("link", { name });
	expect(link("One")).toHaveAccessibleDescription("Has stopped");
	expect(link("One").querySelector("svg")).toBeInTheDocument();
	expect(link("Two")).toHaveAccessibleDescription("Has stopped 2");
	expect(link("Three")).not.toHaveAttribute("aria-describedby");
	expect(link("Three").querySelector("svg")).not.toBeInTheDocument();
});

it("keeps the initial section on a hashless visit and handles hash changes", async () => {
	const { pushState } = await import("$app/navigation");
	render(SectionIndex, {
		props: { items, mode: "switch", current: "second", ariaLabel: "Example" },
	});
	const first = screen.getByRole("link", { name: "First" });
	const second = screen.getByRole("link", { name: "Second" });
	expect(second).toHaveAttribute("aria-current", "true");
	await fireEvent.click(first);
	expect(pushState).toHaveBeenCalledWith(
		expect.objectContaining({ hash: "#first" }),
		{},
	);
	try {
		window.history.replaceState(null, "", "#second");
		await fireEvent(window, new Event("hashchange"));
		expect(second).toHaveAttribute("aria-current", "true");
	} finally {
		window.history.replaceState(null, "", "/");
	}
});

it("measures its column and closes the sheet with focus restored", async () => {
	const column = document.createElement("div");
	document.body.append(column);
	let measure: ResizeObserverCallback | undefined;
	let width = 900;
	vi.spyOn(column, "getBoundingClientRect").mockImplementation(
		() => new DOMRect(100, 40, width, 640),
	);
	// jsdom's WAAPI stub never delivers an animation's onfinish callback.
	vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(callback: ResizeObserverCallback) {
				measure = callback;
			}
			observe() {}
			disconnect() {}
		},
	);
	try {
		render(SectionIndex, {
			target: column,
			props: {
				items,
				mode: "scroll",
				ariaLabel: "Example",
				columnEl: column,
				hash: "none",
			},
		});
		expect(screen.getByRole("link", { name: "First" })).toBeVisible();
		width = 520;
		measure?.([], {} as ResizeObserver);
		const trigger = await screen.findByRole("button", { name: "First" });
		await fireEvent.click(trigger);
		const sheet = screen.getByRole("dialog", { name: "Sections" });
		expect(sheet).toBeVisible();
		await fireEvent.keyDown(window, { key: "Escape" });
		expect(trigger).toHaveFocus();
		expect(trigger).toHaveAttribute("aria-expanded", "false");
		await waitFor(() => expect(sheet).not.toBeInTheDocument());
	} finally {
		cleanup();
		vi.unstubAllGlobals();
		column.remove();
	}
});
