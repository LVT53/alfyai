import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/auth/hooks", () => ({
	requireAuth: vi.fn(),
}));

const invalidateHomeSummary = vi.hoisted(() => vi.fn());
const updateSet = vi.hoisted(() => vi.fn());
const updateWhere = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("$lib/server/db", () => ({
	db: {
		update: vi.fn(() => ({
			set: updateSet.mockReturnValue({
				where: updateWhere,
			}),
		})),
	},
}));

vi.mock("$lib/server/services/home-summary", () => ({
	invalidateHomeSummary,
}));

vi.mock("$lib/server/db/schema", () => ({
	users: {
		id: "id",
	},
}));

vi.mock("$lib/server/config-store", () => ({
	getAvailableModelsWithProviders: vi.fn(async () => [
		{ id: "model1", displayName: "Model 1" },
		{ id: "model2", displayName: "Model 2" },
	]),
	getConfig: vi.fn(() => ({
		defaultNewUserModel: "model2",
		model1: { displayName: "Model 1" },
		model2: { displayName: "Model 2" },
		model2Enabled: true,
	})),
	normalizeModelSelection: vi.fn((model: string) => model),
	normalizeModelSelectionWithProviders: vi.fn(async (model: string) => model),
}));

vi.mock("drizzle-orm", () => ({
	eq: vi.fn(),
}));

import { PATCH } from "./+server";

function makeEvent(body: unknown) {
	return {
		request: new Request("http://localhost/api/settings/preferences", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
		locals: { user: { id: "user-1" } },
		cookies: { set: vi.fn() },
	} as unknown as Parameters<typeof PATCH>[0];
}

describe("settings preferences route", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("accepts null preferredModel as inherited System default", async () => {
		const response = await PATCH(makeEvent({ preferredModel: null }));

		expect(response.status).toBe(200);
		expect(updateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				preferredModel: "model2",
				modelPreferenceMode: "system",
			}),
		);
	});

	it("stores explicit preferredModel choices with explicit mode", async () => {
		const response = await PATCH(makeEvent({ preferredModel: "model1" }));

		expect(response.status).toBe(200);
		expect(updateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				preferredModel: "model1",
				modelPreferenceMode: "explicit",
			}),
		);
	});

	// The home screen's running-job labels are written in the UI language and
	// cached per user for 30 seconds: switching language drops the cache, so the
	// old language's labels are not shown for half a minute.
	it("drops the cached home summary when the UI language changes, and only then", async () => {
		await PATCH(makeEvent({ theme: "dark" }));
		expect(invalidateHomeSummary).not.toHaveBeenCalled();

		const event = makeEvent({ uiLanguage: "hu" });
		const response = await PATCH(event);

		expect(response.status).toBe(200);
		expect(updateSet).toHaveBeenLastCalledWith(
			expect.objectContaining({ uiLanguage: "hu" }),
		);
		expect(invalidateHomeSummary).toHaveBeenCalledWith("user-1");
		expect(event.cookies.set).toHaveBeenCalledWith(
			"alfyai-ui-language",
			"hu",
			expect.objectContaining({ path: "/" }),
		);
	});

	it("keeps the cached home summary when the language sent is refused", async () => {
		const response = await PATCH(makeEvent({ uiLanguage: "de" }));

		expect(response.status).toBe(400);
		expect(invalidateHomeSummary).not.toHaveBeenCalled();
	});

	// The person's IANA zone ("Europe/Budapest"): the browser saves the one it
	// detects, and the Settings row saves the one the person picks. It is the
	// clock the model is told, so a name the runtime cannot read must never be
	// stored (the prompt would fall back to "unknown" for that person for good).
	describe("timeZone", () => {
		it.each([
			"Europe/Budapest",
			"UTC",
			// A browser can still report the old name of a renamed zone.
			"Asia/Calcutta",
			"America/Argentina/Buenos_Aires",
		])("stores the zone %s", async (zone) => {
			const response = await PATCH(makeEvent({ timeZone: zone }));

			expect(response.status).toBe(200);
			expect(updateSet).toHaveBeenLastCalledWith(
				expect.objectContaining({ timeZone: zone }),
			);
		});

		it.each([
			["a name the runtime does not know", "Mars/Olympus"],
			["a UTC offset, which is not a zone name", "+01:00"],
			["an empty string", ""],
			["a name with a trailing newline", "Europe/Budapest\n"],
			["text that is not a name", "UTC; DROP TABLE users"],
			["a number", 3600],
			["null: the zone is replaced, never cleared", null],
			["an object", { zone: "Europe/Budapest" }],
		])("refuses %s and stores nothing", async (_label, value) => {
			const response = await PATCH(makeEvent({ timeZone: value }));

			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({ error: "Invalid timeZone" });
			expect(updateSet).not.toHaveBeenCalled();
		});

		it("does not touch the stored zone when the body does not mention it", async () => {
			const response = await PATCH(makeEvent({ theme: "dark" }));

			expect(response.status).toBe(200);
			const written = updateSet.mock.calls.at(-1)?.[0] as Record<
				string,
				unknown
			>;
			expect(written).not.toHaveProperty("timeZone");
		});

		it("does not drop the cached home summary: its figures are not written in a zone it reads", async () => {
			await PATCH(makeEvent({ timeZone: "Europe/Budapest" }));

			expect(invalidateHomeSummary).not.toHaveBeenCalled();
		});
	});
});
