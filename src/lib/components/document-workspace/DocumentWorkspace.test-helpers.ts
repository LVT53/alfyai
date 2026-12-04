import { render } from "@testing-library/svelte";
import { vi } from "vitest";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type { ImageMarksRequest } from "$lib/shared/artifacts/image-body";
import DocumentWorkspace from "./DocumentWorkspace.svelte";

type SelectDocumentCallback = (documentId: string) => void;
type OpenDocumentCallback = (document: DocumentWorkspaceItem) => void;
type CloseDocumentCallback = (documentId: string) => void;
type CloseWorkspaceCallback = () => void;
type JumpToSourceCallback = (document: DocumentWorkspaceItem) => void;
type PresentationChangeCallback = (presentation: "docked" | "expanded") => void;
type ListOpenChangeCallback = (open: boolean) => void;

type WorkspaceList = {
	open: boolean;
	items: DocumentWorkspaceItem[];
	title?: string;
	pending?: ReadonlyArray<{
		id: string;
		kind: "document" | "app" | "canvas" | "slides" | "file";
		title: string;
	}>;
} | null;

type WorkspaceRenderOptions = {
	open?: boolean;
	presentation?: "docked" | "expanded";
	returnToDockedOnExpandedClose?: boolean;
	documents?: DocumentWorkspaceItem[];
	availableDocuments?: DocumentWorkspaceItem[];
	activeDocumentId?: string | null;
	conversationId?: string | null;
	incognito?: boolean;
	overDialog?: boolean;
	currentUser?: {
		id: string;
		displayName: string;
		profilePicture: string | null;
	} | null;
	list?: WorkspaceList;
	onSelectDocument?: SelectDocumentCallback;
	onOpenDocument?: OpenDocumentCallback;
	onCloseDocument?: CloseDocumentCallback;
	onCloseWorkspace?: CloseWorkspaceCallback;
	onJumpToSource?: JumpToSourceCallback;
	onPresentationChange?: PresentationChangeCallback;
	onListOpenChange?: ListOpenChangeCallback;
	historyWanted?: boolean;
	onHistoryOpenChange?: (open: boolean) => void;
	onToggleDocumentTask?: (
		artifactId: string,
		blockId: string,
		checked: boolean,
	) => void;
	onDeleteArtifact?: (document: DocumentWorkspaceItem) => Promise<void>;
	onFlushReady?: (flush: (() => Promise<void>) | null) => void;
	marks?: ImageMarksRequest | null;
	onMarksChange?: (marks: ImageMarksRequest | null) => void;
	readAloudComposer?: boolean;
	reserveDock?: boolean;
	allowDocumentComposer?: boolean;
};

export function makeWorkspaceDocument(
	overrides: Partial<DocumentWorkspaceItem>,
): DocumentWorkspaceItem {
	return {
		id: "doc-1",
		source: "knowledge_artifact",
		filename: "document.pdf",
		title: "Document",
		mimeType: "application/pdf",
		artifactId: null,
		...overrides,
	};
}

export function renderWorkspace(options: WorkspaceRenderOptions = {}) {
	const onSelectDocument =
		options.onSelectDocument ?? vi.fn<SelectDocumentCallback>();
	const onOpenDocument =
		options.onOpenDocument ?? vi.fn<OpenDocumentCallback>();
	const onCloseDocument =
		options.onCloseDocument ?? vi.fn<CloseDocumentCallback>();
	const onCloseWorkspace =
		options.onCloseWorkspace ?? vi.fn<CloseWorkspaceCallback>();
	const onJumpToSource =
		options.onJumpToSource ?? vi.fn<JumpToSourceCallback>();
	const onPresentationChange =
		options.onPresentationChange ?? vi.fn<PresentationChangeCallback>();
	const onListOpenChange =
		options.onListOpenChange ?? vi.fn<ListOpenChangeCallback>();

	const result = render(DocumentWorkspace, {
		props: {
			open: true,
			documents: [],
			availableDocuments: [],
			activeDocumentId: null,
			...options,
			onSelectDocument,
			onOpenDocument,
			onCloseDocument,
			onCloseWorkspace,
			onJumpToSource,
			onPresentationChange,
			onListOpenChange,
		},
	});

	return {
		...result,
		onSelectDocument,
		onOpenDocument,
		onCloseDocument,
		onCloseWorkspace,
		onJumpToSource,
		onPresentationChange,
		onListOpenChange,
	};
}
