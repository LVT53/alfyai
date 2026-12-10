import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
	MINERU_ZIP_STRUCTURED_CONTENT,
	pageForOffset,
	parseMineruResultZip,
	planStructuredChunks,
} from "./result";

const pdfMap = {
	schema_version: 1,
	scope: "document",
	source_pdf_sha256: "f".repeat(64),
	source_page_count: 2,
	output_page_count: 4,
	page_mappings: [0, 0, 0, 1].map((source_page_index, output_page_index) => ({
		source_page_index,
		output_page_index,
	})),
};

async function parseWithMap(
	plan: Record<string, unknown> | string,
	pageIndices = [0, 1, 2, 3],
	sourceFilename = "report.pdf",
) {
	const dir = await mkdtemp(join(tmpdir(), "mineru-pagination-"));
	const path = join(dir, "result.zip");
	const zip = new JSZip();
	zip.file(
		MINERU_ZIP_STRUCTURED_CONTENT,
		JSON.stringify({
			pages: pageIndices.map((page_idx) => ({
				page_idx,
				blocks: [
					{ type: "paragraph_title", level: 1, content: `Heading ${page_idx}` },
				],
			})),
			metadata: { document: { page_count: 4, page_count_kind: "physical" } },
			extensions: {},
		}),
	);
	zip.file(
		"pagination/plan.json",
		typeof plan === "string" ? plan : JSON.stringify(plan),
	);
	try {
		await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
		return (
			await parseMineruResultZip({ zipPathAbsolute: path, sourceFilename })
		).result;
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

describe("MinerU 4.4 pagination source citations", () => {
	it("cites the original PDF page in chunks, outline and offsets, even for reordered slices", async () => {
		const result = await parseWithMap(pdfMap, [3, 0, 2, 1]);
		expect(result.pageCount).toBe(2);
		expect(result.stats.pageNumberSource).toBe("pagination_map");
		expect(result.markdown).toBe(
			"# Heading 0\n\n# Heading 1\n\n# Heading 2\n\n# Heading 3",
		);
		expect(result.blocks.map((block) => block.page)).toEqual([1, 1, 1, 2]);
		expect(result.outline.map((heading) => heading.page)).toEqual([1, 1, 1, 2]);
		expect(
			pageForOffset(result.pages, result.markdown.indexOf("Heading 2")),
		).toBe(1);
		expect(
			pageForOffset(result.pages, result.markdown.indexOf("Heading 3")),
		).toBe(2);
		const chunks = planStructuredChunks({
			blocks: result.blocks,
			charTarget: 13,
			charOverlap: 0,
		});
		expect(
			chunks.map(({ pageStart, pageEnd }) => [pageStart, pageEnd]),
		).toEqual([
			[1, 1],
			[1, 1],
			[1, 2],
		]);
	});

	it("attributes every slice of an image to its one source page", async () => {
		const result = await parseWithMap(
			{
				schema_version: 1,
				source_sha256: "e".repeat(64),
				height_px: 4_000,
				cuts: [0, 1000, 2000, 3000, 4000],
			},
			[0, 1, 2, 3],
			"screenshot.png",
		);
		expect(result.pageCount).toBe(1);
		expect(result.pages).toEqual([
			{ page: 1, start: 0, end: result.markdown.length },
		]);
		expect(result.outline.map((heading) => heading.page)).toEqual([1, 1, 1, 1]);
	});

	it("retains original page numbers and offsets in a sparse selection", async () => {
		const result = await parseWithMap(
			{
				...pdfMap,
				scope: "selection",
				source_page_count: 5,
				output_page_count: 2,
				page_mappings: [
					{ output_page_index: 0, source_page_index: 1 },
					{ output_page_index: 1, source_page_index: 4 },
				],
			},
			[0, 1],
		);
		expect(result.pageCount).toBe(5);
		expect(result.outline.map((heading) => heading.page)).toEqual([2, 5]);
		expect(result.pages.map(({ start, end }) => end > start)).toEqual([
			false,
			true,
			false,
			false,
			true,
		]);
	});

	it.each([
		["invalid JSON", "{", [0, 1, 2, 3]],
		[
			"incomplete output map",
			{ ...pdfMap, page_mappings: pdfMap.page_mappings.slice(0, 3) },
			[0, 1, 2, 3],
		],
		["out-of-bounds page", pdfMap, [0, 1, 2, 4]],
		["duplicate source slice index", pdfMap, [0, 1, 1, 2]],
		[
			"out-of-order sources",
			{
				...pdfMap,
				page_mappings: [1, 0, 0, 1].map(
					(source_page_index, output_page_index) => ({
						source_page_index,
						output_page_index,
					}),
				),
			},
			[0, 1, 2, 3],
		],
	] as const)(
		"fails closed rather than citing derived PDF pages for %s",
		async (_name, plan, indices) => {
			await expect(parseWithMap(plan, [...indices])).rejects.toMatchObject({
				code: "structured_content_invalid",
			});
		},
	);
});
