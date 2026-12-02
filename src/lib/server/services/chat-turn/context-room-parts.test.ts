import { expect, it } from "vitest";
import { measureContextRoomParts } from "./context-room-parts";

it("weights only the content sent in each category and normalizes it to the whole prompt", () => {
	const parts = measureContextRoomParts({
		message: "Could you compare the materials?",
		imageTokens: 0,
		history: [{ role: "assistant", content: "We considered oak." }],
		packet:
			"## Attached Sources\nDocument text\n\n## Conversation Files\nA file Alfy created",
		sections: [
			{ name: "Attached Sources", source: "attachment", body: "Document text" },
			{
				name: "Conversation Files",
				source: "generated_output",
				body: "A file Alfy created",
			},
			{
				name: "Omitted memory",
				source: "memory",
				body: "Never sent",
				inclusionLevel: "omitted",
			},
		],
	});
	expect(parts.map(({ id }) => id)).toEqual(["you", "alfy", "docs", "files"]);
	expect(parts.reduce((sum, part) => sum + part.share, 0)).toBeCloseTo(1);
});
