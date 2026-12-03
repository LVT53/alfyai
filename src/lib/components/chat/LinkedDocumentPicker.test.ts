// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { KnowledgeDocumentItem } from "$lib/server/services/knowledge/types";
import LinkedDocumentPicker from "./LinkedDocumentPicker.svelte";

function makeDocument(
	overrides: Partial<KnowledgeDocumentItem> = {},
): KnowledgeDocumentItem {
	return {
		id: overrides.id ?? "display-1",
		type: overrides.type,
		displayArtifactId: overrides.displayArtifactId ?? "display-1",
		promptArtifactId: overrides.promptArtifactId ?? "prompt-1",
		familyArtifactIds: overrides.familyArtifactIds ?? ["display-1", "prompt-1"],
		name: overrides.name ?? "Annual report.pdf",
		mimeType: overrides.mimeType ?? "application/pdf",
		sizeBytes: overrides.sizeBytes ?? 100,
		conversationId: overrides.conversationId ?? null,
		summary: overrides.summary ?? null,
		normalizedAvailable: overrides.normalizedAvailable ?? true,
		documentOrigin: overrides.documentOrigin ?? "uploaded",
		generatedFileMimeType: overrides.generatedFileMimeType,
		createdAt: overrides.createdAt ?? 1,
		updatedAt: overrides.updatedAt ?? 2,
	};
}

describe("LinkedDocumentPicker", () => {
	it("filters logical documents and returns canonical linked-source identity", async () => {
		const apply = vi.fn();
		render(LinkedDocumentPicker, {
			documents: [
				makeDocument(),
				makeDocument({
					id: "display-2",
					displayArtifactId: "display-2",
					promptArtifactId: "prompt-2",
					familyArtifactIds: ["display-2", "prompt-2"],
					name: "Budget notes.md",
					mimeType: "text/markdown",
				}),
			],
			selectedSources: [],
			initialQuery: "budget",
			onApply: apply,
			onCancel: vi.fn(),
		});

		expect(screen.queryByText("Annual report.pdf")).toBeNull();
		const option = screen.getByRole("checkbox", { name: /Budget notes.md/i });
		await fireEvent.click(option);
		expect(option).toBeChecked();
		await fireEvent.click(screen.getByRole("button", { name: "Add selected" }));

		expect(apply).toHaveBeenCalledWith([
			expect.objectContaining({
				displayArtifactId: "display-2",
				promptArtifactId: "prompt-2",
				familyArtifactIds: ["display-2", "prompt-2"],
				name: "Budget notes.md",
				type: "document",
			}),
		]);
	});

	it("only offers prompt-ready documents and drops stale selections", () => {
		render(LinkedDocumentPicker, {
			documents: [
				makeDocument(),
				makeDocument({
					id: "display-unready",
					displayArtifactId: "display-unready",
					promptArtifactId: null,
					familyArtifactIds: ["display-unready"],
					name: "Still processing.pdf",
					normalizedAvailable: false,
				}),
			],
			selectedSources: [
				{
					displayArtifactId: "display-stale",
					promptArtifactId: null,
					familyArtifactIds: ["display-stale"],
					name: "Stale source.pdf",
					type: "document",
				},
			],
			onApply: vi.fn(),
			onCancel: vi.fn(),
		});

		expect(
			screen.getByRole("checkbox", { name: /Annual report.pdf/i }),
		).toBeInTheDocument();
		expect(screen.queryByText("Still processing.pdf")).toBeNull();
		expect(screen.queryByText("Stale source.pdf")).toBeNull();
	});

	it("matches selected sources against the full Working Document family", async () => {
		const apply = vi.fn();
		render(LinkedDocumentPicker, {
			documents: [
				makeDocument({
					id: "generated-v2",
					displayArtifactId: "generated-v2",
					promptArtifactId: "generated-v2",
					familyArtifactIds: ["generated-v1", "generated-v2"],
					name: "Generated plan v2.docx",
					documentOrigin: "generated",
				}),
			],
			selectedSources: [
				{
					displayArtifactId: "generated-v1",
					promptArtifactId: "generated-v1",
					familyArtifactIds: ["generated-v1"],
					name: "Generated plan v1.docx",
					type: "document",
				},
			],
			onApply: apply,
			onCancel: vi.fn(),
		});

		const option = screen.getByRole("checkbox", {
			name: /Generated plan v2.docx/i,
		});
		expect(option).toBeChecked();

		await fireEvent.click(screen.getByRole("button", { name: "Add selected" }));

		expect(apply).toHaveBeenCalledWith([
			expect.objectContaining({
				displayArtifactId: "generated-v2",
				promptArtifactId: "generated-v2",
				familyArtifactIds: ["generated-v1", "generated-v2"],
				name: "Generated plan v2.docx",
			}),
		]);
	});

	it("shows selected documents and allows removal before applying", async () => {
		const apply = vi.fn();
		render(LinkedDocumentPicker, {
			documents: [makeDocument()],
			selectedSources: [
				{
					displayArtifactId: "display-1",
					promptArtifactId: "prompt-1",
					familyArtifactIds: ["display-1", "prompt-1"],
					name: "Annual report.pdf",
					type: "document",
				},
			],
			onApply: apply,
			onCancel: vi.fn(),
		});

		const selectedRegion = screen.getByRole("list", {
			name: "Selected linked documents",
		});
		expect(
			selectedRegion.querySelector(".linked-document-picker__selected-chip"),
		).not.toBeNull();
		await fireEvent.click(
			within(selectedRegion).getByRole("button", {
				name: "Remove Annual report.pdf",
			}),
		);
		await fireEvent.click(screen.getByRole("button", { name: "Add selected" }));

		expect(apply).toHaveBeenCalledWith([]);
	});

	it("cancels from Escape and backdrop clicks", async () => {
		const cancel = vi.fn();
		const { unmount } = render(LinkedDocumentPicker, {
			documents: [makeDocument()],
			selectedSources: [],
			onApply: vi.fn(),
			onCancel: cancel,
		});

		await fireEvent.keyDown(window, { key: "Escape" });
		expect(cancel).toHaveBeenCalledTimes(1);

		unmount();
		cancel.mockClear();
		render(LinkedDocumentPicker, {
			documents: [makeDocument()],
			selectedSources: [],
			onApply: vi.fn(),
			onCancel: cancel,
		});

		await fireEvent.click(
			screen.getByRole("button", { name: "Close", exact: true }),
		);

		expect(cancel).toHaveBeenCalledTimes(1);
	});

	it("traps Tab navigation inside the modal dialog", async () => {
		render(LinkedDocumentPicker, {
			documents: [makeDocument()],
			selectedSources: [],
			onApply: vi.fn(),
			onCancel: vi.fn(),
		});

		const closeButton = screen.getByRole("button", {
			name: "Close Library",
		});
		const applyButton = screen.getByRole("button", {
			name: "Add selected",
		});

		applyButton.focus();
		await fireEvent.keyDown(window, { key: "Tab" });
		expect(closeButton).toHaveFocus();

		closeButton.focus();
		await fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
		expect(applyButton).toHaveFocus();
	});

	it("filters out normalized_document type items from selectable list", () => {
		const normalizedDoc: KnowledgeDocumentItem = {
			id: "norm-id",
			type: "normalized_document",
			displayArtifactId: "norm-id",
			promptArtifactId: "norm-id",
			familyArtifactIds: ["norm-id"],
			name: "Uploaded file.md",
			mimeType: "text/markdown",
			sizeBytes: 100,
			createdAt: 1,
			updatedAt: 2,
			conversationId: null,
			summary: null,
			normalizedAvailable: true,
		};

		render(LinkedDocumentPicker, {
			documents: [makeDocument(), normalizedDoc],
			selectedSources: [],
			onApply: vi.fn(),
			onCancel: vi.fn(),
		});

		expect(screen.queryByText("Uploaded file.md")).toBeNull();
	});

	describe("photos", () => {
		const photo = makeDocument({
			id: "photo-1",
			displayArtifactId: "photo-1",
			promptArtifactId: null,
			familyArtifactIds: ["photo-1"],
			name: "room.jpg",
			mimeType: "image/jpeg",
			normalizedAvailable: false,
		});

		it("lists a photo with no text under its thumbnail and a document under its icon", () => {
			render(LinkedDocumentPicker, {
				documents: [photo, makeDocument()],
				selectedSources: [],
				onApply: vi.fn(),
				onAddPictures: vi.fn(),
				onCancel: vi.fn(),
			});

			expect(screen.getByRole("checkbox", { name: "room.jpg" })).toBeTruthy();
			const thumbnails = screen.getAllByTestId("library-row-thumbnail");
			expect(thumbnails).toHaveLength(1);
			expect(thumbnails[0]).toHaveAttribute(
				"src",
				expect.stringContaining("/api/knowledge/photo-1/preview"),
			);
			expect(
				// The dialog is portalled to <body>.
				document.querySelectorAll(".linked-document-picker__row-mark svg"),
			).toHaveLength(1);
		});

		it("hands a picked photo over as a picture and links only the documents", async () => {
			const apply = vi.fn();
			const addPictures = vi.fn();
			render(LinkedDocumentPicker, {
				documents: [photo, makeDocument()],
				selectedSources: [],
				onApply: apply,
				onAddPictures: addPictures,
				onCancel: vi.fn(),
			});

			await fireEvent.click(screen.getByRole("checkbox", { name: "room.jpg" }));
			await fireEvent.click(
				screen.getByRole("checkbox", { name: "Annual report.pdf" }),
			);
			await fireEvent.click(
				screen.getByRole("button", { name: "Add selected" }),
			);

			expect(addPictures).toHaveBeenCalledWith([photo]);
			expect(apply.mock.calls[0]?.[0]).toEqual([
				expect.objectContaining({ displayArtifactId: "display-1" }),
			]);
		});

		it("keeps a text-free photo out where pictures cannot be added", () => {
			render(LinkedDocumentPicker, {
				documents: [photo],
				selectedSources: [],
				onApply: vi.fn(),
				onCancel: vi.fn(),
			});
			expect(screen.queryByRole("checkbox", { name: "room.jpg" })).toBeNull();
		});
	});

	describe("a picture a file produced in chat", () => {
		function generatedPicture() {
			return makeDocument({
				id: "chart",
				type: "generated_output",
				displayArtifactId: "chart",
				promptArtifactId: "chart",
				familyArtifactIds: ["chart"],
				name: "chart.png",
				mimeType: "text/markdown",
				generatedFileMimeType: "image/png",
				documentOrigin: "generated",
			});
		}

		it("stays a link: it has no stored upload a model could be shown", async () => {
			const onApply = vi.fn();
			const onAddPictures = vi.fn();
			render(LinkedDocumentPicker, {
				documents: [generatedPicture()],
				selectedSources: [],
				onApply,
				onAddPictures,
				onCancel: vi.fn(),
			});

			await fireEvent.click(
				screen.getByRole("checkbox", { name: "chart.png" }),
			);
			await fireEvent.click(
				screen.getByRole("button", { name: "Add selected" }),
			);

			expect(onAddPictures).toHaveBeenCalledWith([]);
			expect(onApply).toHaveBeenCalledWith([
				expect.objectContaining({ displayArtifactId: "chart" }),
			]);
		});

		it("still shows its thumbnail", () => {
			render(LinkedDocumentPicker, {
				documents: [generatedPicture()],
				selectedSources: [],
				onApply: vi.fn(),
				onAddPictures: vi.fn(),
				onCancel: vi.fn(),
			});

			expect(screen.getByTestId("library-row-thumbnail")).toHaveAttribute(
				"src",
				"/api/knowledge/chart/preview",
			);
		});
	});

	it("turns a photo already linked into a picture without listing it twice", async () => {
		const onApply = vi.fn();
		const onAddPictures = vi.fn();
		const photo = makeDocument({
			id: "photo",
			type: "source_document",
			displayArtifactId: "photo",
			promptArtifactId: "photo-text",
			familyArtifactIds: ["photo", "photo-text"],
			name: "receipt.jpg",
			mimeType: "image/jpeg",
		});
		render(LinkedDocumentPicker, {
			documents: [photo],
			selectedSources: [
				{
					displayArtifactId: "photo",
					promptArtifactId: "photo-text",
					familyArtifactIds: ["photo", "photo-text"],
					name: "receipt.jpg",
					type: "document",
				},
			],
			onApply,
			onAddPictures,
			onCancel: vi.fn(),
		});

		await fireEvent.click(
			screen.getByRole("checkbox", { name: "receipt.jpg" }),
		);
		await fireEvent.click(screen.getByRole("button", { name: "Add selected" }));

		expect(onAddPictures).toHaveBeenCalledWith([photo]);
		expect(onApply).toHaveBeenCalledWith([]);
	});
});
