import { expect, it, vi } from "vitest";
import { deleteComment, updateComment } from "$lib/server/services/artifacts";
import { DELETE, PATCH } from "./+server";

vi.mock("$lib/server/services/artifacts", () => ({
	updateComment: vi.fn(),
	deleteComment: vi.fn(),
}));

function event(body: string) {
	const url = new URL(
		"https://example.test/api/artifacts/doc/comments/note?conversationId=chat",
	);
	return {
		url,
		params: { id: "doc", commentId: "note" },
		locals: { user: { id: "requester", role: "user" } },
		request: new Request(url, { method: "PATCH", body }),
	} as Parameters<typeof PATCH>[0];
}

it("returns the same 404 for a missing or foreign note on both mutations", async () => {
	vi.mocked(updateComment).mockResolvedValue(false);
	vi.mocked(deleteComment).mockResolvedValue(false);
	const input = event(JSON.stringify({ body: "Updated" }));
	expect((await PATCH(input)).status).toBe(404);
	expect((await DELETE(input)).status).toBe(404);
	expect(updateComment).toHaveBeenCalledWith({
		userId: "requester",
		artifactId: "doc",
		commentId: "note",
		conversationId: "chat",
		body: "Updated",
	});
	expect(deleteComment).toHaveBeenCalledWith({
		userId: "requester",
		artifactId: "doc",
		commentId: "note",
		conversationId: "chat",
		documentNoteOnly: true,
	});
});

it("rejects a blank PATCH body", async () => {
	expect((await PATCH(event(JSON.stringify({ body: " " })))).status).toBe(400);
});
