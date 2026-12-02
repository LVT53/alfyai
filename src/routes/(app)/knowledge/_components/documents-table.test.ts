// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type {
	DocumentExtractionJobDTO,
	DocumentExtractionStatus,
} from "$lib/shared/extraction-status";
import {
	DOCUMENT_EXTRACTION_STATUSES,
	EXTRACTION_ERROR_CODES,
	isTerminalExtractionStatus,
} from "$lib/shared/extraction-status";
import type { KnowledgeDocumentItem } from "./documents-table";
import {
	canCancelExtraction,
	canOpenDocument,
	canRetryExtraction,
	compareDocuments,
	DOCUMENT_COLUMN_ORDER,
	DOCUMENT_TYPE_FILTER_ORDER,
	DOCUMENTS_VIEW_STORAGE_KEY,
	deriveArtifactMoment,
	deriveDocumentStatus,
	deriveDocumentVersion,
	documentThumbnail,
	documentTypeFilterFor,
	documentVersionRank,
	extractionDetailKey,
	extractionErrorKey,
	extractionRowStatusKey,
	extractionStatusKey,
	getDocumentKind,
	hasNormalisedVersion,
	isExtractionInProgress,
	isImageWithNoText,
	nextSortDirection,
	parseKnowledgeKindFilters,
	readDocumentsView,
	sortDocuments,
	writeDocumentsView,
} from "./documents-table";

function job(
	overrides: Partial<DocumentExtractionJobDTO> & {
		status: DocumentExtractionStatus;
	},
): DocumentExtractionJobDTO {
	return {
		id: "job-1",
		sourceArtifactId: "artifact-1",
		normalizedArtifactId: null,
		intakeRoute: "mineru",
		fileName: "report.pdf",
		attemptCount: 1,
		maxAttempts: 3,
		retryable: false,
		cancelable: false,
		error: null,
		createdAt: 1_700_000_000,
		updatedAt: 1_700_000_000,
		startedAt: null,
		legacy: false,
		...overrides,
	};
}

function doc(
	overrides: Partial<KnowledgeDocumentItem> & { id: string; name: string },
): KnowledgeDocumentItem {
	return {
		type: "source_document",
		displayArtifactId: `artifact-${overrides.id}`,
		promptArtifactId: null,
		familyArtifactIds: [],
		mimeType: "application/pdf",
		sizeBytes: 1024,
		conversationId: null,
		summary: null,
		normalizedAvailable: false,
		createdAt: 1_700_000_000,
		updatedAt: 1_700_000_000,
		...overrides,
	};
}

describe("DOCUMENT_COLUMN_ORDER", () => {
	it("puts the name first and version, type and status after it", () => {
		expect(DOCUMENT_COLUMN_ORDER).toEqual([
			"name",
			"version",
			"type",
			"status",
			"size",
			"date",
			"actions",
		]);
	});
});

describe("deriveDocumentVersion", () => {
	it("marks the first member of a family as Original", () => {
		const version = deriveDocumentVersion(
			doc({
				id: "1",
				name: "invoice.pdf",
				isOriginal: true,
				documentFamilyId: "family-1",
				versionNumber: 1,
			}),
		);
		expect(version).toEqual({ kind: "original" });
	});

	it("numbers a later member of a family", () => {
		const version = deriveDocumentVersion(
			doc({
				id: "2",
				name: "report.pdf",
				documentFamilyId: "family-1",
				versionNumber: 3,
			}),
		);
		expect(version).toEqual({ kind: "version", versionNumber: 3 });
	});

	// Ruling 76 (Q2): no number outside History. The library lists one row per family
	// (a generated report's family is one row, its newest version), so a "v1" here is a
	// first version with nothing beside it: FB-8 took it off a generated file's row.
	it("shows nothing for a first version that is not an original: a generated file's row is not 'v1'", () => {
		expect(
			deriveDocumentVersion(
				doc({
					id: "5",
					name: "Vienna plan",
					documentOrigin: "generated",
					documentFamilyId: "family-generated",
					versionNumber: 1,
				}),
			),
		).toEqual({ kind: "none" });
	});

	it("shows nothing for a document with no family", () => {
		expect(deriveDocumentVersion(doc({ id: "3", name: "audit.csv" }))).toEqual({
			kind: "none",
		});
	});

	it("shows nothing for a version number with no family to belong to", () => {
		expect(
			deriveDocumentVersion(
				doc({ id: "4", name: "stray.pdf", versionNumber: 2 }),
			),
		).toEqual({ kind: "none" });
	});
});

describe("deriveDocumentStatus", () => {
	it("is blank when the document has no version family", () => {
		expect(
			deriveDocumentStatus(doc({ id: "1", name: "audit.csv" })),
		).toBeNull();
	});

	it("is blank when the family id is explicitly null", () => {
		expect(
			deriveDocumentStatus(
				doc({
					id: "1",
					name: "audit.csv",
					documentFamilyId: null,
					documentFamilyStatus: "active",
				}),
			),
		).toBeNull();
	});

	it("is Historical for a superseded member of a family", () => {
		expect(
			deriveDocumentStatus(
				doc({
					id: "2",
					name: "report-08.pdf",
					documentFamilyId: "family-1",
					documentFamilyStatus: "historical",
				}),
			),
		).toEqual({ kind: "family", value: "historical" });
	});

	it("is Current for a live member of a family", () => {
		expect(
			deriveDocumentStatus(
				doc({
					id: "3",
					name: "report-09.pdf",
					documentFamilyId: "family-1",
					documentFamilyStatus: "active",
				}),
			),
		).toEqual({ kind: "family", value: "current" });
	});

	it("defaults a family member with no status to Current", () => {
		expect(
			deriveDocumentStatus(
				doc({ id: "4", name: "report.pdf", documentFamilyId: "family-1" }),
			),
		).toEqual({ kind: "family", value: "current" });
	});
});

describe("deriveDocumentStatus with an extraction verdict", () => {
	it("puts the extraction state ahead of the version status", () => {
		// A half-read document is not "Current" against its siblings — it is
		// not yet comparable to them at all.
		const badge = deriveDocumentStatus(
			doc({
				id: "1",
				name: "report.pdf",
				documentFamilyId: "family-1",
				documentFamilyStatus: "active",
				extraction: job({ status: "parsing" }),
			}),
		);

		expect(badge).toEqual({
			kind: "extraction",
			job: expect.objectContaining({ status: "parsing" }),
		});
	});

	it("falls back to the version status once extraction succeeded", () => {
		// "Ready" on every readable row would say nothing, so a succeeded job
		// is deliberately invisible in this column.
		expect(
			deriveDocumentStatus(
				doc({
					id: "1",
					name: "report.pdf",
					documentFamilyId: "family-1",
					documentFamilyStatus: "historical",
					extraction: job({ status: "succeeded" }),
				}),
			),
		).toEqual({ kind: "family", value: "historical" });
	});

	it("is blank for a succeeded document with no version family", () => {
		expect(
			deriveDocumentStatus(
				doc({
					id: "1",
					name: "report.pdf",
					extraction: job({ status: "succeeded" }),
				}),
			),
		).toBeNull();
	});

	it("reports failed and canceled documents even without a family", () => {
		for (const status of ["failed", "canceled"] as const) {
			expect(
				deriveDocumentStatus(
					doc({ id: "1", name: "report.pdf", extraction: job({ status }) }),
				),
			).toMatchObject({ kind: "extraction" });
		}
	});
});

describe("extraction row affordances", () => {
	it("blocks opening a document the reader has not finished with", () => {
		for (const status of DOCUMENT_EXTRACTION_STATUSES) {
			const document = doc({
				id: "1",
				name: "report.pdf",
				extraction: job({ status }),
			});
			expect(canOpenDocument(document)).toBe(
				isTerminalExtractionStatus(status),
			);
			expect(isExtractionInProgress(document)).toBe(
				!isTerminalExtractionStatus(status),
			);
		}
	});

	it("leaves a pre-ledger document openable when it has no verdict at all", () => {
		const document = doc({ id: "1", name: "report.pdf" });
		expect(canOpenDocument(document)).toBe(true);
		expect(isExtractionInProgress(document)).toBe(false);
	});

	it("offers Retry and Cancel exactly when the DTO says so", () => {
		expect(
			canRetryExtraction(
				doc({
					id: "1",
					name: "a.pdf",
					extraction: job({ status: "failed", retryable: true }),
				}),
			),
		).toBe(true);
		expect(
			canRetryExtraction(
				doc({
					id: "2",
					name: "b.pdf",
					extraction: job({ status: "failed", retryable: false }),
				}),
			),
		).toBe(false);
		expect(
			canCancelExtraction(
				doc({
					id: "3",
					name: "c.pdf",
					extraction: job({ status: "parsing", cancelable: true }),
				}),
			),
		).toBe(true);
		expect(
			canCancelExtraction(
				doc({
					id: "4",
					name: "d.pdf",
					extraction: job({ status: "parsing", cancelable: false }),
				}),
			),
		).toBe(false);
	});
});

describe("extraction i18n keys", () => {
	it("names a dictionary key for every status", () => {
		for (const status of DOCUMENT_EXTRACTION_STATUSES) {
			expect(extractionStatusKey(status)).toBe(
				`knowledge.extraction.status.${status}`,
			);
		}
	});

	it("names a dictionary key for every error code", () => {
		for (const code of EXTRACTION_ERROR_CODES) {
			expect(extractionErrorKey(code)).toBe(
				`knowledge.extraction.error.${code}`,
			);
		}
	});

	it("has no detail line while a job is still running", () => {
		expect(extractionDetailKey(job({ status: "parsing" }))).toBeNull();
		expect(extractionDetailKey(job({ status: "succeeded" }))).toBeNull();
		expect(extractionDetailKey(job({ status: "queued" }))).toBeNull();
	});

	// Ruling 1: the one non-terminal state that owes the user an explanation.
	// "Queued", for half an hour, looks like a stuck app.
	it("explains a queued job that is waiting for an unreachable backend", () => {
		expect(
			extractionDetailKey(
				job({
					status: "queued",
					error: { code: "unavailable", message: "unreachable" },
					nextAttemptAt: 60_000,
				}),
			),
		).toBe("knowledge.extraction.status.waitingForBackend");

		// A document failure waiting out its own backoff is not an outage.
		expect(
			extractionDetailKey(
				job({
					status: "queued",
					error: { code: "job_failed", message: "engine failed" },
				}),
			),
		).toBeNull();
	});

	it("explains a failure by its code, and a code-less failure generically", () => {
		expect(
			extractionDetailKey(
				job({
					status: "failed",
					error: { code: "too_large", message: "too big" },
				}),
			),
		).toBe("knowledge.extraction.error.too_large");
		expect(extractionDetailKey(job({ status: "failed" }))).toBe(
			"knowledge.extraction.error.internal",
		);
		expect(extractionDetailKey(job({ status: "canceled" }))).toBe(
			"knowledge.extraction.error.canceled",
		);
	});

	it("explains a photo over the pixel limit with its own sentence, not the file-size one", () => {
		expect(
			extractionDetailKey(
				job({
					status: "failed",
					error: { code: "image_too_large", message: "100 megapixels" },
				}),
			),
		).toBe("knowledge.extraction.error.image_too_large");
	});
});

// A picture the reader found no text in is not a file that failed to read: it
// is a picture with no words in it (and a chat model that can see reads it
// directly). The row says that as a plain fact. A document with the same
// verdict really did fail to give any text, and keeps saying so.
describe("an image the reader found no text in", () => {
	const noText = job({
		status: "failed",
		error: { code: "empty_result", message: "nothing readable" },
	});
	const photo = doc({ id: "1", name: "photo.jpg", mimeType: "image/jpeg" });
	const pdf = doc({ id: "2", name: "scan.pdf", mimeType: "application/pdf" });

	it("reads No text, not Failed, and says the image has no text in it", () => {
		expect(extractionRowStatusKey(photo, noText)).toBe(
			"knowledge.extraction.status.noText",
		);
		expect(extractionDetailKey(noText, photo)).toBe(
			"knowledge.extraction.error.imageNoText",
		);
		expect(isImageWithNoText(photo, noText)).toBe(true);
	});

	it("keeps Failed and the code's own sentence for a PDF", () => {
		expect(extractionRowStatusKey(pdf, noText)).toBe(
			"knowledge.extraction.status.failed",
		);
		expect(extractionDetailKey(noText, pdf)).toBe(
			"knowledge.extraction.error.empty_result",
		);
		expect(isImageWithNoText(pdf, noText)).toBe(false);
	});

	it("is a fact about the picture, whatever format it is", () => {
		for (const file of [
			{ name: "IMG_0001.HEIC", mimeType: "image/heic" },
			{ name: "scan.bmp", mimeType: "image/bmp" },
			{ name: "favicon.ico", mimeType: "image/x-icon" },
			{ name: "photo", mimeType: "image/png" },
		]) {
			expect(
				isImageWithNoText(doc({ id: "3", ...file }), noText),
				file.name,
			).toBe(true);
		}
	});

	it("is only the empty_result verdict: an image that failed another way is Failed", () => {
		for (const code of EXTRACTION_ERROR_CODES) {
			if (code === "empty_result") continue;
			const failed = job({
				status: "failed",
				error: { code, message: "x" },
			});
			expect(isImageWithNoText(photo, failed), code).toBe(false);
			expect(extractionRowStatusKey(photo, failed), code).toBe(
				"knowledge.extraction.status.failed",
			);
			expect(extractionDetailKey(failed, photo), code).toBe(
				`knowledge.extraction.error.${code}`,
			);
		}
	});

	it("is only a finished verdict: a picture still being read says what every document says", () => {
		for (const status of DOCUMENT_EXTRACTION_STATUSES) {
			if (status === "failed") continue;
			const other = job({
				status,
				error: { code: "empty_result", message: "x" },
			});
			expect(isImageWithNoText(photo, other), status).toBe(false);
			expect(extractionRowStatusKey(photo, other), status).toBe(
				`knowledge.extraction.status.${status}`,
			);
		}
	});

	it("still names a failure with no code generically, picture or not", () => {
		const unexplained = job({ status: "failed" });

		expect(extractionDetailKey(unexplained, photo)).toBe(
			"knowledge.extraction.error.internal",
		);
		expect(extractionRowStatusKey(photo, unexplained)).toBe(
			"knowledge.extraction.status.failed",
		);
	});

	it("leaves the detail line as it was when no file is passed", () => {
		expect(extractionDetailKey(noText)).toBe(
			"knowledge.extraction.error.empty_result",
		);
	});
});

describe("getDocumentKind", () => {
	it("reads skill notes from either the origin or the artifact type", () => {
		expect(
			getDocumentKind(
				doc({ id: "1", name: "tone.md", documentOrigin: "skill_note" }),
			),
		).toBe("skill_note");
		expect(
			getDocumentKind(doc({ id: "2", name: "tone.md", type: "skill_note" })),
		).toBe("skill_note");
	});

	it("reads generated output from either the origin or the artifact type", () => {
		expect(
			getDocumentKind(
				doc({ id: "3", name: "atlas.pdf", documentOrigin: "generated" }),
			),
		).toBe("generated");
		expect(
			getDocumentKind(
				doc({ id: "4", name: "atlas.pdf", type: "generated_output" }),
			),
		).toBe("generated");
	});

	it("falls back to uploaded", () => {
		expect(getDocumentKind(doc({ id: "5", name: "invoice.pdf" }))).toBe(
			"uploaded",
		);
	});
});

describe("hasNormalisedVersion", () => {
	it("is true only when both the flag and the artifact are present", () => {
		expect(
			hasNormalisedVersion(
				doc({
					id: "1",
					name: "a.pdf",
					normalizedAvailable: true,
					promptArtifactId: "prompt-1",
				}),
			),
		).toBe(true);
		expect(
			hasNormalisedVersion(
				doc({ id: "2", name: "b.pdf", normalizedAvailable: true }),
			),
		).toBe(false);
		expect(
			hasNormalisedVersion(
				doc({ id: "3", name: "c.csv", promptArtifactId: "prompt-3" }),
			),
		).toBe(false);
	});
});

describe("documentVersionRank", () => {
	it("ranks Original below v1 and an unversioned row below both", () => {
		const original = doc({
			id: "1",
			name: "a",
			isOriginal: true,
			documentFamilyId: "f",
		});
		const v1 = doc({
			id: "2",
			name: "b",
			documentFamilyId: "f",
			versionNumber: 1,
		});
		const none = doc({ id: "3", name: "c" });
		expect(documentVersionRank(none)).toBeLessThan(
			documentVersionRank(original),
		);
		expect(documentVersionRank(original)).toBeLessThan(documentVersionRank(v1));
	});
});

describe("compareDocuments / sortDocuments", () => {
	const alpha = doc({
		id: "a",
		name: "alpha.pdf",
		sizeBytes: 300,
		createdAt: 300,
	});
	const beta = doc({
		id: "b",
		name: "beta.pdf",
		sizeBytes: 100,
		createdAt: 100,
		documentOrigin: "generated",
	});
	const gamma = doc({
		id: "c",
		name: "gamma.pdf",
		sizeBytes: 200,
		createdAt: 200,
		documentOrigin: "skill_note",
	});
	const all = [beta, gamma, alpha];

	it("sorts by name in both directions", () => {
		expect(sortDocuments(all, "name", "asc").map((d) => d.id)).toEqual([
			"a",
			"b",
			"c",
		]);
		expect(sortDocuments(all, "name", "desc").map((d) => d.id)).toEqual([
			"c",
			"b",
			"a",
		]);
	});

	it("sorts by size", () => {
		expect(sortDocuments(all, "size", "desc").map((d) => d.id)).toEqual([
			"a",
			"c",
			"b",
		]);
	});

	it("sorts by date newest first when descending", () => {
		expect(sortDocuments(all, "date", "desc").map((d) => d.id)).toEqual([
			"a",
			"c",
			"b",
		]);
	});

	it("sorts by type using the derived kind, not the mime type", () => {
		// generated < skill_note < uploaded, alphabetically.
		expect(sortDocuments(all, "type", "asc").map((d) => d.id)).toEqual([
			"b",
			"c",
			"a",
		]);
	});

	it("sorts by version with unversioned rows last when descending", () => {
		const original = doc({
			id: "o",
			name: "o.pdf",
			isOriginal: true,
			documentFamilyId: "f",
		});
		const v3 = doc({
			id: "v3",
			name: "v3.pdf",
			documentFamilyId: "f",
			versionNumber: 3,
		});
		const plain = doc({ id: "p", name: "p.pdf" });
		expect(
			sortDocuments([original, plain, v3], "version", "desc").map((d) => d.id),
		).toEqual(["v3", "o", "p"]);
	});

	it("breaks ties deterministically by name", () => {
		const left = doc({ id: "z", name: "same.pdf", sizeBytes: 10 });
		const right = doc({ id: "a", name: "other.pdf", sizeBytes: 10 });
		expect(compareDocuments(left, right, "size", "asc")).toBeGreaterThan(0);
		expect(
			sortDocuments([left, right], "size", "asc").map((d) => d.id),
		).toEqual(["a", "z"]);
	});

	it("does not mutate the array it is given", () => {
		const input = [...all];
		sortDocuments(input, "name", "asc");
		expect(input.map((d) => d.id)).toEqual(["b", "c", "a"]);
	});
});

describe("nextSortDirection", () => {
	it("flips the direction of the column already sorted", () => {
		expect(nextSortDirection("date", "desc", "date")).toBe("asc");
		expect(nextSortDirection("date", "asc", "date")).toBe("desc");
	});

	it("opens text columns ascending and everything else descending", () => {
		expect(nextSortDirection("date", "desc", "name")).toBe("asc");
		expect(nextSortDirection("date", "desc", "type")).toBe("asc");
		expect(nextSortDirection("name", "asc", "size")).toBe("desc");
		expect(nextSortDirection("name", "asc", "version")).toBe("desc");
		expect(nextSortDirection("name", "asc", "date")).toBe("desc");
	});
});

// Slice 7 (Feature 2, ADR-0066): the artifact family joins the Documents tab.
// A `kind`-bearing row is a Document/App/Canvas/Slides artifact
// (`type: "artifact"`, `metadata_json.artifactType`).

describe("parseKnowledgeKindFilters", () => {
	it("retains a single-kind link and accepts several distinct kinds", () => {
		expect(
			parseKnowledgeKindFilters(new URLSearchParams("type=video")),
		).toEqual(["video"]);
		expect(
			parseKnowledgeKindFilters(
				new URLSearchParams("type=image&type=video&type=image"),
			),
		).toEqual(["image", "video"]);
	});

	it("ignores unknown kinds and accepts existing Slides links", () => {
		expect(
			parseKnowledgeKindFilters(new URLSearchParams("type=file&type=slides")),
		).toEqual(["slides"]);
		expect(parseKnowledgeKindFilters(new URLSearchParams())).toEqual([]);
	});
});

describe("DOCUMENT_TYPE_FILTER_ORDER", () => {
	// Ruling 69 (Slides is shelved): the visible options omit Slides.
	// Production shows no filter for a kind it cannot make; the day Slides
	// ships it is one entry back, in the mockup's reading order.
	it("is All · Documents · Canvas · Apps · Images · Videos · Files while no Slides can exist", () => {
		expect(DOCUMENT_TYPE_FILTER_ORDER).toEqual([
			"document",
			"canvas",
			"app",
			"image",
			"video",
			"uploaded",
		]);
	});

	it("offers no Slides chip, though the filter type itself still knows the kind", () => {
		expect(DOCUMENT_TYPE_FILTER_ORDER).not.toContain("slides");
		// The data model is untouched (`?type=slides` is still a valid filter value
		// on the server, and `documentTypeFilterFor` still buckets a Slides row):
		// only the visible options omit it, so bringing Slides back is one entry.
		const slidesRow = doc({ id: "deck", name: "Deck", kind: "slides" });
		expect(documentTypeFilterFor(slidesRow)).toBe("slides");
	});
});

describe("documentTypeFilterFor", () => {
	it("buckets a Skill Note and an ordinary upload both into 'uploaded'", () => {
		expect(
			documentTypeFilterFor(
				doc({ id: "1", name: "tone.md", documentOrigin: "skill_note" }),
			),
		).toBe("uploaded");
		expect(documentTypeFilterFor(doc({ id: "2", name: "invoice.pdf" }))).toBe(
			"uploaded",
		);
	});

	it("buckets a produced file into 'uploaded' — there is no 'file' chip (ruling 46, corrected)", () => {
		expect(
			documentTypeFilterFor(
				doc({
					id: "3",
					name: "report.docx",
					documentOrigin: "generated",
					type: "generated_output",
				}),
			),
		).toBe("uploaded");
	});

	it("buckets each artifact-family row into its own kind", () => {
		expect(
			documentTypeFilterFor(
				doc({ id: "4", name: "Vienna trip board", kind: "canvas" }),
			),
		).toBe("canvas");
		expect(
			documentTypeFilterFor(
				doc({ id: "5", name: "Saturday plan", kind: "document" }),
			),
		).toBe("document");
		expect(
			documentTypeFilterFor(
				doc({ id: "6", name: "Trip cost splitter", kind: "app" }),
			),
		).toBe("app");
		expect(
			documentTypeFilterFor(
				doc({ id: "7", name: "Trip recap", kind: "slides" }),
			),
		).toBe("slides");
	});

	// A clip is its own bucket: the Videos chip, never Files. Files is for
	// uploads and produced files; a video artifact is neither.
	it("buckets a Video into 'video', never into 'uploaded'", () => {
		expect(
			documentTypeFilterFor(
				doc({ id: "8", name: "Sunset clip.mp4", kind: "video" }),
			),
		).toBe("video");
	});
});

describe("getDocumentKind — kind-bearing rows", () => {
	it("returns the raw kind directly for an artifact-family row", () => {
		expect(
			getDocumentKind(
				doc({ id: "1", name: "Vienna trip board", kind: "canvas" }),
			),
		).toBe("canvas");
		expect(
			getDocumentKind(
				doc({ id: "2", name: "Trip cost splitter", kind: "app" }),
			),
		).toBe("app");
	});

	// A literal snapshot of today's three return values, so a regression here
	// is loud: the new early-return must never change an existing row's kind.
	it("is unchanged for every row this app already knew about", () => {
		expect(
			getDocumentKind(
				doc({ id: "3", name: "tone.md", documentOrigin: "skill_note" }),
			),
		).toBe("skill_note");
		expect(
			getDocumentKind(
				doc({ id: "4", name: "atlas.pdf", documentOrigin: "generated" }),
			),
		).toBe("generated");
		expect(getDocumentKind(doc({ id: "5", name: "invoice.pdf" }))).toBe(
			"uploaded",
		);
	});
});

describe("deriveArtifactMoment", () => {
	it("is the newest version's time, author and kind, never a number to print (ruling 76, A1)", () => {
		expect(
			deriveArtifactMoment(
				doc({
					id: "1",
					name: "Vienna trip board",
					kind: "canvas",
					artifactVersionNumber: 7,
					updatedAt: 1_700_000_000_000,
					lastAuthor: "alfy",
					lastKind: "alfy_edit",
				}),
			),
		).toEqual({
			version: 7,
			at: 1_700_000_000_000,
			author: "alfy",
			kind: "alfy_edit",
		});
	});

	it("knows nothing of who or what when the server did not say, and still says when", () => {
		expect(
			deriveArtifactMoment(
				doc({
					id: "1",
					name: "Vienna trip board",
					kind: "canvas",
					artifactVersionNumber: 2,
					updatedAt: 1_700_000_000_000,
				}),
			),
		).toEqual({
			version: 2,
			at: 1_700_000_000_000,
			author: null,
			kind: null,
		});
	});

	it("is null for a kind-bearing row with no version written yet", () => {
		expect(
			deriveArtifactMoment(
				doc({
					id: "2",
					name: "Saturday plan",
					kind: "document",
					artifactVersionNumber: null,
				}),
			),
		).toBeNull();
	});

	it("is null for a row with no kind at all", () => {
		expect(
			deriveArtifactMoment(doc({ id: "3", name: "invoice.pdf" })),
		).toBeNull();
	});

	it("reads artifactVersionNumber only — never versionNumber/documentFamilyId, even when both are set", () => {
		// Synthetic: the two version families should never both be populated on
		// a real row, but the function must stay honest about which one it
		// reads (Review Focus #7).
		const row = doc({
			id: "4",
			name: "Vienna trip board",
			kind: "canvas",
			artifactVersionNumber: 7,
			versionNumber: 99,
			documentFamilyId: "family-x",
		});
		expect(deriveArtifactMoment(row)?.version).toBe(7);
	});
});

// Plan 2b Task 22: the library's picture rows and its list/grid choice.
describe("the library's pictures and its view", () => {
	const image = {
		id: "img-1",
		type: "artifact",
		displayArtifactId: "img-1",
		promptArtifactId: null,
		familyArtifactIds: ["img-1"],
		name: "Harbour",
		mimeType: null,
		sizeBytes: null,
		conversationId: "conv-1",
		summary: null,
		normalizedAvailable: false,
		kind: "image",
		imagePreview: { fileId: "file-1", width: 10, height: 10, hasAlpha: true },
		createdAt: 1,
		updatedAt: 1,
	} as KnowledgeDocumentItem;

	it("gives an Image row its picture's thumbnail, in its chat's scope, and nothing to any other row", () => {
		expect(documentThumbnail(image)).toEqual({
			fileId: "file-1",
			hasAlpha: true,
			conversationId: "conv-1",
		});
		expect(documentThumbnail({ ...image, kind: "document" })).toBeNull();
		expect(documentThumbnail({ ...image, imagePreview: undefined })).toBeNull();
	});

	it("reads and writes the view through the storage it is given, falling back to the list", () => {
		const store = new Map<string, string>();
		const storage = {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => void store.set(key, value),
		};
		expect(readDocumentsView(storage)).toBe("list");
		writeDocumentsView("grid", storage);
		expect(store.get(DOCUMENTS_VIEW_STORAGE_KEY)).toBe("grid");
		expect(readDocumentsView(storage)).toBe("grid");
		store.set(DOCUMENTS_VIEW_STORAGE_KEY, "carousel");
		expect(readDocumentsView(storage)).toBe("list");
	});

	it("never throws when storage is blocked or missing", () => {
		const blocked = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		};
		expect(readDocumentsView(blocked)).toBe("list");
		expect(() => writeDocumentsView("grid", blocked)).not.toThrow();
		expect(readDocumentsView(null)).toBe("list");
	});
});
