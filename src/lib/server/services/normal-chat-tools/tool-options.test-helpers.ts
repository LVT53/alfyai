// The options the SDK passes to a tool's `execute`, for tests that call one by
// hand. Written once, so that a field the SDK comes to require is added here
// and not at every call.
import type { ToolExecutionOptions } from "ai";

/** A new object on every call: a read-result grant is bound to one object. */
export function toolCallOptions(
	toolCallId: string,
	overrides?: Partial<Omit<ToolExecutionOptions<unknown>, "toolCallId">>,
): ToolExecutionOptions<unknown> {
	return { toolCallId, messages: [], context: undefined, ...overrides };
}
