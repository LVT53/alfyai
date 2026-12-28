import { expect, it, vi } from "vitest";
import { restingOnWithdrawn } from "./withdrawn-context";

/** What the judge is told it may use, for a message and the facts learned from it. */
async function knownContext(message: string, facts: string[], known = "") {
	const model = vi.fn(async () => ({
		answers: facts.map((_, id) => ({ id: String(id), known: true })),
	}));
	await restingOnWithdrawn(
		{
			message,
			writtenAt: new Date("2026-12-28T07:49:05Z"),
			known,
			withdrawn: ["Tell me something nice."],
			facts: facts.map((text, id) => ({ id: String(id), text })),
		},
		model,
	);
	const [[, payload]] = model.mock.calls as unknown as [
		[string, { known_context: string[] }],
	];
	return payload.known_context;
}

it("tells the judge the day a message was written, when a fact counts from it", async () => {
	expect(
		await knownContext("I passed my driving test yesterday.", [
			"User passed their driving test on December 27, 2026",
		]),
	).toEqual(["message was written on 2026-12-28."]);
	expect(
		await knownContext(
			"In 2015 we married, and last week we moved.",
			["User married in 2015", "User moved in December 2026"],
			JSON.stringify({ messages: [{ text: "User is called Ivo." }] }),
		),
	).toEqual(["message was written on 2026-12-28.", "User is called Ivo."]);
});

it("does not name the day where no fact counts from it", async () => {
	expect(
		await knownContext("We got married there in 2015 and I play darts.", [
			"User got married in 2015",
			"User plays darts",
		]),
	).toEqual([]);
});
