import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { ARTIFACT_TOUR_CONTENT_VERSION } from "../../../src/lib/server/artifact-tour-defaults";
import { db } from "../../../src/lib/server/db";
import {
	artifacts,
	artifactTourStates,
	atlasJobs,
	connectionPendingWrites,
	conversations,
	fileProductionJobFiles,
	fileProductionJobs,
	memoryAccounts,
	messages,
	projects,
	users,
} from "../../../src/lib/server/db/schema";
import * as docService from "../../../src/lib/server/services/artifacts";
import { storeGeneratedFile } from "../../../src/lib/server/services/chat-files";
import { createConversationFork } from "../../../src/lib/server/services/conversation-forks";
import * as canvasBody from "../../../src/lib/shared/artifacts/canvas-body";
import { SHIPPED_ARTIFACT_TOUR_TYPES } from "../../../src/lib/shared/artifacts/tours";
import * as art from "../artifact-tours-helpers";
export const fixturePassword = randomUUID();
export const pictureHistoryPrompt =
	"Draw the river at dusk with three amber lamps.";
const PASSWORD = fixturePassword;
const T0 = Date.now();
const TEXT = {
	en: {
		plain: [
			[
				"Weekly menu planning",
				"Plan my week of dinners.",
				"Here is a plan for the week: Monday pasta, Tuesday soup, Wednesday fish.",
			],
			[
				"Quarterly budget review",
				"Review the Q3 budget.",
				"The Q3 budget looks fine; travel is 4% over.",
			],
			[
				"Quick question about trains",
				"When is the next train to Tihany?",
				"Trains leave at 9:12 and 11:12.",
			],
			[
				"A very long chat title that keeps going on and on to see how the sidebar rows, the header and the menus truncate it properly",
				"Hello",
				"Hi there.",
			],
		],
		longTitle: "Long planning thread",
		rich: "Rich answer sample",
		source: "Trip to Vienna",
		p2: ["Q3 market scan", "Library and notes", "Design handoff"],
		projectChats: ["Q3 forecast numbers", "Board summary draft"],
		unit: ["Question number", "Answer number"],
		richText:
			"## Plan for the weekend\n\nHere is a **short** plan with `inline code`, a [link](https://example.com), and a list:\n\n- Friday: market and museum\n- Saturday: park and coffee\n- Sunday: travel home\n\n| Day | Place | Cost |\n|---|---|---|\n| Friday | Naschmarkt | 20 |\n| Saturday | Stadtpark | 0 |\n| Sunday | Station | 45 |\n\n> A quote from the guide book that wraps over a couple of lines so the block shows its border.\n\n- [x] Book the hotel\n- [ ] Buy train tickets\n\n```ts\nfunction total(costs: number[]) {\n  return costs.reduce((a, b) => a + b, 0);\n}\n```\n\n```mermaid\nflowchart LR\n  A[Friday] --> B[Saturday] --> C[Sunday]\n```\n\nThat is all for now.",
	},
	hu: {
		plain: [
			[
				"Heti menü és bevásárlólista",
				"Tervezd meg a heti vacsorákat.",
				"Itt a heti terv: hétfő tészta, kedd leves, szerda hal.",
			],
			[
				"Negyedéves költségvetés",
				"Nézd át a harmadik negyedéves költségvetést.",
				"Rendben van; az utazás 4%-kal túllépi a keretet.",
			],
			[
				"Gyors kérdés a vonatokról",
				"Mikor megy a következő vonat Tihanyba?",
				"A vonatok 9:12-kor és 11:12-kor indulnak.",
			],
			[
				"Egy nagyon hosszú beszélgetéscím, amely egyre csak megy, hogy lássuk, hogyan vágja le az oldalsáv, a fejléc és a menük",
				"Szia",
				"Szia!",
			],
		],
		longTitle: "Hosszú tervezési beszélgetés",
		rich: "Gazdag válasz minta",
		source: "Bécsi utazás",
		p2: ["Q3 piaci áttekintés", "Könyvtár és jegyzetek", "Tervezői átadás"],
		projectChats: ["Q3 előrejelzés számai", "Igazgatósági összefoglaló vázlat"],
		unit: ["Kérdés száma", "Válasz száma"],
		richText:
			"## Terv a hétvégére\n\nItt egy **rövid** terv `beágyazott kóddal`, egy [hivatkozással](https://example.com) és egy listával:\n\n- Péntek: piac és múzeum\n- Szombat: park és kávé\n- Vasárnap: hazautazás\n\n| Nap | Hely | Költség |\n|---|---|---|\n| Péntek | Naschmarkt | 20 |\n| Szombat | Stadtpark | 0 |\n| Vasárnap | Állomás | 45 |\n\n> Egy idézet az útikönyvből, amely több sorba törik, hogy látszódjon a blokk széle.\n\n- [x] Szálloda lefoglalva\n- [ ] Vonatjegyek megvásárlása\n\n```ts\nfunction total(costs: number[]) {\n  return costs.reduce((a, b) => a + b, 0);\n}\n```\n\n```mermaid\nflowchart LR\n  A[Péntek] --> B[Szombat] --> C[Vasárnap]\n```\n\nEgyelőre ennyi.",
	},
} as const;

function makePdf() {
	const stream =
		"BT /F1 23 Tf 52 710 Td (AlfyAI review - Vienna itinerary) Tj 0 -43 Td /F1 16 Tf (Friday: market and museum.) Tj ET";
	const lines = [
		"<</Type/Catalog/Pages 2 0 R>>",
		"<</Type/Pages/Count 1/Kids[3 0 R]>>",
		"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>",
		"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
		`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
	];
	let pdf = "%PDF-1.4\n";
	const offsets = [0];
	for (const [index, object] of lines.entries()) {
		offsets.push(pdf.length);
		pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
	}
	const xref = pdf.length;
	pdf += `xref\n0 6\n0000000000 65535 f \n${offsets
		.slice(1)
		.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
		.join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(pdf);
}

const ago = (minutes: number) => new Date(T0 - minutes * 60_000);

async function addUser(
	email: string,
	name: string,
	lang: string,
	theme: string,
	tours: boolean,
) {
	const existing = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, email));
	if (existing.length) return existing[0].id as string;
	const id = randomUUID();
	await db.insert(users).values({
		id,
		email,
		passwordHash: bcrypt.hashSync(PASSWORD, 4),
		name,
		role: "admin",
		uiLanguage: lang,
		theme,
	});
	if (tours) {
		for (const kind of SHIPPED_ARTIFACT_TOUR_TYPES) {
			await db.insert(artifactTourStates).values({
				id: randomUUID(),
				userId: id,
				artifactType: kind,
				contentKey: `default:${ARTIFACT_TOUR_CONTENT_VERSION}`,
				status: "completed",
				slideCount: 3,
				lastSlide: 2,
			});
		}
	}
	return id;
}

async function seedChat(
	userId: string,
	title: string,
	turns: Array<[string, string]>,
	minutesAgo: number,
	projectId: string | null = null,
	extra: Record<string, unknown> = {},
) {
	const id = randomUUID();
	const at = ago(minutesAgo);
	await db.insert(conversations).values({
		id,
		userId,
		title,
		projectId,
		createdAt: at,
		updatedAt: at,
		...extra,
	});
	const messageIds: string[] = [];
	let sequence = 0;
	for (const [user, assistant] of turns) {
		for (const [role, content] of [
			["user", user],
			["assistant", assistant],
		] as const) {
			sequence += 1;
			const messageId = `${id}-${sequence}`;
			messageIds.push(messageId);
			await db.insert(messages).values({
				id: messageId,
				conversationId: id,
				messageSequence: sequence,
				role,
				content,
				createdAt: new Date(
					at.getTime() - (turns.length * 2 - sequence) * 1000,
				),
			});
		}
	}
	return { id, messageIds };
}

async function seedItemsChat(
	userId: string,
	email: string,
	title: string,
	projectId: string | null,
	minutesAgo: number,
	kinds: Array<"document" | "app" | "canvas" | "image">,
	withFiles: boolean,
) {
	const user = { id: userId, email, password: PASSWORD };
	const id = randomUUID();
	const at = ago(minutesAgo);
	await db
		.insert(conversations)
		.values({ id, userId, title, projectId, createdAt: at, updatedAt: at });
	const out: Record<string, string> = {};
	if (kinds.includes("document")) {
		const document = await docService.createDocumentArtifact({
			userId,
			conversationId: id,
			title: "Vienna itinerary",
			author: "user",
			markdown:
				"# Vienna weekend\n\nFriday: market and bookshop.\n\nSaturday: the park and a coffee.\n\nSunday: travel home.",
			summary: "Initial itinerary",
		});
		out.doc = document.id;
		const snapshot = await docService.readDocumentForAlfy({
			userId,
			conversationId: id,
			artifactId: document.id,
		});
		const block = snapshot.blocks.find((item: { text: string }) =>
			item.text.includes("Saturday"),
		);
		if (block) {
			await docService.applyDocumentPatch({
				userId,
				conversationId: id,
				artifactId: document.id,
				patch: {
					patchId: randomUUID(),
					label: "Made Saturday more specific",
					ops: [
						{
							opId: randomUUID(),
							kind: "replaceBlock",
							blockId: block.blockId,
							blockLabel: block.label,
							baseHash: block.hash,
							text: "Saturday: Stadtpark and coffee at 10.",
						},
					],
				},
			});
		}
	}
	if (kinds.includes("canvas")) {
		const board = art.bigBoard();
		out.board = await art.seedItem(user, id, "canvas", {
			title: "Vienna board",
			board,
		});
		const [first, second, ...rest] = board.nodes;
		await docService.saveCanvasBoard({
			userId,
			conversationId: id,
			artifactId: out.board,
			author: "alfy",
			summary: "Arranged the first two blocks",
			body: canvasBody.boardJson({
				...board,
				nodes: [
					{
						...first,
						data: { ...first.data, text: "Saturday: coffee and museums" },
					},
					{ ...second, position: { x: 275, y: 120 } },
					...rest,
				],
			}),
		});
	}
	if (kinds.includes("app"))
		out.app = await art.seedItem(user, id, "app", { title: "Tip calculator" });
	if (kinds.includes("image"))
		out.image = (
			await art.seedImageItem(user, id, {
				title: "Danube at dusk",
				versions: 3,
				decorate: () => ({ prompt: pictureHistoryPrompt }),
			})
		).artifactId;
	const assistantMessageId = randomUUID();
	await db.insert(messages).values([
		{
			id: randomUUID(),
			conversationId: id,
			role: "user",
			messageSequence: 10,
			content: "Please prepare the Vienna weekend itinerary.",
			createdAt: new Date(at.getTime() - 3000),
		},
		{
			id: assistantMessageId,
			conversationId: id,
			role: "assistant",
			messageSequence: 11,
			content: "Here are the plans and the export.",
			createdAt: new Date(at.getTime() - 2000),
		},
	]);
	if (withFiles) {
		const familyId = randomUUID();
		const files: Array<{ id: string; filename: string; mimeType: string }> = [];
		for (const item of [
			{
				filename: "Itinerary v1.txt",
				mimeType: "text/plain",
				content: Buffer.from(
					"Vienna itinerary\nFriday: market at noon.\nSaturday: park and coffee.",
				),
			},
			{
				filename: "Itinerary v2.txt",
				mimeType: "text/plain",
				content: Buffer.from(
					"Vienna itinerary\nFriday: market and museum from 10.\nSaturday: park and coffee.",
				),
			},
			{
				filename: "Vienna itinerary.pdf",
				mimeType: "application/pdf",
				content: makePdf(),
			},
		]) {
			const file = await storeGeneratedFile(id, userId, {
				...item,
				assistantMessageId,
			});
			files.push(file);
			await db.insert(artifacts).values({
				id: randomUUID(),
				userId,
				conversationId: id,
				name: file.filename,
				type: "generated_output",
				updatedAt: new Date(Date.now() - files.length * 1000),
				retrievalClass: "durable",
				mimeType: file.mimeType,
				contentText: "Vienna itinerary",
				metadataJson: JSON.stringify({
					generatedFile: true,
					sourceChatFileId: file.id,
					originalChatFileId: file.id,
					documentFamilyId:
						item.mimeType === "text/plain" ? familyId : randomUUID(),
					versionNumber: item.mimeType === "text/plain" ? files.length : 1,
				}),
			});
		}
		const jobId = randomUUID();
		await db.insert(fileProductionJobs).values({
			id: jobId,
			userId,
			conversationId: id,
			assistantMessageId,
			title: "Vienna itinerary",
			status: "succeeded",
			origin: "unified_produce",
			sourceMode: "inline_text",
		});
		for (const [index, file] of files.entries())
			await db.insert(fileProductionJobFiles).values({
				id: randomUUID(),
				jobId,
				chatGeneratedFileId: file.id,
				sortOrder: index,
			});
	}
	return { id, ...out };
}

export async function seedGapCell(cell: {
	key: string;
	lang: "en" | "hu";
	theme: "light" | "dark";
}) {
	const words = TEXT[cell.lang];
	const slug = `${cell.key}-${randomUUID().slice(0, 8)}`;
	const fullEmail = `gaps-${slug}-full@local`;
	const emptyEmail = `gaps-${slug}-empty@local`;
	const tourEmail = `gaps-${slug}-tour@local`;
	const fullId = await addUser(
		fullEmail,
		`Gaps ${slug}`,
		cell.lang,
		cell.theme,
		true,
	);
	const emptyId = await addUser(
		emptyEmail,
		`Gaps ${slug} empty`,
		cell.lang,
		cell.theme,
		true,
	);
	const tourId = await addUser(
		tourEmail,
		`Gaps ${slug} tour`,
		cell.lang,
		cell.theme,
		false,
	);
	// a fourth account that has a Memory account (today's list, as tests/e2e/memory-helpers.ts keeps it)
	const memEmail = `gaps-${slug}-memory@local`;
	const memId = await addUser(
		memEmail,
		`Gaps ${slug} memory`,
		cell.lang,
		cell.theme,
		true,
	);
	const hasMem = await db
		.select({ id: memoryAccounts.userId })
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, memId));
	if (!hasMem.length)
		await db.insert(memoryAccounts).values({
			userId: memId,
			tenantId: `gaps-today-${memId}`,
			labelsUnverifiedEpoch: 0,
		});

	// -- the full account
	const [p1Id, ...otherProjects] = [
		randomUUID(),
		randomUUID(),
		randomUUID(),
		randomUUID(),
	];
	await db.insert(projects).values([
		{
			id: p1Id,
			userId: fullId,
			name: cell.lang === "hu" ? "Bécsi hétvége" : "Vienna weekend",
			color: "#b04e30",
			sidebarPinned: true,
		},
		...words.p2.map((name, i) => ({
			id: otherProjects[i],
			userId: fullId,
			name,
		})),
	]);
	const viennaChat = await seedItemsChat(
		fullId,
		fullEmail,
		cell.lang === "hu" ? "Bécsi hétvége · terv" : "Vienna weekend · plan",
		p1Id,
		2,
		["document", "canvas", "app", "image"],
		true,
	);
	let age = 12;
	const plain = [];
	for (const [title, q, a] of words.plain)
		plain.push(await seedChat(fullId, title, [[q, a]], age++ * 20));
	await seedChat(
		fullId,
		words.projectChats[0],
		[["Forecast?", "Up 4%."]],
		age++ * 20,
		otherProjects[0],
	);
	await seedChat(
		fullId,
		words.projectChats[1],
		[["Summary?", "Drafted."]],
		age++ * 20,
		otherProjects[0],
	);
	const rich = await seedChat(
		fullId,
		words.rich,
		[["Show me a rich answer.", words.richText]],
		30,
	);
	const turns: Array<[string, string]> = [];
	for (let i = 1; i <= 24; i++)
		turns.push([
			`${words.unit[0]} ${i}: how does this part of the plan work in practice, and what should I watch for?`,
			`${words.unit[1]} ${i}: it works in three steps. First check the booking, then confirm the times, and finally keep a paper copy of the tickets in your bag.`,
		]);
	const long = await seedChat(fullId, words.longTitle, turns, 40);
	const source = await seedChat(
		fullId,
		words.source,
		[
			["Plan a weekend in Vienna.", "Day one: the Naschmarkt."],
			["And day two?", "Day two: Schonbrunn."],
		],
		50,
	);
	const fork = await createConversationFork({
		userId: fullId,
		sourceConversationId: source.id,
		sourceMessageId: source.messageIds[1],
	});
	await db
		.update(conversations)
		.set({ sidebarPinned: true })
		.where(eq(conversations.id, plain[0].id));

	// -- the tour account
	const tourChat = await seedItemsChat(
		tourId,
		tourEmail,
		cell.lang === "hu" ? "Bemutatóelemek" : "Tour items",
		null,
		5,
		["document", "app", "canvas", "image"],
		false,
	);

	const accounts = {
		lang: cell.lang,
		theme: cell.theme,
		full: {
			email: fullEmail,
			id: fullId,
			vienna: viennaChat,
			project: p1Id,
			projects: otherProjects,
			plain: plain.map((c) => c.id),
			rich: rich.id,
			long: long.id,
			source: source.id,
			fork: fork.conversation?.id ?? null,
		},
		empty: { email: emptyEmail, id: emptyId },
		tour: { email: tourEmail, id: tourId, chat: tourChat },
		memory: { email: memEmail, id: memId },
	};
	await seedExtra(accounts, slug);
	await seedMore(accounts, slug);
	return accounts;
}
async function seedExtra(cell, key) {
	const email = String(cell.memory.email).replace("-memory@", "-memv@");
	let id: string;
	const existing = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, email));
	if (existing.length) id = existing[0].id;
	else {
		id = randomUUID();
		await db.insert(users).values({
			id,
			email,
			passwordHash: bcrypt.hashSync(PASSWORD, 4),
			name: `Gaps ${key} memv`,
			role: "admin",
			uiLanguage: cell.lang,
			theme: cell.theme,
		});
		for (const kind of SHIPPED_ARTIFACT_TOUR_TYPES) {
			await db.insert(artifactTourStates).values({
				id: randomUUID(),
				userId: id,
				artifactType: kind,
				contentKey: `default:${ARTIFACT_TOUR_CONTENT_VERSION}`,
				status: "completed",
				slideCount: 3,
				lastSlide: 2,
			});
		}
	}
	const has = await db
		.select({ id: memoryAccounts.userId })
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, id));
	if (!has.length)
		await db
			.insert(memoryAccounts)
			.values({ userId: id, tenantId: `gaps-verified-${id}` });
	cell.memv = { email, id };
}
async function seedMore(cell, key) {
	const DAY = 86_400_000;
	// user messages per week, index = weeks ago (0 = this week)
	const PER_WEEK = [3, 6, 1, 4, 2, 7, 3, 0, 1, 5, 2, 4];
	for (const kind of ["busy", "weeks", "cards", "two"] as const) {
		const email = String(cell.memory.email).replace("-memory@", `-${kind}@`);
		const existing = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, email));
		if (existing.length) {
			cell[kind] = { ...(cell[kind] ?? {}), email, id: existing[0].id };
			continue;
		}
		const id = randomUUID();
		await db.insert(users).values({
			id,
			email,
			passwordHash: bcrypt.hashSync(PASSWORD, 4),
			name: `Gaps ${key} ${kind}`,
			role: "admin",
			uiLanguage: cell.lang,
			theme: cell.theme,
		});
		for (const type of SHIPPED_ARTIFACT_TOUR_TYPES) {
			await db.insert(artifactTourStates).values({
				id: randomUUID(),
				userId: id,
				artifactType: type,
				contentKey: `default:${ARTIFACT_TOUR_CONTENT_VERSION}`,
				status: "completed",
				slideCount: 3,
				lastSlide: 3,
			});
		}
		if (kind === "two") {
			cell[kind] = { email, id };

			continue;
		}
		if (kind === "cards") {
			const at = new Date(T0 - 30 * 60_000);
			const errands = randomUUID();
			const assistantId = randomUUID();
			await db.insert(conversations).values({
				id: errands,
				userId: id,
				title: cell.lang === "hu" ? "Elintézendők" : "Errands",
				createdAt: at,
				updatedAt: at,
			});
			await db.insert(messages).values([
				{
					id: randomUUID(),
					conversationId: errands,
					messageSequence: 1,
					role: "user",
					content: "Sort these out for me.",
					createdAt: at,
				},
				{
					id: assistantId,
					conversationId: errands,
					messageSequence: 2,
					role: "assistant",
					content: "These need your OK first.",
					createdAt: new Date(at.getTime() + 1000),
				},
			]);
			const writes = [
				{
					provider: "google",
					op: {
						action: "calendar.create_event",
						destructive: false,
						reversible: true,
						target: { label: "Dentist" },
					},
					content: JSON.stringify({
						calendarId: "primary",
						event: {
							summary: "Dentist",
							start: "2026-11-03T09:00:00",
							end: "2026-11-03T09:30:00",
							location: "Kossuth tér 1",
						},
					}),
				},
				{
					provider: "imap",
					op: {
						action: "email.send",
						destructive: false,
						reversible: false,
						target: { label: "Q3 numbers → anna@example.com" },
					},
					content: JSON.stringify({
						to: "anna@example.com",
						subject: "Q3 numbers",
						body: "Hi Anna, the numbers are in.",
					}),
				},
				{
					provider: "nextcloud",
					op: {
						action: "files.put",
						destructive: true,
						reversible: false,
						target: {
							path: "/AlfyAI/Reports/atlas-report.pdf",
							withinAllowlist: true,
						},
					},
					content: "The new report.",
					warnings: [
						"This will overwrite/delete and may not be recoverable",
						"Nextcloud version history is off on this server, so this overwrite cannot be recovered.",
					],
				},
			];
			for (const write of writes) {
				await db.insert(connectionPendingWrites).values({
					id: randomUUID(),
					userId: id,
					connectionId: `conn-${write.provider}`,
					provider: write.provider,
					opJson: JSON.stringify({ op: write.op, content: write.content }),
					idempotencyKey: randomUUID(),
					status: "pending",
					previewJson: JSON.stringify({
						title: "Proposed in English",
						detail: "internal.action — target",
						reversible: write.op.reversible,
						destructive: write.op.destructive,
						withinAllowlist: null,
						warnings: write.warnings ?? [],
					}),
					conversationId: errands,
					assistantMessageId: assistantId,
				});
			}
			const route = randomUUID();
			await db.insert(conversations).values({
				id: route,
				userId: id,
				title: "Cork to Kinsale",
				createdAt: new Date(at.getTime() - 60_000),
				updatedAt: new Date(at.getTime() - 60_000),
			});
			const map = {
				bounds: {
					minLat: 51.706,
					minLng: -8.53,
					maxLat: 51.897,
					maxLng: -8.47,
				},
				markers: [
					{ lat: 51.897, lng: -8.47, label: "Cork", kind: "origin" },
					{ lat: 51.706, lng: -8.53, label: "Kinsale", kind: "destination" },
				],
				polyline: [
					[51.897, -8.47],
					[51.86, -8.48],
					[51.82, -8.495],
					[51.78, -8.5],
					[51.74, -8.52],
					[51.706, -8.53],
				],
				distanceM: 27_000,
				durationS: 2040,
				mode: "drive",
				originLabel: "Cork",
				destinationLabel: "Kinsale",
				attribution: "© OpenStreetMap contributors",
			};
			await db.insert(messages).values([
				{
					id: `${route}-1`,
					conversationId: route,
					messageSequence: 1,
					role: "user",
					content: "How do I drive from Cork to Kinsale?",
					createdAt: new Date(at.getTime() - 60_000),
				},
				{
					id: `${route}-2`,
					conversationId: route,
					messageSequence: 2,
					role: "assistant",
					content: "It is about 27 km down the R600, roughly 34 minutes.",
					toolCalls: JSON.stringify([
						{
							type: "tool_call",
							callId: "call-map-route-1",
							name: "map_route",
							input: { action: "route", from: "Cork", to: "Kinsale" },
							status: "done",
							map,
						},
					]),
					createdAt: new Date(at.getTime() - 59_000),
				},
			]);
			cell[kind] = { email, id, errands, route };

			continue;
		}
		let latest: { conversationId: string; assistantMessageId: string } | null =
			null;
		for (const [weeksAgo, count] of PER_WEEK.entries()) {
			if (!count) continue;
			const convId = randomUUID();
			const at = new Date(T0 - weeksAgo * 7 * DAY - 2 * 3_600_000);
			await db.insert(conversations).values({
				id: convId,
				userId: id,
				title:
					cell.lang === "hu"
						? `Tervezés, ${weeksAgo}. hét`
						: `Planning notes, week ${weeksAgo}`,
				createdAt: at,
				updatedAt: at,
			});
			let sequence = 0;
			for (let n = 0; n < count; n++) {
				for (const role of ["user", "assistant"] as const) {
					sequence += 1;
					await db.insert(messages).values({
						id: `${convId}-${sequence}`,
						conversationId: convId,
						messageSequence: sequence,
						role,
						content: role === "user" ? `Question ${n + 1}` : `Answer ${n + 1}`,
						createdAt: new Date(at.getTime() + sequence * 1000),
					});
				}
			}
			if (weeksAgo === 0)
				latest = { conversationId: convId, assistantMessageId: `${convId}-2` };
		}
		if (kind === "busy" && latest) {
			await db.insert(atlasJobs).values({
				id: randomUUID(),
				userId: id,
				conversationId: latest.conversationId,
				action: "create",
				profile: "overview",
				normalizedQueryHash: "visual-battery",
				clientAtlasTurnId: randomUUID(),
				idempotencyKey: randomUUID(),
				title:
					cell.lang === "hu" ? "Negyedéves összefoglaló" : "Quarterly summary",
				status: "running",
				stage: "research",
				progressPercent: 40,
				progressDetailsJson: "{}",
			});
		}
		cell[kind] = { email, id };
	}
}
