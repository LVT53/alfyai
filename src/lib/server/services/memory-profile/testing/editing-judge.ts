import { vi } from "vitest";
import { withDatedNativeFacts } from "../curation.test-support";

/** Every value is a word of its own: `fact3`, `edit5`. */
export const valuesIn = (text: string): string[] =>
	text.match(/\b(?:fact|edit)\d+\b/g) ?? [];

/** `kayak fact4 instead of edit2` gives the thing another value. */
export const replaces = (said: string, saved: string) =>
	valuesIn(saved).some((value) => said.includes(`instead of ${value}`));

/**
 * The local model that judges, right about all it is asked, for an account
 * whose memories are a thing and a value (`kayak fact4`). `away` takes it out
 * of reach; `asked` is what it was shown.
 */
export async function editingJudge() {
	const curation = await import("../curation");
	const judge = { away: false, asked: [] as string[] };
	vi.spyOn(curation, "createCurationModel").mockReturnValue(
		withDatedNativeFacts(async (_prompt, input) => {
			judge.asked.push(JSON.stringify(input));
			if (judge.away) throw new Error("connection refused");
			const payload = input as {
				saved_memory?: string;
				newer_message?: string | { text: string };
				learned_facts?: Array<{ id: string; text: string }>;
				displayed_before?: string;
				user_saved_after?: string;
				edit_plan?: unknown;
				facts?: Array<{ id: string }>;
			};
			if (payload.saved_memory && payload.newer_message) {
				const said =
					typeof payload.newer_message === "string"
						? payload.newer_message
						: payload.newer_message.text;
				return replaces(said, payload.saved_memory)
					? {
							relation: "different_value",
							saved_value: payload.saved_memory,
							new_value: said,
						}
					: { relation: "both_true", saved_value: "", new_value: "" };
			}
			if (payload.saved_memory)
				return {
					answers: (payload.learned_facts ?? []).map(({ id }) => ({
						id,
						relation: "both_true",
					})),
				};
			if (!payload.edit_plan)
				return {
					forget: valuesIn(payload.displayed_before ?? ""),
					replace: valuesIn(payload.user_saved_after ?? ""),
					preserve: [],
				};
			if (payload.facts)
				return { facts: payload.facts.map(({ id }) => ({ id, text: "" })) };
			return { valid: true, issues: [] };
		}),
	);
	return judge;
}
