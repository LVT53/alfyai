// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import {
	confirmAction,
	confirmation,
	settleConfirmation,
} from "./confirm-dialog";

const question = {
	title: "Edit this message?",
	message: "Other chats keep their copy.",
	confirmText: "Edit",
};

describe("confirmAction", () => {
	afterEach(() => settleConfirmation(false));

	it.each([true, false])(
		"settles the visible question with %s",
		async (confirmed) => {
			const answer = confirmAction(question);
			expect(get(confirmation)).toMatchObject(question);
			settleConfirmation(confirmed);
			await expect(answer).resolves.toBe(confirmed);
			expect(get(confirmation)).toBeNull();
		},
	);

	it("keeps an unanswered question when a second caller asks", async () => {
		const first = confirmAction(question);
		await expect(
			confirmAction({ ...question, title: "Delete?" }),
		).resolves.toBe(false);
		expect(get(confirmation)).toMatchObject(question);
		settleConfirmation(true);
		await expect(first).resolves.toBe(true);
	});
	it("ignores an answer from a dialog that has already gone away", async () => {
		const oldAnswer = confirmAction(question);
		const oldRequest = get(confirmation);
		settleConfirmation(false);
		await expect(oldAnswer).resolves.toBe(false);

		const nextAnswer = confirmAction({
			...question,
			title: "Another question",
		});
		settleConfirmation(true, oldRequest);
		expect(get(confirmation)?.title).toBe("Another question");
		settleConfirmation(false);
		await expect(nextAnswer).resolves.toBe(false);
	});
});
