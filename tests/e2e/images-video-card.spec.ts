import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { desc, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../../src/lib/server/db";
import {
	conversations,
	messages,
	users,
	videoJobs,
} from "../../src/lib/server/db/schema";
import {
	createFakeComfyUi,
	type FakeComfyUi,
} from "../../src/lib/server/services/images/comfyui/testing/fake-comfyui";
import { storeImageFile } from "../../src/lib/server/services/images/files";
import { enqueueVideoTake } from "../../src/lib/server/services/images/video/video-job";
import { e2eBaseUrl, e2eSlot } from "./e2e-env";
import {
	clearAdminConfig,
	login,
	waitForMotionToSettle,
	waitForStableBoundingBox,
} from "./helpers";

// The video card in the chat, its player and its two downloads (video plan,
// slice 3): the browser half the pipeline spec does not touch.
//
// A ready clip is seeded the way `images-video.spec.ts` seeds one — the real job
// engine claims the take, the real runner renders it against a fake ComfyUI on a
// loopback port and stores the mp4 with its poster — then a `make_video` tool
// call is written into a message, which is what makes the chat draw the card.
// No chat turn and no model are involved.
//
// The spec file owns its own conversation and file folder and takes them away
// again. The e2e servers share one database with this process, so the rows are
// inserted through the same services the app uses.

const CONFIG_KEYS = ["COMFYUI_LTX_URL"] as const;
const TOOL_CALL_ID = "e2e-video-card-call";

let fake: FakeComfyUi | undefined;
let userId: string;
let conversationId: string;
let takeId: string;
let fileId: string;

async function adminId(): Promise<string> {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"));
	if (!user) throw new Error("No seeded admin");
	return user.id;
}

async function storeStill(): Promise<string> {
	const png = await sharp({
		create: {
			width: 1920,
			height: 1080,
			channels: 3,
			background: { r: 40, g: 90, b: 140 },
		},
	})
		.png()
		.toBuffer();
	const file = await storeImageFile({
		userId,
		conversationId,
		role: "input",
		png,
	});
	return file.id;
}

/** Polls the take row the server owns until it settles, like the pipeline spec does. */
async function waitForTake(id: string) {
	const deadline = Date.now() + 45_000;
	for (;;) {
		const [row] = await db.select().from(videoJobs).where(eq(videoJobs.id, id));
		if (row && ["succeeded", "failed", "cancelled"].includes(row.status)) {
			return row;
		}
		if (Date.now() > deadline) {
			throw new Error(
				`The take never settled; last status ${row?.status ?? "missing"}${
					row?.errorMessage ? `: ${row.errorMessage}` : ""
				}`,
			);
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
}

/** A message whose `make_video` call names the take's card, as the tool writes it. */
async function seedCardMessage(id: string, callId: string): Promise<void> {
	const now = new Date();
	await db.insert(messages).values([
		{
			id: randomUUID(),
			conversationId,
			messageSequence: 1,
			role: "user",
			content: "Make this picture a short clip.",
			createdAt: now,
		},
		{
			id: randomUUID(),
			conversationId,
			messageSequence: 2,
			role: "assistant",
			content: "Here is your clip.",
			toolCalls: JSON.stringify([
				{
					type: "tool_call",
					callId,
					name: "make_video",
					input: {
						prompt: "the harbour at dusk, a slow tide",
						picture: "1",
						title: "Harbour at dusk",
						durationSeconds: 5,
					},
					status: "done",
					outputSummary: "Made Harbour at dusk",
					metadata: {
						videoTakeId: id,
						videoCardId: id,
						videoTitle: "Harbour at dusk",
						videoDurationSeconds: 5,
						videoWidth: 1280,
						videoHeight: 704,
					},
				},
			]),
			createdAt: now,
		},
	]);
}

async function openChat(page: Page): Promise<void> {
	await page.goto(`/chat/${conversationId}`, { waitUntil: "domcontentloaded" });
	await expect(page.getByTestId("artifact-card").first()).toBeVisible({
		timeout: 20_000,
	});
	// The e2e server has a few optional services off, so the admin gets the
	// degraded-capabilities banner over the top of the chat. It is dismissed for
	// this session; the card's own top strip must not be under it when the spec
	// presses the duration chip.
	// Only on the expanded layout: in the phone drawer the strip's wrapped
	// Hide sits under the fixed chrome, and the spec only measures there.
	const banner = page.getByTestId("degraded-capabilities-banner");
	if ((page.viewportSize()?.width ?? 0) >= 768 && (await banner.isVisible())) {
		await banner.getByRole("button").click();
	}
}

/** The card's player, once the card body has loaded it. */
function player(page: Page) {
	return page.getByTestId("video-card-player");
}

function media(page: Page) {
	return page.getByTestId("video-player-media");
}

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({
		baseURL: e2eBaseUrl(e2eSlot()),
	});
	const page = await context.newPage();
	try {
		await login(page);
		userId = await adminId();
		// A portrait clip, so the panel's box proves it fits BOTH directions: a
		// 64x64 square clip could not show the old height-budget letterbox.
		const portraitPath = join(
			tmpdir(),
			`alfyai-e2e-portrait-${process.pid}.mp4`,
		);
		execFileSync(
			"ffmpeg",
			[
				"-hide_banner",
				"-loglevel",
				"error",
				"-y",
				"-f",
				"lavfi",
				"-i",
				"color=c=#336699:s=720x1280:d=5:r=24",
				"-c:v",
				"libx264",
				"-pix_fmt",
				"yuv420p",
				"-preset",
				"veryfast",
				"-crf",
				"30",
				"-movflags",
				"+faststart",
				portraitPath,
			],
			{ stdio: "ignore" },
		);
		const portraitBytes = new Uint8Array(await readFile(portraitPath));
		await rm(portraitPath, { force: true });
		fake = await createFakeComfyUi({ videoBytes: portraitBytes });
		const saved = await page.request.put("/api/admin/config", {
			data: { COMFYUI_LTX_URL: fake.baseUrl },
		});
		expect(saved.ok(), `video server set -> ${saved.status()}`).toBe(true);

		const created = await page.evaluate(async () => {
			const response = await fetch("/api/conversations", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ title: "A video card" }),
			});
			if (!response.ok)
				throw new Error(`create conversation ${response.status}`);
			return ((await response.json()) as { id: string }).id;
		});
		conversationId = created;
		const stillId = await storeStill();
		const queued = await enqueueVideoTake({
			userId,
			conversationId,
			artifactId: null,
			toolCallId: TOOL_CALL_ID,
			origin: "turn",
			retryOf: null,
			request: {
				v: 1,
				prompt: "the harbour at dusk, a slow tide",
				durationSeconds: 5,
				sourceFileId: stillId,
				title: "Harbour at dusk",
				summary: null,
				artifactId: null,
			},
			seed: 1001,
		});
		takeId = queued.takeId;
		const take = await waitForTake(takeId);
		expect(take.status, take.errorMessage ?? "").toBe("succeeded");
		expect(take.resultFileId).not.toBeNull();
		fileId = take.resultFileId as string;
		await seedCardMessage(takeId, TOOL_CALL_ID);
	} finally {
		await context.close();
	}
});

test.afterAll(async ({ browser }) => {
	try {
		if (conversationId) {
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
			await rm(join(process.cwd(), "data", "image-files", conversationId), {
				recursive: true,
				force: true,
			});
		}
	} finally {
		const context = await browser.newContext({
			baseURL: e2eBaseUrl(e2eSlot()),
		});
		const page = await context.newPage();
		try {
			await login(page);
			await clearAdminConfig(page, [...CONFIG_KEYS]);
		} finally {
			await context.close();
			await fake?.close();
		}
	}
});

test.beforeEach(async ({ page }) => {
	await login(page);
	// The card's words are the English ones: a previous file on this worker may
	// have left the person in Hungarian (a failed run does not clean up).
	const language = await page.request.patch("/api/settings/preferences", {
		data: { uiLanguage: "en" },
	});
	expect(language.ok(), `language -> ${language.status()}`).toBe(true);
});

async function expectTransportRow(page: Page) {
	const group = player(page);
	const row = group.locator(".video-player-buttons");
	const positions = await row.evaluate((element) => {
		const bounds = element.getBoundingClientRect();
		const buttons = [...element.querySelectorAll(":scope > button")];
		return buttons.map((button) => {
			const box = button.getBoundingClientRect();
			return {
				id: button.getAttribute("data-testid"),
				center: box.y + box.height / 2,
				left: box.left,
				right: box.right,
				endGap: bounds.right - box.right,
			};
		});
	});
	expect(positions.map((button) => button.id)).toEqual([
		"video-player-toggle",
		"video-player-loop",
		"video-player-speed-button",
		"video-player-volume-button",
		"video-player-fullscreen",
	]);
	for (const button of positions)
		expect(button.center).toBeCloseTo(positions[0].center, 0);
	expect(positions[4].endGap).toBeCloseTo(0, 0);
	expect(positions[4].left).toBeGreaterThanOrEqual(positions[3].right);
	await expect(group.getByRole("slider")).toHaveCount(1);
}

async function expectSettingInsidePlayer(page: Page, name: string) {
	const group = player(page);
	const button = group.getByRole("button", { name, exact: true });
	const popup = group.getByRole("group", { name, exact: true });
	await expect(popup).toBeVisible();
	await waitForStableBoundingBox(popup);
	const [frame, box, trigger] = await Promise.all([
		group.boundingBox(),
		popup.boundingBox(),
		button.boundingBox(),
	]);
	if (!frame || !box || !trigger)
		throw new Error("Missing video player geometry");
	expect(box.x).toBeGreaterThanOrEqual(frame.x);
	expect(box.y).toBeGreaterThanOrEqual(frame.y);
	expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
	expect(box.y + box.height).toBeLessThanOrEqual(trigger.y + 1);
	const center = trigger.x + trigger.width / 2;
	expect(center).toBeGreaterThanOrEqual(box.x);
	expect(center).toBeLessThanOrEqual(box.x + box.width);
}

test("speed and volume adjust the playing clip, and fullscreen controls wake after idle", async ({
	page,
}) => {
	await openChat(page);
	const group = player(page);
	const clip = media(page);
	const speed = group.getByRole("slider", { name: "Playback speed" });
	const volumeButton = group.getByRole("button", {
		name: "Volume",
		exact: true,
	});
	const controls = group.locator(".video-player-controls");
	await expect(clip).toHaveJSProperty("playbackRate", 1);
	await expectTransportRow(page);
	await group.getByRole("button", { name: "Playback speed" }).click();
	await expectSettingInsidePlayer(page, "Playback speed");
	await expect(speed).toBeFocused();
	await speed.press("Home");
	for (const rate of [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]) {
		await expect(clip).toHaveJSProperty("playbackRate", rate);
		await expect(speed).toHaveAttribute("aria-valuetext", `${rate}×`);
		if (rate < 2) await speed.press("ArrowRight");
	}
	await volumeButton.click();
	await expectSettingInsidePlayer(page, "Volume");
	const volume = group.getByRole("slider", { name: "Volume" });
	await volume.press("Home");
	await expect(clip).toHaveJSProperty("volume", 0);
	await expect(clip).toHaveJSProperty("muted", true);
	await volume.press("End");
	await expect(clip).toHaveJSProperty("volume", 1);
	await expect(clip).toHaveJSProperty("muted", false);
	await volume.press("ArrowLeft");
	await expect(clip).toHaveJSProperty("volume", 0.95);
	await volume.press("Escape");
	await expect(volumeButton).toBeFocused();
	await expect(volume).toHaveCount(0);

	await group.getByTestId("video-player-toggle").click();
	await expect(clip).toHaveJSProperty("paused", false);
	await page.mouse.move(0, 0);
	await expect(controls).toHaveCSS("opacity", "0");
	await group.hover({ position: { x: 8, y: 8 } });
	await expect(controls).toHaveCSS("opacity", "1");
	await group.getByTestId("video-player-fullscreen").click();
	await expect
		.poll(() => group.evaluate((el) => document.fullscreenElement === el))
		.toBe(true);
	await expect(controls).toHaveCSS("opacity", "0");
	await page.mouse.move(30, 30);
	await expect(controls).toHaveCSS("opacity", "1");
	await expectTransportRow(page);
	await volumeButton.click();
	await expectSettingInsidePlayer(page, "Volume");
	await volume.press("Escape");
	await group.getByTestId("video-player-toggle").click();
	await expect(clip).toHaveJSProperty("paused", true);
	await page.evaluate(() => document.exitFullscreen());
});

test("the card holds its box, and the player plays, seeks, loops and lets go of Tab", async ({
	page,
}) => {
	// Hold the poster until the test has seen the box without it: the stage's
	// shape is reserved before a single pixel paints.
	let releasePoster!: () => void;
	const posterGate = new Promise<void>((resolve) => {
		releasePoster = resolve;
	});
	let posterServed = false;
	await page.route(
		/\/api\/images\/files\/[^/?]+\?variant=poster/,
		async (route) => {
			await posterGate;
			await route.continue();
			posterServed = true;
		},
	);

	await openChat(page);
	const card = page.getByTestId("artifact-card").first();
	const head = card.getByTestId("artifact-card-head");
	await expect(head).toContainText("Harbour at dusk");
	await expect(head).toContainText("Video");
	await expect(card.getByTestId("video-card-badge")).toHaveText("VIDEO");
	await expect(card.getByTestId("video-card-duration")).toHaveText("0:05");

	const stage = card.getByTestId("video-card-stage");
	await expect(stage).toBeVisible();
	// The chat opens scrolled to its bottom; centre the clip so its top strip is
	// clear of the page chrome (the duration chip lives there).
	await stage.evaluate((element) =>
		element.scrollIntoView({ block: "center" }),
	);
	await waitForStableBoundingBox(stage);
	const beforePoster = await stage.boundingBox();
	expect(beforePoster?.width ?? 0).toBeGreaterThan(0);
	expect(beforePoster?.height ?? 0).toBeGreaterThan(0);
	const availableWidth = await card
		.getByTestId("video-card-body")
		.evaluate((body) => {
			const css = getComputedStyle(body);
			return (
				body.clientWidth -
				parseFloat(css.paddingLeft) -
				parseFloat(css.paddingRight)
			);
		});
	expect(beforePoster?.width).toBeCloseTo(availableWidth, 0);
	expect(posterServed).toBe(false);

	releasePoster();
	await expect.poll(() => posterServed, { timeout: 10_000 }).toBe(true);
	await expect
		.poll(
			() => media(page).evaluate((video: HTMLVideoElement) => video.readyState),
			{
				timeout: 10_000,
			},
		)
		.toBeGreaterThanOrEqual(1);
	await waitForStableBoundingBox(stage);
	const afterPoster = await stage.boundingBox();
	expect(
		Math.abs((afterPoster?.width ?? 0) - (beforePoster?.width ?? 0)),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs((afterPoster?.height ?? 0) - (beforePoster?.height ?? 0)),
	).toBeLessThanOrEqual(1);

	// The scrubber is there before anything is pressed: its label, the clip's
	// length and the playhead at 0:00.
	const scrubber = page.getByTestId("video-player-scrubber");
	await expect(scrubber).toBeVisible();
	await expect(scrubber).toHaveAttribute("aria-label", "Position");
	await expect(scrubber).toHaveAttribute("aria-valuetext", "0 of 5 seconds");
	await expect(page.getByTestId("video-player-time")).toHaveText("0:00 / 0:05");

	// A press on the clip's top-right — where the duration chip lies — is a press
	// on the clip, not a dead spot.
	const chip = await card.getByTestId("video-card-duration").boundingBox();
	expect(chip).not.toBeNull();
	const chipCentre = {
		x: (chip?.x ?? 0) + (chip?.width ?? 0) / 2,
		y: (chip?.y ?? 0) + (chip?.height ?? 0) / 2,
	};
	// The chip is a label, not a target: the element at its own centre is the
	// clip underneath it.
	expect(
		await page.evaluate(
			({ x, y }) => document.elementFromPoint(x, y)?.tagName,
			chipCentre,
		),
	).toBe("VIDEO");
	await page.mouse.click(chipCentre.x, chipCentre.y);
	await expect
		.poll(
			() => media(page).evaluate((video: HTMLVideoElement) => video.paused),
			{
				timeout: 5_000,
			},
		)
		.toBe(false);
	// A press on the clip makes the player the keyboard surface: the shortcuts
	// below arrive with no button focused.
	await expect(player(page)).toBeFocused();

	// One second of the real clip: the thumb, its left offset and the range's
	// value only ever move forward, and none of them starts at 0. Wait for the
	// first painted position so the sampling begins inside the playback, not on
	// the frame before its first write.
	await expect
		.poll(() =>
			page.evaluate(() => {
				const row = document.querySelector(
					'[data-testid="video-player-scrubber-row"]',
				) as HTMLElement;
				return (
					Number.parseFloat(
						getComputedStyle(row).getPropertyValue("--played"),
					) || 0
				);
			}),
		)
		.toBeGreaterThan(0);
	const samples = await page.evaluate(async () => {
		const row = document.querySelector(
			'[data-testid="video-player-scrubber-row"]',
		) as HTMLElement;
		const thumb = document.querySelector(".video-player-thumb") as HTMLElement;
		const range = document.querySelector(
			'[data-testid="video-player-scrubber"]',
		) as HTMLInputElement;
		const out: Array<{ played: number; left: number; value: number }> = [];
		const started = performance.now();
		await new Promise<void>((resolve) => {
			const sample = () => {
				out.push({
					played:
						Number.parseFloat(
							getComputedStyle(row).getPropertyValue("--played"),
						) || 0,
					left: Number.parseFloat(getComputedStyle(thumb).left) || 0,
					value: Number(range.value),
				});
				if (performance.now() - started >= 1000) resolve();
				else requestAnimationFrame(sample);
			};
			requestAnimationFrame(sample);
		});
		return out;
	});
	expect(samples.length).toBeGreaterThan(10);
	for (let index = 1; index < samples.length; index += 1) {
		const previous = samples[index - 1];
		const current = samples[index];
		expect(current.played).toBeGreaterThanOrEqual(previous.played);
		expect(current.value).toBeGreaterThanOrEqual(previous.value);
		expect(current.left).toBeGreaterThanOrEqual(previous.left - 0.5);
	}
	expect(samples.every((sample) => sample.played > 0)).toBe(true);

	// A click while playing pauses at once, and the thumb holds its value: the
	// pause event may not reset it.
	const mediaBox = await media(page).boundingBox();
	const clipPoint = (x: number, y: number) => ({
		x: (mediaBox?.x ?? 0) + (mediaBox?.width ?? 0) * x,
		y: (mediaBox?.y ?? 0) + (mediaBox?.height ?? 0) * y,
	});
	// Different points keep two presses from being read as one double click.
	const clickClip = async (x: number, y: number) => {
		const point = clipPoint(x, y);
		await page.mouse.click(point.x, point.y);
	};
	await clickClip(0.5, 0.5);
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(true);
	const held = await page.evaluate(async () => {
		const row = document.querySelector(
			'[data-testid="video-player-scrubber-row"]',
		) as HTMLElement;
		const thumb = document.querySelector(".video-player-thumb") as HTMLElement;
		const read = () => ({
			played:
				Number.parseFloat(getComputedStyle(row).getPropertyValue("--played")) ||
				0,
			left: getComputedStyle(thumb).left,
		});
		const first = read();
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
		);
		return { first, second: read() };
	});
	expect(held.first.played).toBeGreaterThan(0);
	// It holds the pause position: one last frame may land a hair later, but the
	// thumb never resets to the start and never runs on after the pause.
	expect(held.second.played).toBeGreaterThanOrEqual(held.first.played - 0.1);
	expect(Math.abs(held.second.played - held.first.played)).toBeLessThanOrEqual(
		1,
	);
	expect(held.second.played).toBeGreaterThan(0);
	expect(
		Math.abs(
			Number.parseFloat(held.second.left) - Number.parseFloat(held.first.left),
		),
	).toBeLessThanOrEqual(2);

	// A click again plays; the next click pauses at once.
	await clickClip(0.3, 0.5);
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(false);
	await clickClip(0.7, 0.5);
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(true);
	await clickClip(0.3, 0.5);
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(false);

	// A double click ends where it started (the two clicks toggle there and
	// back; the dblclick itself only enters fullscreen).
	const doublePoint = clipPoint(0.5, 0.5);
	await page.mouse.dblclick(doublePoint.x, doublePoint.y);
	await expect
		.poll(() =>
			page.evaluate(
				() => document.fullscreenElement?.getAttribute("data-testid") ?? null,
			),
		)
		.toBe("video-card-player");
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(false);
	await page.evaluate(() => document.exitFullscreen());
	await expect
		.poll(() => page.evaluate(() => document.fullscreenElement === null))
		.toBe(true);

	// Space pauses from the player itself, now that it has the focus.
	await player(page).focus();
	await page.keyboard.press("Space");
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(true);

	// → seeks one second forward from wherever the clip is.
	await media(page).evaluate((video: HTMLVideoElement) => {
		video.currentTime = 1;
	});
	await page.keyboard.press("ArrowRight");
	await expect
		.poll(() =>
			media(page).evaluate((video: HTMLVideoElement) => video.currentTime),
		)
		.toBeGreaterThan(1.5);

	// Loop starts on, one press turns it off, and the change is announced.
	expect(
		await media(page).evaluate((video: HTMLVideoElement) => video.loop),
	).toBe(true);
	await page.keyboard.press("l");
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.loop))
		.toBe(false);
	await expect(page.getByTestId("video-player-status")).toHaveText("Loop off");
	const loopButton = page.getByTestId("video-player-loop");
	const muteButton = page.getByTestId("video-player-mute");
	await expect(loopButton).toHaveAttribute("aria-pressed", "false");
	await loopButton.click();
	await expect(loopButton).toHaveAttribute("aria-pressed", "true");
	expect(
		await media(page).evaluate((video: HTMLVideoElement) => video.loop),
	).toBe(true);
	await expect(page.getByTestId("video-player-status")).toHaveText("Loop on");
	await page.getByTestId("video-player-volume-button").click();
	await expect(muteButton).toHaveAttribute("aria-pressed", "false");
	await muteButton.click();
	await expect(muteButton).toHaveAttribute("aria-pressed", "true");
	expect(
		await media(page).evaluate((video: HTMLVideoElement) => video.muted),
	).toBe(true);
	await expect(page.getByTestId("video-player-status")).toHaveText("Muted");
	await muteButton.click();
	await expect(muteButton).toHaveAttribute("aria-pressed", "false");
	expect(
		await media(page).evaluate((video: HTMLVideoElement) => video.muted),
	).toBe(false);
	await expect(page.getByTestId("video-player-status")).toHaveText("Unmuted");

	await muteButton.press("Escape");
	// A click on the scrubber seeks, and the visible clock follows.
	const scrubberBox = await scrubber.boundingBox();
	expect(scrubberBox).not.toBeNull();
	await page.mouse.click(
		(scrubberBox?.x ?? 0) + (scrubberBox?.width ?? 0) / 2,
		(scrubberBox?.y ?? 0) + (scrubberBox?.height ?? 0) / 2,
	);
	await expect
		.poll(() =>
			media(page).evaluate((video: HTMLVideoElement) => video.currentTime),
		)
		.toBeGreaterThan(1.5);
	await expect(scrubber).toHaveAttribute(
		"aria-valuetext",
		/^[23] of 5 seconds$/,
	);

	// A drag on the same bar seeks to where it is released.
	await page.mouse.move(
		(scrubberBox?.x ?? 0) + (scrubberBox?.width ?? 0) * 0.2,
		(scrubberBox?.y ?? 0) + (scrubberBox?.height ?? 0) / 2,
	);
	await page.mouse.down();
	await page.mouse.move(
		(scrubberBox?.x ?? 0) + (scrubberBox?.width ?? 0) * 0.8,
		(scrubberBox?.y ?? 0) + (scrubberBox?.height ?? 0) / 2,
		{ steps: 5 },
	);
	await page.mouse.up();
	await expect
		.poll(() =>
			media(page).evaluate((video: HTMLVideoElement) => video.currentTime),
		)
		.toBeGreaterThan(3.5);
	await expect(page.getByTestId("video-player-time")).toHaveText(
		/^0:0[45] \/ 0:05$/,
	);

	// It updates while the clip plays, too.
	await page.mouse.click(
		(scrubberBox?.x ?? 0) + (scrubberBox?.width ?? 0) * 0.2,
		(scrubberBox?.y ?? 0) + (scrubberBox?.height ?? 0) / 2,
	);
	await page.keyboard.press(" ");
	await expect
		.poll(() =>
			media(page).evaluate((video: HTMLVideoElement) => video.currentTime),
		)
		.toBeGreaterThan(1.4);
	await expect
		.poll(() =>
			scrubber.evaluate((element) =>
				Number((element as HTMLInputElement).value),
			),
		)
		.toBeGreaterThan(1.4);
	await page.keyboard.press(" ");
	await expect
		.poll(() => media(page).evaluate((video: HTMLVideoElement) => video.paused))
		.toBe(true);

	// Fullscreen is a toggle: `f` enters, Escape (the browser's own exit) leaves
	// and the button's word follows, then the button enters and leaves again.
	const fullscreen = page.getByTestId("video-player-fullscreen");
	const toggle = page.getByTestId("video-player-toggle");
	await expect(fullscreen).toHaveAttribute("aria-label", "Enter fullscreen");
	await player(page).focus();
	await page.keyboard.press("f");
	await expect
		.poll(() =>
			page.evaluate(
				() => document.fullscreenElement?.getAttribute("data-testid") ?? null,
			),
		)
		.toBe("video-card-player");
	await expect(fullscreen).toHaveAttribute("aria-label", "Exit fullscreen");
	// Headless Chromium does not run the browser's Escape accelerator; leave the
	// document the way the browser does, which is the same `fullscreenchange`
	// path the button's word follows.
	await page.evaluate(() => document.exitFullscreen());
	await expect
		.poll(() => page.evaluate(() => document.fullscreenElement === null))
		.toBe(true);
	await expect(fullscreen).toHaveAttribute("aria-label", "Enter fullscreen");
	await fullscreen.click();
	await expect
		.poll(() => page.evaluate(() => document.fullscreenElement !== null))
		.toBe(true);
	await fullscreen.click();
	await expect
		.poll(() => page.evaluate(() => document.fullscreenElement === null))
		.toBe(true);

	// Tab reaches the scrubber and both player buttons, and leaves the player
	// after them: no trap.
	await player(page).focus();
	await page.keyboard.press("Tab");
	await expect(scrubber).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(toggle).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(loopButton).toBeFocused();
	await page.keyboard.press("Tab");
	const speedButton = player(page).getByRole("button", {
		name: "Playback speed",
	});
	const volumeButton = player(page).getByRole("button", {
		name: "Volume",
		exact: true,
	});
	await expect(speedButton).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(volumeButton).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(fullscreen).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(player(page).locator(":focus")).toHaveCount(0);
	await page.keyboard.press("Shift+Tab");
	await expect(fullscreen).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(volumeButton).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(speedButton).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(loopButton).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(toggle).toBeFocused();

	// Leaving the chat pauses the clip: listen for the pause the unmount makes,
	// then navigate away client-side. Start from the beginning so the pause can
	// only be the teardown's.
	await media(page).evaluate((video: HTMLVideoElement) => {
		video.currentTime = 0.5;
	});
	await player(page).focus();
	await page.keyboard.press(" ");
	await expect
		.poll(
			() => media(page).evaluate((video: HTMLVideoElement) => video.paused),
			{
				timeout: 5_000,
			},
		)
		.toBe(false);
	await media(page).evaluate((video: HTMLVideoElement) => {
		(window as unknown as { __pausedOnLeave: number }).__pausedOnLeave = 0;
		video.addEventListener("pause", () => {
			(window as unknown as { __pausedOnLeave: number }).__pausedOnLeave += 1;
		});
	});
	await page.getByTestId("new-conversation").click();
	await page.waitForURL((url) => url.pathname === "/");
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as unknown as { __pausedOnLeave?: number }).__pausedOnLeave ??
					0,
			),
		)
		.toBeGreaterThan(0);
});

for (const width of [1440, 320]) {
	test(`opens the saved clip from the video card's History at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await openChat(page);
		await page.getByTestId(`video-card-more-${takeId}`).click();
		await page.getByTestId("video-card-history").click();
		const history = page.getByTestId("artifact-history");
		await expect(history).toBeVisible();
		if (width === 320)
			await history.getByTestId("history-option").first().click();
		const preview = history.getByTestId("video-version-preview");
		await expect(preview).toHaveAttribute("data-status", "ready");
		await expect(preview.locator("video").first()).toHaveAttribute(
			"src",
			new RegExp(fileId),
		);
	});
}

test("the GIF download answers an attachment image/gif, and the mp4 still answers video/mp4", async ({
	page,
}) => {
	const gif = await page.request.get(
		`/api/images/files/${fileId}?download=1&format=gif`,
	);
	expect(gif.status()).toBe(200);
	expect(gif.headers()["content-type"]).toContain("image/gif");
	expect(gif.headers()["content-disposition"]).toMatch(/^attachment;/);
	expect((await gif.body()).byteLength).toBeGreaterThan(100);

	const mp4 = await page.request.get(`/api/images/files/${fileId}?download=1`);
	expect(mp4.status()).toBe(200);
	expect(mp4.headers()["content-type"]).toContain("video/mp4");
});

test("a failed GIF says so, and its row is busy while the GIF is made", async ({
	page,
}) => {
	await openChat(page);
	await page.getByTestId(`video-card-more-${takeId}`).click();
	const gifRow = page.getByTestId("video-card-download-gif");
	await expect(gifRow).toBeVisible();

	let releaseGif!: () => void;
	const gifGate = new Promise<void>((resolve) => {
		releaseGif = resolve;
	});
	await page.route(/format=gif/, async (route) => {
		await gifGate;
		await route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({ error: "video_media_unavailable" }),
		});
	});

	await gifRow.click();
	// The menu stays open and the row wears the card's own disabled look while a
	// first GIF is made (seconds of ffmpeg), so the wait is visible.
	await expect(gifRow).toBeDisabled();
	await expect(page.getByTestId("video-card-menu")).toBeVisible();

	releaseGif();
	await expect(page.getByTestId("toast-entry")).toContainText(
		"That didn't work. Try again in a moment.",
	);
	await expect(page.getByTestId("video-card-menu")).toBeHidden();
});

test("a portrait clip fits the panel's box, not its sides", async ({
	page,
}) => {
	await openChat(page);
	// The card's head opens the item in the panel; the panel's Video body loads
	// its own player.
	await page.getByTestId("artifact-card-head").first().click();
	await expect(page.getByTestId("video-body-stage")).toBeVisible({
		timeout: 20_000,
	});
	await expect(page.getByTestId("video-body-frame")).toBeVisible();
	await waitForMotionToSettle(page);

	const frame = page.getByTestId("video-body-frame");
	const video = page
		.getByTestId("video-body-player")
		.getByTestId("video-player-media");
	const frameBox = await frame.boundingBox();
	const videoBox = await video.boundingBox();
	const stageBox = await page.getByTestId("video-body-stage").boundingBox();
	const bodyBox = await page.getByTestId("video-body").boundingBox();
	expect(frameBox).not.toBeNull();
	expect(videoBox).not.toBeNull();
	expect(stageBox).not.toBeNull();
	expect(bodyBox).not.toBeNull();

	// 720 x 1280: the rendered box IS the clip's shape, within a pixel or two
	// whatever the panel's width or height is.
	const ratio = 720 / 1280;
	for (const box of [frameBox, videoBox]) {
		expect(
			Math.abs((box?.width ?? 0) - (box?.height ?? 0) * ratio),
			JSON.stringify(box),
		).toBeLessThanOrEqual(2);
	}
	// The player fills the frame exactly, and the frame uses the stage's whole
	// height: no horizontal strip left over by the height budget.
	expect(
		Math.abs((frameBox?.width ?? 0) - (videoBox?.width ?? 0)),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs((frameBox?.height ?? 0) - (videoBox?.height ?? 0)),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs((frameBox?.height ?? 0) - (stageBox?.height ?? 0)),
	).toBeLessThanOrEqual(2);
	// Portrait inside a wide panel: real air on both sides, never touching the
	// panel's edges (which the old body-wide `100cqh` could shrink it into).
	expect(frameBox?.x ?? 0).toBeGreaterThan((bodyBox?.x ?? 0) + 1);
	expect((frameBox?.x ?? 0) + (frameBox?.width ?? 0)).toBeLessThan(
		(bodyBox?.x ?? 0) + (bodyBox?.width ?? 0) - 1,
	);
});

test("the player's and the card's buttons are 44 px targets on a coarse pointer", async ({
	browser,
	baseURL,
}) => {
	const context = await browser.newContext({
		baseURL,
		viewport: { width: 320, height: 800 },
		reducedMotion: "reduce",
		hasTouch: true,
		isMobile: true,
	});
	const page = await context.newPage();
	try {
		await login(page);
		const language = await page.request.patch("/api/settings/preferences", {
			data: { uiLanguage: "hu" },
		});
		expect(language.ok(), `language -> ${language.status()}`).toBe(true);
		await openChat(page);
		await expect(player(page)).toBeVisible();
		const scrubber = page.getByTestId("video-player-scrubber");
		const loopButton = page.getByTestId("video-player-loop");
		const speedButton = player(page).getByRole("button", {
			name: "Lejátszási sebesség",
		});
		await expect(scrubber).toBeVisible();
		await expect(scrubber).toHaveAttribute("aria-label", "Pozíció");
		await expect(page.getByTestId("video-player-time")).toBeVisible();
		await expect(loopButton).toHaveAttribute("aria-pressed", "true");
		await expectTransportRow(page);
		const playerBox = await player(page).boundingBox();
		expect(playerBox).not.toBeNull();
		const playerTargets = [
			page.getByTestId("video-player-toggle"),
			loopButton,
			speedButton,
			page.getByTestId("video-player-fullscreen"),
			player(page).getByRole("button", { name: "Hangerő", exact: true }),
			scrubber,
		];
		for (const target of playerTargets) {
			const box = await target.boundingBox();
			expect(box, await target.getAttribute("data-testid")).not.toBeNull();
			expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
			expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
			// Four 44 px buttons fit the portrait player at 320: none of them runs
			// off its right edge.
			expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
				(playerBox?.x ?? 0) + (playerBox?.width ?? 0) + 1,
			);
		}
		for (const target of [
			page.getByTestId(`video-card-more-${takeId}`),
			page.getByTestId("video-card-another"),
		]) {
			const box = await target.boundingBox();
			expect(box, await target.getAttribute("data-testid")).not.toBeNull();
			expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
			expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
		}
		// At 320 px the scrubber and its clock stay inside the player, not off the
		// side of it.
		const scrubberBox = await scrubber.boundingBox();
		const timeBox = await page.getByTestId("video-player-time").boundingBox();
		expect(scrubberBox).not.toBeNull();
		expect(timeBox).not.toBeNull();
		expect(scrubberBox?.x ?? 0).toBeGreaterThanOrEqual(playerBox?.x ?? 0);
		expect(
			(scrubberBox?.x ?? 0) + (scrubberBox?.width ?? 0),
		).toBeLessThanOrEqual((playerBox?.x ?? 0) + (playerBox?.width ?? 0) + 1);
		expect((timeBox?.x ?? 0) + (timeBox?.width ?? 0)).toBeLessThanOrEqual(
			(playerBox?.x ?? 0) + (playerBox?.width ?? 0) + 1,
		);
		const speed = player(page).getByRole("slider", {
			name: "Lejátszási sebesség",
		});
		await speedButton.tap();
		await expectSettingInsidePlayer(page, "Lejátszási sebesség");
		await speed.scrollIntoViewIfNeeded();
		await speed.tap({ position: { x: 2, y: 22 } });
		await expect(media(page)).toHaveJSProperty("playbackRate", 0.25);
		await expect(speed).toHaveAttribute("aria-valuetext", "0,25×");
		const volumeButton = player(page).getByRole("button", { name: "Hangerő" });
		await volumeButton.tap();
		await expectSettingInsidePlayer(page, "Hangerő");
		const volume = player(page).getByRole("slider", { name: "Hangerő" });
		await volume.tap({ position: { x: 2, y: 22 } });
		await expect(media(page)).toHaveJSProperty("volume", 0);
		await volumeButton.tap();
		await expect(volume).toHaveCount(0);
	} finally {
		await page.request.patch("/api/settings/preferences", {
			data: { uiLanguage: "en" },
		});
		await context.close();
	}
});

test("while a clip is made, the head counts down beside the kind and the box holds no words", async ({
	page,
}) => {
	// A slow render, so the take stays on its way long enough to be read: the
	// fake's steps come 1.5 s apart (it reads the delay at every step).
	fake?.setOptions({ startDelayMs: 200, stepDelayMs: 1_500, steps: 8 });
	try {
		await openChat(page);
		const card = page.getByTestId("artifact-card").first();
		// Another, as the person presses it: the server queues the take and
		// wakes its engine at once (a take queued from this process would wait
		// for the engine's idle tick, 30 s for the video kind).
		await card.getByTestId("video-card-another").click();
		const head = card.getByTestId("artifact-card-head");
		const time = head.getByTestId("artifact-card-take-time");
		await expect(time).toHaveText(/^About \d+ s left$/, { timeout: 20_000 });
		await expect(head).toContainText("Video");
		await expect(time).toHaveAttribute("aria-hidden", "true");
		await expect(card.getByTestId("video-card-shimmer")).toHaveText("");
		// It counts down by itself between polls, and never shows a clock.
		const seconds = async () =>
			Number((await time.textContent())?.match(/\d+/)?.[0] ?? Number.NaN);
		const first = await seconds();
		await expect.poll(seconds, { timeout: 5_000 }).toBeLessThan(first);
		await expect(time).not.toHaveText(/\d:\d\d/);
	} finally {
		fake?.setOptions({ startDelayMs: 0, stepDelayMs: 5, steps: 4 });
		// The take Another queued settles before the file's cleanup.
		const [newest] = await db
			.select({ id: videoJobs.id })
			.from(videoJobs)
			.where(eq(videoJobs.conversationId, conversationId))
			.orderBy(desc(videoJobs.createdAt), desc(sql`rowid`))
			.limit(1);
		if (newest && newest.id !== takeId) {
			const settled = await waitForTake(newest.id);
			expect(settled.status, settled.errorMessage ?? "").toBe("succeeded");
		}
	}
});

test("Restore reopens the older clip in the video workspace", async ({
	page,
}) => {
	const [original] = await db
		.select()
		.from(videoJobs)
		.where(eq(videoJobs.id, takeId));
	const artifactId = original.artifactId;
	if (!artifactId) throw new Error("Missing seeded video artifact");
	const queued = await enqueueVideoTake({
		userId,
		conversationId,
		artifactId,
		toolCallId: null,
		origin: "turn",
		retryOf: null,
		request: {
			v: 1,
			prompt: "A second view of the harbour",
			durationSeconds: 5,
			sourceFileId: await storeStill(),
			title: "Harbour at dusk",
			summary: null,
			artifactId,
		},
		seed: 1002,
	});
	const newer = await waitForTake(queued.takeId);
	expect(newer.status).toBe("succeeded");
	expect(newer.resultFileId).not.toBe(fileId);
	await openChat(page);
	await page.getByTestId(`video-card-more-${takeId}`).click();
	await page.getByTestId("video-card-history").click();
	const history = page.getByTestId("artifact-history");
	await history.getByTestId("history-option").last().click();
	await expect(
		history.getByTestId("video-version-preview").locator("video").first(),
	).toHaveAttribute("src", new RegExp(fileId));
	await history.locator('[data-testid="history-restore"]:visible').click();
	await history
		.locator('[data-testid="history-restore-confirm"]:visible')
		.click();
	await expect(history.getByTestId("history-toast")).toBeVisible();
	await page
		.locator('[data-testid="artifact-history-button"]:visible')
		.first()
		.click();
	await expect(
		page.getByTestId("video-body-player").locator("video"),
	).toHaveAttribute("src", new RegExp(fileId));
});
