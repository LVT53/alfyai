import type { CurationModel } from "./curation";
import { isJsonRecord } from "./internal-json";

/** These lifecycle fixtures inject known new deltas and use their model stub to vary other outcomes. */
export function withDatedNativeFacts(model: CurationModel): CurationModel {
	return async (prompt, input, schema, thinkingMode) => {
		const result = await model(
			prompt,
			input,
			schema,
			...(thinkingMode ? ([thinkingMode] as const) : []),
		);
		// What the saved text says of the entry's facts, unless a test answers it:
		// a fact all of whose words stand in it is said, any other is not.
		if (
			isJsonRecord(input) &&
			Array.isArray(input.entry_facts) &&
			isJsonRecord(result) &&
			!("fully_said" in result)
		) {
			const wordsOf = (text: unknown) =>
				String(text)
					.toLowerCase()
					.split(/[^\p{L}\p{N}]+/u)
					.filter(Boolean);
			const after = wordsOf(input.user_saved_after);
			const isSaid = ({ text }: { text: string }) =>
				wordsOf(text).every((word) => after.includes(word));
			const ids = (said: boolean) =>
				(input.entry_facts as Array<{ id: string; text: string }>)
					.filter((fact) => isSaid(fact) === said)
					.map(({ id }) => id);
			return { ...result, fully_said: ids(true), not_said: ids(false) };
		}
		if (
			!isJsonRecord(input) ||
			!Array.isArray(input.new_facts) ||
			!isJsonRecord(result) ||
			!isJsonRecord(schema.properties) ||
			!("date_correspondence" in schema.properties) ||
			"date_correspondence" in result
		)
			return result;
		return {
			...result,
			date_correspondence: input.new_facts.map(({ id }) => ({
				id,
				relation: "new",
				prior_fact_ids: [],
			})),
		};
	};
}
