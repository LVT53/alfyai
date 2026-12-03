import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../../src/lib/server/db";
import {
	artifacts,
	conversations,
	fileProductionJobFiles,
	fileProductionJobs,
	messages,
	projects,
} from "../../../src/lib/server/db/schema";
import * as docService from "../../../src/lib/server/services/artifacts";
import { storeGeneratedFile } from "../../../src/lib/server/services/chat-files";
import * as canvas from "../../../src/lib/shared/artifacts/canvas-body";
import * as art from "../artifact-tours-helpers";

function makePdf() {
	const stream =
		"BT /F1 23 Tf 52 710 Td (AlfyAI visual review - Vienna itinerary) Tj 0 -43 Td /F1 16 Tf (Friday: market and museum.) Tj ET";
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
		.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
		.join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(pdf);
}

export async function seedDemoWorkspace(
	user: Awaited<ReturnType<typeof art.createTourUser>>,
	suffix: string,
) {
	const id = randomUUID();
	const project = randomUUID();
	const [canvasWidth, palette, locale] = suffix.split("-");
	const searchWord = [
		"bookshop",
		"lighthouse",
		"planetarium",
		"orangery",
		"amphitheater",
		"bellfoundry",
		"conservatory",
		"clocktower",
	][
		(canvasWidth === "1440" ? 0 : 4) +
			(palette === "light" ? 0 : 2) +
			(locale === "en" ? 0 : 1)
	];
	await db
		.insert(projects)
		.values([
			{
				id: project,
				userId: user.id,
				name: "Vienna weekend",
				color: "#b04e30",
				sidebarPinned: true,
			},
			...["Q3 market scan", "Library and notes", "Design handoff"].map(
				(name) => ({ id: randomUUID(), userId: user.id, name }),
			),
		])
		.run();
	await db
		.insert(conversations)
		.values({
			id,
			userId: user.id,
			title: `Vienna weekend · ${suffix}`,
			projectId: project,
		})
		.run();
	const document = await docService.createDocumentArtifact({
		userId: user.id,
		conversationId: id,
		title: "Vienna itinerary",
		author: "user",
		markdown: `# Vienna weekend\n\nFriday: market and ${searchWord}.\n\nSaturday: the park and a coffee.\n\nSunday: travel home.`,
		summary: "Initial itinerary",
	});
	const docId = document.id;
	const snapshot = await docService.readDocumentForAlfy({
		userId: user.id,
		conversationId: id,
		artifactId: docId,
	});
	const block = snapshot.blocks.find((item) => item.text.includes("Saturday"));
	if (!block) throw Error("Document seed has no Saturday block");
	await docService.applyDocumentPatch({
		userId: user.id,
		conversationId: id,
		artifactId: docId,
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
	const board = art.bigBoard();
	const boardId = await art.seedItem(user, id, "canvas", {
		title: "Vienna board",
		board,
	});
	const [first, second, ...rest] = board.nodes;
	await docService.saveCanvasBoard({
		userId: user.id,
		conversationId: id,
		artifactId: boardId,
		author: "alfy",
		summary: "Arranged the first two blocks",
		body: canvas.boardJson({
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
	const canvasRow = await db
		.select({ metadataJson: artifacts.metadataJson })
		.from(artifacts)
		.where(eq(artifacts.id, boardId))
		.get();
	await db
		.update(artifacts)
		.set({
			metadataJson: JSON.stringify({
				...JSON.parse(canvasRow.metadataJson),
				review: { throughVersion: 1, keptBlockIds: [] },
			}),
		})
		.where(eq(artifacts.id, boardId))
		.run();
	await art.seedImageItem(user, id, { title: "Danube at dusk" });
	const assistantMessageId = randomUUID();
	await db
		.insert(messages)
		.values([
			{
				id: randomUUID(),
				conversationId: id,
				role: "user",
				messageSequence: 10,
				content: "Please prepare the Vienna weekend itinerary.",
			},
			{
				id: assistantMessageId,
				conversationId: id,
				role: "assistant",
				messageSequence: 11,
				content: "Here are the plans and the export.",
			},
		])
		.run();
	const familyId = randomUUID();
	const files = [];
	const fileArtifactIds = [];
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
		const file = await storeGeneratedFile(id, user.id, {
			...item,
			assistantMessageId,
		});
		files.push(file);
		const artifactId = randomUUID();
		fileArtifactIds.push(artifactId);
		await db
			.insert(artifacts)
			.values({
				id: artifactId,
				userId: user.id,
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
			})
			.run();
	}
	const jobId = randomUUID();
	await db
		.insert(fileProductionJobs)
		.values({
			id: jobId,
			userId: user.id,
			conversationId: id,
			assistantMessageId,
			title: "Vienna itinerary",
			status: "succeeded",
			origin: "unified_produce",
			sourceMode: "inline_text",
		})
		.run();
	for (const [index, file] of files.entries()) {
		await db
			.insert(fileProductionJobFiles)
			.values({
				id: randomUUID(),
				jobId,
				chatGeneratedFileId: file.id,
				sortOrder: index,
			})
			.run();
	}
	return { id, project, docId, fileArtifactIds, searchWord };
}
