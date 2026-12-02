// @vitest-environment jsdom
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	DocumentExtractionJobDTO,
	DocumentExtractionStatus,
} from "$lib/shared/extraction-status";
import { uiLanguage } from "$lib/stores/settings";
import { clearToasts, toasts } from "$lib/stores/toast";
import DocumentsList from "./DocumentsList.svelte";
import type { KnowledgeDocumentItem } from "./documents-table";

function makeExtractionJob(
	overrides: Partial<DocumentExtractionJobDTO> & {
		status: DocumentExtractionStatus;
	},
): DocumentExtractionJobDTO {
	return {
		id: "job-1",
		sourceArtifactId: "doc-1",
		normalizedArtifactId: null,
		intakeRoute: "mineru",
		fileName: "Budget.pdf",
		attemptCount: 1,
		maxAttempts: 3,
		retryable: false,
		cancelable: false,
		error: null,
		createdAt: 1_000_000_000_000,
		updatedAt: 1_000_000_000_000,
		startedAt: null,
		legacy: false,
		...overrides,
	};
}

const { prewarmDocumentPreviewMock } = vi.hoisted(() => ({
	prewarmDocumentPreviewMock: vi.fn(),
}));

vi.mock("$lib/client/document-preview-prewarm", () => ({
	prewarmDocumentPreview: prewarmDocumentPreviewMock,
}));

function makeDocument(
	overrides: Partial<KnowledgeDocumentItem> = {},
): KnowledgeDocumentItem {
	const id = overrides.id ?? "doc-1";
	const displayArtifactId = overrides.displayArtifactId ?? id;
	const hasPromptOverride = Object.hasOwn(overrides, "promptArtifactId");
	const promptArtifactId = hasPromptOverride
		? (overrides.promptArtifactId ?? `${displayArtifactId}-prompt`)
		: `${displayArtifactId}-prompt`;
	const familyArtifactIds =
		overrides.familyArtifactIds ??
		[displayArtifactId, ...(promptArtifactId ? [promptArtifactId] : [])].filter(
			Boolean,
		);
	const hasDocumentOriginOverride = Object.hasOwn(overrides, "documentOrigin");

	return {
		id,
		type: overrides.type ?? "source_document",
		displayArtifactId,
		promptArtifactId: promptArtifactId,
		familyArtifactIds,
		name: overrides.name ?? "Budget.pdf",
		mimeType: overrides.mimeType ?? "application/pdf",
		sizeBytes: overrides.sizeBytes ?? 1024,
		conversationId: overrides.conversationId ?? null,
		summary: overrides.summary ?? null,
		normalizedAvailable: overrides.normalizedAvailable ?? false,
		documentOrigin: hasDocumentOriginOverride
			? overrides.documentOrigin
			: "uploaded",
		createdAt: overrides.createdAt ?? 1_000_000_000_000,
		updatedAt: overrides.updatedAt ?? overrides.createdAt ?? 1_000_000_000_000,
		...(Object.hasOwn(overrides, "documentFamilyId") && {
			documentFamilyId: overrides.documentFamilyId,
		}),
		...(Object.hasOwn(overrides, "documentFamilyStatus") && {
			documentFamilyStatus: overrides.documentFamilyStatus,
		}),
		...(Object.hasOwn(overrides, "documentLabel") && {
			documentLabel: overrides.documentLabel,
		}),
		...(Object.hasOwn(overrides, "documentRole") && {
			documentRole: overrides.documentRole,
		}),
		...(Object.hasOwn(overrides, "versionNumber") && {
			versionNumber: overrides.versionNumber,
		}),
		...(Object.hasOwn(overrides, "isOriginal") && {
			isOriginal: overrides.isOriginal,
		}),
		...(Object.hasOwn(overrides, "originConversationId") && {
			originConversationId: overrides.originConversationId,
		}),
		...(Object.hasOwn(overrides, "originAssistantMessageId") && {
			originAssistantMessageId: overrides.originAssistantMessageId,
		}),
		...(Object.hasOwn(overrides, "sourceChatFileId") && {
			sourceChatFileId: overrides.sourceChatFileId,
		}),
		...(Object.hasOwn(overrides, "extraction") && {
			extraction: overrides.extraction,
		}),
		...(Object.hasOwn(overrides, "extractionProducer") && {
			extractionProducer: overrides.extractionProducer,
		}),
		...(Object.hasOwn(overrides, "extractionTier") && {
			extractionTier: overrides.extractionTier,
		}),
		...(Object.hasOwn(overrides, "kind") && {
			kind: overrides.kind,
		}),
		...(Object.hasOwn(overrides, "artifactVersionNumber") && {
			artifactVersionNumber: overrides.artifactVersionNumber,
		}),
		...(Object.hasOwn(overrides, "lastAuthor") && {
			lastAuthor: overrides.lastAuthor,
		}),
		...(Object.hasOwn(overrides, "lastKind") && {
			lastKind: overrides.lastKind,
		}),
	};
}

/** A Document/App/Canvas/Slides artifact-family row (Feature 2, ADR-0066) —
 *  `mapArtifactFamilyRow`'s own shape: no family pairing, no normalised
 *  version, size/mimeType always null. */
function makeArtifactDocument(
	overrides: Partial<KnowledgeDocumentItem> & { id: string; name: string },
): KnowledgeDocumentItem {
	return makeDocument({
		type: "artifact",
		mimeType: null,
		sizeBytes: null,
		promptArtifactId: null,
		normalizedAvailable: false,
		documentOrigin: undefined,
		familyArtifactIds: [overrides.displayArtifactId ?? overrides.id],
		...overrides,
	});
}

const mockUploadedDocument = makeDocument({
	id: "doc-1",
	name: "Budget.pdf",
	type: "source_document",
	mimeType: "application/pdf",
	sizeBytes: 1024 * 1024 * 2.5,
	createdAt: Date.now() - 86400000,
});

const mockGeneratedDocument = makeDocument({
	id: "doc-2",
	name: "Report.docx",
	type: "generated_output",
	mimeType:
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	sizeBytes: 512 * 1024,
	createdAt: Date.now() - 172800000,
	conversationId: "conv-1",
	documentOrigin: "generated",
	displayArtifactId: "doc-2",
	promptArtifactId: "doc-2",
	familyArtifactIds: ["doc-1", "doc-2"],
});

const mockDocuments = [
	mockUploadedDocument,
	mockGeneratedDocument,
	makeDocument({
		id: "doc-3",
		name: "Analysis.xlsx",
		type: "source_document",
		mimeType:
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		sizeBytes: 1024 * 1024,
		createdAt: Date.now() - 259200000,
	}),
	makeDocument({
		id: "doc-4",
		name: "Summary.txt",
		type: "generated_output",
		mimeType: "text/plain",
		sizeBytes: 1024,
		createdAt: Date.now() - 345600000,
		conversationId: "conv-2",
		documentOrigin: "generated",
		displayArtifactId: "doc-4",
		promptArtifactId: "doc-4",
		familyArtifactIds: ["doc-2", "doc-4"],
	}),
];

const manyDocuments = Array.from({ length: 150 }, (_, i) => ({
	...makeDocument({
		id: `doc-${i}`,
		name: `File-${i}.pdf`,
		type: i % 2 === 0 ? "source_document" : "generated_output",
		mimeType: "application/pdf",
		sizeBytes: 1024,
		createdAt: Date.now() - i * 1000,
	}),
}));

describe("DocumentsList", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		clearToasts();
	});

	describe("Empty State", () => {
		it("renders empty state when no documents provided", () => {
			render(DocumentsList, {
				props: {
					documents: [],
				},
			});

			expect(screen.getByText("No documents")).toBeInTheDocument();
			expect(
				screen.getByText(/upload or generate documents/i),
			).toBeInTheDocument();
		});

		it("opens the file picker from the Upload button in an empty library", async () => {
			render(DocumentsList, {
				props: {
					documents: [],
					onUpload: vi.fn(),
				},
			});

			const fileInput = screen.getByTestId("file-input") as HTMLInputElement;
			const clickSpy = vi.spyOn(fileInput, "click");

			const upload = screen.getByRole("button", { name: "Upload" });
			await fireEvent.click(upload);

			expect(clickSpy).toHaveBeenCalledTimes(1);
		});

		it("renders empty state message when search has no matches", async () => {
			render(DocumentsList, {
				props: {
					documents: [mockGeneratedDocument],
				},
			});

			const searchInput = screen.getByRole("searchbox", {
				name: /search documents/i,
			});
			await fireEvent.input(searchInput, { target: { value: "no-hit-query" } });

			expect(screen.getByText(/no matching documents/i)).toBeInTheDocument();
		});
	});

	describe("Upload Interactions", () => {
		it("accepts mobile image formats including HEIC/HEIF in the file input", () => {
			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload: vi.fn(),
				},
			});

			const fileInput = screen.getByTestId("file-input") as HTMLInputElement;
			expect(fileInput.getAttribute("accept")).toContain(".heic");
			expect(fileInput.getAttribute("accept")).toContain(".heif");
			// `.avif` no longer offered (phase5-6 follow-up): MinerU 4.0.4
			// permanently refuses it, so the registry moved it to `reject` and it
			// dropped off both surfaces' accept strings.
			expect(fileInput.getAttribute("accept")).not.toContain(".avif");
		});

		it("supports drag and drop uploads when documents already exist", async () => {
			const onUpload = vi.fn().mockResolvedValue(undefined);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const file = new File(["hello"], "new-upload.pdf", {
				type: "application/pdf",
			});

			await fireEvent.dragEnter(dropSurface, {
				dataTransfer: {
					types: ["Files"],
				},
			});

			expect(screen.getByTestId("drop-zone-overlay")).toBeInTheDocument();

			await fireEvent.drop(dropSurface, {
				dataTransfer: {
					files: [file],
					types: ["Files"],
				},
			});

			expect(onUpload).toHaveBeenCalledTimes(1);
			expect(onUpload).toHaveBeenCalledWith([
				expect.objectContaining({ name: "new-upload.pdf" }),
			]);
		});

		it("shows the shared Spinner primitive, not a bespoke CSS ring, while an upload is in flight", async () => {
			let resolveUpload!: () => void;
			const onUpload = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						resolveUpload = resolve;
					}),
			);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const file = new File(["hello"], "new-upload.pdf", {
				type: "application/pdf",
			});

			await fireEvent.drop(dropSurface, {
				dataTransfer: { files: [file], types: ["Files"] },
			});

			const uploadButton = screen.getByRole("button", { name: "Upload" });
			expect(
				uploadButton.querySelector('[data-testid="spinner"]'),
			).not.toBeNull();
			// Regression guard: the earlier bespoke CSS-ring spinner must not come back.
			expect(uploadButton.querySelector(".upload-spinner")).toBeNull();

			resolveUpload();
			await waitFor(() => {
				expect(
					uploadButton.querySelector('[data-testid="spinner"]'),
				).toBeNull();
			});
		});

		it("surfaces an error and does not upload when dropping only unsupported files", async () => {
			const onUpload = vi.fn().mockResolvedValue(undefined);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const zip = new File(["data"], "archive.zip", {
				type: "application/zip",
			});

			await fireEvent.drop(dropSurface, {
				dataTransfer: { files: [zip], types: ["Files"] },
			});

			expect(onUpload).not.toHaveBeenCalled();
			const errorToast = get(toasts).at(-1)?.message;
			// Phase 5 P5-C: a drop refused for ONE reason now says that reason
			// and what to do about it, instead of the generic "not a supported
			// type" — which told a user holding a .zip nothing they could act on.
			// It is the same sentence the upload endpoint would have answered
			// with, so forcing the file through the picker reads identically.
			expect(errorToast).toMatch(/unpack it and upload the files inside/i);
		});

		it("keeps the generic line when a drop is refused for several reasons", async () => {
			const onUpload = vi.fn().mockResolvedValue(undefined);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const zip = new File(["data"], "archive.zip", {
				type: "application/zip",
			});
			const movie = new File(["data"], "clip.mp4", { type: "video/mp4" });

			await fireEvent.drop(dropSurface, {
				dataTransfer: { files: [zip, movie], types: ["Files"] },
			});

			expect(onUpload).not.toHaveBeenCalled();
			// Two different reasons, so there is no single remedy to offer;
			// presenting one file's problem as the batch's would be worse than
			// saying less.
			const errorToast = get(toasts).at(-1)?.message;
			expect(errorToast).toMatch(/supported type/i);
		});

		it("names the reason for a batch that shares one", async () => {
			const onUpload = vi.fn().mockResolvedValue(undefined);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const files = [
				new File(["data"], "one.mp4", { type: "video/mp4" }),
				new File(["data"], "two.mp4", { type: "video/mp4" }),
			];

			await fireEvent.drop(dropSurface, {
				dataTransfer: { files, types: ["Files"] },
			});

			expect(onUpload).not.toHaveBeenCalled();
			const errorToast = get(toasts).at(-1)?.message;
			expect(errorToast).toMatch(/upload a document or an image instead/i);
		});

		it("skips oversized files but still uploads the valid ones in a mixed drop", async () => {
			const onUpload = vi.fn().mockResolvedValue(undefined);

			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					onUpload,
				},
			});

			const dropSurface = screen.getByRole("region", {
				name: /documents/i,
			});
			const validPdf = new File(["hello"], "ok.pdf", {
				type: "application/pdf",
			});
			const huge = new File([new Uint8Array(101 * 1024 * 1024)], "huge.pdf", {
				type: "application/pdf",
			});
			Object.defineProperty(huge, "size", {
				value: 101 * 1024 * 1024,
			});

			await fireEvent.drop(dropSurface, {
				dataTransfer: { files: [validPdf, huge], types: ["Files"] },
			});

			// The valid file is still uploaded; the oversized one is skipped.
			expect(onUpload).toHaveBeenCalledTimes(1);
			expect(onUpload).toHaveBeenCalledWith([validPdf]);

			const errorToast = get(toasts).at(-1)?.message;
			expect(errorToast).toMatch(/larger than/i);
		});
	});

	describe("List Rendering", () => {
		it("exposes compact mobile row semantics with selection, metadata, and row actions", async () => {
			const onSelect = vi.fn();
			const onDownload = vi.fn();
			const onDelete = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onSelect,
					onDownload,
					onDelete,
				},
			});

			const budgetRow = screen.getByText("Budget.pdf").closest("tr");
			expect.assert(budgetRow !== null);
			expect(budgetRow).toHaveClass("document-list-item");
			expect(
				budgetRow?.querySelector('[data-mobile-label="Type"]'),
			).not.toBeNull();
			expect(
				budgetRow?.querySelector('[data-mobile-label="Size"]'),
			).not.toBeNull();
			expect(
				budgetRow?.querySelector('[data-mobile-label="Date"]'),
			).not.toBeNull();
			expect(budgetRow).toHaveTextContent("PDF");
			expect(budgetRow).toHaveTextContent("2.5 MB");

			const selectCheckbox = screen.getByRole("checkbox", {
				name: /select budget\.pdf/i,
			});
			await fireEvent.click(selectCheckbox);
			expect(budgetRow).toHaveClass("selected");

			await fireEvent.click(budgetRow);
			expect(onSelect).toHaveBeenCalledWith(
				expect.objectContaining({ id: "doc-1" }),
			);

			const rowButtons = budgetRow.querySelectorAll("button");
			await fireEvent.click(rowButtons[0]);
			expect(onDownload).toHaveBeenCalledWith("doc-1");
			await fireEvent.click(rowButtons[1]);
			expect(onDelete).toHaveBeenCalledWith("doc-1");
		});

		it("renders list of documents with correct columns", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			expect(screen.getByRole("button", { name: /name/i })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /type/i })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /size/i })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /date/i })).toBeInTheDocument();
			expect(
				screen.getByRole("columnheader", { name: /actions/i }),
			).toBeInTheDocument();
		});

		it("renders document names correctly", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			expect(screen.getByText("Budget.pdf")).toBeInTheDocument();
			expect(screen.getByText("Report.docx")).toBeInTheDocument();
			expect(screen.getByText("Analysis.xlsx")).toBeInTheDocument();
			expect(screen.getByText("Summary.txt")).toBeInTheDocument();
		});

		it("renders type badges correctly", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			expect(screen.getAllByText(/PDF|XLSX/i).length).toBeGreaterThan(0);
			expect(screen.getAllByText(/generated/i).length).toBeGreaterThan(0);
		});

		it("renders Skill Notes as a distinct type badge", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "note-1",
							name: "Research notes",
							type: "skill_note",
							documentOrigin: "skill_note",
							mimeType: "text/markdown",
							sizeBytes: 1024,
							createdAt: Date.now(),
							displayArtifactId: "note-1",
							promptArtifactId: "note-1",
							familyArtifactIds: ["note-1"],
							conversationId: null,
						}),
					],
				},
			});

			expect(screen.getAllByText("Skill Note")[0]).toBeInTheDocument();
		});

		it("renders file sizes in human-readable format", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			expect(screen.getAllByText("2.5 MB")[0]).toBeInTheDocument();
			expect(screen.getAllByText("512 KB")[0]).toBeInTheDocument();
			expect(screen.getAllByText("1 MB")[0]).toBeInTheDocument();
			expect(screen.getAllByText("1 KB")[0]).toBeInTheDocument();
		});

		it("renders formatted dates", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			const dateCells = screen.getAllByRole("cell").filter((cell) => {
				const text = cell.textContent || "";
				return (
					/\d{1,2}/.test(text) &&
					(text.includes(",") || text.includes("/") || text.includes("-"))
				);
			});

			expect(dateCells.length).toBeGreaterThan(0);
		});

		it("renders file icons based on mime type", () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			const icons = screen.getAllByTestId("file-icon");
			expect(icons.length).toBe(mockDocuments.length);
		});
	});

	describe("Search And Sorting", () => {
		it("filters documents by search query", async () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			const searchInput = screen.getByRole("searchbox", {
				name: /search documents/i,
			});
			await fireEvent.input(searchInput, { target: { value: "report" } });

			expect(screen.getByText("Report.docx")).toBeInTheDocument();
			expect(screen.queryByText("Budget.pdf")).toBeNull();
			expect(screen.queryByText("Analysis.xlsx")).toBeNull();
		});

		it("sorts by name when name header is clicked", async () => {
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
				},
			});

			const nameSortButton = screen.getByRole("button", { name: /name/i });
			await fireEvent.click(nameSortButton);

			const rows = screen.getAllByRole("row").slice(1);
			expect(rows[0]?.textContent).toContain("Analysis.xlsx");
			expect(rows[1]?.textContent).toContain("Budget.pdf");
		});

		it("uses extension fallback for icon mapping when mime type is missing", () => {
			const docsWithMissingMime = [
				...mockDocuments,
				makeDocument({
					id: "doc-ext-fallback",
					name: "Deck.pptx",
					type: "source_document",
					mimeType: null,
					sizeBytes: 1024,
					createdAt: Date.now(),
				}),
			];

			render(DocumentsList, {
				props: {
					documents: docsWithMissingMime,
				},
			});

			const deckRow = screen.getByText("Deck.pptx").closest("tr");
			expect(deckRow).not.toBeNull();
			const iconCell = deckRow?.querySelector('[data-testid="file-icon"]');
			expect(iconCell).not.toBeNull();
			expect(iconCell?.textContent?.trim().length ?? 0).toBe(0);
			expect(iconCell?.innerHTML.length ?? 0).toBeGreaterThan(20);
		});
	});

	it("keeps the toolbar usable while a server request is running", () => {
		const { container } = render(DocumentsList, {
			props: { documents: mockDocuments, loading: true },
		});
		expect(container.querySelector(".documents-list")).toHaveAttribute(
			"aria-busy",
			"true",
		);
		expect(
			screen.getByRole("searchbox", { name: "Search documents" }),
		).toBeEnabled();
		expect(screen.getByTestId("documents-filter")).toBeEnabled();
	});

	describe("Show more", () => {
		it("adds another batch without replacing the rows already visible", async () => {
			const onPageChange = vi.fn();
			const { rerender } = render(DocumentsList, {
				props: { documents: manyDocuments, paginationLimit: 20, onPageChange },
			});
			const initialRows = screen.getAllByRole("row").slice(1);
			expect(initialRows).toHaveLength(20);
			await fireEvent.click(screen.getByRole("button", { name: /^Show more/ }));
			expect(onPageChange).toHaveBeenCalledWith(2);
			await rerender({ currentPage: 2 });
			const expandedRows = screen.getAllByRole("row").slice(1);
			expect(expandedRows).toHaveLength(40);
			expect(expandedRows.slice(0, 20)).toEqual(initialRows);
		});
	});

	describe("Click Events", () => {
		it("prewarms a document preview on intent without selecting until click", async () => {
			const onSelect = vi.fn();
			const document = makeDocument({
				...mockUploadedDocument,
				displayArtifactId: "display-artifact-1",
				sizeBytes: 1024,
			});

			render(DocumentsList, {
				props: {
					documents: [document],
					onSelect,
				},
			});

			const row = screen.getByText("Budget.pdf").closest("tr");
			expect.assert(row !== null);

			await fireEvent.pointerEnter(row);
			await fireEvent.focus(row);
			await fireEvent.touchStart(row);

			expect(prewarmDocumentPreviewMock).toHaveBeenCalledTimes(2);
			expect(prewarmDocumentPreviewMock).toHaveBeenCalledWith(document);
			expect(onSelect).not.toHaveBeenCalled();

			await fireEvent.click(row);
			expect(onSelect).toHaveBeenCalledWith(document);
		});

		it("emits select event with document data when row is clicked", async () => {
			const onSelect = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onSelect,
				},
			});

			const row = screen.getByText("Budget.pdf").closest("tr");
			expect.assert(row !== null);
			await fireEvent.click(row);

			expect(onSelect).toHaveBeenCalledWith(
				expect.objectContaining({
					id: "doc-1",
					name: "Budget.pdf",
					type: "source_document",
				}),
			);
		});

		it("emits select event for generated documents", async () => {
			const onSelect = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onSelect,
				},
			});

			const row = screen.getByText("Report.docx").closest("tr");
			expect.assert(row !== null);
			await fireEvent.click(row);

			expect(onSelect).toHaveBeenCalledWith(
				expect.objectContaining({
					id: "doc-2",
					name: "Report.docx",
					type: "generated_output",
				}),
			);
		});
	});

	describe("Delete Events", () => {
		it("emits delete event with correct document ID when delete button clicked", async () => {
			const onDelete = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onDelete,
				},
			});

			const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
			await fireEvent.click(deleteButtons[0]);

			expect(onDelete).toHaveBeenCalledWith("doc-1");
		});

		it("emits delete event for generated documents", async () => {
			const onDelete = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onDelete,
				},
			});

			const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
			await fireEvent.click(deleteButtons[1]);

			expect(onDelete).toHaveBeenCalledWith("doc-2");
		});

		it("prevents row click when delete button is clicked", async () => {
			const onSelect = vi.fn();
			const onDelete = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onSelect,
					onDelete,
				},
			});

			const deleteButton = screen.getAllByRole("button", {
				name: /delete/i,
			})[0];
			await fireEvent.click(deleteButton);

			expect(onSelect).not.toHaveBeenCalled();
			expect(onDelete).toHaveBeenCalledWith("doc-1");
		});
	});

	describe("Download Events", () => {
		it("emits download event with correct document ID when download button clicked", async () => {
			const onDownload = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onDownload,
				},
			});

			const downloadButtons = screen.getAllByRole("button", {
				name: /download/i,
			});
			await fireEvent.click(downloadButtons[0]);

			expect(onDownload).toHaveBeenCalledWith("doc-1");
		});

		it("emits download event for generated documents", async () => {
			const onDownload = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onDownload,
				},
			});

			const downloadButtons = screen.getAllByRole("button", {
				name: /download/i,
			});
			await fireEvent.click(downloadButtons[1]);

			expect(onDownload).toHaveBeenCalledWith("doc-2");
		});

		it("prevents row click when download button is clicked", async () => {
			const onSelect = vi.fn();
			const onDownload = vi.fn();

			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onSelect,
					onDownload,
				},
			});

			const downloadButton = screen.getAllByRole("button", {
				name: /download/i,
			})[0];
			await fireEvent.click(downloadButton);

			expect(onSelect).not.toHaveBeenCalled();
			expect(onDownload).toHaveBeenCalledWith("doc-1");
		});
	});

	describe("Normalized Document Filtering", () => {
		it("hides normalized_document type items from the document list", () => {
			render(DocumentsList, {
				props: {
					documents: [
						mockUploadedDocument,
						makeDocument({
							id: "norm-1",
							name: "Budget.md",
							type: "normalized_document",
							displayArtifactId: "norm-1",
							promptArtifactId: "norm-1",
							familyArtifactIds: ["doc-1", "norm-1"],
							mimeType: "text/markdown",
							sizeBytes: 1024,
							createdAt: Date.now(),
							normalizedAvailable: true,
							documentOrigin: undefined,
						}),
					],
				},
			});

			// The source document should still be visible
			expect(screen.getByText("Budget.pdf")).toBeInTheDocument();
			// The normalized .md file should NOT be shown as a standalone row
			expect(screen.queryByText("Budget.md")).toBeNull();
		});

		it("shows expand toggle on rows where normalizedAvailable is true", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							...mockUploadedDocument,
							normalizedAvailable: true,
							promptArtifactId: "prompt-1",
						}),
					],
				},
			});

			expect(
				screen.getByRole("button", { name: /what the ai sees/i }),
			).toBeInTheDocument();
		});

		it("does not show expand toggle when normalizedAvailable is false", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							...mockUploadedDocument,
							normalizedAvailable: false,
							promptArtifactId: null,
						}),
					],
				},
			});

			expect(
				screen.queryByRole("button", { name: /what the ai sees/i }),
			).toBeNull();
			expect(
				screen.queryByRole("button", { name: /hide ai version/i }),
			).toBeNull();
		});

		it("fetches and displays the AI-facing prompt artifact on demand", async () => {
			const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
				new Response(
					JSON.stringify({
						artifact: { contentText: "AI-facing normalized markdown text" },
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			);

			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							...mockUploadedDocument,
							normalizedAvailable: true,
							promptArtifactId: "prompt-1",
						}),
					],
				},
			});

			expect(screen.getByText("Budget.pdf")).toBeInTheDocument();
			const toggleButton = screen.getByRole("button", {
				name: /what the ai sees/i,
			});
			await fireEvent.click(toggleButton);

			expect(
				await screen.findByText("AI-facing normalized markdown text"),
			).toBeInTheDocument();
			expect(screen.getByText(/what the ai sees/i)).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /hide ai version/i }),
			).toBeInTheDocument();
			expect(fetchMock).toHaveBeenCalledWith("/api/knowledge/prompt-1", {
				signal: expect.any(AbortSignal),
			});
			fetchMock.mockRestore();
		});

		it("renders normalized rows with a terracotta Eye button titled 'What the AI sees'", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							...mockUploadedDocument,
							normalizedAvailable: true,
							promptArtifactId: "prompt-1",
						}),
					],
				},
			});

			const button = screen.getByTestId("what-ai-sees-button");
			expect(button).toBeInTheDocument();
			expect(button).toHaveAttribute("title", "What the AI sees");
			expect(button).toHaveAttribute("aria-label", "What the AI sees");
			// Eye icon (terracotta) present, Bot icon absent
			expect(button.querySelector("svg.lucide-eye")).not.toBeNull();
			expect(button.querySelector("svg.lucide-bot")).toBeNull();
		});

		it("shows the new heading and explainer in the expanded AI-view panel", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValue(
				new Response(
					JSON.stringify({
						artifact: { contentText: "AI-facing normalized markdown text" },
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			);

			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							...mockUploadedDocument,
							normalizedAvailable: true,
							promptArtifactId: "prompt-1",
						}),
					],
				},
			});

			const toggleButton = screen.getByTestId("what-ai-sees-button");
			await fireEvent.click(toggleButton);

			// New heading "What the AI sees" replaces "AI-facing version"
			expect(await screen.findByText("What the AI sees")).toBeInTheDocument();
			// Explainer line present
			expect(
				screen.getByText(/reads this normalized text instead of the raw file/i),
			).toBeInTheDocument();
		});

		it("shows no type badge for normalized documents with null documentOrigin", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-norm",
							name: "Normalized report.md",
							type: "normalized_document",
							displayArtifactId: "doc-norm",
							promptArtifactId: "doc-norm",
							familyArtifactIds: ["doc-norm"],
							mimeType: "text/markdown",
							sizeBytes: 1024,
							createdAt: Date.now(),
							normalizedAvailable: true,
							documentOrigin: undefined,
						}),
					],
				},
			});

			// The row shouldn't appear at all since normalized_document are filtered
			expect(screen.queryByText("Normalized report.md")).toBeNull();
		});
	});

	describe("Bulk Action Bar", () => {
		async function openBulkActionBar() {
			const onBulkDelete = vi.fn();
			render(DocumentsList, {
				props: {
					documents: mockDocuments,
					onBulkDelete,
				},
			});

			const selectCheckbox = screen.getByRole("checkbox", {
				name: /select budget\.pdf/i,
			});
			await fireEvent.click(selectCheckbox);

			return { onBulkDelete };
		}

		it("renders the bulk-delete button with the exact label and no stray ellipsis", async () => {
			await openBulkActionBar();

			const deleteButton = screen.getByRole("button", {
				name: /delete selected/i,
			});
			expect(deleteButton.textContent?.trim()).toBe("Delete Selected");
			// No leftover "..." text node before the label.
			expect(deleteButton.textContent).not.toContain("...");
		});

		it("shows a 'Select all (N)' control in the bulk bar that selects all on the page", async () => {
			const { onBulkDelete } = await openBulkActionBar();

			// "N" equals the current page count (all four mock documents).
			const selectAllButton = screen.getByRole("button", {
				name: /select all \(4\)/i,
			});
			expect(selectAllButton).toBeInTheDocument();

			await fireEvent.click(selectAllButton);

			// Now the per-row checkbox count: every row should be selected,
			// and the bulk bar should report 4 selected.
			expect(
				screen.getByText((content) => content.includes("4 selected")),
			).toBeInTheDocument();

			// Bulk delete should receive all four document ids.
			const deleteButton = screen.getByRole("button", {
				name: /delete selected/i,
			});
			await fireEvent.click(deleteButton);
			expect(onBulkDelete).toHaveBeenCalledWith(
				expect.arrayContaining(["doc-1", "doc-2", "doc-3", "doc-4"]),
			);
		});
	});

	describe("version and status columns", () => {
		it("gives version and status columns of their own, in the approved order", () => {
			render(DocumentsList, {
				props: {
					documents: [makeDocument({ id: "doc-1", name: "report.pdf" })],
				},
			});

			const headers = Array.from(
				document.querySelectorAll(".documents-table thead th"),
			).map((th) => th.textContent?.trim().replace(/[↕↑↓]/g, "").trim());
			// Two blank leading columns: selection and the file glyph.
			expect(headers.slice(2)).toEqual([
				"Name",
				"Version",
				"Type",
				"Status",
				"Size",
				"Date",
				"Actions",
			]);
		});

		it("keeps every file name starting at the same place", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "atlas-2026-09.pdf",
							documentFamilyId: "family-1",
							versionNumber: 3,
						}),
						makeDocument({
							id: "doc-2",
							name: "invoice.pdf",
							documentFamilyId: "family-2",
							isOriginal: true,
							versionNumber: 1,
						}),
					],
				},
			});

			// The visible name line carries the name and nothing else; the badges
			// that used to bracket it now live in their own columns (the
			// mobile-only meta strip below the name keeps a copy for narrow
			// screens, where there are no columns to put them in).
			for (const line of document.querySelectorAll(
				".col-name .document-name",
			)) {
				expect(line.querySelector(".version-badge")).toBeNull();
				expect(line.querySelector(".original-badge")).toBeNull();
				expect(line.querySelector(".historical-badge")).toBeNull();
			}
			expect(
				document.querySelector(".col-version .version-badge")?.textContent,
			).toBe("v3");
		});

		it("shows Current for a live family member and Historical for a superseded one", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "current.pdf",
							documentFamilyId: "family-1",
							documentFamilyStatus: "active",
							versionNumber: 2,
						}),
						makeDocument({
							id: "doc-2",
							name: "old.pdf",
							documentFamilyId: "family-1",
							documentFamilyStatus: "historical",
							versionNumber: 1,
						}),
					],
				},
			});

			const statuses = Array.from(
				document.querySelectorAll(".documents-table tbody .col-status"),
			).map((cell) => cell.textContent?.trim());
			expect(statuses).toEqual(["Current", "Historical"]);
		});

		it("leaves Status blank when the document has no version family", () => {
			render(DocumentsList, {
				props: {
					documents: [makeDocument({ id: "doc-1", name: "audit.csv" })],
				},
			});

			const status = document.querySelector(
				".documents-table tbody .col-status",
			);
			// An unversioned upload is neither current nor historical.
			expect(status?.textContent?.trim()).toBe("\u2014");
			expect(status?.querySelector(".status-badge")).toBeNull();
			expect(status?.querySelector(".historical-badge")).toBeNull();
		});

		it("leaves Version blank for a version number with no family", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({ id: "doc-1", name: "stray.pdf", versionNumber: 4 }),
					],
				},
			});

			const version = document.querySelector(
				".documents-table tbody .col-version",
			);
			expect(version?.textContent?.trim()).toBe("\u2014");
		});
	});

	// Slice 7 (Feature 2, ADR-0066): a Document/App/Canvas/Slides row
	// (`type: "artifact"`, `KnowledgeDocumentItem.kind`) joins the same table.
	describe("artifact-family rows (kind-bearing)", () => {
		it("lists an image row with the Image icon and the kind label Image", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-img-1",
							displayArtifactId: "art-img-1",
							name: "Harbour at dusk",
							kind: "image",
						}),
					],
				},
			});

			const typeCell = document.querySelector(
				".documents-table tbody .col-type",
			);
			expect(typeCell?.textContent?.trim()).toBe("Image");
			const row = screen.getByText("Harbour at dusk").closest("tr");
			expect(row?.querySelector("svg")?.getAttribute("class")).toContain(
				"lucide-image",
			);
		});

		it("lists a video row with the Video icon and the kind label Video", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-vid-1",
							displayArtifactId: "art-vid-1",
							name: "Harbour at dusk",
							kind: "video",
						}),
					],
				},
			});

			const typeCell = document.querySelector(
				".documents-table tbody .col-type",
			);
			expect(typeCell?.textContent?.trim()).toBe("Video");
			const row = screen.getByText("Harbour at dusk").closest("tr");
			expect(row?.querySelector("svg")?.getAttribute("class")).toContain(
				"lucide-film",
			);
		});

		it("shows the kind pill, and says what changed last in the Version cell instead of a number (ruling 76, A1)", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-canvas-1",
							displayArtifactId: "art-canvas-1",
							name: "Vienna trip board",
							kind: "canvas",
							artifactVersionNumber: 7,
							updatedAt: Date.now() - 2 * 60 * 1000,
							lastAuthor: "alfy",
							lastKind: "alfy_edit",
						}),
					],
				},
			});

			const typeCell = document.querySelector(
				".documents-table tbody .col-type",
			);
			expect(typeCell?.textContent?.trim()).toBe("Canvas");
			const versionCell = document.querySelector(
				".documents-table tbody .col-version",
			);
			// What happened and when, as the header's history button says it.
			expect(versionCell?.textContent).toContain("Changed by Alfy");
			expect(versionCell?.textContent).toContain("2 min ago");
			// Never the artifact's number, and never the extraction family's.
			expect(versionCell?.textContent).not.toMatch(/\bv\d/);
			expect(versionCell?.querySelector(".version-badge")).toBeNull();
		});

		it("names the author alone when the server did not say what the last change was, and the reader's own edit as theirs", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-doc-9",
							displayArtifactId: "art-doc-9",
							name: "Saturday plan",
							kind: "document",
							artifactVersionNumber: 4,
							updatedAt: Date.now() - 5 * 60 * 1000,
							lastAuthor: "user",
							lastKind: "user_edit",
						}),
						makeArtifactDocument({
							id: "art-doc-10",
							displayArtifactId: "art-doc-10",
							name: "Sunday plan",
							kind: "document",
							artifactVersionNumber: 2,
							updatedAt: Date.now() - 5 * 60 * 1000,
						}),
					],
				},
			});

			const cells = [
				...document.querySelectorAll(".documents-table tbody .col-version"),
			].map((cell) => cell.textContent ?? "");
			expect(cells[0]).toContain("Edited by you");
			// With neither author nor kind: plain "Edited", still with its time.
			expect(cells[1]).toContain("Edited");
			expect(cells[1]).not.toContain("by you");
			expect(cells[1]).toContain("5 min ago");
		});

		it("renders an em dash for Version when the artifact has no version written yet", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-doc-1",
							displayArtifactId: "art-doc-1",
							name: "Saturday plan",
							kind: "document",
							artifactVersionNumber: null,
						}),
					],
				},
			});

			const versionCell = document.querySelector(
				".documents-table tbody .col-version",
			);
			expect(versionCell?.textContent?.trim()).toBe("\u2014");
		});

		it("shows the same kind pill and the last change on the mobile meta line", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-app-1",
							displayArtifactId: "art-app-1",
							name: "Trip cost splitter",
							kind: "app",
							artifactVersionNumber: 3,
							updatedAt: Date.now() - 3 * 60 * 60 * 1000,
							lastAuthor: "alfy",
							lastKind: "app_rebuilt",
						}),
					],
				},
			});

			const meta = document.querySelector(".mobile-document-meta");
			expect(meta?.querySelector(".type-badge")?.textContent?.trim()).toBe(
				"App",
			);
			expect(meta?.querySelector(".moment-chip")?.textContent?.trim()).toBe(
				"Rebuilt by Alfy · 3 h ago",
			);
			expect(meta?.querySelector(".version-badge")).toBeNull();
		});

		it("offers only Delete in a shelved Slides row's Actions column \u2014 no What AI sees, no Download", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-slides-1",
							displayArtifactId: "art-slides-1",
							name: "Trip recap",
							kind: "slides",
							artifactVersionNumber: 2,
						}),
					],
					onDownload: vi.fn(),
				},
			});

			const actions = document.querySelector(
				".documents-table tbody .col-actions",
			);
			expect(
				actions?.querySelector('[data-testid="what-ai-sees-button"]'),
			).toBeNull();
			expect(
				actions?.querySelector('[data-testid="what-ai-sees-disabled"]'),
			).toBeNull();
			expect(actions?.querySelector('[aria-label*="Download" i]')).toBeNull();
			expect(
				screen.getByRole("button", { name: /delete/i }),
			).toBeInTheDocument();
		});

		it("still renders every existing row's Type/Version/Actions unchanged (byte-identical guard)", () => {
			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument, mockGeneratedDocument],
					onDownload: vi.fn(),
				},
			});

			const actionsCells = document.querySelectorAll(
				".documents-table tbody .col-actions",
			);
			for (const cell of actionsCells) {
				expect(cell.querySelector('[aria-label*="Download" i]')).not.toBeNull();
			}
		});
	});

	// Friction audit F23: a Document, a Canvas and an App had a trash can and
	// nothing else. They open by a button of their own, and the kinds with a file to
	// hand over download it as the panel's Download does.
	describe("a Document's, a Canvas's and an App's row actions", () => {
		it("a Document row has Open and a Download menu of its three formats; a choice reports the format and closes the menu", async () => {
			const onSelect = vi.fn();
			const onDownloadArtifact = vi.fn().mockResolvedValue(undefined);
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-doc-1",
							displayArtifactId: "art-doc-1",
							name: "Trip plan",
							kind: "document",
							artifactVersionNumber: 2,
						}),
					],
					onSelect,
					onDownloadArtifact,
				},
			});

			await fireEvent.click(
				screen.getByRole("button", { name: "Open Trip plan" }),
			);
			expect(onSelect).toHaveBeenCalledWith(
				expect.objectContaining({ id: "art-doc-1" }),
			);

			await fireEvent.click(
				screen.getByRole("button", { name: "Download Trip plan" }),
			);
			const menu = screen.getByRole("menu");
			expect(
				within(menu)
					.getAllByRole("menuitem")
					.map((item) => item.textContent?.trim()),
			).toEqual(["PDF", "Word", "Markdown"]);

			await fireEvent.click(
				within(menu).getByRole("menuitem", { name: "Word" }),
			);
			expect(onDownloadArtifact).toHaveBeenCalledWith(
				expect.objectContaining({ id: "art-doc-1" }),
				"docx",
			);
			await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		});

		it("an App row downloads its .html file in one press, with no menu", async () => {
			const onDownloadArtifact = vi.fn().mockResolvedValue(undefined);
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-app-1",
							displayArtifactId: "art-app-1",
							name: "Trip cost splitter",
							kind: "app",
							artifactVersionNumber: 3,
						}),
					],
					onDownloadArtifact,
				},
			});

			await fireEvent.click(
				screen.getByRole("button", { name: "Download Trip cost splitter" }),
			);

			expect(screen.queryByRole("menu")).toBeNull();
			expect(onDownloadArtifact).toHaveBeenCalledWith(
				expect.objectContaining({ id: "art-app-1" }),
				"html",
			);
		});

		it("a Canvas row has Open and no Download: a board's picture is drawn by the open board", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-canvas-1",
							displayArtifactId: "art-canvas-1",
							name: "Vienna trip board",
							kind: "canvas",
							artifactVersionNumber: 1,
						}),
					],
					onDownloadArtifact: vi.fn(),
				},
			});

			expect(
				screen.getByRole("button", { name: "Open Vienna trip board" }),
			).toBeInTheDocument();
			expect(screen.queryByRole("button", { name: /download/i })).toBeNull();
		});

		it("says the file is being prepared while it is made, and a second press does nothing", async () => {
			let finish!: () => void;
			const onDownloadArtifact = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						finish = resolve;
					}),
			);
			render(DocumentsList, {
				props: {
					documents: [
						makeArtifactDocument({
							id: "art-app-1",
							displayArtifactId: "art-app-1",
							name: "Trip cost splitter",
							kind: "app",
							artifactVersionNumber: 3,
						}),
					],
					onDownloadArtifact,
				},
			});
			const button = screen.getByRole("button", {
				name: "Download Trip cost splitter",
			});

			await fireEvent.click(button);

			await waitFor(() => expect(button).toBeDisabled());
			expect(button).toHaveAttribute("aria-busy", "true");
			expect(button).toHaveAttribute("title", "Preparing your file…");
			await fireEvent.click(button);
			expect(onDownloadArtifact).toHaveBeenCalledTimes(1);

			finish();
			await waitFor(() => expect(button).not.toBeDisabled());
		});

		it("shows no size for a row that has none, and the file's size for a row that has", () => {
			render(DocumentsList, {
				props: {
					documents: [
						// The store gives a live-edited row no size (the helper defaults one).
						{
							...makeArtifactDocument({
								id: "art-doc-1",
								displayArtifactId: "art-doc-1",
								name: "Trip plan",
								kind: "document",
								artifactVersionNumber: 1,
							}),
							sizeBytes: null,
						},
						makeDocument({
							id: "gen-1",
							displayArtifactId: "gen-1",
							name: "Report.pdf",
							type: "generated_output",
							documentOrigin: "generated",
							sizeBytes: 373_760,
						}),
					],
				},
			});

			const sizes = Array.from(
				document.querySelectorAll(".documents-table tbody .col-size"),
			).map((cell) => cell.textContent?.trim());
			expect(sizes).toContain("\u2014");
			expect(sizes).toContain("365 KB");
			expect(sizes).not.toContain("0 B");
		});
	});

	describe("Filter", () => {
		const countsByKind = {
			document: 7,
			app: 0,
			canvas: 0,
			slides: 0,
			image: 0,
			video: 0,
			uploaded: 1000,
		};

		it("keeps kinds selectable at zero and reports their exact counts", async () => {
			const onTypeFiltersChange = vi.fn();
			render(DocumentsList, {
				props: {
					documents: [],
					countsByKind,
					typeFilters: ["document"],
					onTypeFiltersChange,
				},
			});

			const trigger = screen.getByTestId("documents-filter");
			expect(trigger).toHaveAccessibleName("Filter, 1 on");
			await fireEvent.click(trigger);
			const videos = screen.getByRole("checkbox", {
				name: "Filter: Videos, 0 items",
			});
			expect(videos).toBeEnabled();
			expect(videos).not.toBeChecked();
			expect(
				screen.getByRole("checkbox", { name: "Filter: Documents, 7 items" }),
			).toBeChecked();
			expect(
				screen
					.getByRole("checkbox", { name: "Filter: Files, 1000 items" })
					.closest("label"),
			).toHaveTextContent("999+");
			expect(screen.queryByTestId("documents-filter-option-slides")).toBeNull();
			await fireEvent.click(videos);
			expect(onTypeFiltersChange).toHaveBeenCalledWith(["document", "video"]);
		});

		it("removes one active kind without resetting the other", async () => {
			const onTypeFiltersChange = vi.fn();
			render(DocumentsList, {
				props: {
					documents: [],
					typeFilters: ["document", "video"],
					onTypeFiltersChange,
				},
			});
			await fireEvent.click(
				screen.getByRole("button", { name: "Remove filter: Videos" }),
			);
			expect(onTypeFiltersChange).toHaveBeenCalledWith(["document"]);
		});

		it("keeps the Files family group and lets the reader return to all files", async () => {
			const onFileFamilyFilterChange = vi.fn();
			render(DocumentsList, {
				props: {
					documents: [mockUploadedDocument],
					typeFilters: ["uploaded", "document"],
					fileFamilyFilter: "pdf",
					countsByKind,
					countsByFileFamily: {
						pdf: 5,
						word: 2,
						spreadsheet: 0,
						presentation: 0,
						image: 0,
						textMarkdown: 0,
						other: 0,
					},
					onFileFamilyFilterChange,
				},
			});
			await fireEvent.click(screen.getByTestId("documents-filter"));
			const group = screen.getByRole("group", { name: "File type" });
			expect(
				within(group).getByTestId("documents-file-family-option-pdf"),
			).toBeChecked();
			expect(
				within(group).queryByTestId("documents-file-family-option-spreadsheet"),
			).toBeNull();
			await fireEvent.click(
				within(group).getByTestId("documents-file-family-option-all"),
			);
			expect(onFileFamilyFilterChange).toHaveBeenCalledWith(null);
		});
	});

	describe("extraction status column", () => {
		function renderWithJob(
			job: DocumentExtractionJobDTO,
			props: Record<string, unknown> = {},
		) {
			return render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "Budget.pdf",
							extraction: job,
						}),
					],
					...props,
				},
			});
		}

		/**
		 * The Status cell is rendered twice — once in its own column and once
		 * in the mobile meta strip, where there are no columns to put it in —
		 * and CSS shows exactly one of them. jsdom applies no CSS, so every
		 * query here scopes itself to the column to avoid matching both.
		 */
		function statusCell(): HTMLElement {
			const cell = document.querySelector(
				".documents-table tbody td.col-status",
			);
			if (!cell) throw new Error("no status cell rendered");
			return cell as HTMLElement;
		}

		it("renders every non-terminal status in the Status column", () => {
			for (const status of [
				"queued",
				"uploading",
				"parsing",
				"downloading",
				"indexing",
			] as const) {
				const { unmount } = renderWithJob(makeExtractionJob({ status }));
				const cell = document.querySelector(
					".documents-table .col-status [data-testid='extraction-status']",
				);
				expect(cell?.getAttribute("data-extraction-status")).toBe(status);
				expect(cell?.textContent?.trim()).not.toBe("");
				unmount();
			}
		});

		// Regression test for the Status column overlap bug: at 1024-1440px an
		// in-progress badge ("Extracting text", "Retrieving text") is wider than
		// the Status column, and a `nowrap` badge does not shrink to fit — it
		// draws past the column's edge and over the Size cell's numbers (see
		// slide3-desktop.png, the sample.odt row; verified fixed with a real
		// layout engine via Playwright at 1024/1280/1440px).
		//
		// jsdom renders no stylesheet at all (`document.styleSheets` is empty
		// even after `render()`), so `getComputedStyle` here can only ever
		// report inline styles or UA defaults — it cannot see this component's
		// own `<style>` block, and a check against it would pass vacuously
		// whether the bug is fixed or not. The rule text itself is therefore the
		// only thing in this environment that can pin the fix down: this reads
		// the component's source and asserts the `.extraction-badge` rule no
		// longer forces `nowrap` and carries the wrap/containment properties
		// that let it grow downward instead of sideways past the column.
		it("keeps the in-progress badge's CSS wrap-safe instead of nowrap", async () => {
			const source = await import("./DocumentsList.svelte?raw");
			const styleMatch = source.default.match(/<style>([\s\S]*)<\/style>/);
			expect(styleMatch).not.toBeNull();
			const styleText = styleMatch?.[1] ?? "";

			const badgeRuleMatch = styleText.match(
				/\.extraction-badge\s*\{([^}]*)\}/,
			);
			expect(badgeRuleMatch).not.toBeNull();
			const badgeRule = badgeRuleMatch?.[1] ?? "";
			expect(badgeRule).not.toMatch(/white-space:\s*nowrap/);
			expect(badgeRule).toMatch(/white-space:\s*normal/);
			expect(badgeRule).toMatch(/overflow-wrap:\s*break-word/);
			expect(badgeRule).toMatch(/max-width:\s*100%/);

			// Status must not be back in the version/size/date nowrap group —
			// that grouping is exactly what the bug was.
			const nowrapGroupMatch = styleText.match(
				/\.col-version,[\s\S]*?\{\s*white-space:\s*nowrap;\s*\}/,
			);
			expect(nowrapGroupMatch).not.toBeNull();
			expect(nowrapGroupMatch?.[0]).not.toMatch(/\.col-status/);
		});

		// The rendered structure that makes wrapping and stacking possible in
		// the first place: Cancel is a normal-flow sibling of the badge, not an
		// absolutely positioned overlay, so wherever the badge's own box ends,
		// Cancel begins below it rather than floating over a neighbouring
		// column regardless of viewport width.
		it("renders Cancel as a normal-flow sibling of the badge, not an overlay", () => {
			renderWithJob(makeExtractionJob({ status: "parsing", cancelable: true }));

			const cell = statusCell();
			const badge = within(cell).getByTestId("extraction-status");
			const cancel = within(cell).getByTestId("extraction-cancel-status");
			expect(cancel.getAttribute("style")).toBeNull();
			expect(badge.compareDocumentPosition(cancel)).toBe(
				Node.DOCUMENT_POSITION_FOLLOWING,
			);
		});

		it("explains a failure by its error code rather than by its enum", () => {
			renderWithJob(
				makeExtractionJob({
					status: "failed",
					error: { code: "too_large", message: "server-side English" },
				}),
			);

			expect(
				document
					.querySelector("[data-testid='extraction-status']")
					?.getAttribute("data-extraction-status"),
			).toBe("failed");
			expect(
				document.querySelector(".col-status .extraction-detail")?.textContent,
			).toMatch(/too large/i);
		});

		// A picture with no words in it is not a file that failed to read. The row
		// says so as a plain fact (a quiet badge, not the red one) and a chat
		// model that can see reads the picture directly. A document the reader
		// got nothing from keeps its Failed badge and its sentence.
		describe("a picture the reader found no text in", () => {
			const noTextJob = () =>
				makeExtractionJob({
					status: "failed",
					retryable: false,
					fileName: "photo.jpg",
					error: { code: "empty_result", message: "nothing readable" },
				});

			function renderPicture(name = "photo.jpg", mimeType = "image/jpeg") {
				return render(DocumentsList, {
					props: {
						documents: [
							makeDocument({
								id: "doc-1",
								name,
								mimeType,
								extraction: noTextJob(),
							}),
						],
					},
				});
			}

			it("reads No text, with the sentence that says the image has none, in the quiet badge", () => {
				renderPicture();

				const badge = within(statusCell()).getByTestId("extraction-status");
				expect(badge.textContent?.trim()).toBe("No text");
				expect(badge).not.toHaveClass("is-failed");
				// The ledger's own word is still on the element for anything that reads it.
				expect(badge.getAttribute("data-extraction-status")).toBe("failed");
				expect(
					document.querySelector(".col-status .extraction-detail")?.textContent,
				).toBe("This image has no text in it.");
				expect(badge.getAttribute("title")).toBe(
					"This image has no text in it.",
				);
				// Nothing a retry could change, so no button promises one.
				expect(
					within(statusCell()).queryByTestId("extraction-retry-status"),
				).toBeNull();
			});

			it("says it in Hungarian too", () => {
				uiLanguage.set("hu");
				try {
					renderPicture();

					expect(
						within(statusCell())
							.getByTestId("extraction-status")
							.textContent?.trim(),
					).toBe("Nincs szöveg");
					expect(
						document.querySelector(".col-status .extraction-detail")
							?.textContent,
					).toBe("Ezen a képen nincs szöveg.");
				} finally {
					uiLanguage.set("en");
				}
			});

			it("keeps Failed for a PDF with the same verdict", () => {
				renderWithJob(noTextJob());

				const badge = within(statusCell()).getByTestId("extraction-status");
				expect(badge.textContent?.trim()).toBe("Failed");
				expect(badge).toHaveClass("is-failed");
				expect(
					document.querySelector(".col-status .extraction-detail")?.textContent,
				).toBe("No readable text was found in this file.");
			});

			it("announces it as the fact it is, not as a failure", async () => {
				const reading = makeExtractionJob({
					status: "parsing",
					fileName: "photo.jpg",
				});
				const { rerender } = render(DocumentsList, {
					props: {
						documents: [
							makeDocument({
								id: "doc-1",
								name: "photo.jpg",
								mimeType: "image/jpeg",
								extraction: reading,
							}),
						],
					},
				});
				const announcer = screen.getByTestId("documents-extraction-announcer");

				await rerender({
					documents: [
						makeDocument({
							id: "doc-1",
							name: "photo.jpg",
							mimeType: "image/jpeg",
							extraction: noTextJob(),
						}),
					],
				});

				expect(announcer.textContent?.trim()).toBe("photo.jpg: No text");
			});
		});

		it("renders a canceled document without offering Cancel again", () => {
			renderWithJob(makeExtractionJob({ status: "canceled" }));

			expect(
				document
					.querySelector("[data-testid='extraction-status']")
					?.getAttribute("data-extraction-status"),
			).toBe("canceled");
			expect(
				within(statusCell()).queryByTestId("extraction-cancel-status"),
			).toBeNull();
		});

		it("says nothing about a document the ledger has already finished", () => {
			// A column that read "Ready" on every row would carry no information.
			renderWithJob(makeExtractionJob({ status: "succeeded" }));

			expect(
				within(statusCell()).queryByTestId("extraction-status"),
			).toBeNull();
			expect(
				document.querySelector(".documents-table .col-status .cell-blank"),
			).not.toBeNull();
		});

		it("offers Retry only for a retryable failure", async () => {
			const onRetryExtraction = vi.fn();
			renderWithJob(
				makeExtractionJob({
					status: "failed",
					retryable: true,
					error: { code: "max_attempts", message: "gave up" },
				}),
				{ onRetryExtraction },
			);

			await fireEvent.click(
				within(statusCell()).getByTestId("extraction-retry-status"),
			);
			// Keyed on the SOURCE artifact, so a synthesised legacy job id never
			// has to leave the server.
			expect(onRetryExtraction).toHaveBeenCalledWith("doc-1");
		});

		// F21. The Status cell renders twice per row — the desktop column and
		// the mobile meta strip — and both controls carried the same test id,
		// so `getByTestId` was ambiguous and a test could not say which one it
		// meant. They are told apart by where they are.
		it("gives the two renderings of a control distinct test ids", () => {
			renderWithJob(
				makeExtractionJob({
					status: "failed",
					retryable: true,
					error: { code: "max_attempts", message: "gave up" },
				}),
			);

			expect(
				document.querySelectorAll("[data-testid='extraction-retry-status']"),
			).toHaveLength(1);
			expect(
				document.querySelectorAll("[data-testid='extraction-retry-meta']"),
			).toHaveLength(1);
		});

		it("fires Retry once per click and returns focus to the row", async () => {
			let releaseRetry: () => void = () => {};
			const onRetryExtraction = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						releaseRetry = resolve;
					}),
			);
			renderWithJob(
				makeExtractionJob({
					status: "failed",
					retryable: true,
					error: { code: "max_attempts", message: "gave up" },
				}),
				{ onRetryExtraction },
			);

			const retry = within(statusCell()).getByTestId("extraction-retry-status");
			retry.focus();
			await fireEvent.click(retry);
			expect(retry).toHaveAttribute("aria-busy", "true");

			// A double click must not spend a second attempt on the document.
			await fireEvent.click(retry);
			expect(onRetryExtraction).toHaveBeenCalledTimes(1);

			// The control that was pressed goes away with the verdict that
			// justified it; a keyboard user must not be dropped on <body>.
			retry.remove();
			releaseRetry();
			await waitFor(() => {
				expect(document.activeElement).toBe(
					document.querySelector(".documents-table tbody tr.document-row"),
				);
			});
		});

		it("announces a status change once, not once per re-render", async () => {
			const job = makeExtractionJob({ status: "parsing" });
			const { rerender } = renderWithJob(job);
			const announcer = screen.getByTestId("documents-extraction-announcer");
			// The state the row was drawn in is not a change.
			expect(announcer).toHaveTextContent("");

			const documents = [
				makeDocument({
					id: "doc-1",
					name: "Budget.pdf",
					extraction: makeExtractionJob({ status: "succeeded" }),
				}),
			];
			await rerender({ documents });
			expect(announcer.textContent?.trim()).toContain("Budget.pdf");
			const announced = announcer.textContent;

			// Another poll with the same verdict says nothing new.
			await rerender({ documents: [...documents] });
			expect(announcer.textContent).toBe(announced);
		});

		it("hides Retry for a failure a retry cannot fix", () => {
			renderWithJob(
				makeExtractionJob({
					status: "failed",
					retryable: false,
					error: { code: "empty_result", message: "nothing readable" },
				}),
			);

			expect(
				within(statusCell()).queryByTestId("extraction-retry-status"),
			).toBeNull();
		});

		it("offers Cancel while the job is still cancelable", async () => {
			const onCancelExtraction = vi.fn();
			renderWithJob(
				makeExtractionJob({ status: "parsing", cancelable: true }),
				{ onCancelExtraction },
			);

			await fireEvent.click(
				within(statusCell()).getByTestId("extraction-cancel-status"),
			);
			expect(onCancelExtraction).toHaveBeenCalledWith("doc-1");
		});

		it("offers Retry on a pre-ledger document the ledger cannot vouch for", async () => {
			const onRetryExtraction = vi.fn();
			renderWithJob(
				makeExtractionJob({
					id: "legacy-extraction:doc-1",
					status: "failed",
					retryable: true,
					legacy: true,
					error: { code: "legacy_unknown", message: "unknown" },
				}),
				{ onRetryExtraction },
			);

			expect(
				document.querySelector(".col-status .extraction-detail")?.textContent,
			).toMatch(/before processing was tracked/i);
			await fireEvent.click(
				within(statusCell()).getByTestId("extraction-retry-status"),
			);
			expect(onRetryExtraction).toHaveBeenCalledWith("doc-1");
		});

		it("does not open a document that is still being read", async () => {
			const onSelect = vi.fn();
			renderWithJob(makeExtractionJob({ status: "parsing" }), { onSelect });

			await fireEvent.click(
				document.querySelector(".documents-table tbody td.col-name") as Element,
			);
			expect(onSelect).not.toHaveBeenCalled();

			expect(
				screen.getByTestId("what-ai-sees-disabled").getAttribute("title"),
			).toMatch(/still being processed/i);
		});

		it("opens a document again once the ledger has settled", async () => {
			const onSelect = vi.fn();
			renderWithJob(makeExtractionJob({ status: "failed" }), { onSelect });

			await fireEvent.click(
				document.querySelector(".documents-table tbody td.col-name") as Element,
			);
			expect(onSelect).toHaveBeenCalledTimes(1);
		});
	});

	describe("re-extract at a different quality", () => {
		function renderReextractable(
			overrides: Partial<KnowledgeDocumentItem> = {},
			props: Record<string, unknown> = {},
		) {
			return render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "Budget.pdf",
							extraction: makeExtractionJob({ status: "succeeded" }),
							extractionProducer: "mineru",
							extractionTier: "flash",
							...overrides,
						}),
					],
					onLoadReextractTiers: vi.fn(async () => [
						"flash",
						"basic",
						"standard",
					]),
					...props,
				},
			});
		}

		it("offers the action for a document the MinerU route read", () => {
			renderReextractable();
			expect(screen.getByTestId("extraction-reextract-toggle")).toBeTruthy();
		});

		it("hides the action for a direct-text document", () => {
			renderReextractable({
				extraction: makeExtractionJob({
					status: "succeeded",
					intakeRoute: "direct-text",
				}),
				extractionProducer: undefined,
				extractionTier: undefined,
			});
			expect(screen.queryByTestId("extraction-reextract-toggle")).toBeNull();
		});

		it("hides the action while the document is still being read", () => {
			renderReextractable({
				extraction: makeExtractionJob({ status: "parsing" }),
			});
			expect(screen.queryByTestId("extraction-reextract-toggle")).toBeNull();
		});

		it("offers the action on a pre-ledger document, which has no producer", () => {
			// D12: no backfill, so an old document is identified by the ABSENCE
			// of a producer — and re-extraction is the only way it ever gets one.
			renderReextractable({
				extraction: makeExtractionJob({
					status: "succeeded",
					legacy: true,
					id: "legacy-extraction:doc-1",
				}),
				extractionProducer: undefined,
				extractionTier: undefined,
			});
			expect(screen.getByTestId("extraction-reextract-toggle")).toBeTruthy();
		});

		it("asks the server for the tiers when the menu opens, once", async () => {
			const onLoadReextractTiers = vi.fn(async () => ["flash", "basic"]);
			renderReextractable({}, { onLoadReextractTiers });

			const toggle = screen.getByTestId("extraction-reextract-toggle");
			expect(onLoadReextractTiers).not.toHaveBeenCalled();

			await fireEvent.click(toggle);
			await waitFor(() =>
				expect(screen.getByTestId("extraction-reextract-menu")).toBeTruthy(),
			);
			expect(toggle).toHaveAttribute("aria-expanded", "true");
			expect(onLoadReextractTiers).toHaveBeenCalledWith("doc-1");

			// Closing and reopening reads the cached answer.
			await fireEvent.click(toggle);
			await fireEvent.click(toggle);
			await waitFor(() =>
				expect(screen.getByTestId("extraction-reextract-menu")).toBeTruthy(),
			);
			expect(onLoadReextractTiers).toHaveBeenCalledTimes(1);
		});

		it("marks the current tier and disables everything at or below it", async () => {
			renderReextractable({ extractionTier: "basic" });
			await fireEvent.click(screen.getByTestId("extraction-reextract-toggle"));
			await waitFor(() =>
				expect(
					screen.getByTestId("extraction-reextract-tier-standard"),
				).toBeTruthy(),
			);

			const flash = screen.getByTestId("extraction-reextract-tier-flash");
			const basic = screen.getByTestId("extraction-reextract-tier-basic");
			const standard = screen.getByTestId("extraction-reextract-tier-standard");

			expect(basic).toHaveAttribute("aria-current", "true");
			expect(basic.textContent).toMatch(/current/i);
			expect((flash as HTMLButtonElement).disabled).toBe(true);
			expect((basic as HTMLButtonElement).disabled).toBe(true);
			expect((standard as HTMLButtonElement).disabled).toBe(false);
		});

		it("re-extracts once per choice and announces it", async () => {
			let release: () => void = () => {};
			const onReextract = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						release = resolve;
					}),
			);
			renderReextractable({}, { onReextract });

			await fireEvent.click(screen.getByTestId("extraction-reextract-toggle"));
			await waitFor(() =>
				expect(
					screen.getByTestId("extraction-reextract-tier-standard"),
				).toBeTruthy(),
			);
			const standard = screen.getByTestId("extraction-reextract-tier-standard");
			await fireEvent.click(standard);

			expect(onReextract).toHaveBeenCalledWith("doc-1", "standard");
			// The menu closes on the choice, so a second press is impossible —
			// and the in-flight guard holds even if the markup came back.
			expect(screen.queryByTestId("extraction-reextract-menu")).toBeNull();

			release();
			await waitFor(() => {
				expect(
					screen
						.getByTestId("documents-extraction-announcer")
						.textContent?.trim(),
				).toMatch(/Budget\.pdf/);
			});
			expect(onReextract).toHaveBeenCalledTimes(1);
		});

		it("says so when the tiers cannot be read", async () => {
			renderReextractable(
				{},
				{
					onLoadReextractTiers: vi.fn(async () => {
						throw new Error("unavailable");
					}),
				},
			);

			await fireEvent.click(screen.getByTestId("extraction-reextract-toggle"));
			await waitFor(() => {
				expect(
					screen.getByTestId("extraction-reextract-menu").textContent,
				).toMatch(/could not start|not available/i);
			});
		});

		it("closes on Escape and returns focus to the control", async () => {
			renderReextractable();
			const toggle = screen.getByTestId("extraction-reextract-toggle");
			await fireEvent.click(toggle);
			const menu = await waitFor(() =>
				screen.getByTestId("extraction-reextract-menu"),
			);

			await fireEvent.keyDown(menu, { key: "Escape" });
			expect(screen.queryByTestId("extraction-reextract-menu")).toBeNull();
			expect(document.activeElement).toBe(toggle);
		});
	});

	describe("row actions and the drop zone", () => {
		it("greys the eye where no normalised version exists, keeping the slot", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "no-ai.csv",
							normalizedAvailable: false,
						}),
					],
				},
			});

			expect(
				screen.queryByTestId("what-ai-sees-button"),
			).not.toBeInTheDocument();
			const greyed = screen.getByTestId("what-ai-sees-disabled");
			expect(greyed).toHaveClass("action-btn-disabled");
			expect(greyed).toHaveAttribute(
				"title",
				"No AI-facing version exists for this file",
			);
		});

		it("offers What AI sees where a normalised version does exist", () => {
			render(DocumentsList, {
				props: {
					documents: [
						makeDocument({
							id: "doc-1",
							name: "readable.pdf",
							normalizedAvailable: true,
						}),
					],
				},
			});

			expect(screen.getByTestId("what-ai-sees-button")).toBeInTheDocument();
			expect(
				screen.queryByTestId("what-ai-sees-disabled"),
			).not.toBeInTheDocument();
		});

		// The hint row under the table is gone: it was a line of prose in a
		// card of data. The limit it carried lives on the Upload button, and
		// dropping on the table still works (see the drag-and-drop tests
		// above).
		it("carries the per-file size limit in the Upload button's tooltip", () => {
			render(DocumentsList, {
				props: {
					documents: [makeDocument({ id: "doc-1" })],
					onUpload: vi.fn(),
				},
			});

			const upload = screen.getByRole("button", { name: "Upload" });
			expect(upload.getAttribute("title")).toContain("100 MB");
			expect(screen.queryByTestId("drop-hint")).not.toBeInTheDocument();
		});

		it("offers no upload control at all when the list cannot accept uploads", () => {
			render(DocumentsList, {
				props: { documents: [makeDocument({ id: "doc-1" })] },
			});

			expect(
				screen.queryByRole("button", { name: "Upload" }),
			).not.toBeInTheDocument();
			expect(screen.queryByTestId("drop-hint")).not.toBeInTheDocument();
		});

		it("puts Upload after search and Filter", () => {
			const { container } = render(DocumentsList, {
				props: {
					documents: [makeDocument({ id: "doc-1" })],
					onUpload: vi.fn(),
				},
			});
			const children = Array.from(
				container.querySelector(".documents-toolbar")?.children ?? [],
			);
			expect(children[0]).toContainElement(screen.getByRole("searchbox"));
			expect(children[1]).toBe(screen.getByTestId("documents-filter"));
			expect(children[2]).toBe(screen.getByRole("button", { name: "Upload" }));
		});
	});

	it("changes sort from the Filter popover and offers a removable sort chip", async () => {
		const onSortChange = vi.fn();
		render(DocumentsList, {
			props: { documents: [makeDocument()], onSortChange },
		});
		await fireEvent.click(screen.getByTestId("documents-filter"));
		await fireEvent.click(screen.getByRole("radio", { name: "Name (A–Z)" }));
		expect(onSortChange).toHaveBeenCalledWith("name", "asc");
		await fireEvent.click(screen.getByRole("button", { name: "Done" }));
		await fireEvent.click(
			screen.getByRole("button", { name: "Remove filter: Name (A–Z)" }),
		);
		expect(onSortChange).toHaveBeenLastCalledWith("date", "desc");
	});
});

// Plan 2b Task 22: "in the list of images there should be [a] preview present,
// and also an alternative view that shows the images as a gallery grid."
describe("pictures in the library", () => {
	const picture = (): KnowledgeDocumentItem => ({
		...makeArtifactDocument({
			id: "img-1",
			displayArtifactId: "img-1",
			name: "Harbour at dusk",
			kind: "image",
			conversationId: "conv-1",
		}),
		imagePreview: {
			fileId: "file-1",
			width: 1248,
			height: 832,
			hasAlpha: false,
		},
	});

	beforeEach(() => {
		uiLanguage.set("en");
		localStorage.clear();
	});

	it("shows an Image row's thumbnail, not the kind's icon, read in its chat's scope", () => {
		render(DocumentsList, {
			props: { documents: [picture(), mockUploadedDocument] },
		});

		const row = screen.getByText("Harbour at dusk").closest("tr");
		const thumb = row?.querySelector('[data-testid="document-thumb"]');
		expect(thumb).not.toBeNull();
		expect(thumb?.querySelector("img")?.getAttribute("src")).toBe(
			"/api/images/files/file-1?variant=thumb&conversationId=conv-1",
		);
		expect(row?.querySelector(".lucide-image")).toBeNull();
		// A file row is as it was.
		const fileRow = screen.getByText("Budget.pdf").closest("tr");
		expect(fileRow?.querySelector('[data-testid="document-thumb"]')).toBeNull();
	});

	// The owner: the pictures of the library's list "are not loaded until the user
	// switches to the grid view". The list is drawn by the server, so its pictures
	// are loading before the page wakes up; the policy the boxes run refuses the
	// inline handler Svelte uses to replay such a load, and a picture that waits
	// for its load event stays invisible. The grid, drawn by the browser, hears it.
	it("shows an Image row's picture in the list with no visit to the grid, though no load event reaches the page", async () => {
		const complete = Object.getOwnPropertyDescriptor(
			HTMLImageElement.prototype,
			"complete",
		);
		const natural = Object.getOwnPropertyDescriptor(
			HTMLImageElement.prototype,
			"naturalWidth",
		);
		Object.defineProperty(HTMLImageElement.prototype, "complete", {
			configurable: true,
			get: () => true,
		});
		Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", {
			configurable: true,
			get: () => 320,
		});
		try {
			render(DocumentsList, {
				props: { documents: [picture()], typeFilters: ["image"] },
			});

			expect(screen.queryByTestId("documents-grid")).not.toBeInTheDocument();
			const row = screen.getByText("Harbour at dusk").closest("tr");
			await waitFor(() =>
				expect(
					row?.querySelector('[data-testid="document-thumb"] img'),
				).toHaveClass("is-loaded"),
			);
		} finally {
			if (complete)
				Object.defineProperty(HTMLImageElement.prototype, "complete", complete);
			if (natural)
				Object.defineProperty(
					HTMLImageElement.prototype,
					"naturalWidth",
					natural,
				);
		}
	});

	it("offers List and Grid, List first, and says which is on", () => {
		render(DocumentsList, {
			props: { documents: [picture()], typeFilters: ["image"] },
		});

		const list = screen.getByRole("button", { name: "List view" });
		const grid = screen.getByRole("button", { name: "Grid view" });
		expect(list).toHaveAttribute("aria-pressed", "true");
		expect(grid).toHaveAttribute("aria-pressed", "false");
		expect(screen.queryByTestId("documents-grid")).not.toBeInTheDocument();
	});

	it("shows a gallery of tiles in Grid: the picture, its title under it, and a press opens it", async () => {
		const onSelect = vi.fn();
		const image = picture();
		render(DocumentsList, {
			props: {
				documents: [image, mockUploadedDocument],
				onSelect,
				typeFilters: ["image"],
			},
		});

		await fireEvent.click(screen.getByRole("button", { name: "Grid view" }));

		const grid = screen.getByTestId("documents-grid");
		expect(document.querySelector(".documents-table")).toBeNull();
		const tiles = within(grid).getAllByTestId("documents-grid-tile");
		expect(tiles).toHaveLength(2);
		const pictureTile = tiles.find((tile) =>
			tile.textContent?.includes("Harbour at dusk"),
		);
		const fileTile = tiles.find((tile) =>
			tile.textContent?.includes("Budget.pdf"),
		);
		if (!pictureTile || !fileTile) throw new Error("missing tile");
		expect(pictureTile).toHaveTextContent("Image");
		expect(
			pictureTile
				.querySelector('[data-testid="item-grid-thumb"] img')
				?.getAttribute("src"),
		).toBe("/api/images/files/file-1?variant=thumb&conversationId=conv-1");
		// A file keeps its type's icon on its tile.
		expect(
			fileTile.querySelector('[data-testid="item-grid-thumb"]'),
		).toBeNull();
		expect(fileTile.querySelector("svg")).not.toBeNull();

		await fireEvent.click(pictureTile);
		expect(onSelect).toHaveBeenCalledWith(image);
	});

	it("remembers the reader's choice for the next visit", async () => {
		const { unmount } = render(DocumentsList, {
			props: { documents: [picture()], typeFilters: ["image"] },
		});
		await fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
		unmount();

		render(DocumentsList, {
			props: { documents: [picture()], typeFilters: ["image"] },
		});
		expect(screen.getByTestId("documents-grid")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("still draws the list when storage cannot be read or written", async () => {
		const getItem = vi
			.spyOn(Storage.prototype, "getItem")
			.mockImplementation(() => {
				throw new Error("blocked");
			});
		const setItem = vi
			.spyOn(Storage.prototype, "setItem")
			.mockImplementation(() => {
				throw new Error("blocked");
			});
		try {
			render(DocumentsList, {
				props: { documents: [picture()], typeFilters: ["image"] },
			});
			expect(document.querySelector(".documents-table")).not.toBeNull();
			await fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
			expect(screen.getByTestId("documents-grid")).toBeInTheDocument();
		} finally {
			getItem.mockRestore();
			setItem.mockRestore();
		}
	});

	it("names the views in Hungarian", () => {
		uiLanguage.set("hu");
		render(DocumentsList, {
			props: { documents: [picture()], typeFilters: ["image"] },
		});
		expect(
			screen.getByRole("button", { name: "Listanézet" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Rácsnézet" }),
		).toBeInTheDocument();
	});

	// Fix round 1, controller ruling: the gallery is the Images filter's.
	it("offers no grid on another filter, and draws the list there though the grid was chosen", () => {
		localStorage.setItem("knowledgeDocumentsView", "grid");
		render(DocumentsList, {
			props: {
				documents: [picture(), mockUploadedDocument],
				typeFilters: [],
			},
		});
		expect(
			screen.queryByRole("button", { name: "Grid view" }),
		).not.toBeInTheDocument();
		expect(screen.queryByTestId("documents-grid")).not.toBeInTheDocument();
		expect(document.querySelector(".documents-table")).not.toBeNull();
	});

	it("lets a selection go when the grid is chosen, so no Delete bar is left under it", async () => {
		render(DocumentsList, {
			props: {
				documents: [picture()],
				typeFilters: ["image"],
				onBulkDelete: vi.fn(),
			},
		});
		await fireEvent.click(
			screen.getByRole("checkbox", { name: /Harbour at dusk/ }),
		);
		expect(document.querySelector(".bulk-action-bar")).not.toBeNull();
		await fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
		expect(document.querySelector(".bulk-action-bar")).toBeNull();
		await fireEvent.click(screen.getByRole("button", { name: "List view" }));
		expect(
			screen.getByRole("checkbox", { name: /Harbour at dusk/ }),
		).not.toBeChecked();
	});
});

it("does not re-expire a healed session when an older AI-version refusal arrives", async () => {
	uiLanguage.set("en");
	const { clearSessionExpiry, markSessionExpired, isSessionExpired } =
		await import("$lib/stores/session");
	clearSessionExpiry();
	let release!: (response: Response) => void;
	const pending = new Promise<Response>((done) => {
		release = done;
	});
	const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(pending);
	try {
		render(DocumentsList, {
			props: {
				documents: [
					makeDocument({
						normalizedAvailable: true,
						promptArtifactId: "old-prompt",
					}),
				],
			},
		});
		await fireEvent.click(
			screen.getByRole("button", { name: /what the ai sees/i }),
		);
		expect(fetchMock).toHaveBeenCalledWith("/api/knowledge/old-prompt", {
			signal: expect.any(AbortSignal),
		});
		markSessionExpired();
		clearSessionExpiry();
		release(new Response('{"error":"Unauthorized"}', { status: 401 }));
		await screen.findByText("Failed to load AI-facing version");
		expect(isSessionExpired()).toBe(false);
	} finally {
		clearSessionExpiry();
		fetchMock.mockRestore();
	}
});
