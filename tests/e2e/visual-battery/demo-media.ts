// Synthetic harbour media shared by the local owner walkthrough and its browser coverage.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../../../src/lib/server/db";
import {
	artifacts,
	artifactVersions,
	conversations,
	imageCards,
	imageJobs,
	messages,
	videoJobs,
} from "../../../src/lib/server/db/schema";
import * as artifactsSvc from "../../../src/lib/server/services/artifacts";
import * as cards from "../../../src/lib/server/services/images/cards";
import * as images from "../../../src/lib/server/services/images/files";
import * as videoFiles from "../../../src/lib/server/services/images/video-files";
import { VERSION_SUMMARY } from "../../../src/lib/shared/artifacts/version-summaries";
import { serializeVideoVersionBody } from "../../../src/lib/shared/artifacts/video-body";

const MIN = 60_000;
type Scene = {
	seed: number;
	skyTop: string;
	skyMid: string;
	skyLow: string;
	sun: { x: number; lift: number; r: number; color: string; glow: string };
	far: string;
	near: string;
	waterTop: string;
	waterBottom: string;
	cloud: string;
	cloudCount: number;
	stars: boolean;
	moon: boolean;
	hull: string;
	sail: string;
	lamp: string;
	boatX: number;
};

/** mulberry32: the same drawing every time for the same seed. */
function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let x = Math.imul(a ^ (a >>> 15), 1 | a);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}
const f = (n: number) => n.toFixed(1);

function ridge(
	W: number,
	baseY: number,
	amp: number,
	steps: number,
	rand: () => number,
	fill: string,
): string {
	const pts: Array<[number, number]> = [];
	for (let i = 0; i <= steps; i++)
		pts.push([(W * i) / steps, baseY - amp * (0.2 + 0.8 * rand())]);
	let d = `M0,${f(baseY + 2)} L${f(pts[0][0])},${f(pts[0][1])}`;
	for (let i = 1; i < pts.length; i++) {
		const [x0, y0] = pts[i - 1];
		const [x1, y1] = pts[i];
		d += ` Q${f(x0)},${f(y0)} ${f((x0 + x1) / 2)},${f((y0 + y1) / 2)}`;
	}
	const last = pts[pts.length - 1];
	d += ` L${f(last[0])},${f(last[1])} L${W},${f(baseY + 2)} Z`;
	return `<path d="${d}" fill="${fill}"/>`;
}

/** A harbour at dusk. `t` (0..1) moves the sun, the boat, the clouds and the ripples, for the clip. */
function sceneSvg(W: number, H: number, s: Scene, t = 0): string {
	const rand = rng(s.seed);
	const k = H / 832;
	const horizon = Math.round(H * 0.58);
	const sunX = s.sun.x * W + t * W * 0.012;
	const sunY = horizon - (s.sun.lift - 0.03 * t) * H;
	const R = s.sun.r * H;
	const parts: string[] = [];
	parts.push(
		`<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.skyTop}"/><stop offset="0.55" stop-color="${s.skyMid}"/><stop offset="1" stop-color="${s.skyLow}"/></linearGradient>
<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.waterTop}"/><stop offset="1" stop-color="${s.waterBottom}"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="${s.sun.glow}" stop-opacity="0.85"/><stop offset="0.45" stop-color="${s.sun.glow}" stop-opacity="0.28"/><stop offset="1" stop-color="${s.sun.glow}" stop-opacity="0"/></radialGradient>
<radialGradient id="lamp"><stop offset="0" stop-color="${s.lamp}" stop-opacity="1"/><stop offset="1" stop-color="${s.lamp}" stop-opacity="0"/></radialGradient>
</defs>`,
	);
	parts.push(`<rect width="${W}" height="${horizon + 2}" fill="url(#sky)"/>`);
	if (s.stars) {
		for (let i = 0; i < 80; i++) {
			const x = rand() * W;
			const y = rand() * horizon * 0.72;
			parts.push(
				`<circle cx="${f(x)}" cy="${f(y)}" r="${f((0.7 + rand() * 1.3) * k)}" fill="#fff" opacity="${f(0.35 + rand() * 0.55)}"/>`,
			);
		}
	}
	if (s.moon) {
		const mx = 0.82 * W;
		const my = 0.17 * H;
		parts.push(
			`<circle cx="${f(mx)}" cy="${f(my)}" r="${f(0.13 * H)}" fill="url(#glow)" opacity="0.5"/>`,
		);
		parts.push(
			`<circle cx="${f(mx)}" cy="${f(my)}" r="${f(0.045 * H)}" fill="#f6f2dc"/>`,
		);
		parts.push(
			`<circle cx="${f(mx + 0.014 * H)}" cy="${f(my - 0.008 * H)}" r="${f(0.04 * H)}" fill="${s.skyTop}" opacity="0.12"/>`,
		);
	}
	// the sun and its glow, behind the hills
	parts.push(
		`<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(R * 5.2)}" fill="url(#glow)"/>`,
	);
	parts.push(
		`<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(R)}" fill="${s.sun.color}"/>`,
	);
	for (let i = 0; i < s.cloudCount; i++) {
		const cx = (0.05 + rand() * 0.95) * W - t * W * 0.04;
		const cy = (0.1 + rand() * 0.28) * H;
		const w = (120 + rand() * 220) * k;
		const o = 0.28 + rand() * 0.3;
		parts.push(
			`<g opacity="${f(o)}" fill="${s.cloud}"><ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(w)}" ry="${f(11 * k)}"/><ellipse cx="${f(cx + w * 0.35)}" cy="${f(cy - 7 * k)}" rx="${f(w * 0.55)}" ry="${f(8 * k)}"/><ellipse cx="${f(cx - w * 0.4)}" cy="${f(cy + 6 * k)}" rx="${f(w * 0.5)}" ry="${f(7 * k)}"/></g>`,
		);
	}
	parts.push(ridge(W, horizon, 0.14 * H, 7, rand, s.far));
	// a row of small houses on the far shore, a few with a lit window
	for (let i = 0; i < 16; i++) {
		const hx = (0.06 + rand() * 0.6) * W;
		const hw = (10 + rand() * 18) * k;
		const hh = (8 + rand() * 14) * k;
		const lit = rand() < 0.45;
		parts.push(
			`<rect x="${f(hx)}" y="${f(horizon - hh - 3 * k)}" width="${f(hw)}" height="${f(hh + 4 * k)}" fill="${s.near}"/>`,
		);
		parts.push(
			`<path d="M${f(hx - 1.5 * k)},${f(horizon - hh - 3 * k)} L${f(hx + hw / 2)},${f(horizon - hh - 3 * k - 7 * k)} L${f(hx + hw + 1.5 * k)},${f(horizon - hh - 3 * k)} Z" fill="${s.near}"/>`,
		);
		if (lit)
			parts.push(
				`<rect x="${f(hx + hw * 0.3)}" y="${f(horizon - hh)}" width="${f(3 * k)}" height="${f(4 * k)}" fill="${s.lamp}"/>`,
			);
	}
	parts.push(ridge(W, horizon + 2 * k, 0.07 * H, 9, rand, s.near));
	// the water
	parts.push(
		`<rect x="0" y="${horizon}" width="${W}" height="${H - horizon}" fill="url(#sea)"/>`,
	);
	// the sun's reflection: stripes that widen towards the viewer
	const stripes = 26;
	for (let j = 0; j < stripes; j++) {
		const p = j / stripes;
		const y = horizon + (H - horizon) * p ** 1.5 * 0.9 + 3 * k;
		const wob = Math.sin(j * 1.7 + t * 12) * 10 * k;
		const w = R * (0.9 + 3.4 * p) * (0.75 + 0.25 * Math.sin(j * 2.3 + t * 9));
		parts.push(
			`<rect x="${f(sunX + wob - w / 2)}" y="${f(y)}" width="${f(w)}" height="${f((2 + 4 * p) * k)}" rx="${f(2 * k)}" fill="${s.sun.glow}" opacity="${f(0.62 * (1 - p * 0.55))}"/>`,
		);
	}
	// ripples
	for (let j = 0; j < 70; j++) {
		const p = (j / 70) ** 1.7;
		const y = horizon + 6 * k + (H - horizon - 6 * k) * p;
		const len = (30 + rand() * 150) * k * (0.35 + p);
		const x = rand() * W + Math.sin(t * Math.PI * 4 + j) * 10 * k;
		parts.push(
			`<rect x="${f(x)}" y="${f(y)}" width="${f(len)}" height="${f((1.2 + 2 * p) * k)}" rx="${f(k)}" fill="${s.sun.glow}" opacity="${f(0.05 + rand() * 0.12)}"/>`,
		);
	}
	// the pier on the right, its posts and its lamps with their reflections
	const deckY = horizon + 0.075 * H;
	const pierX = 0.66 * W;
	parts.push(
		`<rect x="${f(pierX)}" y="${f(deckY)}" width="${f(W - pierX)}" height="${f(0.016 * H)}" fill="${s.near}"/>`,
	);
	for (let x = pierX + 14 * k; x < W; x += 0.045 * W) {
		parts.push(
			`<rect x="${f(x)}" y="${f(deckY)}" width="${f(5 * k)}" height="${f(0.06 * H)}" fill="${s.near}"/>`,
		);
	}
	for (let i = 0; i < 4; i++) {
		const lx = pierX + (0.05 + i * 0.085) * W;
		parts.push(
			`<rect x="${f(lx)}" y="${f(deckY - 0.06 * H)}" width="${f(3 * k)}" height="${f(0.06 * H)}" fill="${s.near}"/>`,
		);
		parts.push(
			`<circle cx="${f(lx + 1.5 * k)}" cy="${f(deckY - 0.062 * H)}" r="${f(16 * k)}" fill="url(#lamp)"/>`,
		);
		parts.push(
			`<circle cx="${f(lx + 1.5 * k)}" cy="${f(deckY - 0.062 * H)}" r="${f(3.6 * k)}" fill="${s.lamp}"/>`,
		);
		parts.push(
			`<rect x="${f(lx - 1 * k)}" y="${f(deckY + 0.02 * H)}" width="${f(5 * k)}" height="${f(0.09 * H)}" rx="${f(2.5 * k)}" fill="${s.lamp}" opacity="0.22"/>`,
		);
	}
	// the sailboat
	const bx = (s.boatX + t * 0.2) * W;
	const by = horizon + 0.125 * H + Math.sin(t * Math.PI * 6) * 2 * k;
	parts.push(
		`<ellipse cx="${f(bx)}" cy="${f(by + 30 * k)}" rx="${f(78 * k)}" ry="${f(5 * k)}" fill="#000" opacity="0.28"/>`,
	);
	parts.push(
		`<path d="M${f(bx - 70 * k)},${f(by)} L${f(bx + 70 * k)},${f(by)} L${f(bx + 46 * k)},${f(by + 24 * k)} L${f(bx - 46 * k)},${f(by + 24 * k)} Z" fill="${s.hull}"/>`,
	);
	parts.push(
		`<rect x="${f(bx - 1.6 * k)}" y="${f(by - 124 * k)}" width="${f(3.2 * k)}" height="${f(124 * k)}" fill="${s.hull}"/>`,
	);
	parts.push(
		`<path d="M${f(bx + 5 * k)},${f(by - 120 * k)} L${f(bx + 5 * k)},${f(by - 8 * k)} L${f(bx + 66 * k)},${f(by - 8 * k)} Z" fill="${s.sail}"/>`,
	);
	parts.push(
		`<path d="M${f(bx - 5 * k)},${f(by - 104 * k)} L${f(bx - 5 * k)},${f(by - 8 * k)} L${f(bx - 52 * k)},${f(by - 8 * k)} Z" fill="${s.sail}" opacity="0.86"/>`,
	);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

const SCENES: Scene[] = [
	// 0: warm sunset
	{
		seed: 11,
		skyTop: "#23295f",
		skyMid: "#c8567a",
		skyLow: "#ffb872",
		sun: { x: 0.34, lift: 0.045, r: 0.075, color: "#fff0c0", glow: "#ffc979" },
		far: "#5a3e6f",
		near: "#2c2347",
		waterTop: "#a1587e",
		waterBottom: "#1c1f45",
		cloud: "#ffd2b0",
		cloudCount: 5,
		stars: false,
		moon: false,
		hull: "#1a1530",
		sail: "#f8e8d2",
		lamp: "#ffd88a",
		boatX: 0.47,
	},
	// 1: rose and gold
	{
		seed: 29,
		skyTop: "#183a73",
		skyMid: "#e57d8d",
		skyLow: "#ffd89a",
		sun: { x: 0.62, lift: 0.03, r: 0.095, color: "#fff6d6", glow: "#ffe0a0" },
		far: "#41507a",
		near: "#222f55",
		waterTop: "#c98a95",
		waterBottom: "#16264c",
		cloud: "#ffe3d6",
		cloudCount: 6,
		stars: false,
		moon: false,
		hull: "#151d3a",
		sail: "#fff3e0",
		lamp: "#ffe19a",
		boatX: 0.3,
	},
	// 2: twilight with a moon and stars
	{
		seed: 47,
		skyTop: "#080d2b",
		skyMid: "#2a3d7c",
		skyLow: "#e79a76",
		sun: { x: 0.2, lift: -0.05, r: 0.07, color: "#ffd9a0", glow: "#ff9f6e" },
		far: "#26335f",
		near: "#141c3b",
		waterTop: "#3a5488",
		waterBottom: "#0a1631",
		cloud: "#8ea3d6",
		cloudCount: 3,
		stars: true,
		moon: true,
		hull: "#0b1128",
		sail: "#dfe6f7",
		lamp: "#ffd88a",
		boatX: 0.58,
	},
];

// Three more palettes of the same harbour, for the gallery chat (pictures that only fill the Knowledge Base's Pictures chip).
SCENES.push(
	// 3: misty morning
	{
		seed: 63,
		skyTop: "#8fb4d6",
		skyMid: "#d9c9d6",
		skyLow: "#ffe2c2",
		sun: { x: 0.72, lift: 0.06, r: 0.06, color: "#fffbe8", glow: "#fff0cf" },
		far: "#8e9fb9",
		near: "#55688a",
		waterTop: "#cbd6e3",
		waterBottom: "#6f86a6",
		cloud: "#ffffff",
		cloudCount: 4,
		stars: false,
		moon: false,
		hull: "#2a3550",
		sail: "#ffffff",
		lamp: "#ffe9b0",
		boatX: 0.22,
	},
	// 4: storm light
	{
		seed: 71,
		skyTop: "#1b1736",
		skyMid: "#5b3f7a",
		skyLow: "#ff8a4c",
		sun: { x: 0.5, lift: 0.012, r: 0.05, color: "#ffd9a0", glow: "#ff9d5c" },
		far: "#3a2850",
		near: "#1a1230",
		waterTop: "#7a4a72",
		waterBottom: "#150f2c",
		cloud: "#2a1f45",
		cloudCount: 7,
		stars: false,
		moon: false,
		hull: "#0e0a1e",
		sail: "#e8d9c8",
		lamp: "#ffc070",
		boatX: 0.4,
	},
	// 5: teal dusk
	{
		seed: 83,
		skyTop: "#0f3b4a",
		skyMid: "#2f8f8a",
		skyLow: "#f3d58a",
		sun: { x: 0.28, lift: 0.02, r: 0.08, color: "#fff4c8", glow: "#ffe08a" },
		far: "#1f5a5a",
		near: "#123a40",
		waterTop: "#5fb5a8",
		waterBottom: "#0f3b4a",
		cloud: "#e6fff6",
		cloudCount: 4,
		stars: false,
		moon: false,
		hull: "#0a2a30",
		sail: "#fffbea",
		lamp: "#fff0a0",
		boatX: 0.66,
	},
);

async function pngOf(
	W: number,
	H: number,
	scene: Scene,
	t = 0,
): Promise<Buffer> {
	return sharp(Buffer.from(sceneSvg(W, H, scene, t)))
		.png()
		.toBuffer();
}

/** 121 frames at 24 fps (the 5 s product length), drawn one by one and encoded as an mp4. */
async function makeClip(W: number, H: number, scene: Scene) {
	const dir = mkdtempSync(join(tmpdir(), "alfyai-demo-clip-"));
	try {
		const poster = await pngOf(W, H, scene);
		const still = join(dir, "frame.png");
		const output = join(dir, "clip.mp4");
		writeFileSync(still, poster);
		execFileSync("ffmpeg", [
			"-nostdin",
			"-loglevel",
			"error",
			"-i",
			still,
			"-vf",
			`zoompan=z='1+on*0.0007':d=120:s=${W}x${H}:fps=24`,
			"-frames:v",
			"120",
			"-c:v",
			"libx264",
			"-threads",
			"2",
			"-pix_fmt",
			"yuv420p",
			"-movflags",
			"+faststart",
			output,
		]);
		return { mp4: new Uint8Array(readFileSync(output)), poster };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

// ---------------------------------------------------------------------------------------------- rows
const takeRequest = (
	prompt: string,
	title: string,
	canvas = { width: 1248, height: 832 },
) => ({
	v: 1,
	model: "qwen",
	mode: "generate",
	prompt,
	inputs: [],
	baseFromUpload: false,
	canvas,
	transparent: false,
	avoidSeeds: [],
	anchor: null,
	marks: null,
	title,
	summary: null,
});

/** One version of an item, moved back in time (the strip and History show times). */
async function backdateVersion(
	artifactId: string,
	versionNumber: number,
	at: Date,
): Promise<void> {
	await db
		.update(artifactVersions)
		.set({ createdAt: at })
		.where(
			and(
				eq(artifactVersions.artifactId, artifactId),
				eq(artifactVersions.versionNumber, versionNumber),
			),
		);
}

/** The item itself (its row, what the Knowledge Base and the panel date it by) follows its versions in time. */
async function retimeArtifact(
	artifactId: string,
	createdAt: Date,
	updatedAt: Date,
): Promise<void> {
	await db
		.update(artifacts)
		.set({ createdAt, updatedAt })
		.where(eq(artifacts.id, artifactId));
}

async function putMessages(
	_conversationId: string,
	rows: Array<Record<string, unknown>>,
): Promise<void> {
	await db.insert(messages).values(rows);
}

// ---------------------------------------------------------------------------------------------- picture-chat
// One picture card with three takes: take 1 was Alfy's first (version 1), the person asked for Another twice and then
// picked take 3 and, last, take 2. So the card shows all three, the panel opens the item, and History has three moments.
export async function seedDemoPictures(
	userId: string,
	conversationId: string,
	title = "Harbour at dusk",
) {
	const t0 = Date.now() - 34 * MIN;
	const assistantId = randomUUID();
	const prompt =
		"A small harbour at dusk: a wooden sailboat on calm water, a pier with glowing lamps, soft hills and a warm sky.";

	const { cardId } = await cards.createCard({
		userId,
		conversationId,
		turnId: assistantId,
		artifactId: null,
		title,
		madeFrom: "words",
		sourceCount: 0,
	});
	await db
		.update(imageCards)
		.set({ createdAt: new Date(t0 + 4_000), updatedAt: new Date(t0 + 4_000) })
		.where(eq(imageCards.id, cardId));

	const asked = [4_000, 3 * MIN, 5 * MIN];
	const seeds = [41823, 77120, 90517];
	const takeIds: string[] = [];
	const fileIds: string[] = [];
	for (let i = 0; i < 3; i++) {
		const png = await pngOf(1248, 832, SCENES[i]);
		const file = await images.storeImageFile({
			userId,
			conversationId,
			role: "take",
			png: new Uint8Array(png),
		});
		fileIds.push(file.id);
		const takeId = randomUUID();
		const created = new Date(t0 + asked[i]);
		await db.insert(imageJobs).values({
			id: takeId,
			userId,
			status: "succeeded",
			cardId,
			conversationId,
			origin: i === 0 ? "turn" : "another",
			requestJson: JSON.stringify(takeRequest(prompt, title)),
			seed: seeds[i],
			resultFileId: file.id,
			progressPercent: 100,
			attemptCount: 1,
			startedAt: new Date(created.getTime() + 2_000),
			completedAt: new Date(created.getTime() + (38 + i * 7) * 1000),
			createdAt: created,
			updatedAt: new Date(created.getTime() + (38 + i * 7) * 1000),
		});
		takeIds.push(takeId);
	}

	// Version 1: the first take becomes the item (Alfy made the picture).
	const settled = await cards.settleCard(cardId);
	if (!settled.artifactId || settled.pickedTakeId !== takeIds[0])
		throw new Error(`settleCard: ${JSON.stringify(settled)}`);
	const artifactId: string = settled.artifactId;
	// Versions 2 and 3: the person picked take 3, then take 2.
	const picks: number[] = [];
	for (const index of [2, 1]) {
		const used = await cards.useTake({
			userId,
			takeId: takeIds[index],
			conversationId,
		});
		if (!used.ok) throw new Error(`useTake ${index}: ${used.reason}`);
		picks.push(used.versionNumber);
	}
	await backdateVersion(artifactId, 1, new Date(t0 + 45_000));
	await backdateVersion(artifactId, picks[0], new Date(t0 + 12 * MIN));
	await backdateVersion(artifactId, picks[1], new Date(t0 + 19 * MIN));
	await retimeArtifact(
		artifactId,
		new Date(t0 + 45_000),
		new Date(t0 + 19 * MIN),
	);

	await putMessages(conversationId, [
		{
			id: randomUUID(),
			conversationId,
			messageSequence: 1,
			role: "user",
			content:
				"Make me a picture of a small harbour at dusk, with a sailboat and a pier with lamps.",
			createdAt: new Date(t0),
		},
		{
			id: assistantId,
			conversationId,
			messageSequence: 2,
			role: "assistant",
			content: `Here is your harbour at dusk. I made it with a sailboat in front of the hills and lamps along the pier. There are three takes on the card: press one to switch to it, or ask me for another.`,
			toolCalls: JSON.stringify([
				{
					type: "tool_call",
					callId: `call-${cardId}`,
					name: "make_image",
					input: { prompt, title, size: "landscape" },
					status: "done",
					outputSummary: `Made ${title}`,
					metadata: {
						imageCardId: cardId,
						imageTakeId: takeIds[0],
						imageArtifactId: artifactId,
						imageEdit: false,
						imageTitle: title,
						imageRetried: false,
						ok: true,
						imageStatus: "succeeded",
						imageInUse: true,
						imageLooked: false,
					},
				},
			]),
			createdAt: new Date(t0 + 50_000),
		},
	]);
	await db
		.update(conversations)
		.set({ updatedAt: new Date(t0 + 20 * MIN) })
		.where(eq(conversations.id, conversationId));
	return {
		ok: true,
		conversationId,
		cardId,
		artifactId,
		takeIds,
		fileIds,
		versions: [1, ...picks],
	};
}

// ---------------------------------------------------------------------------------------------- video-chat
// One finished video take: the clip file with its poster and thumbnail, the Video item, the take row and the make_video
// call that makes the chat draw the card. The rows are what the runner leaves after a take lands.
export async function seedDemoVideo(
	userId: string,
	conversationId: string,
	title = "Slow tide at the harbour",
) {
	const t0 = Date.now() - 12 * MIN;
	const prompt =
		"The harbour at dusk. The tide moves slowly, the sailboat drifts to the right, the lamps on the pier glow and the clouds pass.";
	const clip = await makeClip(1280, 704, SCENES[1]);
	const file = await videoFiles.storeVideoFile({
		userId,
		conversationId,
		role: "take",
		mp4: clip.mp4,
		poster: clip.poster,
		durationMs: 5000,
	});
	const body = serializeVideoVersionBody({
		v: 1,
		fileId: file.id,
		posterFileId: file.id,
		width: file.width,
		height: file.height,
		durationMs: file.durationMs ?? 5000,
		sourceFileId: null,
	});
	const created = await artifactsSvc.createArtifact({
		userId,
		conversationId,
		kind: "video",
		title,
		body,
		author: "alfy",
		versionSummary: VERSION_SUMMARY.alfyVideo,
	});
	if (!created.ok) throw new Error(`createArtifact: ${created.reason}`);
	const artifactId: string = created.artifact.id;
	await images.attachImageFilesToArtifact([file.id], artifactId);
	await backdateVersion(artifactId, 1, new Date(t0 + 95_000));
	await retimeArtifact(
		artifactId,
		new Date(t0 + 95_000),
		new Date(t0 + 95_000),
	);

	const nextClip = await makeClip(1280, 704, SCENES[2]);
	const next = await videoFiles.storeVideoFile({
		userId,
		conversationId,
		role: "take",
		mp4: nextClip.mp4,
		poster: nextClip.poster,
		durationMs: 5000,
	});
	const newer = await artifactsSvc.updateArtifactBody({
		userId,
		conversationId,
		artifactId,
		body: serializeVideoVersionBody({
			v: 1,
			fileId: next.id,
			posterFileId: next.id,
			width: next.width,
			height: next.height,
			durationMs: 5000,
			sourceFileId: file.id,
		}),
		author: "alfy",
		summary: VERSION_SUMMARY.alfyChangedVideo,
	});
	if (!newer.ok) throw Error("Could not save second demo moment");
	await images.attachImageFilesToArtifact([next.id], artifactId);
	const takeId = randomUUID();
	const callId = `call-video-${takeId}`;
	const queued = new Date(t0 + 6_000);
	await db.insert(videoJobs).values({
		id: takeId,
		userId,
		conversationId,
		artifactId,
		createdArtifactId: artifactId,
		toolCallId: callId,
		origin: "turn",
		retryOf: null,
		requestJson: JSON.stringify({
			v: 1,
			prompt,
			durationSeconds: 5,
			sourceFileId: null,
			fromText: true,
			title,
			summary: null,
			artifactId: null,
			explicitVariant: false,
		}),
		seed: 1001,
		status: "succeeded",
		progressPercent: 100,
		resultFileId: file.id,
		attemptCount: 1,
		startedAt: new Date(queued.getTime() + 3_000),
		completedAt: new Date(queued.getTime() + 88_000),
		createdAt: queued,
		updatedAt: new Date(queued.getTime() + 88_000),
	});
	const assistantId = randomUUID();
	await putMessages(conversationId, [
		{
			id: randomUUID(),
			conversationId,
			messageSequence: 1,
			role: "user",
			content:
				"Make a short clip of a harbour at dusk with a slow tide and a sailboat.",
			createdAt: new Date(t0),
		},
		{
			id: assistantId,
			conversationId,
			messageSequence: 2,
			role: "assistant",
			content:
				"Here is your clip: five seconds of the harbour at dusk, with the boat drifting by and the lamps glowing. Ask for another take if you would like a different feel.",
			toolCalls: JSON.stringify([
				{
					type: "tool_call",
					callId,
					name: "make_video",
					input: { prompt, title, durationSeconds: 5 },
					status: "done",
					outputSummary: `Made ${title}`,
					metadata: {
						videoTakeId: takeId,
						videoCardId: takeId,
						videoTitle: title,
						videoDurationSeconds: 5,
						videoWidth: file.width,
						videoHeight: file.height,
						ok: true,
						videoStatus: "succeeded",
						videoArtifactId: artifactId,
						videoFileId: file.id,
					},
				},
			]),
			createdAt: new Date(t0 + 100_000),
		},
	]);
	await db
		.update(conversations)
		.set({ updatedAt: new Date(t0 + 2 * MIN) })
		.where(eq(conversations.id, conversationId));
	return {
		ok: true,
		conversationId,
		takeId,
		artifactId,
		fileId: file.id,
		size: [file.width, file.height],
	};
}
