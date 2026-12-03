// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import type { ComponentProps } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationContextStatus } from "$lib/server/services/knowledge/context-types";
import { uiLanguage } from "$lib/stores/settings";
import ContextUsageRing from "./ContextUsageRing.svelte";

afterEach(() => uiLanguage.set("en"));

const status: ConversationContextStatus = {
	conversationId: "chat",
	userId: "person",
	estimatedTokens: 64,
	promptTokens: 64,
	promptTokensSource: "provider",
	maxContextTokens: 100,
	thresholdTokens: 90,
	targetTokens: 80,
	compactionApplied: false,
	compactionMode: "none",
	routingStage: "deterministic",
	routingConfidence: 0,
	verificationStatus: "skipped",
	layersUsed: [],
	workingSetCount: 0,
	workingSetArtifactIds: [],
	workingSetApplied: false,
	taskStateApplied: false,
	promptArtifactCount: 0,
	recentTurnCount: 0,
	summary: null,
	updatedAt: 0,
};

async function openRoom(props: ComponentProps<typeof ContextUsageRing>) {
	render(ContextUsageRing, { props });
	await fireEvent.click(screen.getByTestId("context-usage-ring"));
	return within(screen.getByTestId("context-usage-popover"));
}

describe("Room used card", () => {
	it("shows an older row's percentage and estimated cost without a fabricated breakdown", async () => {
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: 2.55,
			lastTurnCostUsd: 0.18,
		});
		expect(card.getByRole("heading", { name: /64%/ })).toBeVisible();
		expect(
			card.getByText(/So far about .2.55 · last reply about .0.18/),
		).toBeVisible();
		expect(card.queryByRole("list")).toBeNull();
	});

	it.each([
		["a zero figure", 0, 0],
		["a missing figure", null, null],
		["one of each", 0, null],
	])("says Free, once, for a free model with %s", async (_, total, last) => {
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: total,
			lastTurnCostUsd: last,
			modelIsFree: true,
		});
		expect(card.getByText("Cost: Free")).toBeVisible();
		expect(card.queryByText(/Unavailable/)).toBeNull();
	});

	it("says Free in Hungarian", async () => {
		uiLanguage.set("hu");
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: 0,
			lastTurnCostUsd: 0,
			modelIsFree: true,
		});
		expect(card.getByText("Költség: ingyenes")).toBeVisible();
	});

	it("keeps what a free model's chat did spend, and calls the rest Free", async () => {
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: 1,
			lastTurnCostUsd: 0,
			modelIsFree: true,
		});
		expect(
			card.getByText("So far about $1.00 · last reply Free"),
		).toBeVisible();
	});

	it.each([
		["no price", null, null],
		["a zero price", 0, 0],
	])(
		"leaves the cost out for a model whose price is unknown (%s), and says nothing is unavailable",
		async (_, total, last) => {
			const card = await openRoom({
				contextStatus: { ...status, promptTokensSource: "estimated" },
				totalCostUsd: total,
				lastTurnCostUsd: last,
			});
			expect(card.getByText("Estimated room used")).toBeVisible();
			expect(
				card.queryByText(/So far|last reply|Unavailable|Free/i),
			).toBeNull();
			expect(
				screen.getByTestId("context-usage-popover").querySelector(".room-cost"),
			).toBeNull();
		},
	);

	it("shows only the figure it has when the other is unknown", async () => {
		const total = await openRoom({
			contextStatus: status,
			totalCostUsd: 2.55,
			lastTurnCostUsd: null,
		});
		expect(total.getByText("So far about $2.55")).toBeVisible();
		expect(total.queryByText(/last reply/i)).toBeNull();
	});

	it("shows only the last reply when the total is unknown", async () => {
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: null,
			lastTurnCostUsd: 0.04,
		});
		expect(card.getByText("Last reply about $0.04")).toBeVisible();
		expect(card.queryByText(/So far/)).toBeNull();
	});

	it.each([92, 100])(
		"offers a new chat at %s percent and reveals the saved summary",
		async (promptTokens) => {
			const onStartNewChat = vi.fn(async () => {});
			const card = await openRoom({
				contextStatus: {
					...status,
					promptTokens,
					parts: [{ id: "you", share: 1 }],
				},
				summedMessageCount: 6,
				summary: "The earlier decision.",
				onStartNewChat,
			});
			expect(card.getByRole("list")).toHaveTextContent("Your messages");
			expect(card.getByRole("status")).toHaveTextContent("Almost full");
			await fireEvent.click(card.getByRole("button", { name: "See summary" }));
			expect(card.getByText("The earlier decision.")).toBeVisible();
			await fireEvent.click(
				card.getByRole("button", { name: "Start a new chat" }),
			);
			expect(onStartNewChat).toHaveBeenCalledOnce();
		},
	);
});
