// @vitest-environment jsdom
// @always-run: reads ModelSelectionGuideModal.svelte to check stylesheet rules
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelProvider } from "$lib/client/api/models";
import { uiLanguage } from "$lib/stores/settings";
import ModelSelectionGuideModal from "./ModelSelectionGuideModal.svelte";

function model(index: number): ModelProvider["models"][number] {
	return {
		id: `model-${index}`,
		displayName: `Guide Model ${index}`,
		iconUrl: null,
		guideNoteEn: `Short guidance note ${index}.`,
		guideNoteHu: null,
		guideBadge: index % 2 === 0 ? "simple" : "intelligent",
		guideNoCost: index === 1,
		estimatedTokensPerSecond: index === 12 ? 1_000 : index % 3 === 0 ? 150 : 45,
		maxModelContext:
			index === 12 ? 1_000_000 : index % 3 === 0 ? 256_000 : 64_000,
		inputUsdMicrosPer1m: index * 500_000,
		outputUsdMicrosPer1m: index * 1_000_000,
		supportsReasoningControls: true,
		supportsImages: false,
	};
}

function providers(): ModelProvider[] {
	return [
		{
			id: "provider-eu",
			name: "provider-eu",
			displayName: "Provider EU",
			iconAssetId: null,
			iconUrl: null,
			processingRegionCode: "NL",
			privacyPolicyUrl: "https://example.com/privacy",
			models: Array.from({ length: 6 }, (_, index) => model(index + 1)),
		},
		{
			id: "provider-us",
			name: "provider-us",
			displayName: "Provider US",
			iconAssetId: null,
			iconUrl: null,
			processingRegionCode: "US",
			privacyPolicyUrl: null,
			models: Array.from({ length: 6 }, (_, index) => model(index + 7)),
		},
	];
}

afterEach(() => uiLanguage.set("en"));

describe("ModelSelectionGuideModal", () => {
	it("groups the catalog and chooses a model directly from its facts", async () => {
		uiLanguage.set("en");
		const onSelect = vi.fn();
		render(ModelSelectionGuideModal, {
			providers: providers(),
			currentId: "model-1",
			onClose: vi.fn(),
			onSelect,
		});

		const dialog = screen.getByRole("dialog", {
			name: "Which model should I use?",
		});
		expect(dialog.parentElement?.parentElement?.parentElement).toBe(
			document.body,
		);
		expect(screen.getAllByRole("article")).toHaveLength(12);
		expect(screen.getByText("🇳🇱")).toBeVisible();
		expect(screen.getByText("Netherlands")).toBeVisible();
		expect(
			screen.getByRole("link", { name: "Privacy policy" }),
		).toHaveAttribute("href", "https://example.com/privacy");
		expect(screen.getByText("Free")).toBeVisible();
		expect(screen.getByText("In use")).toBeVisible();
		expect(screen.getByText("Fast · about 750 words a second")).toBeVisible();
		expect(
			screen.queryByRole("button", { name: "Use Guide Model 1" }),
		).toBeNull();
		await fireEvent.click(
			screen.getByRole("button", { name: /^Use Guide Model 2$/ }),
		);
		expect(onSelect).toHaveBeenCalledWith("model-2");
	});

	it.each(["en", "hu"] as const)(
		"reveals the effective personal-data setting beside each model name in %s",
		async (language) => {
			uiLanguage.set(language);
			const catalog = providers();
			catalog[0].allowsPersonalData = true;
			catalog[0].models[0].allowsPersonalData = false;
			const onSelect = vi.fn();
			render(ModelSelectionGuideModal, {
				providers: catalog,
				onClose: vi.fn(),
				onSelect,
			});
			for (const [name, expected] of [
				[
					"Guide Model 1",
					language === "hu"
						? "Nem kapja meg a memóriádat"
						: "Doesn't get your memory",
				],
				[
					"Guide Model 2",
					language === "hu" ? "Hozzáfér a memóriádhoz" : "Gets your memory",
				],
			]) {
				const row = within(screen.getByRole("article", { name }));
				const trigger = row.getByRole("button", {
					name:
						language === "hu"
							? `${name} – hozzáférés a személyes adatokhoz`
							: `Personal data access for ${name}`,
				});
				expect(trigger).toHaveAttribute("aria-expanded", "false");
				await fireEvent.focus(trigger);
				expect(row.getByRole("tooltip")).toHaveTextContent(expected);
				await fireEvent.keyDown(trigger, { key: "Escape" });
				expect(trigger).toHaveAttribute("aria-expanded", "false");
			}
			expect(onSelect).not.toHaveBeenCalled();
		},
	);

	it("translates the guide and omits unavailable speed and price", () => {
		uiLanguage.set("hu");
		const catalog = providers();
		catalog[0].models = [
			{
				...model(1),
				guideNoCost: false,
				estimatedTokensPerSecond: null,
				inputUsdMicrosPer1m: 0,
				outputUsdMicrosPer1m: 0,
			},
		];
		render(ModelSelectionGuideModal, {
			providers: catalog.slice(0, 1),
			onClose: vi.fn(),
			onSelect: vi.fn(),
		});

		expect(
			screen.getByRole("dialog", { name: "Melyik modellt használjam?" }),
		).toBeVisible();
		expect(screen.getByText("Hollandia")).toBeVisible();
		expect(screen.getByText("Short guidance note 1.")).toBeVisible();
		expect(
			screen.queryByText(/szó másodpercenként|válaszonként|Ingyenes/),
		).toBeNull();
	});

	it("draws the model in use as the kit's status chip, which has a size, and no unstyled pill", () => {
		render(ModelSelectionGuideModal, {
			providers: providers(),
			currentId: "model-1",
			onClose: vi.fn(),
			onSelect: vi.fn(),
		});
		const badge = screen.getByText("In use");
		expect(badge).toHaveClass("chip", "chip--status", "chip--accent");
		expect(badge).not.toHaveClass("pill");
		expect(document.querySelector(".pill")).toBeNull();
	});

	describe("its type scale", () => {
		// Each kind of text has one size, a token from the app's scale, so a
		// row reads as title, section label, name, description and meta rather
		// than as whatever the page's 1rem leaves. The jsdom tests cannot see a
		// stylesheet's cascade, so the rules are read from the component.
		const source = readFileSync(
			"src/lib/components/chat/ModelSelectionGuideModal.svelte",
			"utf8",
		);
		const style = source.slice(source.indexOf("<style>"));
		const rule = (selector: string) => {
			const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			const start = new RegExp(`(^|\\n)\\s*${escaped} \\{`).exec(style);
			expect(start, `${selector} has a rule of its own`).not.toBeNull();
			const from = (start?.index ?? 0) + (start?.[0].length ?? 0);
			return style.slice(from, style.indexOf("}", from));
		};

		it.each([
			[".model-group h3", "--text-sm"],
			[".model-region", "--text-xs"],
			[".model-row h4", "--text-base"],
			[".model-note", "--text-sm"],
			[".model-facts", "--text-xs"],
		])("sets %s in %s", (selector, token) => {
			expect(rule(selector)).toContain(`font-size: var(${token})`);
		});

		it("never writes a size of its own", () => {
			expect(style).not.toMatch(/font-size:\s*[\d.]+(px|rem|em)/);
		});
	});

	it("draws an empty state and keeps the dialog dismissible", async () => {
		const onClose = vi.fn();
		render(ModelSelectionGuideModal, { onClose, onSelect: vi.fn() });
		const dialog = screen.getByRole("dialog", {
			name: "Which model should I use?",
		});
		expect(
			screen.getByText("No models are available right now."),
		).toBeVisible();
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Close" }),
		);
		expect(onClose).toHaveBeenCalledOnce();
	});
});
