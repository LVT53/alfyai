import type {
	WorkspaceSearchConversationResult,
	WorkspaceSearchDocumentResult,
	WorkspaceSearchMemoryResult,
} from "$lib/server/services/workspace-search/types";

export type SearchRow =
	| {
			id: string;
			kind: "conversation";
			conversation: WorkspaceSearchConversationResult;
	  }
	| { id: string; kind: "memory"; memory: WorkspaceSearchMemoryResult }
	| { id: string; kind: "document"; document: WorkspaceSearchDocumentResult };

function rank(row: SearchRow) {
	if (row.kind === "memory") {
		return {
			nameMatch: false,
			recency: Date.parse(row.memory.lastSaidAt ?? "") || 0,
		};
	}
	if (row.kind === "conversation") {
		return {
			nameMatch: row.conversation.match.type === "title",
			recency: row.conversation.updatedAt * 1000,
		};
	}
	return {
		nameMatch:
			row.document.match.type === "name" || row.document.match.type === "label",
		recency: row.document.updatedAt * 1000,
	};
}

/** Server scores only compare rows within a kind. All uses match type and age. */
export function bestFirst(rows: readonly SearchRow[]): SearchRow[] {
	return rows
		.map((row) => ({ row, ...rank(row) }))
		.sort(
			(left, right) =>
				Number(right.nameMatch) - Number(left.nameMatch) ||
				right.recency - left.recency,
		)
		.map(({ row }) => row);
}
