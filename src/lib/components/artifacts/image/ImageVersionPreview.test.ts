// @vitest-environment jsdom
// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLayoutForSpotlight } from "$lib/actions/spotlight.test-helpers";
import {
	type ImageMarksRequest,
	type ImageVersionBody,
	serializeImageVersionBody,
} from "$lib/shared/artifacts/image-body";
import { uiLanguage } from "$lib/stores/settings";
import { requestSpotlight } from "$lib/stores/spotlight";

// An Image version in History (plan 2b T4): the picture, and when it has one
// before it, a wipe between the two. Bodies come through History's one shared
// memory (`version-bodies.ts`).

const bodies = vi.hoisted(() => ({ versionBody: vi.fn() }));
vi.mock("../history/version-bodies", () => ({
	versionBody: bodies.versionBody,
}));

import ImageVersionPreview from "./ImageVersionPreview.svelte";

function body(overrides: Partial<ImageVersionBody> = {}): string {
	return serializeImageVersionBody({
		v: 1,
		fileId: "file-2",
		width: 1248,
		height: 832,
		hasAlpha: false,
		baseFileId: "file-1",
		sources: [],
		marks: null,
		prompt: null,
		takeId: null,
		seed: null,
		anchorFileId: null,
		chainSinceAnchor: 0,
		...overrides,
	});
}

const stored: Record<string, string> = {
	v1: body({ fileId: "file-1", baseFileId: null }),
	v2: body({
		fileId: "file-2",
		baseFileId: "file-1",
		prompt: "Make the sofa green",
		marks: [{ letter: "A", x: 0.1, y: 0.2, w: 0.2, h: 0.3 }],
	}),
	v3: body({ fileId: "file-3", baseFileId: "file-2" }),
	vAlpha: body({ fileId: "file-a", baseFileId: "file-1", hasAlpha: true }),
	vTall: body({
		fileId: "file-tall",
		baseFileId: null,
		width: 2592,
		height: 4608,
	}),
};

let rerenderPreview: (props: Record<string, unknown>) => Promise<void> =
	async () => {};

function renderPreview(
	overrides: Partial<{
		versionId: string;
		baseVersionId: string | null;
		compare: "step" | "now";
		title: string;
		onAttachPicture: (picture: { imageFileId: string; name: string }) => void;
		canEdit: boolean;
		marks: ImageMarksRequest | null;
		onMarksChange: (marks: ImageMarksRequest | null) => void;
	}> = {},
) {
	const onState = vi.fn();
	const view = render(ImageVersionPreview, {
		artifactId: "img-1",
		conversationId: "conv-1",
		versionId: "v2",
		baseVersionId: "v1",
		compare: "step",
		author: "alfy",
		nowVersionId: "v3",
		nowHash: "hash-3",
		label: "Today 10:12 · Alfy changed the picture",
		changeCursor: { index: -1, nonce: 0 },
		onState,
		...overrides,
	});
	rerenderPreview = async (props) => {
		await view.rerender(props);
	};
	return { onState };
}

beforeEach(() => {
	bodies.versionBody.mockImplementation(
		async ({ versionId }: { versionId: string }) => {
			if (!(versionId in stored)) throw new Error("not found");
			return stored[versionId];
		},
	);
});

afterEach(() => {
	bodies.versionBody.mockReset();
	uiLanguage.set("en");
});

describe("ImageVersionPreview Attach", () => {
	it("attaches the version's own picture, named after the item", async () => {
		const onAttachPicture = vi.fn();
		renderPreview({ onAttachPicture, title: "Cosy room" });
		const button = await screen.findByTestId("image-version-preview-attach");
		await waitFor(() => expect(button).not.toBeDisabled());
		await fireEvent.click(button);
		expect(onAttachPicture).toHaveBeenCalledWith({
			imageFileId: "file-2",
			name: "Cosy room",
		});
	});

	it("names the attached version on one line of at most 80 characters", async () => {
		const onAttachPicture = vi.fn();
		renderPreview({ onAttachPicture, title: `Cosy\nroom ${"x".repeat(100)}` });
		const button = await screen.findByTestId("image-version-preview-attach");
		await waitFor(() => expect(button).not.toBeDisabled());
		await fireEvent.click(button);
		const { name } = onAttachPicture.mock.calls[0][0];
		expect(name).not.toMatch(/\n/);
		expect(Array.from(name).length).toBeLessThanOrEqual(80);
	});

	it("keeps the Attach row while the version loads, disabled, so the picture never moves", async () => {
		renderPreview({ onAttachPicture: vi.fn(), versionId: "vMissing" });
		const button = await screen.findByTestId("image-version-preview-attach");
		expect(button).toBeDisabled();
	});

	it("draws no Attach row where the host cannot take a picture", async () => {
		renderPreview();
		await screen.findByTestId("compare-wipe-before");
		expect(screen.queryByTestId("image-version-preview-attach")).toBeNull();
	});

	// The version's prompt arrives with it, under the row, and the row moves up by the
	// prompt's height. A row that moves as it is about to be pressed is a layout shift
	// (images-motion-panel.spec.ts "move nothing": the strip frame opens History on a version
	// whose body is still on its way). The row is hidden, not removed, until the first
	// version has loaded: it keeps its room and nothing visible moves.
	describe("while the first version is on its way", () => {
		const rowOf = async () =>
			(await screen.findByTestId("image-version-preview-attach")).closest(
				".ivp-actions",
			);

		it("keeps the row's room but does not show it, and shows it with the prompt once the version has loaded", async () => {
			let arrive: (body: string) => void = () => {};
			bodies.versionBody.mockImplementation(
				() =>
					new Promise<string>((resolve) => {
						arrive = resolve;
					}),
			);
			renderPreview({ onAttachPicture: vi.fn(), baseVersionId: null });
			const row = await rowOf();
			expect(row).toHaveClass("is-pending");
			expect(screen.queryByTestId("image-version-prompt")).toBeNull();

			arrive(stored.v2);
			await screen.findByTestId("image-version-prompt");
			expect(row).not.toHaveClass("is-pending");
		});

		it("is hidden by the stylesheet, which keeps its room", () => {
			const here = path.dirname(fileURLToPath(import.meta.url));
			const source = readFileSync(
				path.join(here, "ImageVersionPreview.svelte"),
				"utf8",
			);
			const pending = /\.ivp-actions\.is-pending \{([^}]*)\}/.exec(source)?.[1];
			expect(pending).toMatch(/visibility:\s*hidden;/);
			expect(pending).not.toMatch(/display:\s*none/);
		});

		it("shows the row (disabled) where the version cannot be read: the error is not a wait", async () => {
			renderPreview({ onAttachPicture: vi.fn(), versionId: "vMissing" });
			const row = await rowOf();
			await waitFor(() =>
				expect(screen.getByTestId("image-version-preview")).toHaveAttribute(
					"data-status",
					"error",
				),
			);
			expect(row).not.toHaveClass("is-pending");
		});
	});
});

describe("ImageVersionPreview Edit this version", () => {
	const edit = () => screen.findByTestId("image-version-edit");

	it("offers no edit on the current version, or where the host takes no marks", async () => {
		renderPreview({ canEdit: false, onMarksChange: vi.fn() });
		await screen.findByTestId("compare-wipe-before");
		expect(screen.queryByTestId("image-version-edit")).toBeNull();
	});

	it("shows the version large, with the Mark tool on, in place of the wipe", async () => {
		renderPreview({ canEdit: true, onMarksChange: vi.fn() });
		await screen.findByTestId("compare-wipe-before");
		await fireEvent.click(await edit());
		expect(screen.queryByTestId("compare-wipe")).toBeNull();
		expect(screen.getByTestId("image-version-picture")).toBeTruthy();
		const tool = screen.getByTestId("image-body-mark");
		expect(tool.getAttribute("aria-pressed")).toBe("true");
		await fireEvent.click(screen.getByTestId("image-version-edit-stop"));
		expect(await screen.findByTestId("compare-wipe")).toBeTruthy();
	});

	it("opens on the boxes already held on this version's file, and only those", async () => {
		const held = {
			imageFileId: "file-2",
			marks: [{ letter: "A" as const, x: 0.1, y: 0.1, w: 0.4, h: 0.5 }],
		};
		renderPreview({ canEdit: true, onMarksChange: vi.fn(), marks: held });
		expect(await screen.findByTestId("image-body-mark")).toBeTruthy();
		expect(screen.queryByTestId("compare-wipe")).toBeNull();
	});

	it("lets the Compare with now switch show its wipe, boxes held or not", async () => {
		const marks = {
			imageFileId: "file-2",
			marks: [{ letter: "A" as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
		};
		renderPreview({ canEdit: true, onMarksChange: vi.fn(), marks });
		await screen.findByTestId("image-version-edit-stop");

		await rerenderPreview({ compare: "now", baseVersionId: "v3" });

		const wipe = await screen.findByTestId("compare-wipe-before");
		expect(wipe).toHaveAttribute("src", expect.stringContaining("file-3"));
		expect(screen.queryByTestId("image-version-edit-stop")).toBeNull();
		expect(screen.getByTestId("image-version-edit")).toBeInTheDocument();
	});

	it("stays out of editing once the reader stopped, when a newer version lands", async () => {
		const marks = {
			imageFileId: "file-2",
			marks: [{ letter: "A" as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
		};
		renderPreview({ canEdit: true, onMarksChange: vi.fn(), marks });
		await fireEvent.click(await screen.findByTestId("image-version-edit-stop"));
		await screen.findByTestId("compare-wipe");

		await rerenderPreview({ nowVersionId: "v4", nowHash: "hash-4" });

		await waitFor(() => expect(bodies.versionBody).toHaveBeenCalledTimes(4));
		await screen.findByTestId("compare-wipe");
		expect(screen.queryByTestId("image-version-edit-stop")).toBeNull();
	});

	it("keeps Attach to chat beside it", async () => {
		renderPreview({
			canEdit: true,
			onMarksChange: vi.fn(),
			onAttachPicture: vi.fn(),
		});
		await screen.findByTestId("compare-wipe-before");
		await fireEvent.click(await edit());
		expect(
			screen.getByTestId("image-version-preview-attach").textContent,
		).toContain("Attach to chat");
	});
});

describe("ImageVersionPreview", () => {
	it("with a version before it, shows both pictures and the wipe at the middle", async () => {
		renderPreview();
		const before = await screen.findByTestId("compare-wipe-before");
		expect(before.getAttribute("src")).toContain("/api/images/files/file-1");
		expect(before.getAttribute("src")).toContain("variant=display");
		expect(before.getAttribute("src")).toContain("conversationId=conv-1");
		const after = screen.getByTestId("compare-wipe-after");
		expect(after.getAttribute("src")).toContain("/api/images/files/file-2");
		// Both sides are the display copy: the wipe's box is ~400 px, so neither
		// side may be the master.
		expect(after.getAttribute("src")).toContain("variant=display");
		const range = screen.getByRole("slider", {
			name: "Drag to compare",
		}) as HTMLInputElement;
		expect(range.value).toBe("50");
		await fireEvent.input(range, { target: { value: "30" } });
		await waitFor(() =>
			expect(screen.getByTestId("compare-wipe-after").style.clipPath).toBe(
				"inset(0 0 0 30%)",
			),
		);
	});

	it("a first version shows only its picture, with no wipe", async () => {
		renderPreview({ versionId: "v1", baseVersionId: null });
		await screen.findByTestId("image-version-picture");
		expect(screen.queryByTestId("compare-wipe")).toBeNull();
		expect(screen.queryByRole("slider")).toBeNull();
	});

	it("offers the display copy at the preview's own box, so a tall picture is not the master", async () => {
		renderPreview({ versionId: "vTall", baseVersionId: null });
		await screen.findByTestId("image-version-picture");
		const img = screen
			.getByTestId("image-version-picture")
			.querySelector("img");
		expect(img).not.toBeNull();
		// History's picture box measures 372 CSS px at 1280x900 for a 9:16
		// picture, and 92vw under 768. The old default 560 px made a DPR-2
		// desktop ask for 1120 device px and take the master.
		expect(img?.getAttribute("sizes")).toBe("(max-width: 767px) 92vw, 400px");
		expect(img?.getAttribute("srcset")).toContain("variant=display");
	});

	it("compared with now, wipes against the newest version's picture", async () => {
		renderPreview({ compare: "now", baseVersionId: "v3" });
		const before = await screen.findByTestId("compare-wipe-before");
		expect(before.getAttribute("src")).toContain("/api/images/files/file-3");
		expect(
			screen.getByTestId("compare-wipe-after").getAttribute("src"),
		).toContain("/api/images/files/file-2");
	});

	it("highlights the actual prompt button when its version is selected", async () => {
		const restoreLayout = stubLayoutForSpotlight();
		try {
			renderPreview();
			const trigger = await screen.findByRole("button", {
				name: "Prompt Alfy sent",
			});
			requestSpotlight("pictureHistory.prompt");
			await waitFor(() => expect(trigger).toHaveClass("spotlight-ring"));
		} finally {
			restoreLayout();
		}
	});

	it("opens the selected picture's prompt from its actions in a localized dialog", async () => {
		renderPreview();
		const trigger = await screen.findByRole("button", {
			name: "Prompt Alfy sent",
		});
		expect(trigger.closest(".ivp-actions")).not.toBeNull();
		expect(screen.queryByRole("dialog")).toBeNull();
		await fireEvent.click(trigger);
		expect(
			await screen.findByRole("dialog", { name: "Prompt Alfy sent" }),
		).toHaveTextContent("Make the sofa green");
		uiLanguage.set("hu");
		await screen.findByRole("dialog", { name: "Alfy utasítása" });
	});

	it("draws the marks it was made with on the before side, in their colour and letter", async () => {
		renderPreview();
		const mark = await screen.findByTestId("image-version-mark");
		expect(mark.style.left).toBe("10%");
		expect(mark.style.width).toBe("20%");
		expect(mark.style.top).toBe("20%");
		expect(mark.style.height).toBe("30%");
		expect(mark.style.borderColor.toLowerCase()).toMatch(
			/#e53935|rgb\(229, 57, 53\)/,
		);
		expect(mark.textContent?.trim()).toBe("A");
		expect(screen.getByText("With marks A")).toBeTruthy();
	});

	it("draws no marks against a picture they were not drawn on (compared with now)", async () => {
		renderPreview({ compare: "now", baseVersionId: "v3" });
		await screen.findByTestId("compare-wipe-before");
		expect(screen.queryByTestId("image-version-mark")).toBeNull();
	});

	it("reports ready with no changes to step through", async () => {
		const { onState } = renderPreview();
		await waitFor(() =>
			expect(onState).toHaveBeenLastCalledWith({
				status: "ready",
				changeCount: 0,
			}),
		);
	});

	it("reports an error when a body cannot be read", async () => {
		bodies.versionBody.mockRejectedValue(new Error("offline"));
		const { onState } = renderPreview();
		await waitFor(() =>
			expect(onState).toHaveBeenLastCalledWith({
				status: "error",
				changeCount: 0,
			}),
		);
	});

	it("shows its error, never the picture before, when a body it switches to cannot be read", async () => {
		const { onState } = renderPreview();
		await screen.findByTestId("compare-wipe-after");
		await rerenderPreview({ compare: "now", baseVersionId: "v-missing" });
		expect(await screen.findByText("Could not open the picture.")).toBeTruthy();
		expect(screen.queryByTestId("compare-wipe")).toBeNull();
		expect(
			document.querySelector('img[src*="file-2"]'),
			"the picture before is still on screen",
		).toBeNull();
		expect(onState).toHaveBeenLastCalledWith({
			status: "error",
			changeCount: 0,
		});
	});

	it("puts the wipe on the checkerboard when a picture is see-through", async () => {
		renderPreview({ versionId: "vAlpha", baseVersionId: "v1" });
		const wipe = await screen.findByTestId("compare-wipe");
		expect(wipe.classList.contains("image-checkerboard")).toBe(true);
	});
});

describe("ImageVersionPreview's place in History (final fix wave, V3)", () => {
	it("hangs the picture from History's toolbar, as the Document's preview starts there, never centred in bands", () => {
		const here = path.dirname(fileURLToPath(import.meta.url));
		const source = readFileSync(
			path.join(here, "ImageVersionPreview.svelte"),
			"utf8",
		);
		const stage = /\.ivp-stage \{([^}]*)\}/.exec(source)?.[1] ?? "";
		expect(stage).toMatch(/place-items:\s*start center;/);
		// Still the size container the picture is fitted to (no re-flow by script).
		expect(stage).toMatch(/container-type:\s*size;/);
	});
});
