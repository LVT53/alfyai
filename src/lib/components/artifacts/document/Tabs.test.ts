// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentTab } from "$lib/server/services/artifacts/serialize/document";
import Tabs from "./Tabs.svelte";

afterEach(() => {
	cleanup();
});

function tabs(...titles: string[]): DocumentTab[] {
	return titles.map((title, i) => ({
		id: `tab-${i}`,
		title,
		startBlockId: `p${i}`,
	}));
}

/** Opens the ⋯ menu for whichever tab is currently active — the only tab with one (redesign §5.2/§9.2). */
async function openActiveTabMenu(): Promise<void> {
	await fireEvent.click(screen.getByRole("button", { name: "Tab options" }));
}

describe("Tabs", () => {
	it("hides the strip for a single-tab document (T9.3)", () => {
		render(Tabs, {
			tabs: tabs("Plan"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange: vi.fn(),
		});
		expect(screen.queryByTestId("document-tabs")).not.toBeInTheDocument();
		expect(screen.getByTestId("document-tabs-single")).toBeInTheDocument();
	});

	// F28 (ruling 77): alone in an empty strip a bare "+" said nothing.
	it("says what the single-tab strip's button does, in words, and still adds the tab", async () => {
		const onChange = vi.fn();
		const onActivate = vi.fn();
		render(Tabs, {
			tabs: tabs("Plan"),
			activeTabId: "tab-0",
			onActivate,
			onChange,
		});
		const add = screen.getByRole("button", { name: "Add a tab" });
		expect(add).toHaveTextContent("Add a tab");
		await fireEvent.click(add);
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onActivate).toHaveBeenCalledTimes(1);
	});

	it("renders every tab in order with the first marked active by default", () => {
		render(Tabs, {
			tabs: tabs("Plan", "Budget", "Packing"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange: vi.fn(),
		});
		const tablist = screen.getAllByRole("tab");
		expect(tablist.map((el) => el.textContent?.trim())).toEqual([
			"Plan",
			"Budget",
			"Packing",
		]);
		expect(tablist[0]).toHaveAttribute("aria-selected", "true");
		expect(tablist[1]).toHaveAttribute("aria-selected", "false");
	});

	it("gives only the active tab a 0 tabindex, the rest -1 (roving tabindex)", () => {
		render(Tabs, {
			tabs: tabs("Plan", "Budget", "Packing"),
			activeTabId: "tab-1",
			onActivate: vi.fn(),
			onChange: vi.fn(),
		});
		const tablist = screen.getAllByRole("tab");
		expect(tablist.map((el) => el.getAttribute("tabindex"))).toEqual([
			"-1",
			"0",
			"-1",
		]);
	});

	it("shows a badge only for a tab whose id has a positive count", () => {
		render(Tabs, {
			tabs: tabs("Plan", "Budget", "Packing"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange: vi.fn(),
			badgeCounts: { "tab-1": 3 },
		});
		expect(screen.getByText("3")).toBeInTheDocument();
		const budgetTab = screen.getByRole("tab", { name: /Budget/ });
		expect(budgetTab).toHaveTextContent("3");
		const planTab = screen.getByRole("tab", { name: "Plan" });
		expect(planTab).not.toHaveTextContent(/\d/);
	});

	// rd/review-2-5.md:223-228 — the badge read as a bare number to a screen
	// reader ("Áttekintés 3"); the visible digit is now aria-hidden and an
	// sr-only phrase explains what it counts.
	it("hides the bare digit from the accessibility tree and names what it counts instead", () => {
		render(Tabs, {
			tabs: tabs("Plan", "Budget"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange: vi.fn(),
			badgeCounts: { "tab-1": 3 },
		});
		const visibleBadge = screen.getByText("3");
		expect(visibleBadge).toHaveAttribute("aria-hidden", "true");
		expect(screen.getByText("Notes (3)")).toBeInTheDocument();
	});

	// rd/review-2-5.md:223-228 (third sub-item, follow-up chip) — a tablist owns
	// only tabs. The ⋯ (options of the active tab) and + (add a tab) buttons sat
	// inside it, so a screen reader announced a tablist with two buttons in it.
	describe("a tablist owns only tabs", () => {
		it("keeps ⋯ and + outside the tablist element, still inside the strip", () => {
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-1",
				onActivate: vi.fn(),
				onChange: vi.fn(),
			});
			const tablist = screen.getByRole("tablist");
			const options = screen.getByRole("button", { name: "Tab options" });
			const add = screen.getByRole("button", { name: "Add a tab" });
			expect(tablist).not.toContainElement(options);
			expect(tablist).not.toContainElement(add);
			expect(screen.getByTestId("document-tabs")).toContainElement(tablist);
			expect(screen.getByTestId("document-tabs")).toContainElement(options);
			expect(screen.getByTestId("document-tabs")).toContainElement(add);
		});

		it("has nothing but tabs (and presentational wrappers) below it", () => {
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange: vi.fn(),
			});
			const tablist = screen.getByRole("tablist");
			expect(within(tablist).getAllByRole("tab")).toHaveLength(3);
			expect(within(tablist).queryAllByRole("button")).toHaveLength(0);
			expect(tablist.querySelectorAll("button:not([role='tab'])")).toHaveLength(
				0,
			);
		});

		it("Tab order stays: the active tab, then ⋯, then +", async () => {
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-1",
				onActivate: vi.fn(),
				onChange: vi.fn(),
			});
			const stops = Array.from(
				screen
					.getByTestId("document-tabs")
					.querySelectorAll<HTMLElement>("button"),
			).filter((el) => el.tabIndex >= 0);
			expect(
				stops.map(
					(el) => el.getAttribute("aria-label") ?? el.textContent?.trim(),
				),
			).toEqual(["Budget", "Tab options", "Add a tab"]);
		});

		it("the arrow keys still move between tabs from the tablist element", async () => {
			const onActivate = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-0",
				onActivate,
				onChange: vi.fn(),
			});
			await fireEvent.keyDown(screen.getByRole("tablist"), {
				key: "ArrowRight",
			});
			expect(onActivate).toHaveBeenCalledWith("tab-1");
		});

		it("the ⋯ button belongs to the ACTIVE tab: it follows the selection and opens that tab's menu", async () => {
			const onChange = vi.fn();
			const { rerender } = render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange,
			});
			expect(
				screen.getAllByRole("button", { name: "Tab options" }),
			).toHaveLength(1);
			await rerender({
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-1",
				onActivate: vi.fn(),
				onChange,
			});
			expect(
				screen.getAllByRole("button", { name: "Tab options" }),
			).toHaveLength(1);
			await openActiveTabMenu();
			expect(screen.getByRole("menu")).toBeInTheDocument();
		});
	});

	it("renders the sliding underline element once", () => {
		const { container } = render(Tabs, {
			tabs: tabs("Plan", "Budget"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange: vi.fn(),
		});
		expect(container.querySelectorAll(".document-tabs-ink")).toHaveLength(1);
	});

	it("notifies onActivate when a different tab is clicked, without mutating the list", async () => {
		const onActivate = vi.fn();
		const onChange = vi.fn();
		render(Tabs, {
			tabs: tabs("Plan", "Budget"),
			activeTabId: "tab-0",
			onActivate,
			onChange,
		});
		await fireEvent.click(screen.getAllByRole("tab")[1]);
		expect(onActivate).toHaveBeenCalledExactlyOnceWith("tab-1");
		expect(onChange).not.toHaveBeenCalled();
	});

	describe("arrow-key navigation (WAI-ARIA tabs pattern, automatic activation)", () => {
		it("ArrowRight activates and focuses the next tab, wrapping past the last", async () => {
			const onActivate = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-2",
				onActivate,
				onChange: vi.fn(),
			});
			const tablist = screen.getByRole("tablist");
			await fireEvent.keyDown(tablist, { key: "ArrowRight" });
			expect(onActivate).toHaveBeenCalledExactlyOnceWith("tab-0");
			expect(screen.getByRole("tab", { name: "Plan" })).toHaveFocus();
		});

		it("ArrowLeft activates and focuses the previous tab, wrapping past the first", async () => {
			const onActivate = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-0",
				onActivate,
				onChange: vi.fn(),
			});
			const tablist = screen.getByRole("tablist");
			await fireEvent.keyDown(tablist, { key: "ArrowLeft" });
			expect(onActivate).toHaveBeenCalledExactlyOnceWith("tab-2");
			expect(screen.getByRole("tab", { name: "Packing" })).toHaveFocus();
		});

		it("ignores every other key", async () => {
			const onActivate = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate,
				onChange: vi.fn(),
			});
			await fireEvent.keyDown(screen.getByRole("tablist"), { key: "Enter" });
			expect(onActivate).not.toHaveBeenCalled();
		});
	});

	it("adding a tab appends an empty section and activates it", async () => {
		const onChange = vi.fn();
		const onActivate = vi.fn();
		render(Tabs, {
			tabs: tabs("Plan", "Budget"),
			activeTabId: "tab-0",
			onActivate,
			onChange,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Add a tab" }));
		expect(onChange).toHaveBeenCalledOnce();
		const nextTabs = onChange.mock.calls[0][0] as DocumentTab[];
		expect(nextTabs).toHaveLength(3);
		expect(nextTabs[0]).toEqual(tabs("Plan", "Budget")[0]);
		expect(nextTabs[1]).toEqual(tabs("Plan", "Budget")[1]);
		expect(nextTabs[2].title).toBe("New section");
		expect(onActivate).toHaveBeenCalledExactlyOnceWith(nextTabs[2].id);
	});

	it("adding a tab is reachable even from a single-tab document", async () => {
		const onChange = vi.fn();
		render(Tabs, {
			tabs: tabs("Plan"),
			activeTabId: "tab-0",
			onActivate: vi.fn(),
			onChange,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Add a tab" }));
		expect(onChange).toHaveBeenCalledOnce();
	});

	describe("the active tab's ⋯ menu (redesign §5.2: rename/delete move off every tab)", () => {
		it("shows the ⋯ menu trigger only for the active tab", () => {
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange: vi.fn(),
			});
			expect(
				screen.getAllByRole("button", { name: "Tab options" }),
			).toHaveLength(1);
		});

		it("opens a menu with Rename and Delete, closed until then", async () => {
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange: vi.fn(),
			});
			expect(screen.queryByRole("menu")).not.toBeInTheDocument();
			await openActiveTabMenu();
			const menu = screen.getByRole("menu");
			expect(
				screen.getByRole("menuitem", { name: "Rename" }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("menuitem", { name: "Delete tab" }),
			).toBeInTheDocument();
			expect(menu).toBeInTheDocument();
		});

		// Review 2.5 (rd/review-2-5.md:183-190): before this fix, focus stayed
		// on ⋯ after opening (ArrowDown did nothing), and Escape did not close
		// the menu at all — this describe block covers both, plus the portal
		// itself (only reachable through a real browser's geometry, so that
		// half lives in the e2e suite instead).
		describe("keyboard access (rd/review-2-5.md:183-190)", () => {
			it("focuses the first item (Rename) the moment the menu opens", async () => {
				render(Tabs, {
					tabs: tabs("Plan", "Budget"),
					activeTabId: "tab-0",
					onActivate: vi.fn(),
					onChange: vi.fn(),
				});
				await openActiveTabMenu();
				await waitFor(() => {
					expect(
						screen.getByRole("menuitem", { name: "Rename" }),
					).toHaveFocus();
				});
			});

			it("ArrowDown/ArrowUp cycle Rename/Delete with wraparound", async () => {
				render(Tabs, {
					tabs: tabs("Plan", "Budget"),
					activeTabId: "tab-0",
					onActivate: vi.fn(),
					onChange: vi.fn(),
				});
				await openActiveTabMenu();
				const rename = screen.getByRole("menuitem", { name: "Rename" });
				const del = screen.getByRole("menuitem", { name: "Delete tab" });
				await waitFor(() => expect(rename).toHaveFocus());

				await fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
				expect(del).toHaveFocus();

				// Wraps past the last item back to the first.
				await fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
				expect(rename).toHaveFocus();

				// Wraps the other way past the first item back to the last.
				await fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
				expect(del).toHaveFocus();
			});

			it("Escape closes the menu and returns focus to the ⋯ trigger", async () => {
				render(Tabs, {
					tabs: tabs("Plan", "Budget"),
					activeTabId: "tab-0",
					onActivate: vi.fn(),
					onChange: vi.fn(),
				});
				const trigger = screen.getByRole("button", { name: "Tab options" });
				await openActiveTabMenu();
				await waitFor(() =>
					expect(
						screen.getByRole("menuitem", { name: "Rename" }),
					).toHaveFocus(),
				);

				await fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
				expect(screen.queryByRole("menu")).not.toBeInTheDocument();
				expect(trigger).toHaveFocus();
			});
		});

		it("renaming persists the new title and leaves every other tab byte-identical", async () => {
			const onChange = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange,
			});
			await openActiveTabMenu();
			await fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
			const input = screen.getByRole("textbox", { name: "Rename this tab" });
			expect(input).toHaveFocus();
			expect(input).toHaveValue("Plan");
			await fireEvent.input(input, { target: { value: " Trip Plan " } });
			await fireEvent.click(screen.getByRole("button", { name: "Save" }));
			expect(onChange).toHaveBeenCalledOnce();
			const nextTabs = onChange.mock.calls[0][0] as DocumentTab[];
			expect(nextTabs[0]).toEqual({
				id: "tab-0",
				title: "Trip Plan",
				startBlockId: "p0",
			});
			expect(nextTabs[1]).toEqual(tabs("Plan", "Budget")[1]);
		});

		it("double-clicking a tab opens rename, which Escape cancels", async () => {
			const onChange = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate: vi.fn(),
				onChange,
			});
			await fireEvent.dblClick(screen.getByRole("tab", { name: "Plan" }));
			const input = screen.getByRole("textbox", { name: "Rename this tab" });
			await fireEvent.input(input, { target: { value: "Trip Plan" } });
			await fireEvent.keyDown(input, { key: "Escape" });
			expect(screen.getByRole("tab", { name: "Plan" })).toHaveFocus();
			expect(onChange).not.toHaveBeenCalled();
		});

		it.each([
			["tab-0", "Plan", "after"],
			["tab-1", "Budget", "before"],
		])(
			"explains where the removed tab's text joins for %s",
			async (tabId, title, direction) => {
				const onChange = vi.fn();
				render(Tabs, {
					tabs: tabs("Plan", "Budget"),
					activeTabId: tabId,
					onActivate: vi.fn(),
					onChange,
				});
				await openActiveTabMenu();
				await fireEvent.click(
					screen.getByRole("menuitem", { name: "Delete tab" }),
				);
				expect(onChange).not.toHaveBeenCalled();
				expect(
					screen.getByText(
						`Delete the tab “${title}”? Its text joins the tab ${direction} it.`,
					),
				).toBeInTheDocument();
			},
		);

		it("confirming delete removes exactly that tab; the others are byte-identical", async () => {
			const onChange = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget", "Packing"),
				activeTabId: "tab-1",
				onActivate: vi.fn(),
				onChange,
			});
			await openActiveTabMenu();
			await fireEvent.click(
				screen.getByRole("menuitem", { name: "Delete tab" }),
			);
			await fireEvent.click(screen.getByTestId("confirm-delete"));
			expect(onChange).toHaveBeenCalledExactlyOnceWith([
				tabs("Plan", "Budget", "Packing")[0],
				tabs("Plan", "Budget", "Packing")[2],
			]);
		});

		it("deleting the active tab activates a remaining one", async () => {
			const onActivate = vi.fn();
			render(Tabs, {
				tabs: tabs("Plan", "Budget"),
				activeTabId: "tab-0",
				onActivate,
				onChange: vi.fn(),
			});
			await openActiveTabMenu();
			await fireEvent.click(
				screen.getByRole("menuitem", { name: "Delete tab" }),
			);
			await fireEvent.click(screen.getByTestId("confirm-delete"));
			expect(onActivate).toHaveBeenCalledExactlyOnceWith("tab-1");
		});
	});
});
