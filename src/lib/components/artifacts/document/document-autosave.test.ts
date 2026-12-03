import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createDocumentAutosave,
	rebaseDocumentTyping,
} from "./document-autosave";

describe("createDocumentAutosave", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("waits the full debounce before saving, and only saves once for a burst of schedules", async () => {
		const save = vi.fn().mockResolvedValue({ ok: true, version: 1 });
		const autosave = createDocumentAutosave({ save, delayMs: 800 });

		autosave.schedule("a");
		vi.advanceTimersByTime(400);
		autosave.schedule("ab");
		vi.advanceTimersByTime(400);
		autosave.schedule("abc");
		expect(save).not.toHaveBeenCalled();

		vi.advanceTimersByTime(800);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
		expect(save).toHaveBeenCalledWith("abc");
	});

	it("flushes pending text with a keepalive request without waiting for the debounce", async () => {
		const save = vi.fn().mockResolvedValue({ ok: true, version: 2 });
		const autosave = createDocumentAutosave({ save, delayMs: 800 });
		autosave.schedule("Latest draft");
		await autosave.flush({ keepalive: true });
		expect(save).toHaveBeenCalledExactlyOnceWith(
			"Latest draft",
			undefined,
			true,
		);
		await vi.advanceTimersByTimeAsync(800);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it("uses the default 800ms delay when none is given", async () => {
		const save = vi.fn().mockResolvedValue({ ok: true, version: 1 });
		const autosave = createDocumentAutosave({ save });

		autosave.schedule("x");
		vi.advanceTimersByTime(799);
		expect(save).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
	});

	it("a thrown save (offline) reports ok:false reason:offline and keeps the loop running for the next schedule", async () => {
		const save = vi.fn().mockRejectedValueOnce(new Error("network down"));
		save.mockResolvedValueOnce({ ok: true, version: 2 });
		const onResult = vi.fn();
		const autosave = createDocumentAutosave({ save, onResult, delayMs: 100 });

		autosave.schedule("first");
		vi.advanceTimersByTime(100);
		await vi.waitFor(() =>
			expect(onResult).toHaveBeenCalledWith(
				{ ok: false, reason: "offline" },
				"first",
			),
		);
		expect(autosave.stopped).toBe(false);

		autosave.schedule("second");
		vi.advanceTimersByTime(100);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(onResult).toHaveBeenLastCalledWith(
			{ ok: true, version: 2 },
			"second",
		);
	});

	it("stop() silences further schedules until resume()", async () => {
		const save = vi.fn().mockResolvedValue({ ok: false, reason: "too_large" });
		const autosave = createDocumentAutosave({ save, delayMs: 50 });

		autosave.schedule("huge");
		vi.advanceTimersByTime(50);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

		autosave.stop();
		autosave.schedule("still huge");
		vi.advanceTimersByTime(1000);
		expect(save).toHaveBeenCalledTimes(1);

		autosave.resume();
		autosave.schedule("trimmed");
		vi.advanceTimersByTime(50);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
	});

	it("flush() saves immediately and cancels the pending timer", async () => {
		const save = vi.fn().mockResolvedValue({ ok: true, version: 3 });
		const autosave = createDocumentAutosave({ save, delayMs: 5000 });

		autosave.schedule("now please");
		const result = await autosave.flush();
		expect(save).toHaveBeenCalledWith("now please");
		expect(result).toEqual({ ok: true, version: 3 });

		// The cancelled timer must not fire a second save later.
		vi.advanceTimersByTime(5000);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it("flush() with nothing pending resolves without calling save", async () => {
		const save = vi.fn().mockResolvedValue({ ok: true, version: 1 });
		const autosave = createDocumentAutosave({ save, delayMs: 100 });

		const result = await autosave.flush();
		expect(save).not.toHaveBeenCalled();
		expect(result).toBeNull();
	});

	// Wave 2.5 polish G1-B: undoing Alfy's change is saved through this same
	// loop, but records its own version summary.
	describe("a save's summary kind (Undo of Alfy's change)", () => {
		it("carries the kind to the save that follows it", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 4 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", { summaryKind: "undid_alfy_change" });
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("undone", {
				summaryKind: "undid_alfy_change",
			});
		});

		it("keeps it for the whole debounce window, so typing right after the Undo does not turn the save back into an ordinary one", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 4 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", { summaryKind: "undid_alfy_change" });
			vi.advanceTimersByTime(300);
			autosave.schedule("undone, then typed");
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("undone, then typed", {
				summaryKind: "undid_alfy_change",
			});
		});

		it("applies to that one save only; the next burst is an ordinary save again", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 4 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", { summaryKind: "undid_alfy_change" });
			vi.advanceTimersByTime(800);
			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

			autosave.schedule("typed later");
			vi.advanceTimersByTime(800);
			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
			expect(save).toHaveBeenLastCalledWith("typed later");
		});

		it("flush() saves with it too", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 4 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", { summaryKind: "undid_alfy_change" });
			await autosave.flush();

			expect(save).toHaveBeenCalledWith("undone", {
				summaryKind: "undid_alfy_change",
			});
		});

		// Ruling 76 (A5): an Undo or Redo names the Alfy version it acts on, or
		// History cannot fold it onto that change.
		it("carries the Alfy version the Undo or Redo is about, with the kind, for the whole window", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 5 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
			});
			vi.advanceTimersByTime(300);
			autosave.schedule("undone, then typed");
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("undone, then typed", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
			});
			autosave.schedule("typed later");
			vi.advanceTimersByTime(800);
			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
			expect(save).toHaveBeenLastCalledWith("typed later");
		});

		// RV-V I-3: "Undo all" undoes every pending change, each scheduling its own
		// Undo into the one save. The save names the range of Alfy versions, not only
		// the version of the change that happened to be scheduled last.
		it("names the range of Alfy versions when several Undos are queued into one save, in whatever order", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 5 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("one", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
			});
			autosave.schedule("two", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 2,
			});
			autosave.schedule("three", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
			});
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("three", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
				summaryFromVersion: 2,
			});

			// The next save starts clean.
			autosave.schedule("again", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 4,
			});
			vi.advanceTimersByTime(800);
			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
			expect(save).toHaveBeenLastCalledWith("again", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 4,
			});
		});

		it("a Redo scheduled in the Undo's window replaces its kind and its version", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 5 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", {
				summaryKind: "undid_alfy_change",
				summaryVersion: 3,
			});
			autosave.schedule("redone", {
				summaryKind: "redid_alfy_change",
				summaryVersion: 3,
			});
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("redone", {
				summaryKind: "redid_alfy_change",
				summaryVersion: 3,
			});
		});

		it("stop() forgets a kind that never got to save", async () => {
			const save = vi.fn().mockResolvedValue({ ok: true, version: 4 });
			const autosave = createDocumentAutosave({ save, delayMs: 800 });

			autosave.schedule("undone", { summaryKind: "undid_alfy_change" });
			autosave.stop();
			autosave.resume();
			autosave.schedule("typed");
			vi.advanceTimersByTime(800);

			await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
			expect(save).toHaveBeenCalledWith("typed");
		});
	});
});

it("keeps local edits and records overlap when an Alfy version adds or edits other parts", () => {
	const base =
		"<!--b:first-->\nOriginal first.\n\n<!--b:second-->\nOriginal second.";
	const local = base.replace("Original first.", "My first.");
	const remote = base
		.replace("Original first.", "Alfy's first.")
		.replace("Original second.", "Alfy's second.")
		.concat("\n\n<!--b:third-->\nExtra part.");
	const result = rebaseDocumentTyping(base, local, remote);
	expect(result.conflicts).toEqual(["first"]);
	expect(result.markdown).toContain("My first.");
	expect(result.markdown).toContain("Alfy's second.");
	expect(result.markdown).toContain("Extra part.");
	expect(result.markdown).not.toContain("Alfy's first.");
});

it("drops the queued pre-landing body and ignores the stale in-flight result", async () => {
	let rejectOldBody!: (result: { ok: false; reason: string }) => void;
	const save = vi
		.fn()
		.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					rejectOldBody = resolve;
				}),
		)
		.mockResolvedValueOnce({ ok: true, version: 3 });
	const onResult = vi.fn();
	const autosave = createDocumentAutosave({ save, onResult });
	autosave.schedule("Already in flight");
	const old = autosave.flush();
	autosave.schedule("Queued before the edit");
	autosave.stop();
	rejectOldBody({ ok: false, reason: "stale" });
	await old;
	autosave.resume();
	autosave.schedule("Alfy's edits and my typing");
	await autosave.flush();
	expect(save.mock.calls).toEqual([
		["Already in flight"],
		["Alfy's edits and my typing"],
	]);
	expect(onResult).toHaveBeenCalledExactlyOnceWith(
		{ ok: true, version: 3 },
		"Alfy's edits and my typing",
	);
});
