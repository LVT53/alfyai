// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveProjectSidebarOrder } from "$lib/client/api/projects";
import {
	clearConversationStore,
	conversations,
	upsertConversationLocal,
} from "./conversations";
import {
	clearProjectStore,
	createProject,
	deleteProjectWithUndo,
	loadProjects,
	projectDeletionState,
	projects,
	reconcileProjectSnapshot,
	renameProject,
	saveProjectOrder,
} from "./projects";
import { clearToasts, toasts } from "./toast";

vi.mock("$lib/client/api/projects", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("$lib/client/api/projects")>();
	return {
		...actual,
		saveProjectSidebarOrder: vi.fn(),
	};
});

function jsonResponse(body: unknown, init?: ResponseInit): Response {
	return new Response(JSON.stringify(body), {
		headers: { "Content-Type": "application/json" },
		...init,
	});
}

describe("projects store", () => {
	beforeEach(() => {
		clearProjectStore();
		clearConversationStore();
		vi.restoreAllMocks();
		vi.mocked(saveProjectSidebarOrder).mockReset();
		vi.stubGlobal("fetch", vi.fn());
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		clearToasts();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("loads projects from the API", async () => {
		vi.mocked(fetch).mockResolvedValueOnce(
			jsonResponse({
				projects: [
					{
						id: "proj-1",
						name: "Alpha",
						sortOrder: 0,
						hasInstructions: false,
						createdAt: 1,
						updatedAt: 1,
					},
				],
			}),
		);

		await loadProjects();

		expect(get(projects)).toEqual([
			{
				id: "proj-1",
				name: "Alpha",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
	});

	it("creates a project and appends it locally", async () => {
		vi.mocked(fetch).mockResolvedValueOnce(
			jsonResponse(
				{
					id: "proj-1",
					name: "Alpha",
					sortOrder: 0,
					hasInstructions: false,
					createdAt: 1,
					updatedAt: 1,
				},
				{ status: 201 },
			),
		);

		await expect(createProject("Alpha")).resolves.toEqual({
			id: "proj-1",
			name: "Alpha",
			sortOrder: 0,
			hasInstructions: false,
			createdAt: 1,
			updatedAt: 1,
		});
		expect(get(projects)).toEqual([
			{
				id: "proj-1",
				name: "Alpha",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
	});

	it("keeps locally created projects when a stale snapshot arrives", async () => {
		vi.mocked(fetch).mockResolvedValueOnce(
			jsonResponse(
				{
					id: "proj-local",
					name: "Local",
					sortOrder: 0,
					hasInstructions: false,
					createdAt: 1,
					updatedAt: 1,
				},
				{ status: 201 },
			),
		);

		await createProject("Local");
		reconcileProjectSnapshot([]);

		expect(get(projects)).toEqual([
			{
				id: "proj-local",
				name: "Local",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
	});

	it("renames a project and updates the store locally", async () => {
		projects.set([
			{
				id: "proj-1",
				name: "Alpha",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
		vi.mocked(fetch).mockResolvedValueOnce(
			jsonResponse({
				id: "proj-1",
				name: "Beta",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 2,
			}),
		);

		await renameProject("proj-1", "Beta");

		expect(get(projects)).toEqual([
			{
				id: "proj-1",
				name: "Beta",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
	});

	it("commits the default deletion after eight seconds and detaches its conversations", async () => {
		vi.useFakeTimers();
		projects.set([
			{
				id: "proj-1",
				name: "Alpha",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
		]);
		vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ success: true }));

		upsertConversationLocal("chat-1", "Trip chat", 1, "proj-1");
		deleteProjectWithUndo("proj-1", false);
		expect(get(projectDeletionState)["proj-1"]).toEqual({
			deleteChats: false,
			count: 1,
		});
		await vi.advanceTimersByTimeAsync(7999);
		expect(fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);

		expect(get(projects)).toEqual([]);
		expect(get(conversations)[0]?.projectId).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("cancels both requests if the person undoes a deletion with chats", async () => {
		vi.useFakeTimers();
		upsertConversationLocal("chat-1", "Trip chat", 1, "proj-1");
		deleteProjectWithUndo("proj-1", true);
		expect(get(projectDeletionState)["proj-1"]?.deleteChats).toBe(true);
		get(toasts)
			.find((toast) => toast.actionLabel === "Undo")
			?.onAction?.();
		await vi.advanceTimersByTimeAsync(8000);
		expect(get(projectDeletionState)["proj-1"]).toBeUndefined();
		expect(get(conversations)[0]?.projectId).toBe("proj-1");
		expect(fetch).not.toHaveBeenCalled();
	});

	it("keeps the project when the chat batch fails", async () => {
		vi.useFakeTimers();
		upsertConversationLocal("chat-1", "Trip chat", 1, "proj-1");
		vi.mocked(fetch).mockResolvedValueOnce(
			jsonResponse({
				results: [{ id: "chat-1", ok: false, error: "failed" }],
			}),
		);
		deleteProjectWithUndo("proj-1", true);
		await vi.advanceTimersByTimeAsync(8000);

		expect(fetch).toHaveBeenCalledTimes(1);
		expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(
			"/api/conversations/batch",
		);
		expect(get(conversations)[0]?.projectId).toBe("proj-1");
		expect(get(projectDeletionState)["proj-1"]).toBeUndefined();
	});

	it("sorts project folders by persisted order", () => {
		reconcileProjectSnapshot([
			{
				id: "proj-second",
				name: "Second",
				sortOrder: 1,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
			{
				id: "proj-first",
				name: "First",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 2,
				updatedAt: 2,
			},
		]);

		expect(get(projects).map((project) => project.id)).toEqual([
			"proj-first",
			"proj-second",
		]);
	});

	it("keeps a pending project reorder when a stale snapshot arrives", async () => {
		projects.set([
			{
				id: "proj-a",
				name: "A",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
			{
				id: "proj-b",
				name: "B",
				sortOrder: 1,
				hasInstructions: false,
				createdAt: 2,
				updatedAt: 2,
			},
		]);
		let resolveSave:
			| ((
					projects: Array<{
						id: string;
						name: string;
						sortOrder: number;
						hasInstructions: boolean;
						createdAt: number;
						updatedAt: number;
					}>,
			  ) => void)
			| undefined;
		vi.mocked(saveProjectSidebarOrder).mockReturnValueOnce(
			new Promise((resolve) => {
				resolveSave = resolve;
			}),
		);

		const save = saveProjectOrder({ ids: ["proj-b", "proj-a"] });
		reconcileProjectSnapshot([
			{
				id: "proj-a",
				name: "A",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 3,
			},
			{
				id: "proj-b",
				name: "B",
				sortOrder: 1,
				hasInstructions: false,
				createdAt: 2,
				updatedAt: 4,
			},
		]);

		expect(get(projects).map((project) => project.id)).toEqual([
			"proj-b",
			"proj-a",
		]);

		expect(resolveSave).toBeDefined();
		if (!resolveSave)
			throw new Error("Expected project order request resolver");
		resolveSave([
			{
				id: "proj-b",
				name: "B",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 2,
				updatedAt: 4,
			},
			{
				id: "proj-a",
				name: "A",
				sortOrder: 1,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 3,
			},
		]);
		await save;
	});

	it("rolls back project folder reorder when persistence fails", async () => {
		projects.set([
			{
				id: "proj-a",
				name: "A",
				sortOrder: 0,
				hasInstructions: false,
				createdAt: 1,
				updatedAt: 1,
			},
			{
				id: "proj-b",
				name: "B",
				sortOrder: 1,
				hasInstructions: false,
				createdAt: 2,
				updatedAt: 2,
			},
		]);
		vi.mocked(saveProjectSidebarOrder).mockRejectedValueOnce(
			new Error("save failed"),
		);

		const save = saveProjectOrder({ ids: ["proj-b", "proj-a"] });

		expect(vi.mocked(saveProjectSidebarOrder)).toHaveBeenCalledWith({
			ids: ["proj-b", "proj-a"],
		});
		expect(get(projects).map((project) => project.id)).toEqual([
			"proj-b",
			"proj-a",
		]);
		await expect(save).rejects.toThrow("save failed");
		expect(get(projects).map((project) => project.id)).toEqual([
			"proj-a",
			"proj-b",
		]);
	});
});
