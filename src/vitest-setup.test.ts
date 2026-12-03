// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

it("finishes a jsdom animation after its handler is installed and respects cancellation", async () => {
	const element = document.createElement("div");
	const completed = element.animate([], { duration: 100 });
	const cancelled = element.animate([], { duration: 100 });
	const onfinish = vi.fn();
	const oncancelledfinish = vi.fn();
	completed.onfinish = onfinish;
	cancelled.onfinish = oncancelledfinish;
	cancelled.cancel();
	expect(onfinish).not.toHaveBeenCalled();
	await Promise.resolve();
	expect(onfinish).toHaveBeenCalledOnce();
	expect(oncancelledfinish).not.toHaveBeenCalled();
});
