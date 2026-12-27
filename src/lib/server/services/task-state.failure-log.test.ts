import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	createInMemoryDatabase,
	type InMemoryDatabase,
} from "$lib/server/db/in-memory";
import * as schema from "$lib/server/db/schema";
import {
	captureServerLog,
	MARKED_TEXT,
	unreadableReply,
} from "./error-cause.test-helpers";

let memory: InMemoryDatabase;

vi.mock("$lib/server/db", () => ({
	get db() {
		return memory.db;
	},
}));

const { requestContextSummarizer } = vi.hoisted(() => ({
	requestContextSummarizer: vi.fn(),
}));
vi.mock("./task-state/control-model", async (importOriginal) => ({
	...(await importOriginal<object>()),
	canUseContextSummarizer: () => true,
	requestContextSummarizer,
}));

const { updateTaskStateCheckpoint } = await import("./task-state");

beforeEach(() => {
	memory = createInMemoryDatabase();
	memory.db
		.insert(schema.users)
		.values({ id: "user-1", email: "t@example.com", passwordHash: "x" })
		.run();
	memory.db
		.insert(schema.conversations)
		.values({ id: "conv-1", userId: "user-1", title: "Garden" })
		.run();
});

afterEach(() => memory.close());

it("logs a task state update that failed with its conversation and none of its text", async () => {
	requestContextSummarizer.mockRejectedValue(unreadableReply());
	const log = captureServerLog();
	try {
		await updateTaskStateCheckpoint({
			userId: "user-1",
			conversationId: "conv-1",
			message: "Plan the vegetable garden beds for spring planting",
			assistantResponse: "Start with the raised beds along the south wall.",
		});
	} finally {
		log.restore();
	}

	expect(requestContextSummarizer).toHaveBeenCalled();
	expect(log.text()).not.toContain(MARKED_TEXT);
	expect(log.text()).toContain("[TASK_STATE] Summarizer unavailable");
	expect(log.text()).toContain("conv-1");
	expect(log.text()).toContain("AI_NoObjectGeneratedError");
});
