import { describe, expect, it } from "vitest";
import { chatErrorKind } from "./chat-error-kind";

describe("chatErrorKind", () => {
	it("uses structured timeout codes instead of matching error prose", () => {
		expect(
			chatErrorKind({ error: Object.assign(new Error(), { code: "timeout" }) }),
		).toBe("timeout");
		expect(chatErrorKind({ error: new Error("timeout") })).toBe("other");
	});

	it("distinguishes an unsent offline message from a cut reply", () => {
		const error = Object.assign(new Error(), { code: "timeout" });
		expect(chatErrorKind({ error, waitingOffline: true })).toBe("offline");
		expect(chatErrorKind({ error, hasPartial: true })).toBe("interrupted");
	});
});
