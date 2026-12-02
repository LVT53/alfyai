import { beforeEach, expect, it, vi } from "vitest";

const { carryOverConversation, requireAuth } = vi.hoisted(() => ({
	carryOverConversation: vi.fn(),
	requireAuth: vi.fn(),
}));

vi.mock("$lib/server/auth/hooks", () => ({ requireAuth }));
vi.mock("$lib/server/services/conversations", () => ({
	carryOverConversation,
}));

import { POST } from "./+server";

function request(modelId: string) {
	const url = new URL("http://localhost/api/conversations/source/carry-over");
	return {
		request: new Request(url, {
			method: "POST",
			body: JSON.stringify({ modelId }),
		}),
		url,
		params: { id: "source" },
		locals: { user: { id: "owner" } },
	} as Parameters<typeof POST>[0];
}

beforeEach(() => {
	vi.resetAllMocks();
});

it("passes the verified owner and conversation to the service", async () => {
	carryOverConversation.mockResolvedValue({ id: "destination" });
	const response = await POST(request("model1"));
	expect(response.status).toBe(201);
	expect(await response.json()).toEqual({
		conversation: { id: "destination" },
	});
	expect(requireAuth).toHaveBeenCalledOnce();
	expect(carryOverConversation).toHaveBeenCalledWith(
		expect.objectContaining({
			conversationId: "source",
			userId: "owner",
			modelId: "model1",
		}),
	);
});

it("reports an inaccessible conversation without creating a destination", async () => {
	carryOverConversation.mockResolvedValue(null);
	expect((await POST(request("model1"))).status).toBe(404);
});

it("rejects malformed model selections", async () => {
	expect((await POST(request("wrong"))).status).toBe(400);
	expect(carryOverConversation).not.toHaveBeenCalled();
});
