import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/auth/hooks", () => ({
	requireAuth: vi.fn(),
}));

vi.mock("$lib/server/services/conversations", () => ({
	getConversation: vi.fn(),
	moveConversationToProject: vi.fn(),
	setConversationMemoryIncognito: vi.fn(),
	setConversationSidebarPinned: vi.fn(),
	updateConversationTitle: vi.fn(),
}));

vi.mock("$lib/server/services/conversation-detail/read-model", () => ({
	getConversationDetail: vi.fn(),
}));

vi.mock("$lib/server/services/cleanup", () => ({
	deleteConversationWithCleanup: vi.fn(),
}));

import { requireAuth } from "$lib/server/auth/hooks";
import {
	getConversation,
	setConversationMemoryIncognito,
} from "$lib/server/services/conversations";
import { PATCH } from "./+server";

const mockRequireAuth = requireAuth as ReturnType<typeof vi.fn>;
const mockGetConversation = getConversation as ReturnType<typeof vi.fn>;
const mockSetConversationMemoryIncognito =
	setConversationMemoryIncognito as ReturnType<typeof vi.fn>;

type PatchEvent = Parameters<typeof PATCH>[0];

function makeEvent(body: unknown, id = "conv-1"): PatchEvent {
	return {
		request: new Request(`http://localhost/api/conversations/${id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
		locals: { user: { id: "user-1" } },
		params: { id },
		url: new URL(`http://localhost/api/conversations/${id}`),
		route: { id: "/api/conversations/[id]" },
	} as PatchEvent;
}

describe("PATCH /api/conversations/[id] — memoryIncognito", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		mockRequireAuth.mockReturnValue(undefined);
	});

	it.each([true, false])(
		"stores %s while the conversation is empty",
		async (armed) => {
			mockSetConversationMemoryIncognito.mockResolvedValue({
				id: "conv-1",
				memoryIncognito: armed,
			});
			const response = await PATCH(makeEvent({ memoryIncognito: armed }));
			expect(response.status).toBe(200);
			expect((await response.json()).memoryIncognito).toBe(armed);
			expect(mockSetConversationMemoryIncognito).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				armed,
			);
		},
	);

	it.each([true, false])(
		"returns a conflict for %s once the guarded update declines an existing chat",
		async (armed) => {
			mockSetConversationMemoryIncognito.mockResolvedValue(null);
			mockGetConversation.mockResolvedValue({ id: "conv-1" });
			const response = await PATCH(makeEvent({ memoryIncognito: armed }));
			expect(response.status).toBe(409);
			expect((await response.json()).error).toBe(
				"incognito_requires_empty_conversation",
			);
		},
	);

	it("returns 404 for a conversation the user does not own", async () => {
		mockSetConversationMemoryIncognito.mockResolvedValue(null);
		mockGetConversation.mockResolvedValue(null);
		const response = await PATCH(makeEvent({ memoryIncognito: true }));
		expect(response.status).toBe(404);
		expect(mockGetConversation).toHaveBeenCalledWith("user-1", "conv-1");
	});

	it("rejects a non-boolean memoryIncognito with 400", async () => {
		const response = await PATCH(makeEvent({ memoryIncognito: "yes" }));
		const data = await response.json();

		expect(response.status).toBe(400);
		expect(data.error).toMatch(/boolean/i);
	});
});
