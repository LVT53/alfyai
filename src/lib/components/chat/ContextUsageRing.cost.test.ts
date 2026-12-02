// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import type { ComponentProps } from "svelte";
import { describe, expect, it, vi } from "vitest";
import type { ConversationContextStatus } from "$lib/server/services/knowledge/context-types";
import ContextUsageRing from "./ContextUsageRing.svelte";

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

	it("shows free local replies and unavailable accounting distinctly", async () => {
		const card = await openRoom({
			contextStatus: status,
			totalCostUsd: null,
			lastTurnCostUsd: 0,
			localReply: true,
		});
		expect(card.getByText(/last reply Free/)).toBeVisible();
	});

	it("shows unavailable cost and labels a prompt size estimate", async () => {
		const card = await openRoom({
			contextStatus: { ...status, promptTokensSource: "estimated" },
		});
		expect(card.getByText("Estimated room used")).toBeVisible();
		expect(
			card.getByText("So far Unavailable · last reply Unavailable"),
		).toBeVisible();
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
