// @vitest-environment jsdom
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORKSPACE_CONVERSATION_DELETED_EVENT } from "$lib/client/document-workspace-state";
import type { KnowledgeDocumentItem } from "$lib/server/services/knowledge/types";
import KnowledgeWorkspaceCoordinator from "./KnowledgeWorkspaceCoordinator.svelte";

/** The open panel's landmark is named for the item it shows ("Vienna trip plan, Document"; review 276-279), so it is found by that shape. */
const WORKSPACE_LANDMARK = /, (Document|App|Canvas|Slides|File)$/;

const { replaceStateMock } = vi.hoisted(() => ({
	replaceStateMock: vi.fn(),
}));

const { fetchKnowledgeWorkspaceDocumentMock } = vi.hoisted(() => ({
	fetchKnowledgeWorkspaceDocumentMock: vi.fn(),
}));

vi.mock("$app/state", () => ({
	page: {
		url: new URL(
			"http://localhost/knowledge?open_artifact=artifact-1&open_filename=Notes.md&open_mime=text%2Fmarkdown",
		),
		state: {},
	},
}));

vi.mock("$app/navigation", () => ({
	replaceState: replaceStateMock,
}));

vi.mock("$app/environment", () => ({
	browser: true,
	building: false,
	dev: true,
	version: "test",
}));

vi.mock("$lib/client/api/knowledge", () => ({
	fetchKnowledgeWorkspaceDocument: fetchKnowledgeWorkspaceDocumentMock,
	recordDocumentWorkspaceOpen: vi.fn().mockResolvedValue(undefined),
}));

describe("KnowledgeWorkspaceCoordinator", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		fetchKnowledgeWorkspaceDocumentMock.mockResolvedValue(null);
		global.fetch = vi.fn(() => new Promise(() => undefined)) as typeof fetch;
	});

	it("opens handoff documents in the expanded shared document workspace", async () => {
		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [makeDocument()],
			},
		});

		await waitFor(() => {
			expect(
				screen.getByRole("complementary", { name: WORKSPACE_LANDMARK }),
			).toHaveClass("workspace-shell-expanded");
		});

		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		await waitFor(() => {
			expect(replaceStateMock).toHaveBeenCalled();
		});
	});

	it("shows the active document download action in the expanded workspace", async () => {
		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [makeDocument()],
			},
		});

		const downloads = await screen.findAllByRole("link", {
			name: /download notes\.md/i,
		});

		expect(
			downloads.some(
				(download) =>
					download.getAttribute("href") ===
					"/api/knowledge/artifact-1/download",
			),
		).toBe(true);
	});

	it("can dock the initially expanded desktop Knowledge workspace", async () => {
		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [makeDocument()],
			},
		});

		const panel = await screen.findByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});
		expect(panel).toHaveClass("workspace-shell-expanded");
		await fireEvent.click(
			within(panel).getByRole("button", {
				name: "Return Notes.md to the docked workspace",
			}),
		);
		expect(panel).toHaveClass("workspace-shell-docked");
		expect(
			within(panel).getByRole("button", {
				name: "Expand document workspace for Notes.md",
			}),
		).toBeVisible();
	});

	it("resolves normalized handoff artifacts to the display artifact before previewing", async () => {
		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [
					makeDocument({
						name: "Contract.docx",
						mimeType:
							"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
						displayArtifactId: "display-docx-1",
						promptArtifactId: "artifact-1",
						familyArtifactIds: ["display-docx-1", "artifact-1"],
						normalizedAvailable: true,
					}),
				],
			},
		});

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/knowledge/display-docx-1/preview",
			);
		});

		const downloads = await screen.findAllByRole("link", {
			name: /download contract\.docx/i,
		});
		expect(
			downloads.some(
				(download) =>
					download.getAttribute("href") ===
					"/api/knowledge/display-docx-1/download",
			),
		).toBe(true);
	});

	it("resolves URL handoff artifacts that are not on the current library page", async () => {
		fetchKnowledgeWorkspaceDocumentMock.mockResolvedValue({
			id: "off-page-doc",
			name: "Off page notes.md",
			type: "source_document",
			mimeType: "text/markdown",
			sizeBytes: 120,
			createdAt: 1,
			displayArtifactId: "display-off-page",
			promptArtifactId: "artifact-1",
			familyArtifactIds: ["display-off-page", "artifact-1"],
			normalizedAvailable: true,
		});

		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [],
			},
		});

		await waitFor(() => {
			expect(fetchKnowledgeWorkspaceDocumentMock).toHaveBeenCalledWith(
				"artifact-1",
			);
		});

		const downloads = await screen.findAllByRole("link", {
			name: /download off page notes\.md/i,
		});
		expect(
			downloads.some(
				(download) =>
					download.getAttribute("href") ===
					"/api/knowledge/display-off-page/download",
			),
		).toBe(true);
	});

	it("closes open workspace documents owned by a deleted conversation", async () => {
		render(KnowledgeWorkspaceCoordinator, {
			props: {
				documents: [
					makeDocument({
						conversationId: "deleted-conversation",
					}),
				],
			},
		});

		await screen.findByRole("complementary", {
			name: WORKSPACE_LANDMARK,
		});

		window.dispatchEvent(
			new CustomEvent(WORKSPACE_CONVERSATION_DELETED_EVENT, {
				detail: { conversationId: "deleted-conversation" },
			}),
		);

		await waitFor(() => {
			expect(
				screen.queryByRole("complementary", {
					name: WORKSPACE_LANDMARK,
				}),
			).not.toBeInTheDocument();
		});
	});

	function makeDocument(
		overrides: Partial<KnowledgeDocumentItem> = {},
	): KnowledgeDocumentItem {
		const now = 1;
		return {
			id: overrides.id ?? "doc-1",
			name: overrides.name ?? "Notes.md",
			type: overrides.type ?? "source_document",
			mimeType: overrides.mimeType ?? "text/markdown",
			sizeBytes: overrides.sizeBytes ?? 120,
			createdAt: overrides.createdAt ?? now,
			updatedAt: overrides.updatedAt ?? now,
			displayArtifactId: overrides.displayArtifactId ?? "artifact-1",
			promptArtifactId: overrides.promptArtifactId ?? "artifact-1",
			familyArtifactIds: overrides.familyArtifactIds ?? ["artifact-1"],
			conversationId: overrides.conversationId ?? null,
			summary: overrides.summary ?? null,
			normalizedAvailable: overrides.normalizedAvailable ?? false,
			...overrides,
		};
	}
});
