import { describe, expect, it } from "vitest";
import { bestFirst, type SearchRow } from "./best-first";

function chat(
	id: string,
	type: "title" | "body",
	updatedAt: number,
): SearchRow {
	return {
		id,
		kind: "conversation",
		conversation: {
			id,
			title: id,
			projectId: null,
			projectName: null,
			status: "open",
			sealedAt: null,
			updatedAt,
			href: "",
			match: { type, snippet: null, messageId: null, messageRole: null },
		},
	};
}

function app(
	id: string,
	type: "name" | "content",
	updatedAt: number,
): SearchRow {
	return {
		id,
		kind: "document",
		document: {
			id,
			displayArtifactId: id,
			promptArtifactId: null,
			familyArtifactIds: [],
			name: id,
			mimeType: null,
			sizeBytes: null,
			conversationId: null,
			summary: null,
			updatedAt,
			href: "",
			sourceHref: null,
			searchKind: "apps",
			badge: "app",
			originConversationTitle: null,
			preview: null,
			durationMs: null,
			match: { type, snippet: null },
		},
	};
}

describe("bestFirst", () => {
	it("ranks title and name hits above newer text hits across kinds", () => {
		const rows = [
			chat("new message", "body", 40),
			chat("older title", "title", 10),
			app("newer app name", "name", 20),
			app("old content", "content", 30),
		];

		expect(bestFirst(rows).map(({ id }) => id)).toEqual([
			"newer app name",
			"older title",
			"new message",
			"old content",
		]);
		expect(rows[0].id).toBe("new message");
	});

	it("keeps the existing order when strength and recency tie", () => {
		const rows = [chat("first", "title", 20), app("second", "name", 20)];
		expect(bestFirst(rows)).toEqual(rows);
	});
});
