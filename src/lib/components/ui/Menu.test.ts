// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import Menu from "./Menu.svelte";

const children = createRawSnippet(() => ({
	render: () =>
		`<div>
			<button role="menuitem">Alpha</button>
			<button disabled role="menuitem">Unavailable</button>
			<button role="menuitem">Omega</button>
		</div>`,
}));

function openMenu(options: { width?: number; height?: number } = {}) {
	vi.stubGlobal("innerWidth", options.width ?? 800);
	vi.stubGlobal("innerHeight", options.height ?? 480);
	// The only media query Menu asks directly is for coarse landscape input.
	// Keep it false here so the phone presentation is determined by width.
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("prefers-reduced-motion"),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));

	const trigger = document.createElement("button");
	trigger.textContent = "Options";
	document.body.appendChild(trigger);
	const onClose = vi.fn(async () => rendered.rerender({ open: false }));
	const rendered = render(Menu, {
		open: true,
		trigger,
		onClose,
		label: "Options",
		children,
	});
	return {
		trigger,
		onClose,
		menu: screen.getByRole("menu", { name: "Options" }),
	};
}

afterEach(() => {
	screen.queryByRole("button", { name: "Options" })?.remove();
	vi.unstubAllGlobals();
});

describe("Menu", () => {
	it("supports arrow, Home and End focus, skipping disabled items and restoring the opener on Escape", async () => {
		const { trigger, onClose } = openMenu();
		const alpha = screen.getByRole("menuitem", { name: "Alpha" });
		const omega = screen.getByRole("menuitem", { name: "Omega" });
		await waitFor(() => expect(alpha).toHaveFocus());
		await fireEvent.keyDown(alpha, { key: "ArrowDown" });
		expect(omega).toHaveFocus();
		await fireEvent.keyDown(omega, { key: "Home" });
		expect(alpha).toHaveFocus();
		await fireEvent.keyDown(alpha, { key: "End" });
		expect(omega).toHaveFocus();
		expect(await fireEvent.keyDown(omega, { key: "Escape" })).toBe(false);
		expect(onClose).toHaveBeenCalledOnce();
		expect(trigger).toHaveFocus();
	});

	it("dismisses on outside click and only returns focus if the menu held it", async () => {
		const { trigger, onClose, menu } = openMenu();
		const alpha = screen.getByRole("menuitem", { name: "Alpha" });
		await waitFor(() => expect(alpha).toHaveFocus());
		await fireEvent.click(menu);
		expect(onClose).not.toHaveBeenCalled();
		await fireEvent.click(document.body);
		expect(onClose).toHaveBeenCalledOnce();
		expect(trigger).toHaveFocus();
	});

	it("clears anchor geometry when the open menu becomes a phone sheet", async () => {
		const { menu } = openMenu();
		expect(menu.style.top).not.toBe("");
		vi.stubGlobal("innerWidth", 390);
		await fireEvent.resize(window);
		expect(menu).toHaveClass("menu--sheet");
		expect(menu.style.top).toBe("");
		expect(menu.style.left).toBe("");
		expect(menu.style.maxHeight).toBe("");
		expect(menu.parentElement?.style.getPropertyValue("--sheet-width")).toBe(
			"390px",
		);
		expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
	});

	it("anchors within the viewport when the opener is near its lower right corner", async () => {
		const { menu, trigger } = openMenu({ width: 800, height: 480 });
		vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(
			new DOMRect(775, 435, 28, 28),
		);
		vi.spyOn(menu, "offsetWidth", "get").mockReturnValue(192);
		vi.spyOn(menu, "scrollHeight", "get").mockReturnValue(240);
		await waitFor(() =>
			expect(Number.parseFloat(menu.style.bottom)).toBeGreaterThan(45),
		);
		expect(Number.parseFloat(menu.style.left) + 192).toBeLessThan(800);
		expect(Number.parseFloat(menu.style.maxHeight)).toBeLessThan(435);
	});
});
