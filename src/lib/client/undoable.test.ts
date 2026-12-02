// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearToasts,
	dismissToast,
	showToast,
	toasts,
} from "$lib/stores/toast";
import { runUndoable } from "./undoable";

describe("runUndoable", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		window.dispatchEvent(new Event("pagehide"));
		clearToasts();
		vi.useRealTimers();
	});

	it("undoes without sending the request even when the deadline or pagehide arrives", async () => {
		const commit = vi.fn();
		const onUndo = vi.fn();
		runUndoable({ message: "Skill deleted", commit, onUndo });
		const [toast] = get(toasts);
		expect(toast.actionLabel).toBe("Undo");
		toast.onAction?.();
		await vi.advanceTimersByTimeAsync(8000);
		window.dispatchEvent(new Event("pagehide"));
		expect(commit).not.toHaveBeenCalled();
		expect(onUndo).toHaveBeenCalledOnce();
		expect(get(toasts)).toEqual([]);
	});

	it("commits once at the deadline, even when the toast has been dismissed", async () => {
		const commit = vi.fn();
		runUndoable({ message: "Skill deleted", commit, onUndo: vi.fn() });
		clearToasts();
		await vi.advanceTimersByTimeAsync(7999);
		expect(commit).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		window.dispatchEvent(new Event("pagehide"));
		expect(commit).toHaveBeenCalledExactlyOnceWith({ keepalive: false });
	});

	it("commits on navigation even if the toast was cleared", async () => {
		const commit = vi.fn();
		const leavePage = runUndoable({
			message: "Person removed",
			commit,
			onUndo: vi.fn(),
		});
		clearToasts();
		leavePage();
		await vi.advanceTimersByTimeAsync(8000);
		expect(commit).toHaveBeenCalledExactlyOnceWith({ keepalive: false });
	});

	it("finishes the oldest action when the three-toast cap removes its Undo", () => {
		const commit = vi.fn();
		runUndoable({ message: "Skill deleted", commit, onUndo: vi.fn() });
		for (const message of ["One", "Two", "Three"])
			showToast({ type: "success", message });
		expect(commit).toHaveBeenCalledExactlyOnceWith({ keepalive: false });
		expect(get(toasts).map((toast) => toast.message)).toEqual([
			"One",
			"Two",
			"Three",
		]);
	});

	it("finishes the action when the person dismisses Undo", () => {
		const commit = vi.fn();
		runUndoable({ message: "Skill deleted", commit, onUndo: vi.fn() });
		dismissToast(get(toasts)[0].id);
		expect(commit).toHaveBeenCalledExactlyOnceWith({ keepalive: false });
	});

	it("starts a keepalive commit in pagehide and ignores subsequent undo or timeout", async () => {
		const commit = vi.fn();
		const onUndo = vi.fn();
		runUndoable({ message: "Skill deleted", commit, onUndo });
		const [toast] = get(toasts);
		window.dispatchEvent(new Event("pagehide"));
		expect(commit).toHaveBeenCalledExactlyOnceWith({ keepalive: true });
		toast.onAction?.();
		await vi.advanceTimersByTimeAsync(8000);
		expect(onUndo).not.toHaveBeenCalled();
		expect(commit).toHaveBeenCalledOnce();
	});

	it("reports a rejected request so the optimistic UI can recover", async () => {
		const error = new Error("failed");
		const onError = vi.fn();
		runUndoable({
			message: "Skill deleted",
			commit: vi.fn().mockRejectedValue(error),
			onUndo: vi.fn(),
			onError,
		});
		await vi.advanceTimersByTimeAsync(8000);
		expect(onError).toHaveBeenCalledExactlyOnceWith(error);
	});
});
