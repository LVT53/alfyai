// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ARTIFACT_BODIES } from "$lib/components/artifacts/artifact-bodies";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import { clearToasts, toasts } from "$lib/stores/toast";
import { MOTION_DURATION, MOTION_EASING } from "$lib/utils/motion";
import { fakeFlush } from "./__fixtures__/fake-flush";
import {
	makeWorkspaceDocument,
	renderWorkspace,
} from "./DocumentWorkspace.test-helpers";

/** The open panel's landmark is named for the item it shows ("Vienna trip plan, Document"; review 276-279), so it is found by that shape. */
const WORKSPACE_LANDMARK = /, (Document|App|Canvas|Slides|File)$/;

vi.mock("$lib/services/markdown", () => ({
	renderHighlightedText: vi.fn(
		async (content: string) => `<pre><code>${content}</code></pre>`,
	),
}));

/**
 * The width the docked panel asks for. The dock arithmetic is CSS now (the
 * browser resolves it against the stage), so the width the reader dragged to
 * is read out of the `--workspace-dock-width` it is spelled in.
 */
function askedWidth(shell: HTMLElement): string {
	const spelled = shell.style.getPropertyValue("--workspace-dock-width");
	return spelled.match(/min\((\d+(?:\.\d+)?px), 68%/)?.[1] ?? "";
}

describe("DocumentWorkspace", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
	});

	it("renders a single desktop preview body for one open document", async () => {
		const { container } = renderWorkspace({
			documents: [
				{
					id: "generated-file-1",
					source: "chat_generated_file",
					filename: "generated.txt",
					title: "Generated notes",
					mimeType: "text/plain",
					artifactId: null,
					previewUrl: "/api/chat/files/generated-file-1/preview",
				},
			],
			activeDocumentId: "generated-file-1",
		});

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="page-scroll-container"]'),
			).toHaveLength(1);
		});
	});

	it("loads one embedded preview for the active workspace document", async () => {
		(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
			ok: true,
			blob: () =>
				Promise.resolve(new Blob(["workspace notes"], { type: "text/plain" })),
		});

		renderWorkspace({
			documents: [
				{
					id: "generated-file-1",
					source: "chat_generated_file",
					filename: "workspace-notes.txt",
					title: "Workspace notes",
					mimeType: "text/plain",
					artifactId: null,
					previewUrl: "/api/chat/files/generated-file-1/preview",
				},
			],
			activeDocumentId: "generated-file-1",
		});

		await waitFor(() => {
			expect(screen.getByText("workspace notes")).toBeInTheDocument();
		});

		expect(
			screen.getAllByRole("region", { name: "workspace-notes.txt" }),
		).toHaveLength(1);
		expect(global.fetch).toHaveBeenCalledTimes(1);
		expect(global.fetch).toHaveBeenCalledWith(
			"/api/chat/files/generated-file-1/preview",
		);
	});

	it("reopens a source-less workspace document without stale preview fetches", async () => {
		const sourceLessDocument = {
			id: "source-less-document",
			source: "chat_generated_file" as const,
			filename: "source-less.pdf",
			title: "Source-less PDF",
			mimeType: "application/pdf",
			artifactId: null,
			previewUrl: null,
		};

		const { rerender } = renderWorkspace({
			documents: [sourceLessDocument],
			activeDocumentId: "source-less-document",
		});

		await waitFor(() => {
			expect(screen.getAllByText("Couldn't open this file.")).toHaveLength(1);
		});
		expect(global.fetch).not.toHaveBeenCalled();

		await rerender({ open: false, documents: [], activeDocumentId: null });
		// The column is taken out of the page when it has finished shrinking.
		await waitFor(() => {
			expect(
				screen.queryByText("Couldn't open this file."),
			).not.toBeInTheDocument();
		});

		await rerender({
			open: true,
			documents: [sourceLessDocument],
			activeDocumentId: "source-less-document",
		});

		await waitFor(() => {
			expect(screen.getAllByText("Couldn't open this file.")).toHaveLength(1);
		});
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("requests expanded presentation instead of opening a separate viewer", async () => {
		const onPresentationChange = vi.fn();

		renderWorkspace({
			presentation: "docked",
			documents: [makeWorkspaceDocument({})],
			activeDocumentId: "doc-1",
			onPresentationChange,
		});

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		await fireEvent.click(
			within(desktopWorkspace).getByRole("button", {
				name: /expand document workspace/i,
			}),
		);

		expect(onPresentationChange).toHaveBeenCalledWith("expanded");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("shows a readable open documents rail only when multiple working documents are open", async () => {
		const documents = [
			{
				id: "doc-1",
				source: "chat_generated_file" as const,
				filename: "short.md",
				title: "Short note",
				mimeType: "text/markdown",
				artifactId: null,
				previewUrl: "/api/chat/files/doc-1/preview",
			},
			{
				id: "doc-2",
				source: "knowledge_artifact" as const,
				filename: "very-long-research-brief-with-readable-name.md",
				title: "Very long research brief with readable name",
				documentRole: "research_brief",
				versionNumber: 2,
				mimeType: "text/markdown",
				artifactId: "artifact-2",
			},
		];

		const { rerender } = renderWorkspace({
			documents: [documents[0]],
			activeDocumentId: "doc-1",
		});

		expect(screen.queryByTestId("open-documents-rail")).not.toBeInTheDocument();

		await rerender({
			documents,
			activeDocumentId: "doc-2",
		});

		const rail = screen.getByTestId("open-documents-rail");
		expect(rail).toBeInTheDocument();
		expect(rail).toHaveAttribute("role", "tablist");
		expect(
			within(rail).getByRole("tab", {
				name: /very long research brief with readable name/i,
			}),
		).toBeInTheDocument();
		expect(within(rail).getByText("v2")).toHaveClass(
			"open-documents-rail-version",
		);
		expect(within(rail).getByText("Knowledge Base")).toBeInTheDocument();
		expect(
			within(rail).getByText(/text • research brief/i),
		).toBeInTheDocument();
		expect(within(rail).getByText("AI")).toBeInTheDocument();
		expect(
			rail.querySelector(".open-documents-rail-source-ai svg"),
		).toBeInTheDocument();
		expect(within(rail).getByText("2")).toHaveAccessibleName("2 open");
		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		const main = within(desktopWorkspace).getByTestId("workspace-main");
		expect(main).toContainElement(rail);
		expect(main).toContainElement(
			within(desktopWorkspace).getByTestId("workspace-document-column"),
		);
	});

	it("uses the document title as the source jump and keeps version metadata out of the header", async () => {
		const onJumpToSource = vi.fn();

		renderWorkspace({
			documents: [
				{
					id: "generated-doc",
					source: "chat_generated_file",
					filename: "brief.pdf",
					title: "Generated Brief",
					documentRole: "brief",
					versionNumber: 1,
					mimeType: "application/pdf",
					artifactId: null,
					previewUrl: "/api/chat/files/generated-doc/preview",
					originConversationId: "conversation-1",
					originAssistantMessageId: "message-1",
				},
			],
			activeDocumentId: "generated-doc",
			onJumpToSource,
		});

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(
			within(desktopWorkspace).getByRole("button", { name: "Back" }),
		).toBeInTheDocument();
		expect(
			within(desktopWorkspace).queryByText(/from assistant message/i),
		).not.toBeInTheDocument();
		expect(within(desktopWorkspace).queryByText("v1")).not.toBeInTheDocument();
		expect(
			within(desktopWorkspace).getByTestId("document-provenance"),
		).toHaveTextContent("AI · Brief");
		// Back leads the head's first row and the actions end it; the title has its own row
		// under them (the mockup's side-panel head), not Back in front of it.
		const top = desktopWorkspace.querySelector(".workspace-header-top");
		expect(top?.firstElementChild).toBe(
			within(desktopWorkspace).getByRole("button", { name: "Back" }),
		);
		expect(top?.querySelector(".workspace-header-actions")).toBeInTheDocument();
		expect(top?.querySelector(".workspace-title")).toBeNull();
		expect(
			desktopWorkspace.querySelector(".workspace-title-row .workspace-title"),
		).toBeInTheDocument();
		expect(
			desktopWorkspace.querySelector(
				".workspace-title-row .workspace-file-back",
			),
		).toBeNull();

		const sourceTitle = desktopWorkspace.querySelector(
			".workspace-title-link",
		) as HTMLElement;
		await fireEvent.click(sourceTitle);

		expect(onJumpToSource).toHaveBeenCalledWith(
			expect.objectContaining({ id: "generated-doc" }),
		);
	});

	it("uses a mobile documents sheet instead of the desktop rail in the mobile workspace", async () => {
		const onSelectDocument = vi.fn();
		const onCloseDocument = vi.fn();
		renderWorkspace({
			open: true,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "first.md",
					title: "First document",
					mimeType: "text/markdown",
					artifactId: "artifact-1",
				},
				{
					id: "doc-2",
					source: "knowledge_artifact",
					filename: "second.md",
					title: "Second document",
					mimeType: "text/markdown",
					artifactId: "artifact-2",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument,
			onOpenDocument: vi.fn(),
			onCloseDocument,
			onCloseWorkspace: vi.fn(),
		});

		const mobileWorkspace = document.querySelector(
			".workspace-shell-mobile",
		) as HTMLElement;
		expect(
			within(mobileWorkspace).queryByTestId("open-documents-rail"),
		).not.toBeInTheDocument();

		await fireEvent.click(
			within(mobileWorkspace).getByRole("button", { name: /documents/i }),
		);

		const sheet = within(mobileWorkspace).getByTestId("mobile-documents-sheet");
		await fireEvent.click(
			within(sheet).getByRole("button", { name: /^second document$/i }),
		);
		expect(onSelectDocument).toHaveBeenCalledWith("doc-2");

		await fireEvent.click(
			within(mobileWorkspace).getByRole("button", { name: /documents/i }),
		);
		const reopenedSheet = within(mobileWorkspace).getByTestId(
			"mobile-documents-sheet",
		);
		await fireEvent.click(
			within(reopenedSheet).getByLabelText(/close second document/i),
		);
		expect(onCloseDocument).toHaveBeenCalledWith("doc-2");
	});

	it("does not replay the shell entrance animation when switching active documents", async () => {
		const frames: FrameRequestCallback[] = [];
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
			frames.push(callback);
			return frames.length;
		});
		vi.stubGlobal("cancelAnimationFrame", vi.fn());
		const documents = [
			{
				id: "doc-1",
				source: "knowledge_artifact" as const,
				filename: "first.md",
				title: "First document",
				mimeType: "text/markdown",
				artifactId: "artifact-1",
			},
			{
				id: "doc-2",
				source: "knowledge_artifact" as const,
				filename: "second.md",
				title: "Second document",
				mimeType: "text/markdown",
				artifactId: "artifact-2",
			},
		];

		const { rerender } = renderWorkspace({
			open: true,
			documents,
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});
		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		frames.shift()?.(0);
		await waitFor(() => {
			expect(desktopWorkspace).toHaveClass("workspace-fade-in");
		});

		await rerender({ activeDocumentId: "doc-2" });
		await tick();

		// Still the open column: switching documents is not the panel arriving again.
		expect(desktopWorkspace).toHaveClass("workspace-fade-in");
	});

	it("uses an expanded workspace layout with rail and preview column sharing the extra width", async () => {
		renderWorkspace({
			open: true,
			presentation: "expanded",
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "first.pdf",
					title: "First document",
					mimeType: "application/pdf",
					artifactId: "artifact-1",
				},
				{
					id: "doc-2",
					source: "knowledge_artifact",
					filename: "second.pdf",
					title: "Second document",
					mimeType: "application/pdf",
					artifactId: "artifact-2",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		const main = within(desktopWorkspace).getByTestId("workspace-main");

		expect(desktopWorkspace).toHaveClass("workspace-shell-expanded");
		expect(main).toHaveAttribute("data-presentation", "expanded");
		expect(main).toHaveAttribute("data-layout", "rail-and-preview");
		expect(desktopWorkspace.style.transform).toContain("scale");
		// The X closes the expanded panel (below), so the way back to the dock is
		// a button of its own, beside it.
		expect(
			within(desktopWorkspace).getByRole("button", {
				name: /return .* docked workspace/i,
			}),
		).toBeInTheDocument();
		expect(
			within(main).getByTestId("workspace-document-column"),
		).toBeInTheDocument();
	});

	it("closes an expanded workspace from its X instead of docking it, and docks it from its own button, Escape and a press outside", async () => {
		const onCloseWorkspace = vi.fn();
		const onPresentationChange = vi.fn();
		const props = {
			open: true,
			presentation: "expanded" as const,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact" as const,
					filename: "document.pdf",
					title: "Document",
					mimeType: "application/pdf",
					artifactId: "artifact-1",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace,
			onPresentationChange,
		};
		renderWorkspace(props);
		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});

		await fireEvent.click(
			within(desktopWorkspace).getByRole("button", {
				name: "Close document workspace",
			}),
		);
		expect(onCloseWorkspace).toHaveBeenCalledTimes(1);
		expect(onPresentationChange).not.toHaveBeenCalled();

		await fireEvent.click(
			within(desktopWorkspace).getByRole("button", {
				name: /return .* docked workspace/i,
			}),
		);
		await fireEvent.keyDown(window, { key: "Escape" });
		await fireEvent.pointerDown(document.body);
		await waitFor(() => {
			expect(onPresentationChange).toHaveBeenCalledTimes(3);
		});
		expect(onPresentationChange).toHaveBeenCalledWith("docked");
		expect(onCloseWorkspace).toHaveBeenCalledTimes(1);
	});

	it("closes an expanded workspace when Escape is pressed", async () => {
		const onCloseWorkspace = vi.fn();

		renderWorkspace({
			open: true,
			presentation: "expanded",
			returnToDockedOnExpandedClose: false,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "document.pdf",
					title: "Document",
					mimeType: "application/pdf",
					artifactId: "artifact-1",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace,
		});

		await fireEvent.keyDown(window, { key: "Escape" });

		expect(onCloseWorkspace).toHaveBeenCalledTimes(1);
	});

	it("closes an expanded workspace when pressing outside the desktop shell", async () => {
		const onCloseWorkspace = vi.fn();

		renderWorkspace({
			open: true,
			presentation: "expanded",
			returnToDockedOnExpandedClose: false,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "document.pdf",
					title: "Document",
					mimeType: "application/pdf",
					artifactId: "artifact-1",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace,
		});

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});

		await fireEvent.pointerDown(desktopWorkspace);
		expect(onCloseWorkspace).not.toHaveBeenCalled();

		document.body.dispatchEvent(
			new PointerEvent("pointerdown", { bubbles: true }),
		);

		expect(onCloseWorkspace).toHaveBeenCalledTimes(1);
	});

	it("keeps an expanded mobile workspace open when pressing inside the mobile shell", async () => {
		const onCloseWorkspace = vi.fn();

		renderWorkspace({
			open: true,
			presentation: "expanded",
			returnToDockedOnExpandedClose: false,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "document.pdf",
					title: "Document",
					mimeType: "application/pdf",
					artifactId: "artifact-1",
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace,
		});

		const mobileWorkspace = document.querySelector(
			".workspace-shell-mobile",
		) as HTMLElement;

		await fireEvent.pointerDown(mobileWorkspace);

		expect(onCloseWorkspace).not.toHaveBeenCalled();
	});

	it("opens chat-generated PPTX files through the shared docked workspace renderer", async () => {
		(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
			() => new Promise(() => undefined),
		);

		renderWorkspace({
			open: true,
			presentation: "docked",
			documents: [
				{
					id: "chat-pptx",
					source: "chat_generated_file",
					filename: "slides.pptx",
					title: "Slides",
					mimeType:
						"application/vnd.openxmlformats-officedocument.presentationml.presentation",
					artifactId: null,
					previewUrl: "/api/chat/files/chat-pptx/preview",
				},
			],
			availableDocuments: [],
			activeDocumentId: "chat-pptx",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/chat/files/chat-pptx/preview",
			);
		});
		expect(
			screen.getAllByRole("region", { name: "slides.pptx" }).length,
		).toBeGreaterThan(0);
		expect(
			screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
		).toHaveClass("workspace-shell-desktop");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("opens Knowledge DOCX and XLSX files through the expanded shared workspace renderer", async () => {
		(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
			() => new Promise(() => undefined),
		);

		const documents = [
			{
				id: "knowledge-docx",
				source: "knowledge_artifact" as const,
				filename: "brief.docx",
				title: "Brief",
				mimeType:
					"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				artifactId: "artifact-docx",
			},
			{
				id: "knowledge-xlsx",
				source: "knowledge_artifact" as const,
				filename: "spreadsheet.xlsx",
				title: "Spreadsheet",
				mimeType:
					"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
				artifactId: "artifact-xlsx",
			},
		];

		const { rerender } = renderWorkspace({
			open: true,
			presentation: "expanded",
			documents,
			availableDocuments: [],
			activeDocumentId: "knowledge-docx",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/knowledge/artifact-docx/preview",
			);
		});
		expect(
			screen.getAllByRole("region", { name: "brief.docx" }).length,
		).toBeGreaterThan(0);

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		await rerender({ activeDocumentId: "knowledge-xlsx" });

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/knowledge/artifact-xlsx/preview",
			);
		});
		expect(
			screen.getAllByRole("region", { name: "spreadsheet.xlsx" }).length,
		).toBeGreaterThan(0);
		expect(desktopWorkspace).toHaveClass("workspace-shell-expanded");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("opens image previews in docked Chat, expanded Chat, and expanded Knowledge workspace layouts", async () => {
		(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
			ok: true,
			blob: () =>
				Promise.resolve(new Blob(["image data"], { type: "image/png" })),
		});
		const chatImage = {
			id: "chat-image",
			source: "chat_generated_file" as const,
			filename: "chart.png",
			title: "Chart",
			mimeType: "image/png",
			artifactId: null,
			previewUrl: "/api/chat/files/chat-image/preview",
		};
		const knowledgeImage = {
			id: "knowledge-image",
			source: "knowledge_artifact" as const,
			filename: "scan.png",
			title: "Scan",
			mimeType: "image/png",
			artifactId: "artifact-image",
		};

		const { rerender } = renderWorkspace({
			open: true,
			presentation: "docked",
			documents: [chatImage],
			availableDocuments: [],
			activeDocumentId: "chat-image",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});

		await waitFor(() => {
			expect(screen.getAllByAltText("chart.png").length).toBeGreaterThan(0);
		});
		expect(global.fetch).toHaveBeenCalledWith(
			"/api/chat/files/chat-image/preview",
		);
		let desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(desktopWorkspace).not.toHaveClass("workspace-shell-expanded");

		await rerender({ presentation: "expanded" });
		desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(desktopWorkspace).toHaveClass("workspace-shell-expanded");
		expect(screen.getAllByAltText("chart.png").length).toBeGreaterThan(0);

		await rerender({
			documents: [knowledgeImage],
			activeDocumentId: "knowledge-image",
			presentation: "expanded",
		});
		await waitFor(() => {
			expect(screen.getAllByAltText("scan.png").length).toBeGreaterThan(0);
		});
		expect(global.fetch).toHaveBeenCalledWith(
			"/api/knowledge/artifact-image/preview",
		);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	describe("Multi-page document navigation", () => {
		it("renders scrollable page container for multi-page documents", async () => {
			const pdfDocument: DocumentWorkspaceItem & {
				totalPages: number;
				currentPage: number;
			} = {
				id: "doc-pdf",
				source: "knowledge_artifact",
				filename: "report.pdf",
				title: "Annual Report",
				documentFamilyId: "family-report",
				documentLabel: "Annual Report",
				documentRole: "report",
				versionNumber: 1,
				mimeType: "application/pdf",
				artifactId: "artifact-pdf",
				totalPages: 10,
				currentPage: 1,
			};

			renderWorkspace({
				open: true,
				documents: [pdfDocument],
				availableDocuments: [],
				activeDocumentId: "doc-pdf",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});

			expect(
				within(desktopWorkspace).queryByTestId("page-scroll-container"),
			).toBeInTheDocument();

			const prevArrow =
				within(desktopWorkspace).queryByLabelText(/previous page/i);
			const nextArrow = within(desktopWorkspace).queryByLabelText(/next page/i);
			expect(prevArrow).not.toBeInTheDocument();
			expect(nextArrow).not.toBeInTheDocument();
			expect(
				within(desktopWorkspace).queryByTestId("page-input"),
			).not.toBeInTheDocument();
		});
	});

	describe("Resizable panel", () => {
		it("opens generated document previews at a wider PDF-friendly default width", async () => {
			Object.defineProperty(window, "innerWidth", {
				value: 1600,
				configurable: true,
			});

			renderWorkspace({
				open: true,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});

			expect(askedWidth(desktopWorkspace)).toBe("950px");
		});

		it("can be dragged to resize to a new width", async () => {
			renderWorkspace({
				open: true,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});
			const resizeHandle =
				within(desktopWorkspace).getByTestId("resize-handle");

			Object.defineProperty(desktopWorkspace, "offsetWidth", {
				value: 500,
				configurable: true,
			});

			resizeHandle.setPointerCapture = vi.fn();
			await fireEvent.pointerDown(resizeHandle, {
				clientX: 500,
				button: 0,
				isPrimary: true,
			});
			resizeHandle.dispatchEvent(
				new PointerEvent("pointermove", { clientX: 400, bubbles: true }),
			);
			await tick();
			await fireEvent.pointerUp(resizeHandle);
			await tick();

			expect(askedWidth(desktopWorkspace)).toBe("600px");
		});

		it("resets the docked workspace width when the resize handle is double-clicked", async () => {
			renderWorkspace({
				open: true,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});
			const resizeHandle =
				within(desktopWorkspace).getByTestId("resize-handle");

			Object.defineProperty(desktopWorkspace, "offsetWidth", {
				value: 500,
				configurable: true,
			});

			resizeHandle.setPointerCapture = vi.fn();
			await fireEvent.pointerDown(resizeHandle, {
				clientX: 500,
				button: 0,
				isPrimary: true,
			});
			resizeHandle.dispatchEvent(
				new PointerEvent("pointermove", { clientX: 400, bubbles: true }),
			);
			await fireEvent.pointerUp(resizeHandle);
			await tick();
			expect(askedWidth(desktopWorkspace)).not.toBe("950px");

			await fireEvent.dblClick(resizeHandle);
			await tick();

			expect(askedWidth(desktopWorkspace)).toBe("950px");
		});

		it("respects minimum width constraint during resize", async () => {
			renderWorkspace({
				open: true,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});
			const resizeHandle =
				within(desktopWorkspace).getByTestId("resize-handle");

			Object.defineProperty(desktopWorkspace, "offsetWidth", {
				value: 500,
				configurable: true,
			});

			resizeHandle.setPointerCapture = vi.fn();
			await fireEvent.pointerDown(resizeHandle, {
				clientX: 500,
				button: 0,
				isPrimary: true,
			});
			resizeHandle.dispatchEvent(
				new PointerEvent("pointermove", { clientX: 1000, bubbles: true }),
			);
			await tick();
			await fireEvent.pointerUp(resizeHandle);
			await tick();

			const width = parseInt(askedWidth(desktopWorkspace), 10);
			expect(width).toBe(320);
		});

		it("respects maximum width constraint during resize", async () => {
			renderWorkspace({
				open: true,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});
			const resizeHandle =
				within(desktopWorkspace).getByTestId("resize-handle");

			Object.defineProperty(desktopWorkspace, "offsetWidth", {
				value: 500,
				configurable: true,
			});

			resizeHandle.setPointerCapture = vi.fn();
			await fireEvent.pointerDown(resizeHandle, {
				clientX: 500,
				button: 0,
				isPrimary: true,
			});
			resizeHandle.dispatchEvent(
				new PointerEvent("pointermove", { clientX: 0, bubbles: true }),
			);
			await tick();
			await fireEvent.pointerUp(resizeHandle);
			await tick();

			const width = parseInt(askedWidth(desktopWorkspace), 10);
			const maxWidth = window.innerWidth * 0.68;
			expect(width).toBeLessThanOrEqual(Math.ceil(maxWidth));
		});
	});

	describe("Fade animation", () => {
		it("has transition class for opacity/transform when opening/closing", async () => {
			const { rerender } = renderWorkspace({
				open: false,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

			await rerender({ open: true });

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});

			const classList = desktopWorkspace.className;
			const hasTransition =
				classList.includes("transition") ||
				classList.includes("fade") ||
				classList.includes("opacity");
			expect(hasTransition).toBe(true);
		});

		it("applies fade-in animation when opening", async () => {
			const { rerender } = renderWorkspace({
				open: false,
				documents: [
					{
						id: "doc-1",
						source: "knowledge_artifact",
						filename: "document.pdf",
						title: "Document",
						mimeType: "application/pdf",
						artifactId: null,
					},
				],
				availableDocuments: [],
				activeDocumentId: "doc-1",
				onSelectDocument: vi.fn(),
				onOpenDocument: vi.fn(),
				onCloseDocument: vi.fn(),
				onCloseWorkspace: vi.fn(),
			});

			await rerender({ open: true });

			const desktopWorkspace = screen.getByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			});

			// The open state is the column's width (its transition is in the stylesheet).
			await waitFor(() => {
				expect(desktopWorkspace).toHaveClass("workspace-fade-in");
			});
		});
	});

	// Existing tests below...
	it("shows one History clock for generated files and restores an earlier version from Compare with now", async () => {
		const older = {
			id: "artifact-v1",
			title: "Notes",
			filename: "notes.txt",
			mimeType: "text/plain",
			createdAt: 1,
			version: 1,
			restoredFrom: null,
		};
		const current = { ...older, id: "artifact-v2", version: 2 };
		const restored = {
			...older,
			id: "artifact-v3",
			version: 3,
			restoredFrom: 1,
		};
		const onOpenDocument = vi.fn();
		vi.mocked(fetch).mockImplementation(async (input, config) => {
			const url = String(input);
			if (url.endsWith("/file-history")) {
				return Response.json({
					versions:
						config?.method === "POST"
							? [restored, current, older]
							: [current, older],
				});
			}
			return new Response(
				url.includes("artifact-v1") ? "First result" : "Current result",
			);
		});

		renderWorkspace({
			open: true,
			documents: [
				makeWorkspaceDocument({
					id: "chat-file-v2",
					source: "chat_generated_file",
					sourceChatFileId: "chat-file-v2",
					documentFamilyId: "notes-family",
					artifactId: current.id,
					filename: current.filename,
					mimeType: current.mimeType,
					kind: "file",
				}),
			],
			activeDocumentId: "chat-file-v2",
			onOpenDocument,
		});
		const panel = within(
			screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
		);
		await fireEvent.click(panel.getByRole("button", { name: "History" }));
		await fireEvent.click(
			await panel.findByRole("button", { name: "Compare with now" }),
		);
		const history = within(panel.getByTestId("file-history"));
		expect(await history.findByText(/First result/)).toBeInTheDocument();
		expect(await history.findByText(/Current result/)).toBeInTheDocument();
		await fireEvent.click(
			panel.getByRole("button", { name: "Restore this version" }),
		);
		expect(await panel.findByText("Version 3")).toBeInTheDocument();
		const notices = get(toasts);
		clearToasts();
		expect(notices).toEqual([
			expect.objectContaining({
				type: "success",
				message: "Restored version 1 as version 3. Nothing was lost.",
			}),
		]);
		expect(panel.getByText("Version 2")).toBeInTheDocument();
		expect(panel.getByText("Version 1")).toBeInTheDocument();
		expect(fetch).toHaveBeenCalledWith(
			"/api/knowledge/artifact-v2/file-history",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({
					versionId: "artifact-v1",
					expectedCurrentId: "artifact-v2",
				}),
			}),
		);
		await fireEvent.click(
			panel.getByRole("button", { name: "Open current version" }),
		);
		expect(onOpenDocument).toHaveBeenCalledWith(
			expect.objectContaining({ artifactId: restored.id }),
		);
	});

	it("keeps a library upload single-version", () => {
		renderWorkspace({
			open: true,
			documents: [
				makeWorkspaceDocument({
					id: "upload",
					source: "knowledge_artifact",
					artifactId: "upload",
					filename: "upload.txt",
				}),
			],
			activeDocumentId: "upload",
		});
		const panel = within(
			screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
		);
		expect(
			panel.queryByRole("button", { name: "History" }),
		).not.toBeInTheDocument();
	});

	it("uses the header document title as the source-message affordance for origin metadata", async () => {
		const onJumpToSource = vi.fn();

		renderWorkspace({
			open: true,
			documents: [
				{
					id: "doc-v2",
					source: "knowledge_artifact",
					filename: "brief-v2.pdf",
					title: "Client Brief",
					documentFamilyId: "family-brief",
					documentLabel: "Client Brief",
					documentRole: "brief",
					versionNumber: 2,
					originConversationId: "conv-1",
					originAssistantMessageId: "assistant-1",
					mimeType: "application/pdf",
					artifactId: null,
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-v2",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onJumpToSource,
			onCloseDocument: vi.fn(),
			onCloseWorkspace: vi.fn(),
		});

		const desktopWorkspace = screen.getByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(
			within(desktopWorkspace).queryByRole("button", {
				name: /compare versions/i,
			}),
		).not.toBeInTheDocument();
		expect(
			within(desktopWorkspace).queryByText(/from assistant message/i),
		).not.toBeInTheDocument();
		expect(
			within(desktopWorkspace).getByTestId("document-provenance"),
		).toBeInTheDocument();
		expect(
			within(
				within(desktopWorkspace).getByTestId("document-provenance"),
			).queryByRole("button"),
		).not.toBeInTheDocument();
		const sourceTitle = desktopWorkspace.querySelector(
			".workspace-title-link",
		) as HTMLElement;
		await fireEvent.click(sourceTitle);

		expect(onJumpToSource).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "doc-v2",
				originConversationId: "conv-1",
				originAssistantMessageId: "assistant-1",
			}),
		);
	});

	it("keeps mobile workspace taps inside the workspace and only closes on backdrop taps", async () => {
		const onCloseWorkspace = vi.fn();
		const { container } = renderWorkspace({
			open: true,
			documents: [
				{
					id: "doc-1",
					source: "knowledge_artifact",
					filename: "notes.txt",
					title: "Notes",
					mimeType: "text/plain",
					artifactId: null,
				},
			],
			availableDocuments: [],
			activeDocumentId: "doc-1",
			onSelectDocument: vi.fn(),
			onOpenDocument: vi.fn(),
			onCloseDocument: vi.fn(),
			onCloseWorkspace,
		});

		const mobileBackdrop = container.querySelector(
			".workspace-mobile-backdrop",
		);
		const mobileWorkspace = container.querySelector(".workspace-shell-mobile");

		expect(mobileBackdrop).toBeInTheDocument();
		expect(mobileWorkspace).toBeInTheDocument();

		if (!mobileBackdrop || !mobileWorkspace) {
			throw new Error("Expected mobile workspace overlay");
		}

		await fireEvent.click(mobileWorkspace);
		expect(onCloseWorkspace).not.toHaveBeenCalled();

		await fireEvent.click(mobileBackdrop);
		expect(onCloseWorkspace).toHaveBeenCalledTimes(1);
	});
});

// Slice 0 Task S5: the panel becomes type-aware. The registry ships empty
// (no real kind body exists yet), so these tests prove the DISPATCH
// mechanism with a fixture loader rather than a real editor.
describe("DocumentWorkspace artifact-kind dispatch", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
	});

	afterEach(() => {
		delete ARTIFACT_BODIES.document;
	});

	it("renders today's preview stack for an item with no kind, unchanged", async () => {
		const { container } = renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "generated-file-1",
					source: "chat_generated_file",
					filename: "generated.txt",
					title: "Generated notes",
					mimeType: "text/plain",
					previewUrl: "/api/chat/files/generated-file-1/preview",
				}),
			],
			activeDocumentId: "generated-file-1",
		});

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="page-scroll-container"]'),
			).toHaveLength(1);
		});
		expect(screen.queryByTestId("fake-artifact-body")).not.toBeInTheDocument();
	});

	it("renders the loaded component for a kind with a registered loader, and loads it once across two re-renders", async () => {
		const loader = vi.fn(
			() => import("./__fixtures__/FakeArtifactBody.svelte"),
		);
		ARTIFACT_BODIES.document = loader;

		const { rerender } = renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "My Document",
					mimeType: null,
				}),
			],
			activeDocumentId: "doc-1",
		});

		const body = await screen.findByTestId("fake-artifact-body");
		expect(body).toHaveTextContent("My Document");
		expect(loader).toHaveBeenCalledTimes(1);

		await rerender({ activeDocumentId: "doc-1" });
		await tick();

		expect(await screen.findByTestId("fake-artifact-body")).toBeInTheDocument();
		expect(loader).toHaveBeenCalledTimes(1);
	});

	// An artifact made inside an incognito conversation only resolves for its
	// owner when the read names that conversation (fetchArtifact's
	// conversationId widens ownership scope). The panel does not know the
	// conversation on its own, so it must forward its own conversationId prop
	// into the body so a body that calls fetchArtifact can pass it through.
	it("passes the panel's conversationId prop through to the body", async () => {
		const loader = vi.fn(
			() => import("./__fixtures__/FakeArtifactBody.svelte"),
		);
		ARTIFACT_BODIES.document = loader;

		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "My Document",
					mimeType: null,
				}),
			],
			activeDocumentId: "doc-1",
			conversationId: "c-1",
		});

		const body = await screen.findByTestId("fake-artifact-body");
		expect(body).toHaveAttribute("data-conversation-id", "c-1");
	});

	it("passes null to the body when the panel has no conversationId", async () => {
		const loader = vi.fn(
			() => import("./__fixtures__/FakeArtifactBody.svelte"),
		);
		ARTIFACT_BODIES.document = loader;

		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "My Document",
					mimeType: null,
				}),
			],
			activeDocumentId: "doc-1",
		});

		const body = await screen.findByTestId("fake-artifact-body");
		expect(body).toHaveAttribute("data-conversation-id", "null");
	});

	it("renders today's preview stack for a kind with no registered loader", async () => {
		const { container } = renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "app-1",
					kind: "app",
					title: "My App",
					mimeType: null,
				}),
			],
			activeDocumentId: "app-1",
		});

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="page-scroll-container"]'),
			).toHaveLength(1);
		});
		expect(screen.queryByTestId("fake-artifact-body")).not.toBeInTheDocument();
	});

	it("does not crash when the active id matches nothing", async () => {
		const { container } = renderWorkspace({
			documents: [
				makeWorkspaceDocument({ id: "doc-1", title: "Only Document" }),
			],
			activeDocumentId: "does-not-exist",
		});

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="page-scroll-container"]'),
			).toHaveLength(1);
		});
	});
});

// Wave 2.5 Step 3 (redesign §5.1/§5.2/§8): ArtifactPanelHeader replaces the
// old "ACTIVE DOCUMENT" eyebrow, source pill, and disabled History
// placeholder for an item that declares an artifact kind; an item with no
// kind (a plain uploaded/library document, or a search-result open) keeps
// today's header exactly as it was.
describe("DocumentWorkspace panel header (Wave 2.5 Step 3)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
	});

	afterEach(() => {
		delete ARTIFACT_BODIES.document;
	});

	function withDocumentLoader() {
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeArtifactBody.svelte");
	}

	// rd/review-2-5.md:276-279 — the landmark carried one generic name ("Document
	// workspace") for every item, so a screen reader entering it heard nothing
	// about what it held. It is named for the open item now.
	describe("the panel landmark is named for what it shows (review 276-279)", () => {
		it("names an open Document 'title, Document' — desktop landmark and phone region alike", async () => {
			withDocumentLoader();
			renderWorkspace({
				documents: [
					makeWorkspaceDocument({
						id: "doc-1",
						kind: "document",
						title: "Vienna trip plan",
						mimeType: null,
					}),
				],
				activeDocumentId: "doc-1",
			});
			await screen.findByTestId("fake-artifact-body");
			expect(
				screen.getByRole("complementary", {
					name: "Vienna trip plan, Document",
				}),
			).toBeInTheDocument();
			expect(
				screen.getByRole("region", { name: "Vienna trip plan, Document" }),
			).toBeInTheDocument();
			expect(
				screen.queryByRole("complementary", { name: "Document workspace" }),
			).not.toBeInTheDocument();
		});

		it("names an item by its own kind: an App is 'title, App'", async () => {
			renderWorkspace({
				documents: [
					makeWorkspaceDocument({
						id: "app-1",
						kind: "app",
						title: "Budget tracker",
						mimeType: null,
					}),
				],
				activeDocumentId: "app-1",
			});
			expect(
				await screen.findByRole("complementary", {
					name: "Budget tracker, App",
				}),
			).toBeInTheDocument();
		});

		it("names a file (an upload or a produced file) 'filename, File'", async () => {
			renderWorkspace({
				documents: [
					makeWorkspaceDocument({
						id: "file-1",
						title: "Quarterly report",
					}),
				],
				activeDocumentId: "file-1",
			});
			expect(
				await screen.findByRole("complementary", {
					name: "Quarterly report, File",
				}),
			).toBeInTheDocument();
		});

		it("follows the selection: the name changes when another item opens", async () => {
			withDocumentLoader();
			const first = makeWorkspaceDocument({
				id: "doc-1",
				kind: "document",
				title: "Vienna trip plan",
				mimeType: null,
			});
			const second = makeWorkspaceDocument({
				id: "doc-2",
				kind: "document",
				title: "Budget",
				mimeType: null,
			});
			const { rerender } = renderWorkspace({
				documents: [first, second],
				activeDocumentId: "doc-1",
			});
			await screen.findByRole("complementary", {
				name: "Vienna trip plan, Document",
			});
			await rerender({ documents: [first, second], activeDocumentId: "doc-2" });
			expect(
				await screen.findByRole("complementary", { name: "Budget, Document" }),
			).toBeInTheDocument();
		});

		it("tells rows of one name apart (F9): a file says its extension and size, a shared name says when", async () => {
			const madeAt = new Date(2026, 9, 12, 14, 32).getTime();
			renderWorkspace({
				documents: [],
				activeDocumentId: null,
				list: {
					open: true,
					items: [
						makeWorkspaceDocument({
							id: "file-1",
							title: "itinerary.docx",
							filename: "itinerary.docx",
							kind: "file",
							sizeBytes: 10_650,
							updatedAt: madeAt,
						}),
						makeWorkspaceDocument({
							id: "app-1",
							title: "Tip calculator",
							kind: "app",
							mimeType: null,
							updatedAt: madeAt,
						}),
						makeWorkspaceDocument({
							id: "app-2",
							title: "Tip calculator",
							kind: "app",
							mimeType: null,
							updatedAt: madeAt - 20 * 60_000,
						}),
						makeWorkspaceDocument({
							id: "board-1",
							title: "Weekend board",
							kind: "canvas",
							mimeType: null,
							updatedAt: madeAt,
						}),
					],
					title: "What this chat made",
				},
			});
			// The phone's list and the desktop's are both in the document: read one.
			const rows = within(
				await screen.findByTestId("artifact-panel-list"),
			).getAllByTestId("artifact-row");
			const sub = (row: HTMLElement) =>
				row.querySelector(".artifact-row-sub")?.textContent?.trim();
			const byTitle = (title: string) =>
				rows.filter((row) => row.textContent?.includes(title));
			expect(sub(byTitle("itinerary.docx")[0])).toBe("File · DOCX · 10.4 KB");
			const apps = byTitle("Tip calculator").map(sub);
			expect(apps).toHaveLength(2);
			for (const line of apps) expect(line).toMatch(/^App · .*\d{2}:\d{2}$/);
			expect(new Set(apps).size).toBe(2);
			// A name nobody shares says no time.
			expect(sub(byTitle("Weekend board")[0])).not.toMatch(/\d{2}:\d{2}/);
		});

		it("lists an item being made again as a row that says so, above the rest, even when nothing else is listed (F29)", async () => {
			renderWorkspace({
				documents: [],
				activeDocumentId: null,
				list: {
					open: true,
					items: [],
					title: "What this chat made",
					pending: [{ id: "app-1", kind: "app", title: "Tip calculator" }],
				},
			});
			const list = await screen.findByTestId("artifact-panel-list");
			const rows = within(list).getAllByTestId("artifact-row");
			expect(rows).toHaveLength(1);
			expect(rows[0]).toHaveTextContent("Tip calculator");
			expect(rows[0]).toHaveTextContent("Regenerating…");
			expect(rows[0]).toBeDisabled();
			// Not the empty list's line: something is being made.
			expect(
				within(list).queryByText("Nothing made here yet."),
			).not.toBeInTheDocument();
		});

		it("shows each picture's thumbnail in its row, read in its chat's scope (Task 22)", async () => {
			renderWorkspace({
				documents: [],
				activeDocumentId: null,
				list: {
					open: true,
					title: "What this chat made",
					items: [
						makeWorkspaceDocument({
							id: "img-1",
							title: "Cosy room",
							kind: "image",
							artifactId: "img-1",
							conversationId: "conv-1",
							imagePreview: {
								fileId: "file-1",
								width: 1248,
								height: 832,
								hasAlpha: false,
							},
						}),
						makeWorkspaceDocument({ id: "doc-1", title: "Trip plan" }),
					],
				},
			});
			const list = await screen.findByTestId("artifact-panel-list");
			const thumbs = within(list).getAllByTestId("artifact-row-thumb");
			expect(thumbs).toHaveLength(1);
			expect(thumbs[0].querySelector("img")?.getAttribute("src")).toBe(
				"/api/images/files/file-1?variant=thumb&conversationId=conv-1",
			);
		});

		// Task 22b: "I also meant a gallery view inside the chat artifact list sidebar."
		describe("the list's gallery", () => {
			const items = () => [
				makeWorkspaceDocument({
					id: "img-1",
					title: "Cosy room",
					kind: "image",
					artifactId: "img-1",
					conversationId: "conv-1",
					imagePreview: {
						fileId: "file-1",
						width: 1248,
						height: 832,
						hasAlpha: false,
					},
				}),
				makeWorkspaceDocument({
					id: "doc-1",
					title: "Trip plan",
					kind: "document",
				}),
			];

			beforeEach(() => {
				localStorage.clear();
			});

			it("offers List and Grid, List first; Grid draws a tile per item and a press opens it as a row does", async () => {
				const onSelectDocument = vi.fn();
				const onListOpenChange = vi.fn();
				renderWorkspace({
					documents: [],
					activeDocumentId: null,
					onSelectDocument,
					onListOpenChange,
					list: { open: true, title: "What this chat made", items: items() },
				});
				const list = await screen.findByTestId("artifact-panel-list");
				const listButton = within(list).getByRole("button", {
					name: "List view",
				});
				expect(listButton).toHaveAttribute("aria-pressed", "true");
				expect(
					within(list).queryByTestId("artifact-panel-grid"),
				).not.toBeInTheDocument();

				await fireEvent.click(
					within(list).getByRole("button", { name: "Grid view" }),
				);
				const grid = within(list).getByTestId("artifact-panel-grid");
				expect(within(list).queryAllByTestId("artifact-row")).toHaveLength(0);
				const tiles = within(grid).getAllByTestId("artifact-panel-grid-tile");
				expect(tiles).toHaveLength(2);
				expect(
					tiles[0]
						.querySelector('[data-testid="item-grid-thumb"] img')
						?.getAttribute("src"),
				).toBe("/api/images/files/file-1?variant=thumb&conversationId=conv-1");
				expect(
					tiles[1].querySelector('[data-testid="item-grid-thumb"]'),
				).toBeNull();
				expect(tiles[1]).toHaveTextContent("Trip plan");

				await fireEvent.click(tiles[1]);
				expect(onSelectDocument).toHaveBeenCalledWith("doc-1");
				expect(onListOpenChange).toHaveBeenCalledWith(false);
			});

			// Applied changes are reviewed inside the Document.
			it("keeps a Document's time and omits the former pending-review badge", async () => {
				renderWorkspace({
					documents: [],
					activeDocumentId: null,
					list: {
						open: true,
						title: "What this chat made",
						items: [
							makeWorkspaceDocument({
								id: "doc-1",
								title: "Trip plan",
								kind: "document",
								pendingReviewCount: 2,
								updatedAt: Date.now() - 120_000,
							}),
						],
					},
				});
				const list = await screen.findByTestId("artifact-panel-list");
				await fireEvent.click(
					within(list).getByRole("button", { name: "Grid view" }),
				);
				const tile = within(list).getByTestId("artifact-panel-grid-tile");
				expect(within(tile).queryByTestId("item-grid-badge")).toBeNull();
				expect(tile).toHaveTextContent(/Document · 2 min/);
			});

			it("remembers the choice for this viewer under its own key, apart from the library's", async () => {
				renderWorkspace({
					documents: [],
					activeDocumentId: null,
					list: { open: true, title: "What this chat made", items: items() },
				});
				const list = await screen.findByTestId("artifact-panel-list");
				await fireEvent.click(
					within(list).getByRole("button", { name: "Grid view" }),
				);
				expect(localStorage.getItem("artifactPanelListView")).toBe("grid");
				expect(localStorage.getItem("knowledgeDocumentsView")).toBeNull();
			});

			it("opens in the grid when the viewer chose it before", async () => {
				localStorage.setItem("artifactPanelListView", "grid");
				renderWorkspace({
					documents: [],
					activeDocumentId: null,
					list: { open: true, title: "What this chat made", items: items() },
				});
				const list = await screen.findByTestId("artifact-panel-list");
				expect(
					within(list).getByTestId("artifact-panel-grid"),
				).toBeInTheDocument();
			});
		});

		it("names the list for what it lists, not 'Document workspace'", async () => {
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
				activeDocumentId: "doc-1",
				list: {
					open: true,
					items: [
						{
							...makeWorkspaceDocument({
								id: "list-1",
								title: "Vienna itinerary",
							}),
						},
					],
					title: "What this chat made",
				},
			});
			expect(
				await screen.findByRole("complementary", {
					name: "What this chat made",
				}),
			).toBeInTheDocument();
		});
	});

	it("renders the shared header for an artifact-kind item, not the legacy eyebrow/source pill", async () => {
		withDocumentLoader();
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "Vienna trip plan",
					versionNumber: 6,
					updatedAt: Date.now() - 12 * 60 * 1000,
					lastAuthor: "alfy",
					lastKind: "alfy_edit",
					mimeType: null,
				}),
			],
			activeDocumentId: "doc-1",
		});

		await screen.findByTestId("fake-artifact-body");
		const shell = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		})[0];

		expect(
			within(shell).getByRole("heading", { name: "Vienna trip plan" }),
		).toBeInTheDocument();
		// The kind label appears once, plainly, with the latest moment alongside
		// it in the history button — never a version number, and never the old
		// duplicated "ACTIVE DOCUMENT" eyebrow or a source pill. A Document's
		// History is the panel's own mode, so its button is there from the start.
		expect(within(shell).getByText("Document")).toBeInTheDocument();
		expect(
			within(shell).getByTestId("artifact-history-button"),
		).toHaveTextContent("12 min ago");
		expect(within(shell).queryByText(/^v\d/)).not.toBeInTheDocument();
		expect(
			within(shell).queryByText("Active document"),
		).not.toBeInTheDocument();
		expect(
			within(shell).queryByTestId("document-provenance"),
		).not.toBeInTheDocument();
		// The disabled History placeholder is gone outright (redesign §5.2:
		// "no disabled placeholders").
		expect(
			within(shell).queryByRole("button", { name: "History" }),
		).not.toBeInTheDocument();
	});

	// Wave 2.5 polish G1-B (one latest moment everywhere, ruling 76): the open
	// item now arrives as a NEW object whenever its moment moves. The body
	// registers its panel actions once, when it mounts, so the workspace must
	// reset them only when a DIFFERENT item is open — never because the same
	// item's moment changed, which would turn the history button back into
	// plain text for good.
	it("keeps the history button a button when the open item's own latest moment changes", async () => {
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeVersionedArtifactBody.svelte");
		const doc = (
			versionNumber: number,
			lastAuthor: "user" | "alfy",
			lastKind: "user_edit" | "alfy_edit",
		) =>
			makeWorkspaceDocument({
				id: "doc-1",
				kind: "document",
				title: "Vienna trip plan",
				versionNumber,
				updatedAt: Date.now() - 2 * 60 * 1000,
				lastAuthor,
				lastKind,
				mimeType: null,
			});
		const { rerender } = renderWorkspace({
			documents: [doc(1, "user", "user_edit")],
			activeDocumentId: "doc-1",
		});
		await screen.findByTestId("fake-versioned-artifact-body");
		const shell = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		})[0];
		await waitFor(() => {
			expect(
				within(shell).getByRole("button", {
					name: "History. Last change: edited by you 2 min ago",
				}),
			).toBeInTheDocument();
		});

		await rerender({
			documents: [doc(4, "alfy", "alfy_edit")],
			activeDocumentId: "doc-1",
		});

		await waitFor(() => {
			expect(
				within(shell).getByTestId("artifact-version-pill"),
			).toHaveTextContent("2 min ago");
		});
		expect(
			within(shell).getByRole("button", {
				name: "History. Last change: changed by Alfy 2 min ago",
			}),
		).toBeInTheDocument();
		// The number is never printed.
		expect(within(shell).queryByText(/\bv4\b/)).not.toBeInTheDocument();
	});

	// RV-3 I2: the page awaits the open body's `flush` before a chat turn starts, so
	// a turn that makes Alfy change the board finds the reader's last step saved.
	// The panel is only the courier: it hands the page whatever the open body
	// registered, and takes it back when that body is gone.
	describe("the open body's flush, for the page", () => {
		it("hands the page the flush the open body registered, and takes it back when another item is open", async () => {
			ARTIFACT_BODIES.document = () =>
				import("./__fixtures__/FakeFlushingArtifactBody.svelte");
			const onFlushReady = vi.fn();
			const { rerender } = renderWorkspace({
				documents: [
					makeWorkspaceDocument({
						id: "doc-1",
						kind: "document",
						title: "Vienna trip plan",
						mimeType: null,
					}),
					makeWorkspaceDocument({
						id: "file-1",
						source: "chat_generated_file",
						filename: "generated.txt",
						title: "Generated notes",
						mimeType: "text/plain",
					}),
				],
				activeDocumentId: "doc-1",
				onFlushReady,
			});
			await screen.findByTestId("fake-flushing-artifact-body");

			await waitFor(() => {
				expect(onFlushReady).toHaveBeenLastCalledWith(fakeFlush);
			});
			// The function it was handed is the body's own, and works.
			const handed = onFlushReady.mock.calls.at(-1)?.[0] as () => Promise<void>;
			await handed();
			expect(fakeFlush).toHaveBeenCalledTimes(1);

			// Another item (a file has no body to flush): the page is told there is none.
			await rerender({ activeDocumentId: "file-1", onFlushReady });
			await waitFor(() => {
				expect(onFlushReady).toHaveBeenLastCalledWith(null);
			});
		});

		it("tells the page there is nothing to flush while the open body registered none", async () => {
			ARTIFACT_BODIES.document = () =>
				import("./__fixtures__/FakeArtifactBody.svelte");
			const onFlushReady = vi.fn();
			renderWorkspace({
				documents: [
					makeWorkspaceDocument({
						id: "doc-1",
						kind: "document",
						title: "Vienna trip plan",
						mimeType: null,
					}),
				],
				activeDocumentId: "doc-1",
				onFlushReady,
			});
			await screen.findByTestId("fake-artifact-body");

			await waitFor(() => {
				expect(onFlushReady).toHaveBeenCalled();
			});
			expect(onFlushReady).toHaveBeenLastCalledWith(null);
		});
	});

	// Final polish D1 (rd/recheck2.md): the body registers its actions once, when
	// it mounts, and the workspace used to null them on every change of the open
	// item — after that swap the header never got them back. Whatever item the
	// panel shows, in whatever order (a second Document, a file in between, back
	// to the first), the header carries the controls of the body that is mounted
	// for it.
	it("gives every item the panel swaps to its own header controls: a second Document, a file in between, and back (final polish D1)", async () => {
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeVersionedArtifactBody.svelte");
		const documents = [
			makeWorkspaceDocument({
				id: "doc-1",
				kind: "document",
				title: "Alpha",
				versionNumber: 1,
				updatedAt: Date.now() - 60_000,
				lastAuthor: "user",
				lastKind: "user_edit",
				mimeType: null,
			}),
			makeWorkspaceDocument({
				id: "doc-2",
				kind: "document",
				title: "Beta",
				versionNumber: 2,
				updatedAt: Date.now() - 60_000,
				lastAuthor: "user",
				lastKind: "user_edit",
				mimeType: null,
			}),
			makeWorkspaceDocument({
				id: "file-1",
				kind: "file",
				title: "Notes.pdf",
				versionNumber: 1,
				mimeType: "application/pdf",
			}),
		];
		const { rerender } = renderWorkspace({
			documents,
			activeDocumentId: "doc-1",
		});
		const shell = () =>
			screen.getAllByRole("complementary", { name: WORKSPACE_LANDMARK })[0];
		const expectVersionsButton = async (title: string) => {
			await waitFor(() => {
				expect(
					within(shell()).getByRole("heading", { name: title }),
				).toBeInTheDocument();
				expect(
					within(shell()).getByRole("button", {
						name: /^History\. Last change: edited by you/,
					}),
				).toBeInTheDocument();
			});
		};

		await screen.findByTestId("fake-versioned-artifact-body");
		await expectVersionsButton("Alpha");

		await rerender({ documents, activeDocumentId: "doc-2" });
		await expectVersionsButton("Beta");

		// A file has no body to register anything: its header must not keep the
		// Document's button (a closure over a body that is gone).
		await rerender({ documents, activeDocumentId: "file-1" });
		await waitFor(() => {
			expect(
				within(shell()).getByRole("heading", { name: "Notes.pdf" }),
			).toBeInTheDocument();
		});
		expect(
			within(shell()).queryByRole("button", { name: /^History\./ }),
		).not.toBeInTheDocument();

		await rerender({ documents, activeDocumentId: "doc-1" });
		await expectVersionsButton("Alpha");
	});

	it("moves focus to the panel title when a document opens (redesign §5.4, Wave 2.5 review F2)", async () => {
		// The review's own finding: opening the panel did not move focus to
		// the title/first row, so a screen-reader user got no announcement of
		// what just appeared. `data-testid="artifact-panel-title"` carries
		// `tabindex="-1"` specifically so it is a valid focus target here.
		withDocumentLoader();
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "Vienna trip plan",
				}),
			],
			activeDocumentId: "doc-1",
		});

		await screen.findByTestId("fake-artifact-body");
		await waitFor(() => {
			expect(document.activeElement).toHaveAttribute(
				"data-testid",
				"artifact-panel-title",
			);
		});
		expect(document.activeElement).toHaveTextContent("Vienna trip plan");
	});

	// Ruling 76 (P5): the header used to carry one fixed line, "You and Alfy ·
	// edited {when}", whoever had made the last change. It now says who and what.
	it("says who made the last change and when in the header, not a fixed 'You and Alfy' line", async () => {
		withDocumentLoader();
		const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					kind: "document",
					title: "Vienna trip plan",
					updatedAt: fiveMinutesAgo,
					lastAuthor: "user",
					lastKind: "restore",
				}),
			],
			activeDocumentId: "doc-1",
		});

		await screen.findByTestId("fake-artifact-body");
		const shell = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		})[0];
		expect(
			within(shell).getByTestId("artifact-history-button"),
		).toHaveTextContent("5 min ago");
		expect(within(shell).queryByText(/You and Alfy/)).not.toBeInTheDocument();
	});

	it("uses a Back control and one metadata line for an uploaded file", async () => {
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({
					id: "doc-1",
					title: "Uploaded receipt.pdf",
				}),
			],
			activeDocumentId: "doc-1",
		});

		const shell = await screen.findByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(
			within(shell).getByRole("button", { name: "Back" }),
		).toBeInTheDocument();
		expect(
			within(shell).getByTestId("document-provenance"),
		).toBeInTheDocument();
	});

	it("the breadcrumb returns to the list without closing the whole panel", async () => {
		withDocumentLoader();
		const plan = makeWorkspaceDocument({
			id: "doc-1",
			kind: "document",
			title: "Plan",
		});
		const { onListOpenChange, onCloseWorkspace } = renderWorkspace({
			documents: [plan],
			activeDocumentId: "doc-1",
			list: { open: false, items: [plan] },
		});

		await screen.findByTestId("fake-artifact-body");
		const shell = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		})[0];
		await fireEvent.click(
			within(shell).getByRole("button", { name: "Back to this chat's items" }),
		);

		expect(onListOpenChange).toHaveBeenCalledWith(true);
		expect(onCloseWorkspace).not.toHaveBeenCalled();
	});

	// RV-F, M-11: a host with no list (the Knowledge page, a project's Files
	// dialog) has nothing for "This chat" to go back to: it was a button that did
	// nothing, under a heading naming a chat the reader may not be in.
	it("draws no breadcrumb in a host that has no list to go back to", async () => {
		withDocumentLoader();
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({ id: "doc-1", kind: "document", title: "Plan" }),
			],
			activeDocumentId: "doc-1",
		});

		await screen.findByTestId("fake-artifact-body");

		const shells = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		for (const shell of shells) {
			expect(
				within(shell).queryByRole("button", {
					name: "Back to this chat's items",
				}),
			).not.toBeInTheDocument();
		}
		expect(
			screen.queryByRole("button", { name: "Back to this chat's items" }),
		).not.toBeInTheDocument();
	});

	it("closes the workspace from the header's Close action", async () => {
		withDocumentLoader();
		const { onCloseWorkspace } = renderWorkspace({
			documents: [
				makeWorkspaceDocument({ id: "doc-1", kind: "document", title: "Plan" }),
			],
			activeDocumentId: "doc-1",
		});

		await screen.findByTestId("fake-artifact-body");
		const shell = screen.getAllByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		})[0];
		await fireEvent.click(
			within(shell).getByRole("button", { name: "Close document workspace" }),
		);

		expect(onCloseWorkspace).toHaveBeenCalledOnce();
	});

	// OpenDocumentsRail only ever draws itself with 2+ open tabs, so both
	// cases below open two.
	it("hides the open-documents rail for an artifact-kind item", async () => {
		withDocumentLoader();
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({ id: "doc-1", kind: "document", title: "Plan" }),
				makeWorkspaceDocument({
					id: "doc-1b",
					kind: "document",
					title: "Budget",
				}),
			],
			activeDocumentId: "doc-1",
		});
		await screen.findByTestId("fake-artifact-body");
		expect(screen.queryByTestId("open-documents-rail")).not.toBeInTheDocument();
	});

	it("keeps showing the open-documents rail for a legacy item", async () => {
		renderWorkspace({
			documents: [
				makeWorkspaceDocument({ id: "doc-2", title: "Legacy PDF" }),
				makeWorkspaceDocument({ id: "doc-2b", title: "Legacy PDF 2" }),
			],
			activeDocumentId: "doc-2",
		});
		expect(
			await screen.findByTestId("open-documents-rail"),
		).toBeInTheDocument();
	});
});

// Wave 2.5 Step 4 (redesign §7.2 #1/#3/#4): the panel's own open motion and
// list↔item push, both through `reducedMotionAnimate` — jsdom has no WAAPI,
// so `Element.prototype.animate` is stubbed per test, mirroring
// `motion.test.ts`'s own pattern.
describe("DocumentWorkspace panel motion (Wave 2.5 Step 4)", () => {
	let animateSpy: ReturnType<typeof vi.fn>;

	function stubMatchMedia(matches: boolean) {
		vi.stubGlobal(
			"matchMedia",
			vi.fn((query: string) => ({
				matches,
				media: query,
				onchange: null,
				addListener: () => undefined,
				removeListener: () => undefined,
				addEventListener: () => undefined,
				removeEventListener: () => undefined,
				dispatchEvent: () => false,
			})),
		);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
		stubMatchMedia(false);
		animateSpy = vi.fn(() => ({
			finished: Promise.resolve(),
			cancel: vi.fn(),
		}));
		HTMLElement.prototype.animate =
			animateSpy as unknown as typeof HTMLElement.prototype.animate;
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("enters the content from the right, with the panel's own first open", async () => {
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
		});
		await tick();

		expect(animateSpy).toHaveBeenCalledWith(
			[
				{ opacity: 0, transform: "translateX(32px)" },
				{ opacity: 1, transform: "translateX(0)" },
			],
			expect.objectContaining({ delay: 0 }),
		);
	});

	it("plays no WAAPI animation under reduced motion", async () => {
		stubMatchMedia(true);
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
		});
		await tick();

		expect(animateSpy).not.toHaveBeenCalled();
	});

	// DocumentWorkspace is a controlled component: clicking a row only fires
	// `onSelectDocument`/`onListOpenChange`, so the test plays the parent's
	// own part (as the real chat/knowledge pages do) by re-rendering with the
	// props those callbacks would cause, then checks the entrance the newly
	// mounted item content plays.
	it("pushes the item in from the right, immediately, when a list row is opened", async () => {
		const listItem = makeWorkspaceDocument({
			id: "list-item-1",
			title: "Vienna itinerary",
			kind: "file",
		});
		const { rerender, onSelectDocument, onListOpenChange } = renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
			list: { open: true, items: [listItem] },
		});
		await tick();
		animateSpy.mockClear();

		const list = await screen.findByTestId("artifact-panel-list");
		await fireEvent.click(
			within(list).getByRole("button", { name: /Vienna itinerary/ }),
		);
		expect(onSelectDocument).toHaveBeenCalledWith("list-item-1");
		expect(onListOpenChange).toHaveBeenCalledWith(false);

		await rerender({
			documents: [
				makeWorkspaceDocument({ id: "doc-1", title: "Doc" }),
				listItem,
			],
			activeDocumentId: "list-item-1",
			list: { open: false, items: [listItem] },
		});
		await tick();

		expect(animateSpy).toHaveBeenCalledWith(
			[
				{ opacity: 0, transform: "translateX(32px)" },
				{ opacity: 1, transform: "translateX(0)" },
			],
			expect.objectContaining({ delay: 0 }),
		);
	});

	// The parent can also close the list onto an item with no list row involved —
	// the chat's own card Open — and the item must still arrive as the list's
	// push, not with the direction the last push happened to leave behind (here
	// the breadcrumb's, from the left).
	it("pushes the item in from the right, immediately, when the parent closes the list with no list row pressed", async () => {
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeArtifactBody.svelte");
		try {
			const doc = makeWorkspaceDocument({
				id: "doc-1",
				kind: "document",
				title: "Plan",
			});
			const { rerender, onListOpenChange, onSelectDocument } = renderWorkspace({
				documents: [doc],
				activeDocumentId: "doc-1",
				list: { open: false, items: [doc] },
			});
			await screen.findByTestId("fake-artifact-body");
			await tick();

			const shell = screen.getAllByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			})[0];
			await fireEvent.click(
				within(shell).getByRole("button", {
					name: "Back to this chat's items",
				}),
			);
			await rerender({
				documents: [doc],
				activeDocumentId: "doc-1",
				list: { open: true, items: [doc] },
			});
			await tick();
			animateSpy.mockClear();
			vi.mocked(onListOpenChange).mockClear();

			await rerender({
				documents: [doc],
				activeDocumentId: "doc-1",
				list: { open: false, items: [doc] },
			});
			await tick();

			expect(onSelectDocument).not.toHaveBeenCalled();
			expect(onListOpenChange).not.toHaveBeenCalled();
			expect(animateSpy).toHaveBeenCalledWith(
				[
					{ opacity: 0, transform: "translateX(32px)" },
					{ opacity: 1, transform: "translateX(0)" },
				],
				expect.objectContaining({ delay: 0 }),
			);
		} finally {
			delete ARTIFACT_BODIES.document;
		}
	});

	it("pulls the list in from the left, immediately, from the header's breadcrumb", async () => {
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeArtifactBody.svelte");
		try {
			const doc = makeWorkspaceDocument({
				id: "doc-1",
				kind: "document",
				title: "Plan",
			});
			const { rerender, onListOpenChange } = renderWorkspace({
				documents: [doc],
				activeDocumentId: "doc-1",
				list: { open: false, items: [doc] },
			});
			await screen.findByTestId("fake-artifact-body");
			await tick();
			animateSpy.mockClear();

			const shell = screen.getAllByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			})[0];
			await fireEvent.click(
				within(shell).getByRole("button", {
					name: "Back to this chat's items",
				}),
			);
			expect(onListOpenChange).toHaveBeenCalledWith(true);

			await rerender({
				documents: [doc],
				activeDocumentId: "doc-1",
				list: { open: true, items: [doc] },
			});
			await tick();

			expect(animateSpy).toHaveBeenCalledWith(
				[
					{ opacity: 0, transform: "translateX(-32px)" },
					{ opacity: 1, transform: "translateX(0)" },
				],
				expect.objectContaining({ delay: 0 }),
			);
		} finally {
			delete ARTIFACT_BODIES.document;
		}
	});

	it("fades the content out, standard duration, when the panel closes", async () => {
		const { rerender } = renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
		});
		await tick();
		animateSpy.mockClear();

		await rerender({
			open: false,
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
		});
		await tick();

		expect(animateSpy).toHaveBeenCalledWith(
			[{ opacity: 1 }, { opacity: 0 }],
			expect.objectContaining({ easing: MOTION_EASING.in }),
		);
	});
});

/**
 * Owner, 2026-12: expanding the panel moves the docked composer with an eased
 * transition, no pop and no perceptible delay. The shape change holds the
 * panel's content at the size it ends at, so the composer's foot stands below
 * a shell that is still docked-high: left alone it is cut off by the shell
 * until the last frames and then pops in. The foot rides the shell's moving
 * bottom edge (`delta`, the first frame's offset) on the shell's own curve and
 * fades in on the way; docking is the mirror, fading out while it rides the
 * shrinking shell. jsdom has no layout, so every rect is zero here and the
 * delta reads 0 — the browser holds the geometry
 * (`artifact-panel-motion.spec.ts`), and these hold the contract: the same
 * tokens as the shell, both directions, and nothing under reduced motion.
 */
describe("DocumentWorkspace docked composer motion (owner, 2026-12)", () => {
	let animateSpy: ReturnType<typeof vi.fn>;

	function stubMedia({ reduced = false } = {}) {
		vi.stubGlobal(
			"matchMedia",
			vi.fn((query: string) => ({
				matches: query.includes("prefers-reduced-motion") ? reduced : true,
				media: query,
				onchange: null,
				addListener: () => undefined,
				removeListener: () => undefined,
				addEventListener: () => undefined,
				removeEventListener: () => undefined,
				dispatchEvent: () => false,
			})),
		);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeArtifactBody.svelte");
		stubMedia();
		animateSpy = vi.fn(() => ({
			finished: Promise.resolve(),
			cancel: vi.fn(),
		}));
		HTMLElement.prototype.animate =
			animateSpy as unknown as typeof HTMLElement.prototype.animate;
	});

	afterEach(() => {
		delete ARTIFACT_BODIES.document;
		vi.unstubAllGlobals();
	});

	const composerDocument = makeWorkspaceDocument({
		id: "doc-1",
		kind: "document",
		conversationId: "conv-1",
		title: "Trip plan",
	});

	/** The animations that moved the composer's foot (the shell's own insets carry no opacity). */
	function footCalls() {
		return animateSpy.mock.calls.filter(([frames]) =>
			(frames as Keyframe[]).some(
				(frame) =>
					"opacity" in frame &&
					String(frame.transform ?? "").startsWith("translateY("),
			),
		);
	}

	it("brings the composer in on the panel's own curve, starting with it rather than after it settles", async () => {
		let rerender: ((props: Record<string, unknown>) => Promise<void>) | null =
			null;
		const base = {
			presentation: "docked" as const,
			reserveDock: true,
			allowDocumentComposer: true,
			conversationId: "conv-1",
			documents: [composerDocument],
			activeDocumentId: "doc-1",
		};
		const view = renderWorkspace({
			...base,
			onPresentationChange: (next) => {
				void rerender?.({ ...base, presentation: next });
			},
		});
		rerender = view.rerender as unknown as (
			props: Record<string, unknown>,
		) => Promise<void>;
		await tick();
		animateSpy.mockClear();

		await fireEvent.click(
			within(
				screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
			).getByRole("button", { name: /expand document workspace/i }),
		);
		await tick();
		await tick();
		await tick();

		const [foot] = footCalls();
		expect(
			foot,
			"the composer's foot did not move with the panel",
		).toBeTruthy();
		expect(foot?.[0]).toEqual([
			{ opacity: 0, transform: "translateY(0px)" },
			{ opacity: 1, transform: "translateY(0)" },
		]);
		expect(foot?.[1]).toEqual(
			expect.objectContaining({
				duration: MOTION_DURATION.emphasis,
				easing: MOTION_EASING.emphasis,
			}),
		);
		// The shell's own shape animation started in the same breath.
		expect(
			animateSpy.mock.calls.some(([frames]) =>
				(frames as Keyframe[]).some((frame) => "top" in frame),
			),
		).toBe(true);
	});

	it("lets the composer leave with the panel when it docks, on the same curve", async () => {
		renderWorkspace({
			presentation: "expanded",
			reserveDock: true,
			allowDocumentComposer: true,
			conversationId: "conv-1",
			documents: [composerDocument],
			activeDocumentId: "doc-1",
		});
		await tick();
		animateSpy.mockClear();

		await fireEvent.click(
			within(
				screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
			).getByRole("button", { name: /return .* docked workspace/i }),
		);
		await tick();

		const [foot] = footCalls();
		expect(
			foot,
			"the composer's foot stayed behind while the panel docked",
		).toBeTruthy();
		expect(foot?.[0]).toEqual([
			{ opacity: 1, transform: "translateY(0px)" },
			{ opacity: 0, transform: "translateY(0)" },
		]);
		expect(foot?.[1]).toEqual(
			expect.objectContaining({
				duration: MOTION_DURATION.emphasis,
				easing: MOTION_EASING.emphasis,
			}),
		);
	});

	it("puts the composer in the panel at once for a reader who asked for no motion", async () => {
		stubMedia({ reduced: true });
		const base = {
			presentation: "docked" as const,
			reserveDock: true,
			allowDocumentComposer: true,
			conversationId: "conv-1",
			documents: [composerDocument],
			activeDocumentId: "doc-1",
		};
		const view = renderWorkspace(base);
		await tick();
		animateSpy.mockClear();

		await fireEvent.click(
			within(
				screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
			).getByRole("button", { name: /expand document workspace/i }),
		);
		await tick();
		// No shape animation and no composer motion: the parent flips the shape,
		// and the composer is in the panel in the same state.
		expect(footCalls()).toHaveLength(0);
		expect(animateSpy).not.toHaveBeenCalled();

		await view.rerender({
			...base,
			presentation: "expanded",
		});
		await tick();

		expect(
			view.container.querySelector(".workspace-composer-foot"),
			"the composer's foot is not in the expanded panel",
		).not.toBeNull();
	});
});

describe("DocumentWorkspace 'what this chat made' list", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
	});

	function listItem(
		overrides: Partial<DocumentWorkspaceItem> = {},
	): DocumentWorkspaceItem {
		return makeWorkspaceDocument({
			id: "list-item-1",
			title: "Vienna itinerary",
			kind: "file",
			...overrides,
		});
	}

	it("renders one row per list item, and the given title", async () => {
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
			list: {
				open: true,
				items: [
					listItem({ id: "list-item-1", title: "Vienna itinerary" }),
					listItem({ id: "list-item-2", title: "Budget sheet" }),
				],
				title: "What this chat made",
			},
		});

		// Scoped to the desktop landmark: the mobile and desktop shells both
		// exist in jsdom at once (no media query), so an unscoped query would
		// see the header twice, exactly like every other panel test here.
		const shell = await screen.findByRole("complementary", {
			name: "What this chat made",
		});
		expect(within(shell).getByText("What this chat made")).toBeInTheDocument();

		const list = await screen.findByTestId("artifact-panel-list");
		expect(within(list).getByText("Vienna itinerary")).toBeInTheDocument();
		expect(within(list).getByText("Budget sheet")).toBeInTheDocument();
	});

	// Redesign §5.2 shows a bare relative time on every row's right-hand side
	// ("just now", "12 min ago", …), never the "made by Alfy …" sentence the
	// in-chat card renders — that is what tells a "newest first" list apart
	// without repeating "Alfy" on every single row (§5.1 problem 4).
	it("shows each row's bare relative time", async () => {
		const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
			list: {
				open: true,
				items: [
					listItem({
						id: "list-item-1",
						title: "Vienna itinerary",
						updatedAt: fiveMinutesAgo,
					}),
				],
			},
		});

		const list = await screen.findByTestId("artifact-panel-list");
		expect(within(list).getByText("5 min ago")).toBeInTheDocument();
		expect(within(list).queryByText(/made by Alfy/)).not.toBeInTheDocument();
	});

	it("selects a row's document and closes the list", async () => {
		const { onSelectDocument, onListOpenChange } = renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
			list: {
				open: true,
				items: [listItem({ id: "list-item-1", title: "Vienna itinerary" })],
			},
		});

		const list = await screen.findByTestId("artifact-panel-list");
		// Each row is an ArtifactCard (chrome="row", redesign §5.2): the whole
		// row is the one clickable affordance, named after its title.
		await fireEvent.click(
			within(list).getByRole("button", { name: /Vienna itinerary/ }),
		);

		expect(onSelectDocument).toHaveBeenCalledWith("list-item-1");
		expect(onListOpenChange).toHaveBeenCalledWith(false);
	});

	it("closes the list on Escape before the panel's own Escape behaviour runs", async () => {
		const { onCloseWorkspace, onListOpenChange } = renderWorkspace({
			presentation: "expanded",
			documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
			activeDocumentId: "doc-1",
			list: {
				open: true,
				items: [listItem()],
			},
		});

		await screen.findByTestId("artifact-panel-list");

		await fireEvent.keyDown(window, { key: "Escape" });

		expect(onListOpenChange).toHaveBeenCalledWith(false);
		expect(onCloseWorkspace).not.toHaveBeenCalled();
		// The panel itself is still open, showing the document.
		expect(
			screen.getAllByRole("complementary", {
				name: "Chat Artifacts",
			}).length,
		).toBeGreaterThan(0);
	});

	// T9 steps 4/7, revised by the redesign (§5.1 problem 4/§5.2): a Document
	// row's server preview still feeds the row's subtitle through
	// documentArtifactCardViewFromPreview — the SAME builder/data the in-chat
	// card uses, never a full-body fetch — but the row itself never shows the
	// checklist inline any more; ticking a task is something the OPEN
	// document does, not the list.
	describe("a Document row's preview (T9 steps 4/7, redesign §5.2)", () => {
		it("shows the tab-count subtitle, never the checklist itself", async () => {
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
				activeDocumentId: "doc-1",
				list: {
					open: true,
					items: [
						listItem({
							id: "doc-1",
							title: "Packing list",
							kind: "document",
							documentPreview: {
								tabCount: 3,
								tasks: [
									{ blockId: "b1", text: "Passport", checked: true },
									{ blockId: "b2", text: "Charger", checked: false },
								],
								totalTaskCount: 7,
							},
						}),
					],
				},
			});

			const list = await screen.findByTestId("artifact-panel-list");
			expect(within(list).getByText("Document · 3 tabs")).toBeInTheDocument();
			expect(within(list).queryByText("Passport")).not.toBeInTheDocument();
			expect(within(list).queryByText("Charger")).not.toBeInTheDocument();
			expect(within(list).queryByText("+2 more")).not.toBeInTheDocument();
		});

		it("never exposes a per-task checkbox on the row, even with a preview", async () => {
			const onToggleDocumentTask = vi.fn();
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
				activeDocumentId: "doc-1",
				onToggleDocumentTask,
				list: {
					open: true,
					items: [
						listItem({
							id: "doc-1",
							title: "Packing list",
							kind: "document",
							documentPreview: {
								tabCount: 1,
								tasks: [{ blockId: "b1", text: "Passport", checked: false }],
								totalTaskCount: 1,
							},
						}),
					],
				},
			});

			const list = await screen.findByTestId("artifact-panel-list");
			expect(within(list).queryByRole("checkbox")).not.toBeInTheDocument();
			expect(onToggleDocumentTask).not.toHaveBeenCalled();
		});

		it("falls back to the plain card for a Document row with no preview", async () => {
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-1", title: "Doc" })],
				activeDocumentId: "doc-1",
				list: {
					open: true,
					items: [
						listItem({
							id: "doc-1",
							title: "Old cached row",
							kind: "document",
						}),
					],
				},
			});

			const list = await screen.findByTestId("artifact-panel-list");
			expect(within(list).getByText("Old cached row")).toBeInTheDocument();
			expect(within(list).queryByRole("checkbox")).not.toBeInTheDocument();
		});
	});
});

// Polish G2-A: Delete for whatever is open in the panel — from the header, and
// from each list row's overflow. The workspace only asks and reports (the
// page deletes); a finished delete goes back to the list, or closes the panel
// when nothing is left to list.
describe("DocumentWorkspace Delete (polish G2-A)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
		ARTIFACT_BODIES.document = () =>
			import("./__fixtures__/FakeArtifactBody.svelte");
	});

	afterEach(() => {
		delete ARTIFACT_BODIES.document;
	});

	const document1 = () =>
		makeWorkspaceDocument({
			id: "artifact:doc-1",
			artifactId: "doc-1",
			kind: "document",
			title: "Vienna trip plan",
			versionNumber: 2,
			mimeType: null,
		});

	async function desktopShell() {
		return (
			await screen.findAllByRole("complementary", {
				name: WORKSPACE_LANDMARK,
			})
		)[0];
	}

	it("offers Delete in the header of an open item, only when the page can delete", async () => {
		renderWorkspace({
			documents: [document1()],
			activeDocumentId: "artifact:doc-1",
		});
		await screen.findByTestId("fake-artifact-body");
		const shell = await desktopShell();
		expect(
			within(shell).queryByRole("button", { name: "Delete document" }),
		).not.toBeInTheDocument();
	});

	it("asks first, then deletes the open item and goes back to the list", async () => {
		const onDeleteArtifact = vi.fn(async () => {});
		const onListOpenChange = vi.fn();
		const item = document1();
		renderWorkspace({
			documents: [item],
			activeDocumentId: item.id,
			list: {
				open: false,
				items: [
					item,
					makeWorkspaceDocument({
						id: "artifact:doc-2",
						artifactId: "doc-2",
						kind: "document",
						title: "Other",
					}),
				],
			},
			onDeleteArtifact,
			onListOpenChange,
		});
		await screen.findByTestId("fake-artifact-body");
		const shell = await desktopShell();

		await fireEvent.click(
			within(shell).getByRole("button", { name: "Delete document" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this document?",
		});
		expect(onDeleteArtifact).not.toHaveBeenCalled();

		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => expect(onDeleteArtifact).toHaveBeenCalledWith(item));
		await waitFor(() => expect(onListOpenChange).toHaveBeenCalledWith(true));
	});

	it("closes the panel instead when the deleted item was the last one", async () => {
		const onDeleteArtifact = vi.fn(async () => {});
		const onListOpenChange = vi.fn();
		const onCloseWorkspace = vi.fn();
		const item = document1();
		renderWorkspace({
			documents: [item],
			activeDocumentId: item.id,
			// The page has already dropped the deleted row by the time the
			// delete resolves: nothing is left to list.
			list: { open: false, items: [] },
			onDeleteArtifact,
			onListOpenChange,
			onCloseWorkspace,
		});
		await screen.findByTestId("fake-artifact-body");
		const shell = await desktopShell();

		await fireEvent.click(
			within(shell).getByRole("button", { name: "Delete document" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this document?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => expect(onCloseWorkspace).toHaveBeenCalled());
		expect(onListOpenChange).not.toHaveBeenCalledWith(true);
	});

	it("keeps the item when the delete fails, and says so", async () => {
		const onDeleteArtifact = vi.fn(async () => {
			throw new Error("boom");
		});
		const onCloseWorkspace = vi.fn();
		renderWorkspace({
			documents: [document1()],
			activeDocumentId: "artifact:doc-1",
			list: { open: false, items: [document1()] },
			onDeleteArtifact,
			onCloseWorkspace,
		});
		await screen.findByTestId("fake-artifact-body");
		const shell = await desktopShell();

		await fireEvent.click(
			within(shell).getByRole("button", { name: "Delete document" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this document?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		expect((await within(dialog).findByRole("alert")).textContent).toBe(
			"Couldn't delete this. Try again.",
		);
		expect(onCloseWorkspace).not.toHaveBeenCalled();
	});

	it("lands focus on the list's heading once a deleted item's controls are gone", async () => {
		const rows = [
			makeWorkspaceDocument({
				id: "artifact:doc-1",
				artifactId: "doc-1",
				kind: "document",
				title: "Vienna itinerary",
			}),
			makeWorkspaceDocument({
				id: "artifact:doc-2",
				artifactId: "doc-2",
				kind: "document",
				title: "Packing list",
			}),
		];
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
			activeDocumentId: "doc-x",
			list: { open: true, items: rows },
			onDeleteArtifact: vi.fn(async () => {}),
		});
		const list = await screen.findByTestId("artifact-panel-list");
		await fireEvent.click(
			within(list).getByRole("button", {
				name: "More actions for Vienna itinerary",
			}),
		);
		await fireEvent.click(
			await screen.findByRole("menuitem", { name: "Delete document" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this document?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => {
			expect(document.activeElement).toHaveAttribute(
				"data-testid",
				"artifact-panel-list-title",
			);
		});
	});

	it("gives each list row an overflow that leads to the same confirm, for that row's item", async () => {
		const onDeleteArtifact = vi.fn(async () => {});
		const rows = [
			makeWorkspaceDocument({
				id: "artifact:doc-1",
				artifactId: "doc-1",
				kind: "document",
				title: "Vienna itinerary",
			}),
			makeWorkspaceDocument({
				id: "artifact:app-1",
				artifactId: "app-1",
				kind: "app",
				title: "Trip budget",
			}),
		];
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
			activeDocumentId: "doc-x",
			list: { open: true, items: rows },
			onDeleteArtifact,
		});
		const list = await screen.findByTestId("artifact-panel-list");

		await fireEvent.click(
			within(list).getByRole("button", {
				name: "More actions for Trip budget",
			}),
		);
		await fireEvent.click(
			await screen.findByRole("menuitem", { name: "Delete app" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this app?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => expect(onDeleteArtifact).toHaveBeenCalledWith(rows[1]));
		expect(onDeleteArtifact).toHaveBeenCalledTimes(1);
	});

	it("closes the panel when the row just deleted was the last one, instead of leaving an empty list", async () => {
		const onDeleteArtifact = vi.fn(async (_item: DocumentWorkspaceItem) => {});
		const onCloseWorkspace = vi.fn();
		const only = makeWorkspaceDocument({
			id: "artifact:doc-1",
			artifactId: "doc-1",
			kind: "document",
			title: "Vienna itinerary",
		});
		// The page has already dropped the deleted row by the time the delete
		// resolves; the workspace is shown the list as it is then.
		const { rerender } = renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
			activeDocumentId: "doc-x",
			list: { open: true, items: [only] },
			onDeleteArtifact: vi.fn(async (item: DocumentWorkspaceItem) => {
				await onDeleteArtifact(item);
				await rerender({
					list: { open: true, items: [] },
				});
			}),
			onCloseWorkspace,
		});
		const list = await screen.findByTestId("artifact-panel-list");
		await fireEvent.click(
			within(list).getByRole("button", {
				name: "More actions for Vienna itinerary",
			}),
		);
		await fireEvent.click(
			await screen.findByRole("menuitem", { name: "Delete document" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this document?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => expect(onCloseWorkspace).toHaveBeenCalled());
	});

	// A produced file is deleted through the same route (the family's delete
	// takes it through its own store), so the File kind gets the same controls.
	it("offers a produced file's row the same overflow, in the file's own words", async () => {
		const onDeleteArtifact = vi.fn(async () => {});
		const fileRow = makeWorkspaceDocument({
			id: "chat-file-1",
			artifactId: "file-artifact-1",
			kind: "file",
			title: "Trip summary.pdf",
		});
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
			activeDocumentId: "doc-x",
			list: { open: true, items: [fileRow] },
			onDeleteArtifact,
		});
		const list = await screen.findByTestId("artifact-panel-list");

		await fireEvent.click(
			within(list).getByRole("button", {
				name: "More actions for Trip summary.pdf",
			}),
		);
		await fireEvent.click(
			await screen.findByRole("menuitem", { name: "Delete file" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Delete this file?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete" }),
		);

		await waitFor(() => expect(onDeleteArtifact).toHaveBeenCalledWith(fileRow));
	});

	it("draws no overflow when the page cannot delete", async () => {
		renderWorkspace({
			documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
			activeDocumentId: "doc-x",
			list: {
				open: true,
				items: [
					makeWorkspaceDocument({
						id: "artifact:doc-1",
						artifactId: "doc-1",
						kind: "document",
						title: "Vienna itinerary",
					}),
				],
			},
		});
		const list = await screen.findByTestId("artifact-panel-list");
		expect(
			within(list).queryByRole("button", { name: /More actions/ }),
		).not.toBeInTheDocument();
	});

	// The security review's L2: the confirm promises a way back only for an item
	// the chat can make again — the live list's word on it, in the header and in
	// a row's overflow alike.
	describe("what the confirm promises", () => {
		it("offers the way back in the header's confirm when the list says the chat can make the item again", async () => {
			const item = { ...document1(), canRegenerate: true };
			renderWorkspace({
				documents: [document1()],
				activeDocumentId: "artifact:doc-1",
				list: { open: false, items: [item] },
				onDeleteArtifact: vi.fn(async () => {}),
			});
			await screen.findByTestId("fake-artifact-body");
			const shell = await desktopShell();

			await fireEvent.click(
				within(shell).getByRole("button", { name: "Delete document" }),
			);

			const dialog = await screen.findByRole("dialog", {
				name: "Delete this document?",
			});
			expect(dialog.textContent).toContain(
				"You can regenerate it from the chat.",
			);
			expect(dialog.textContent).not.toContain("can't be undone");
		});

		it("keeps the plain warning when the list says nothing about it", async () => {
			renderWorkspace({
				documents: [document1()],
				activeDocumentId: "artifact:doc-1",
				list: { open: false, items: [document1()] },
				onDeleteArtifact: vi.fn(async () => {}),
			});
			await screen.findByTestId("fake-artifact-body");
			const shell = await desktopShell();

			await fireEvent.click(
				within(shell).getByRole("button", { name: "Delete document" }),
			);

			const dialog = await screen.findByRole("dialog", {
				name: "Delete this document?",
			});
			expect(dialog.textContent).toContain("This can't be undone.");
		});

		it("says it per row, from a row's overflow", async () => {
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
				activeDocumentId: "doc-x",
				list: {
					open: true,
					items: [
						makeWorkspaceDocument({
							id: "artifact:doc-1",
							artifactId: "doc-1",
							kind: "document",
							title: "Vienna itinerary",
							canRegenerate: true,
						}),
						makeWorkspaceDocument({
							id: "artifact:doc-2",
							artifactId: "doc-2",
							kind: "document",
							title: "Packing list",
						}),
					],
				},
				onDeleteArtifact: vi.fn(async () => {}),
			});
			const list = await screen.findByTestId("artifact-panel-list");

			await fireEvent.click(
				within(list).getByRole("button", {
					name: "More actions for Packing list",
				}),
			);
			await fireEvent.click(
				await screen.findByRole("menuitem", { name: "Delete document" }),
			);
			expect((await screen.findByRole("dialog")).textContent).toContain(
				"This can't be undone.",
			);
		});
	});

	// The security review's L1: Delete acts only on what THIS conversation made.
	// A fork's card names — and its panel opens — the parent's Document, which
	// says where it was made; nothing in the header or the list offers to delete
	// it from here.
	describe("an item another conversation made", () => {
		const parents = () =>
			makeWorkspaceDocument({
				id: "artifact:doc-1",
				artifactId: "doc-1",
				kind: "document",
				title: "Vienna trip plan",
				conversationId: "conv-parent",
			});

		it("has no Delete in the header of the open item", async () => {
			renderWorkspace({
				documents: [parents()],
				activeDocumentId: "artifact:doc-1",
				conversationId: "conv-fork",
				onDeleteArtifact: vi.fn(async () => {}),
			});
			await screen.findByTestId("fake-artifact-body");
			const shell = await desktopShell();

			expect(
				within(shell).queryByRole("button", { name: "Delete document" }),
			).not.toBeInTheDocument();
		});

		it("has the header's Delete when this conversation made it", async () => {
			renderWorkspace({
				documents: [{ ...parents(), conversationId: "conv-fork" }],
				activeDocumentId: "artifact:doc-1",
				conversationId: "conv-fork",
				onDeleteArtifact: vi.fn(async () => {}),
			});
			await screen.findByTestId("fake-artifact-body");
			const shell = await desktopShell();

			expect(
				within(shell).getByRole("button", { name: "Delete document" }),
			).toBeInTheDocument();
		});

		it("has no overflow on its list row, while a row this conversation made keeps its own", async () => {
			renderWorkspace({
				documents: [makeWorkspaceDocument({ id: "doc-x", title: "Doc" })],
				activeDocumentId: "doc-x",
				conversationId: "conv-fork",
				list: {
					open: true,
					items: [
						parents(),
						makeWorkspaceDocument({
							id: "artifact:doc-2",
							artifactId: "doc-2",
							kind: "document",
							title: "Packing list",
							conversationId: "conv-fork",
						}),
					],
				},
				onDeleteArtifact: vi.fn(async () => {}),
			});
			const list = await screen.findByTestId("artifact-panel-list");

			expect(
				within(list).queryByRole("button", {
					name: "More actions for Vienna trip plan",
				}),
			).not.toBeInTheDocument();
			expect(
				within(list).getByRole("button", {
					name: "More actions for Packing list",
				}),
			).toBeInTheDocument();
		});

		it("still offers Delete when the item does not say where it was made (nothing to contradict)", async () => {
			renderWorkspace({
				documents: [{ ...parents(), conversationId: undefined }],
				activeDocumentId: "artifact:doc-1",
				conversationId: "conv-fork",
				onDeleteArtifact: vi.fn(async () => {}),
			});
			await screen.findByTestId("fake-artifact-body");
			const shell = await desktopShell();

			expect(
				within(shell).getByRole("button", { name: "Delete document" }),
			).toBeInTheDocument();
		});
	});
});

// The older header (an uploaded file, a library document, an Atlas report) draws
// the list button beside the item. It also drew a History button that stayed
// disabled for good, with the title "History arrives with documents": History
// has arrived, for the kinds that keep versions, and these items keep none, so
// the button promised something that would never come.
describe("DocumentWorkspace: the header of an item that is not an artifact", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		global.fetch = vi.fn();
	});

	const uploadedFile = () => ({
		id: "generated-file-1",
		source: "chat_generated_file" as const,
		filename: "generated.txt",
		title: "Generated notes",
		mimeType: "text/plain",
		artifactId: null,
		previewUrl: "/api/chat/files/generated-file-1/preview",
	});

	it("offers the list of what the chat made, and no History button", async () => {
		renderWorkspace({
			documents: [uploadedFile()],
			activeDocumentId: "generated-file-1",
			list: { open: false, items: [] },
		});

		expect(
			(await screen.findAllByRole("button", { name: "Show list" })).length,
		).toBeGreaterThan(0);
		expect(
			screen.queryByRole("button", { name: "History" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByTitle("History arrives with documents."),
		).not.toBeInTheDocument();
	});
});
