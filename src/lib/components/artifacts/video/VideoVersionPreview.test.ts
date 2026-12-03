// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import type { HistoryPreviewProps } from "../history/history-previews";
import { versionBody } from "../history/version-bodies";
import VideoVersionPreview from "./VideoVersionPreview.svelte";

vi.mock("../history/version-bodies", () => ({ versionBody: vi.fn() }));

it("compares the selected clip with now and reports an unreadable moment", async () => {
	const onState = vi.fn();
	vi.mocked(versionBody).mockImplementation(async ({ versionId }) =>
		versionId === "broken"
			? "{}"
			: JSON.stringify({
					v: 1,
					fileId: versionId,
					posterFileId: versionId,
					width: 640,
					height: 360,
					durationMs: 5000,
					sourceFileId: null,
				}),
	);
	const props: HistoryPreviewProps = {
		artifactId: "video",
		conversationId: "chat",
		versionId: "old",
		baseVersionId: "latest",
		compare: "now",
		author: "alfy",
		nowVersionId: "latest",
		nowHash: "hash",
		label: "Earlier clip",
		changeCursor: { index: -1, nonce: 0 },
		onState,
	};
	const view = render(VideoVersionPreview, props);
	const players = await screen.findAllByTestId("video-player-media");
	expect(onState).toHaveBeenLastCalledWith({
		status: "loading",
		changeCount: 0,
	});
	for (const player of players) await fireEvent.loadedMetadata(player);

	await waitFor(() =>
		expect(onState).toHaveBeenLastCalledWith({
			status: "ready",
			changeCount: 0,
		}),
	);
	const media = screen.getAllByTestId("video-player-media");
	expect(media.map((video) => video.getAttribute("src"))).toEqual([
		"/api/images/files/old?conversationId=chat",
		"/api/images/files/latest?conversationId=chat",
	]);
	expect(screen.getByText("Now")).toBeVisible();
	await fireEvent.error(media[0]);
	expect(screen.getByRole("alert")).toBeVisible();
	expect(onState).toHaveBeenLastCalledWith({ status: "error", changeCount: 0 });
	await view.rerender({ ...props, versionId: "broken" });
	await waitFor(() =>
		expect(onState).toHaveBeenLastCalledWith({
			status: "error",
			changeCount: 0,
		}),
	);
	expect(screen.getByRole("alert")).toBeVisible();
	expect(screen.queryAllByTestId("video-player-media")).toHaveLength(0);
});
