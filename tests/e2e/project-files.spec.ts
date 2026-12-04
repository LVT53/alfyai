import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	artifacts,
	conversations,
	projectKnowledgeLinks,
} from "../../src/lib/server/db/schema";
import {
	createArtifact,
	createDocumentArtifact,
} from "../../src/lib/server/services/artifacts";
import {
	boardJson,
	emptyCanvasBody,
} from "../../src/lib/shared/artifacts/canvas-body";
import { testUserId } from "./artifact-canvas-helpers";
import { tapArea } from "./artifact-document-polish-helpers";
import {
	ensureSidebarExpanded,
	login,
	openKnowledgeSection,
	waitForHydration,
} from "./helpers";
import { sameOriginHeader } from "./request-origin";

/**
 * A project's files (Workspaces Slice E, mockup §M5) — the Files modal, the
 * Files button and the library's linked token.
 *
 * The one claim every test in this file is written to defend: a project file is
 * an ordinary library document that the project *knows about*. Uploading into a
 * project adds the file to the library as well, and unlinking removes the
 * knowledge, never the file.
 *
 * Documents are created through the real upload endpoint rather than inserted
 * as rows: intake is what decides whether a file is prompt-ready, and a row
 * written by hand would let the preview test pass against a document the
 * product could never actually produce. `.txt` is the one type the extractor
 * settles inline, so the upload answer is also the extraction verdict.
 */

const UPLOAD_RAW_PATH = "/api/knowledge/upload/raw";

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post("/api/projects", {
		data: { name },
	});
	expect(response.ok(), "creating a project must succeed").toBe(true);
	const project = (await response.json()) as { id: string };
	return project.id;
}

async function saveInstructions(
	page: Page,
	projectId: string,
	instructions: string,
): Promise<void> {
	const response = await page.request.patch(`/api/projects/${projectId}`, {
		data: { instructions },
	});
	expect(response.ok(), "saving instructions must succeed").toBe(true);
}

/** One ordinary library document, through the real (live) upload route. */
async function uploadLibraryDocument(
	page: Page,
	options: { name: string; body?: string },
): Promise<string> {
	const body = options.body ?? `Notes for ${options.name}\n`;
	const response = await page.request.post(UPLOAD_RAW_PATH, {
		headers: {
			...sameOriginHeader(),
			"content-type": "text/plain",
			"x-alfyai-upload-name": encodeURIComponent(options.name),
			"x-alfyai-upload-size": String(Buffer.byteLength(body, "utf8")),
			"x-alfyai-upload-trace-id": `e2e-${randomUUID()}`,
		},
		data: body,
	});
	expect(response.ok(), `uploading ${options.name} must succeed`).toBe(true);
	const payload = (await response.json()) as { artifact: { id: string } };
	return payload.artifact.id;
}

async function linkArtifacts(
	page: Page,
	projectId: string,
	artifactIds: string[],
): Promise<void> {
	const response = await page.request.post(
		`/api/projects/${projectId}/knowledge`,
		{ data: { artifactIds } },
	);
	expect(response.ok(), "linking must succeed").toBe(true);
}

/** A fresh project that knows exactly one library document. */
async function createProjectWithLinkedDocument(
	page: Page,
	documentName: string,
): Promise<{ projectId: string; artifactId: string }> {
	const projectId = await createProject(
		page,
		`Vienna trip ${randomUUID().slice(0, 8)}`,
	);
	const artifactId = await uploadLibraryDocument(page, { name: documentName });
	await linkArtifacts(page, projectId, [artifactId]);
	return { projectId, artifactId };
}

async function linkedCount(projectId: string): Promise<number> {
	const [row] = await db
		.select({ count: projectKnowledgeLinks.artifactId })
		.from(projectKnowledgeLinks)
		.where(eq(projectKnowledgeLinks.projectId, projectId));
	return row ? 1 : 0;
}

async function openProjectPage(page: Page, projectId: string) {
	await page.goto(`/projects/${projectId}`, {
		waitUntil: "domcontentloaded",
	});
	await expect(page.getByTestId("project-greeting")).toBeVisible({
		timeout: 15000,
	});
	// The project title is server-rendered, so it is visible before the page can be
	// clicked: the chip's handler only exists once hydration has landed.
	await waitForHydration(page);
}

async function openFilesDialog(page: Page, projectId: string) {
	await openProjectPage(page, projectId);
	await page.getByTestId("project-files-button").click();
	const dialog = page.getByRole("dialog", { name: "Files" });
	await expect(dialog).toBeVisible({ timeout: 10000 });
	return dialog;
}

function fileRow(dialog: ReturnType<Page["getByRole"]>, name: string) {
	return dialog.getByTestId("project-file-row").filter({ hasText: name });
}

/**
 * The phone "sheet" presentation flies the dialog panel in over 250ms
 * (DialogShell's `panelSlide` transition — JS/rAF-driven via Svelte's `fly`,
 * not a native CSS transition). A `boundingBox()` taken mid-flight reads a
 * moving target: this file takes several SEQUENTIAL `boundingBox()` calls
 * once the dialog is up, and two of them can land on either side of a still
 * -moving frame. Every descendant shifts by the same amount as the panel
 * translates, so a *single* read is never wrong, but comparing a read taken
 * a few frames apart from another (name vs. fact) can read a false
 * fraction-of-a-pixel gap. Wait for the panel's own rect to stop moving
 * across consecutive animation frames before measuring anything inside it.
 */
async function waitForSheetToSettle(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const state = window as unknown as {
			__sheetSettleY?: number;
			__sheetSettleStreak?: number;
		};
		const panel = document.querySelector('[role="dialog"]');
		if (!panel) return false;
		const y = panel.getBoundingClientRect().y;
		if (state.__sheetSettleY === y) {
			state.__sheetSettleStreak = (state.__sheetSettleStreak ?? 0) + 1;
		} else {
			state.__sheetSettleStreak = 0;
		}
		state.__sheetSettleY = y;
		// Three equal reads in a row, polled once per animation frame (the
		// default for waitForFunction): the panel has been in the same place
		// for multiple consecutive frames, not just between two rAF ticks.
		return (state.__sheetSettleStreak ?? 0) >= 3;
	});
}

function projectRow(page: Page, name: string) {
	return page.getByTestId("project-drop-target").filter({ hasText: name });
}

test.describe("Project files", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await login(page);
	});

	test("opens the Files modal from the Files button and lists the linked files", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const linked = await uploadLibraryDocument(page, {
			name: `Hotel Motto booking ${randomUUID().slice(0, 6)}.txt`,
		});
		await uploadLibraryDocument(page, {
			name: `Unlinked note ${randomUUID().slice(0, 6)}.txt`,
		});
		await linkArtifacts(page, projectId, [linked]);

		const dialog = await openFilesDialog(page, projectId);

		await expect(dialog.getByTestId("project-file-row")).toHaveCount(1);
		await expect(dialog.getByTestId("project-file-name")).toHaveText(
			/Hotel Motto booking/,
		);
		// The modal names the project it is filling, as a token rather than a
		// word in a sentence.
		await expect(dialog.getByTestId("scope-token")).toHaveText(projectName);
		// The footer is the one place the modal says what unlinking does.
		await expect(dialog.getByTestId("project-files-footer")).toHaveText(
			"1 file · removing it here keeps it in your library",
		);
	});

	test("unlinks a file and keeps it in the library", async ({ page }) => {
		const documentName = `Railjet tickets ${randomUUID().slice(0, 6)}.txt`;
		const { projectId, artifactId } = await createProjectWithLinkedDocument(
			page,
			documentName,
		);

		const dialog = await openFilesDialog(page, projectId);
		const row = fileRow(dialog, documentName);
		await expect(row).toBeVisible();
		await row
			.getByRole("button", { name: `Remove ${documentName} from this project` })
			.click();

		await expect(dialog.getByTestId("project-file-row")).toHaveCount(0);
		await expect(dialog.getByTestId("project-files-empty")).toHaveText(
			"No files yet.",
		);
		expect(
			await linkedCount(projectId),
			"the link must be gone from the database",
		).toBe(0);

		// The file itself is untouched: the row the library reads still exists,
		// the library still lists it, and the library's own read is the proof
		// (not a cache the modal happened to hold).
		const [artifact] = await db
			.select({ id: artifacts.id, name: artifacts.name })
			.from(artifacts)
			.where(eq(artifacts.id, artifactId))
			.limit(1);
		expect(artifact?.name, "unlinking must not delete the document").toBe(
			documentName,
		);
		const library = await page.request.get("/api/knowledge");
		const payload = (await library.json()) as {
			documents?: { name: string }[];
		};
		expect(
			payload.documents?.some((document) => document.name === documentName),
			"the document must still be in the library",
		).toBe(true);

		// The Files button reflects the updated count.
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 0",
		);
	});

	test("cuts a long file name inside its column, never under the facts", async ({
		page,
	}) => {
		const documentName = `Vienna itinerary with museum tickets and the whole December spending report ${randomUUID().slice(0, 6)}.txt`;
		const projectId = await createProject(
			page,
			`Long names ${randomUUID().slice(0, 8)}`,
		);
		await linkArtifacts(page, projectId, [
			await uploadLibraryDocument(page, { name: documentName }),
		]);
		const dialog = await openFilesDialog(page, projectId);
		const row = fileRow(dialog, documentName);
		await expect(row).toBeVisible();
		const name = row.getByTestId("project-file-name");
		const metrics = await name.evaluate((element) => {
			const style = getComputedStyle(element);
			return {
				scrollWidth: element.scrollWidth,
				clientWidth: element.clientWidth,
				overflowX: style.overflowX,
				textOverflow: style.textOverflow,
			};
		});
		expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
		expect(metrics.overflowX).toBe("hidden");
		expect(metrics.textOverflow).toBe("ellipsis");
		const nameBox = (await name.boundingBox()) as {
			x: number;
			width: number;
		};
		const typeBox = (await row.locator(".files-type").boundingBox()) as {
			x: number;
		};
		expect(
			nameBox.x + nameBox.width,
			"the name's box ends before the type cell",
		).toBeLessThanOrEqual(typeBox.x + 0.5);
	});

	test("does not let a slow list read put back a file that was just removed", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const removedName = `Railjet tickets ${randomUUID().slice(0, 6)}.txt`;
		const keptName = `Hotel Motto ${randomUUID().slice(0, 6)}.txt`;
		const removedId = await uploadLibraryDocument(page, { name: removedName });
		const keptId = await uploadLibraryDocument(page, { name: keptName });
		await linkArtifacts(page, projectId, [removedId, keptId]);

		// The page's FIRST read of the file list is answered by the server while
		// both files are still linked, and handed to the browser only later — a
		// slow response overtaking a fast one. `route.fetch()` is what makes the
		// snapshot real: delaying `continue()` would send the request late and
		// fetch the post-removal answer instead, which is a different (and
		// harmless) scenario.
		let releaseStale = () => {};
		const staleHeld = new Promise<void>((resolve) => {
			releaseStale = resolve;
		});
		let staleAnswered = false;
		await page.route(
			`**/api/projects/${projectId}/knowledge`,
			async (route) => {
				if (route.request().method() !== "GET") {
					await route.continue();
					return;
				}
				if (staleAnswered) {
					await route.continue();
					return;
				}
				staleAnswered = true;
				const response = await route.fetch();
				await staleHeld;
				await route.fulfill({ response });
			},
		);

		const dialog = await openFilesDialog(page, projectId);
		const removedRow = fileRow(dialog, removedName);
		await expect(removedRow).toBeVisible();
		await removedRow
			.getByRole("button", { name: `Remove ${removedName} from this project` })
			.click();
		await expect(dialog.getByTestId("project-file-row")).toHaveCount(1);
		await expect(fileRow(dialog, keptName)).toBeVisible();

		// The stale read lands now, carrying the list as it was before the
		// removal. Nothing about it is newer than the list already on screen, so
		// it must lose.
		releaseStale();
		await expect(
			dialog.getByTestId("project-file-row"),
			"the stale read must not resurrect the removed file",
		).toHaveCount(1);
		await expect(fileRow(dialog, removedName)).toHaveCount(0);
		await expect(fileRow(dialog, keptName)).toBeVisible();

		const links = await db
			.select({ artifactId: projectKnowledgeLinks.artifactId })
			.from(projectKnowledgeLinks)
			.where(eq(projectKnowledgeLinks.projectId, projectId));
		expect(
			links.map((link) => link.artifactId),
			"the removal is the durable state; the slow read changed nothing",
		).toEqual([keptId]);
	});

	test("says it is loading, not that a project with files is empty, while the list is read", async ({
		page,
	}) => {
		const documentName = `Railjet tickets ${randomUUID().slice(0, 6)}.txt`;
		const { projectId } = await createProjectWithLinkedDocument(
			page,
			documentName,
		);

		// Every read of the list is held until released, which keeps the modal
		// inside the window the page's mount-time read leaves open — the window
		// in which it used to say "No files yet." about this very file.
		let releaseReads = () => {};
		const readsHeld = new Promise<void>((resolve) => {
			releaseReads = resolve;
		});
		await page.route(
			`**/api/projects/${projectId}/knowledge`,
			async (route) => {
				if (route.request().method() === "GET") await readsHeld;
				await route.continue();
			},
		);

		const dialog = await openFilesDialog(page, projectId);
		await expect(dialog.getByTestId("project-files-loading")).toHaveText(
			"Loading…",
		);
		await expect(dialog.getByTestId("project-files-empty")).toHaveCount(0);

		releaseReads();
		await expect(fileRow(dialog, documentName)).toBeVisible();
		await expect(dialog.getByTestId("project-files-loading")).toHaveCount(0);
		await expect(dialog.getByTestId("project-files-footer")).toHaveText(
			"1 file · removing it here keeps it in your library",
		);
	});

	test("does not carry one project's files onto another project's Files modal", async ({
		page,
	}) => {
		// `/projects/[projectId]` is one route, so the sidebar's "open another
		// project" is a client-side navigation that reuses this page component:
		// `projectFiles` is page-level state, not per-project state, so unless the
		// page notices the switch and clears it, project B's Files modal opens
		// showing project A's rows — under B's name, with Remove buttons that
		// would unlink A's document from a project it was never linked to.
		const aName = `Alpha trip ${randomUUID().slice(0, 8)}`;
		const bName = `Beta trip ${randomUUID().slice(0, 8)}`;
		const aDocumentName = `Alpha doc ${randomUUID().slice(0, 6)}.txt`;
		const bDocumentName = `Beta doc ${randomUUID().slice(0, 6)}.txt`;
		const projectAId = await createProject(page, aName);
		const projectBId = await createProject(page, bName);
		await linkArtifacts(page, projectAId, [
			await uploadLibraryDocument(page, { name: aDocumentName }),
		]);
		await linkArtifacts(page, projectBId, [
			await uploadLibraryDocument(page, { name: bDocumentName }),
		]);

		// B's own list read is held, so the window where a stale carry-over from A
		// would be visible stays open long enough to assert on.
		let releaseB = () => {};
		const bHeld = new Promise<void>((resolve) => {
			releaseB = resolve;
		});
		await page.route(
			`**/api/projects/${projectBId}/knowledge`,
			async (route) => {
				if (route.request().method() === "GET") await bHeld;
				await route.continue();
			},
		);

		const dialogA = await openFilesDialog(page, projectAId);
		await expect(fileRow(dialogA, aDocumentName)).toBeVisible();
		await dialogA.getByRole("button", { name: "Done" }).click();

		await ensureSidebarExpanded(page);
		const row = projectRow(page, bName);
		await row.hover();
		await row.getByRole("button", { name: `Open ${bName}` }).click();
		await expect(page).toHaveURL(new RegExp(`/projects/${projectBId}$`));
		await expect(page.getByTestId("project-greeting")).toHaveText(bName);
		await waitForHydration(page);

		await page.getByTestId("project-files-button").click();
		const dialogB = page.getByRole("dialog", { name: "Files" });
		await expect(dialogB).toBeVisible({ timeout: 10000 });

		// While B's read is still held: A's row must be gone and the modal must
		// say it is loading, never "No files yet." (which would be an equally
		// false answer) and never A's file under B's name.
		await expect(dialogB.getByTestId("project-files-loading")).toHaveText(
			"Loading…",
		);
		await expect(dialogB.getByTestId("project-files-empty")).toHaveCount(0);
		await expect(fileRow(dialogB, aDocumentName)).toHaveCount(0);
		await expect(dialogB.getByTestId("project-file-row")).toHaveCount(0);

		releaseB();
		await expect(fileRow(dialogB, bDocumentName)).toBeVisible();
		await expect(dialogB.getByTestId("project-files-loading")).toHaveCount(0);
		await expect(dialogB.getByTestId("project-file-row")).toHaveCount(1);
	});

	test("shows a truthful error with a retry when the project's own file list never loads", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const documentName = `Museum list ${randomUUID().slice(0, 6)}.txt`;
		await linkArtifacts(page, projectId, [
			await uploadLibraryDocument(page, { name: documentName }),
		]);

		// Every read of the list fails until the flag below is flipped — both the
		// page's own mount-time read and the one `openFilesDialog` triggers when
		// the modal opens, so the window the unfixed page left showing "Loading…"
		// forever is fully covered, not just its first attempt.
		let failReads = true;
		await page.route(
			`**/api/projects/${projectId}/knowledge`,
			async (route) => {
				if (route.request().method() === "GET" && failReads) {
					await route.fulfill({
						status: 500,
						contentType: "application/json",
						body: JSON.stringify({ error: "Simulated failure" }),
					});
					return;
				}
				await route.continue();
			},
		);

		const dialog = await openFilesDialog(page, projectId);
		const errorState = dialog.getByTestId("project-files-error");
		await expect(errorState).toContainText(
			"Could not load this project's files.",
		);
		await expect(dialog.getByTestId("project-files-loading")).toHaveCount(0);
		await expect(dialog.getByTestId("project-files-empty")).toHaveCount(0);
		await expect(dialog.getByTestId("project-file-row")).toHaveCount(0);

		failReads = false;
		await dialog.getByRole("button", { name: "Retry" }).click();
		await expect(fileRow(dialog, documentName)).toBeVisible();
		await expect(errorState).toHaveCount(0);
	});

	test("uploads a file into the project, showing it in both the modal and the library", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const documentName = `Museum list ${randomUUID().slice(0, 6)}.txt`;

		const dialog = await openFilesDialog(page, projectId);
		await expect(dialog.getByTestId("project-files-empty")).toBeVisible();

		const [chooser] = await Promise.all([
			page.waitForEvent("filechooser"),
			dialog.getByRole("button", { name: "Upload" }).click(),
		]);
		await chooser.setFiles({
			name: documentName,
			mimeType: "text/plain",
			buffer: Buffer.from("Kunsthistorisches Museum, 10:00–18:00\n", "utf8"),
		});

		// The modal's own list is the first half of the claim: the upload was
		// started from inside the project, so the file arrives already linked.
		await expect(dialog.getByTestId("project-file-row")).toHaveCount(1, {
			timeout: 20000,
		});
		await expect(dialog.getByTestId("project-file-name")).toHaveText(
			documentName,
		);
		await expect(dialog.getByTestId("project-files-footer")).toHaveText(
			"1 file · removing it here keeps it in your library",
		);
		expect(await linkedCount(projectId)).toBe(1);

		// The second half: it is an ordinary library document, not a project-only
		// attachment.
		const library = await page.request.get("/api/knowledge");
		const payload = (await library.json()) as {
			documents?: { name: string }[];
		};
		expect(
			payload.documents?.some((document) => document.name === documentName),
		).toBe(true);

		await dialog.getByRole("button", { name: "Done" }).click();
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 1",
		);
	});

	test("adds from the library, with already-added documents greyed out", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const alreadyName = `Already added ${randomUUID().slice(0, 6)}.txt`;
		const newName = `Not yet added ${randomUUID().slice(0, 6)}.txt`;
		const alreadyId = await uploadLibraryDocument(page, { name: alreadyName });
		await uploadLibraryDocument(page, { name: newName });
		await linkArtifacts(page, projectId, [alreadyId]);

		const dialog = await openFilesDialog(page, projectId);
		await dialog.getByRole("button", { name: "Add from library" }).click();
		const picker = page.getByRole("dialog", { name: "Add from library" });
		await expect(picker).toBeVisible({ timeout: 10000 });
		await expect(dialog).toBeHidden();
		await expect(picker.getByTestId("add-from-library-confirm")).toHaveClass(
			/btn-primary/,
		);

		// A document the project already knows is offered, marked, and not
		// selectable — the alternative is a checkbox that silently does nothing.
		const alreadyRow = picker
			.getByTestId("add-from-library-row")
			.filter({ hasText: alreadyName });
		await expect(alreadyRow).toContainText("Already added");
		await expect(
			alreadyRow.getByTestId("add-from-library-checkbox"),
		).toBeDisabled();

		const confirm = picker.getByTestId("add-from-library-confirm");
		await expect(confirm).toBeDisabled();
		await expect(confirm).toHaveText("Add 0 documents");

		const newRow = picker
			.getByTestId("add-from-library-row")
			.filter({ hasText: newName });
		await newRow.getByTestId("add-from-library-checkbox").check();
		await expect(confirm).toBeEnabled();
		await expect(confirm).toHaveText("Add 1 document");
		await confirm.click();

		await expect(picker).toHaveCount(0, { timeout: 10000 });
		await expect(dialog.getByTestId("project-file-row")).toHaveCount(2);
		await expect(dialog.getByTestId("project-files-footer")).toHaveText(
			"2 files · removing one here keeps it in your library",
		);
	});

	test("shows the asset count on the Files button after linking", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const first = await uploadLibraryDocument(page, {
			name: `First ${randomUUID().slice(0, 6)}.txt`,
		});

		await openProjectPage(page, projectId);
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 0",
		);

		await linkArtifacts(page, projectId, [first]);
		await page.reload({ waitUntil: "domcontentloaded" });
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 1",
		);

		const second = await uploadLibraryDocument(page, {
			name: `Second ${randomUUID().slice(0, 6)}.txt`,
		});
		await linkArtifacts(page, projectId, [second]);
		await page.reload({ waitUntil: "domcontentloaded" });
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 2",
		);
	});

	test("shows the Instructions and Files status on both buttons", async ({
		page,
	}) => {
		const projectName = `Fresh trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);

		await openProjectPage(page, projectId);
		await expect(page.getByTestId("project-instructions-button")).toHaveText(
			"Instructions · Not set",
		);
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 0",
		);
		await saveInstructions(page, projectId, "Only suggest trains.");
		const document = await uploadLibraryDocument(page, {
			name: `Ticket ${randomUUID().slice(0, 6)}.txt`,
		});
		await linkArtifacts(page, projectId, [document]);

		await page.reload({ waitUntil: "domcontentloaded" });
		await expect(page.getByTestId("project-instructions-button")).toHaveText(
			"Instructions · Set",
		);
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 1",
		);
	});

	test("previews a file from a row without leaving the project page", async ({
		page,
	}) => {
		const documentName = `Museum hours ${randomUUID().slice(0, 6)}.txt`;
		const { projectId } = await createProjectWithLinkedDocument(
			page,
			documentName,
		);

		const dialog = await openFilesDialog(page, projectId);
		await fileRow(dialog, documentName)
			.getByRole("button", { name: `Preview ${documentName}` })
			.click();

		// The shared workspace, over the modal, on the project's own URL: the
		// point of the preview action is that reading a file does not cost the
		// user their place.
		await expect(page.getByTestId("workspace-main")).toBeVisible({
			timeout: 15000,
		});
		await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
		await expect(page.getByTestId("workspace-main")).toContainText(
			documentName,
		);
	});

	test("shows the linked token on the Knowledge documents table", async ({
		page,
	}) => {
		const documentName = `q3-board-summary-${randomUUID().slice(0, 6)}.txt`;
		const artifactId = await uploadLibraryDocument(page, {
			name: documentName,
		});
		const single = await createProject(
			page,
			`One project ${randomUUID().slice(0, 6)}`,
		);
		await linkArtifacts(page, single, [artifactId]);
		// A second document in two projects proves the count counts projects, and
		// not the links that happen to resolve for the row.
		const sharedName = `Token shared ${randomUUID().slice(0, 6)}.txt`;
		const sharedId = await uploadLibraryDocument(page, { name: sharedName });
		await linkArtifacts(page, single, [sharedId]);
		await linkArtifacts(
			page,
			await createProject(page, `Two projects ${randomUUID().slice(0, 6)}`),
			[sharedId],
		);

		await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
		await expect(
			page.getByRole("heading", { name: "Knowledge Base" }),
		).toBeVisible();
		await waitForHydration(page);
		await openKnowledgeSection(page, "documents");

		const singleRow = page
			.locator(".document-row")
			.filter({ hasText: documentName });
		await expect(singleRow.getByTestId("project-link-token")).toHaveText(
			"In 1 project",
		);

		for (const width of [1440, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			await ensureSidebarExpanded(page);

			const title = singleRow.getByText(documentName, { exact: true });
			const titleBox = await title.boundingBox();
			expect(
				titleBox?.width,
				`linked document name at ${width}px`,
			).toBeGreaterThan(40);
		}

		const sharedRow = page
			.locator(".document-row")
			.filter({ hasText: sharedName });
		await expect(sharedRow.getByTestId("project-link-token")).toHaveText(
			"In 2 projects",
		);

		// A document no project knows has no token at all.
		const looseName = `Token loose ${randomUUID().slice(0, 6)}.txt`;
		await uploadLibraryDocument(page, { name: looseName });
		await page.reload({ waitUntil: "domcontentloaded" });
		await openKnowledgeSection(page, "documents");
		const looseRow = page
			.locator(".document-row")
			.filter({ hasText: looseName });
		await expect(looseRow).toBeVisible({ timeout: 15000 });
		await expect(looseRow.getByTestId("project-link-token")).toHaveCount(0);
	});
});

/**
 * §M5 at 390×844 (slice-E.md's own visual check runs §M5 and §M8 at both
 * widths). The mockup draws six columns; a phone has room for the file and its
 * facts, so the row reflows rather than the page sliding sideways, and the
 * modal arrives as the app's sheet.
 */
test.describe("Project files — phone", () => {
	test.use({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true,
	});

	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("reflows the file rows into the sheet instead of sliding sideways", async ({
		page,
	}) => {
		const projectName = `Vienna trip ${randomUUID().slice(0, 8)}`;
		const projectId = await createProject(page, projectName);
		const documentName = `Hotel Motto booking ${randomUUID().slice(0, 6)}.txt`;
		await linkArtifacts(page, projectId, [
			await uploadLibraryDocument(page, { name: documentName }),
		]);

		const dialog = await openFilesDialog(page, projectId);
		await expect(
			page.locator('[data-presentation="sheet"]').filter({ has: dialog }),
		).toBeVisible();
		await expect(page.getByTestId("dialog-sheet-grabber")).toBeVisible();
		await waitForSheetToSettle(page);

		const sheet = await dialog.boundingBox();
		expect(sheet?.width ?? 0).toBeLessThanOrEqual(390);
		// A sheet sits at the bottom of the screen it is a sheet of.
		expect(
			Math.round((sheet?.y ?? 0) + (sheet?.height ?? 0)),
			"the sheet must reach the bottom of the viewport",
		).toBeGreaterThanOrEqual(840);

		// The page itself does not slide: the row reflows inside the sheet.
		const widths = await page.evaluate(() => ({
			scroll: document.documentElement.scrollWidth,
			client: document.documentElement.clientWidth,
		}));
		expect(widths.scroll).toBeLessThanOrEqual(widths.client + 1);

		// Every fact of the file, and both row actions, are inside the sheet —
		// the six-column grid is what would push them out of it.
		const row = fileRow(dialog, documentName);
		await expect(row).toBeVisible();
		for (const cell of [
			row.getByTestId("project-file-name"),
			row.getByRole("button", { name: `Preview ${documentName}` }),
			row.getByRole("button", {
				name: `Remove ${documentName} from this project`,
			}),
		]) {
			const box = await cell.boundingBox();
			expect(box?.width ?? 0).toBeGreaterThan(0);
			expect(
				Math.round((box?.x ?? 0) + (box?.width ?? 0)),
				"nothing may sit past the right edge of a 390px screen",
			).toBeLessThanOrEqual(390);
		}

		// The footer keeps saying what unlinking does, and Done stays reachable.
		await expect(dialog.getByTestId("project-files-footer")).toContainText(
			"removing it here keeps it in your library",
		);
		await expect(dialog.getByRole("button", { name: "Done" })).toBeInViewport();

		// And the reflow is the reflow, not just "it fits": the column headings
		// are gone (they name a grid that no longer exists at this width) and the
		// file's three facts stack UNDER its name, in the name's own column. The
		// desktop grid puts them in cells of their own on the same line, which is
		// what a lost media query would restore.
		await expect(dialog.locator(".files-row--head")).toBeHidden();
		const nameBox = await row.getByTestId("project-file-name").boundingBox();
		for (const fact of [
			row.locator(".files-type"),
			row.locator(".files-size"),
			row.locator(".files-added"),
		]) {
			const box = await fact.boundingBox();
			expect(
				Math.round(box?.x ?? 0),
				"a fact belongs in the file-name column, under it",
			).toBe(Math.round(nameBox?.x ?? 0));
			// Sub-pixel layout rounding (line-height and row-gap arithmetic can
			// land on a fractional device pixel) can legitimately differ by
			// under 1px between layout passes even once settled; a real
			// overlap — a fact sitting beside or on the name's own line — is
			// many pixels, not a rounding artifact, so this tolerance cannot
			// hide one.
			expect(
				box?.y ?? 0,
				"a fact belongs below the file's name",
			).toBeGreaterThanOrEqual((nameBox?.y ?? 0) + (nameBox?.height ?? 0) - 1);
		}
	});
});

// ── What the project's chats made (Feature 2 · Slice 5b, T5) ────────────────
//
// A project's bundle is its files and the Documents, Apps and Canvases its
// chats made. The items are seeded through the artifacts service, as the
// artifact specs do (`create_artifact` has no scriptable tool-call fixture),
// into a chat that really belongs to the project; the dialog, the Files button
// and the panel are driven with real clicks.

const APP_HTML =
	'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cost splitter</title></head><body><h1>Cost splitter</h1></body></html>';

/** A chat of the signed-in user's inside the project, with the title a row will quote. */
async function seedProjectChat(
	projectId: string | null,
	title: string,
): Promise<string> {
	const id = randomUUID();
	const now = new Date();
	await db.insert(conversations).values({
		id,
		userId: await testUserId(),
		title,
		projectId,
		createdAt: now,
		updatedAt: now,
	});
	return id;
}

async function makeDocument(
	conversationId: string,
	title: string,
): Promise<string> {
	const document = await createDocumentArtifact({
		userId: await testUserId(),
		conversationId,
		title,
		markdown: `## ${title}\n\nSaturday: Naschmarkt, then the Albertina.`,
		author: "alfy",
		summary: "Seeded for E2E",
	});
	return document.id;
}

async function makeArtifact(
	conversationId: string,
	kind: "app" | "canvas",
	title: string,
): Promise<string> {
	const result = await createArtifact({
		userId: await testUserId(),
		conversationId,
		kind,
		title,
		body: kind === "app" ? APP_HTML : boardJson(emptyCanvasBody()),
	});
	if (!result.ok) throw new Error(`could not seed ${kind}: ${result.reason}`);
	return result.artifact.id;
}

/** A project of the signed-in user's whose chat made a Document, an App and a Canvas, and which also holds one uploaded file. */
async function seedBundleProject(page: Page) {
	const tag = randomUUID().slice(0, 6);
	const projectName = `Vienna trip ${tag}`;
	const projectId = await createProject(page, projectName);
	const chatTitle = `Saturday plan ${tag}`;
	const chatId = await seedProjectChat(projectId, chatTitle);
	const names = {
		document: `Vienna notes ${tag}`,
		app: `Cost splitter ${tag}`,
		canvas: `Trip board ${tag}`,
		file: `Hotel Motto booking ${tag}.txt`,
	};
	const ids = {
		document: await makeDocument(chatId, names.document),
		app: await makeArtifact(chatId, "app", names.app),
		canvas: await makeArtifact(chatId, "canvas", names.canvas),
		file: await uploadLibraryDocument(page, { name: names.file }),
	};
	await linkArtifacts(page, projectId, [ids.file]);
	return { projectId, projectName, chatId, chatTitle, names, ids };
}

test.describe("Project bundle — what the chats made", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await login(page);
	});

	test("lists a Document, an App and a Canvas beside the file, each saying what it is and which chat made it", async ({
		page,
	}) => {
		const { projectId, chatTitle, names } = await seedBundleProject(page);

		const dialog = await openFilesDialog(page, projectId);

		await expect(dialog.getByTestId("project-file-row")).toHaveCount(4);
		for (const [kind, word] of [
			["document", "Document"],
			["app", "App"],
			["canvas", "Canvas"],
		] as const) {
			const row = fileRow(dialog, names[kind]);
			await expect(row.getByTestId("project-file-type")).toHaveText(word);
			await expect(row.getByTestId("project-file-origin")).toContainText(
				`from “${chatTitle}”`,
			);
			await expect(row).toHaveAttribute("data-artifact-kind", kind);
		}
		// The word "artifact" is the engineers'; nothing a person reads has it.
		await expect(dialog).not.toContainText(/artifact/i);
		// The file keeps being a file: its extension, its size, no kind.
		const fileRowLocator = fileRow(dialog, names.file);
		await expect(fileRowLocator.getByTestId("project-file-type")).toHaveText(
			"TXT",
		);
		await expect(fileRowLocator).not.toHaveAttribute("data-artifact-kind");
	});

	test("opens a Document row in the panel, on the editor, not in the file viewer", async ({
		page,
	}) => {
		const { projectId, names } = await seedBundleProject(page);
		const dialog = await openFilesDialog(page, projectId);

		await fileRow(dialog, names.document)
			.getByRole("button", { name: `Open ${names.document}` })
			.click();

		await expect(
			page.locator(".document-editor-host .ProseMirror"),
		).toBeVisible({
			timeout: 30_000,
		});
		await expect(
			page.locator(".document-editor-host .ProseMirror"),
		).toContainText("Naschmarkt");
	});

	// Friction audit F27: the name in a row reads like a link and did nothing; only the
	// small icon at the right opened the item. It looks like a link, so it is one.
	test("a row's name opens the item as the icon beside it does, by a click and by the keyboard", async ({
		page,
	}) => {
		const { projectId, names } = await seedBundleProject(page);
		const dialog = await openFilesDialog(page, projectId);

		await fileRow(dialog, names.document)
			.getByTestId("project-file-name")
			.click();
		await expect(
			page.locator(".document-editor-host .ProseMirror"),
		).toContainText("Naschmarkt", { timeout: 30_000 });
		await page
			.getByRole("button", { name: "Close document workspace" })
			.last()
			.click();
		await expect(
			page.locator(".document-editor-host .ProseMirror"),
		).toHaveCount(0);
		await expect(dialog).toBeVisible();

		// A board opens on its board from its name too, and by Enter from the keyboard.
		const canvasName = fileRow(dialog, names.canvas).getByTestId(
			"project-file-name",
		);
		await canvasName.focus();
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("canvas-board")).toBeVisible({
			timeout: 30_000,
		});
	});

	test("opens a Canvas row on its board and an App row on its frame", async ({
		page,
	}) => {
		const { projectId, names } = await seedBundleProject(page);
		const dialog = await openFilesDialog(page, projectId);

		await fileRow(dialog, names.canvas)
			.getByRole("button", { name: `Open ${names.canvas}` })
			.click();
		await expect(page.getByTestId("canvas-board")).toBeVisible({
			timeout: 30_000,
		});
		// Back out of the panel to the dialog behind it, the way a person does.
		await page
			.getByRole("button", { name: "Close document workspace" })
			.last()
			.click();
		await expect(page.getByTestId("canvas-board")).toHaveCount(0);
		await expect(dialog).toBeVisible();

		await fileRow(dialog, names.app)
			.getByRole("button", { name: `Open ${names.app}` })
			.click();
		await expect(page.locator("iframe.app-frame")).toBeVisible({
			timeout: 30_000,
		});
	});

	test("counts files and what the chats made together on the Files button and the footer", async ({
		page,
	}) => {
		const { projectId } = await seedBundleProject(page);

		const dialog = await openFilesDialog(page, projectId);

		await expect(dialog.getByTestId("project-files-footer")).toHaveText(
			"4 items · removing one here keeps it in your library",
		);
		await dialog.getByRole("button", { name: "Done" }).click();
		await expect(page.getByTestId("project-files-button")).toHaveText(
			"Files · 4",
		);
	});

	test("offers no unlink on an item that is here through its chat, and unlinking a linked one deletes nothing", async ({
		page,
	}) => {
		const { projectId, names, ids } = await seedBundleProject(page);
		// A Document from a chat outside the project, linked from the library.
		const outsideChat = await seedProjectChat(null, "Packing chat");
		const linkedName = `Packing list ${randomUUID().slice(0, 6)}`;
		const linkedId = await makeDocument(outsideChat, linkedName);
		await linkArtifacts(page, projectId, [linkedId]);

		const dialog = await openFilesDialog(page, projectId);

		await expect(dialog.getByTestId("project-file-row")).toHaveCount(5);
		// Made in the project's own chat: there is no link to remove.
		await expect(
			fileRow(dialog, names.document).getByTestId("project-file-unlink"),
		).toHaveCount(0);
		await expect(
			fileRow(dialog, names.document).getByTestId("project-file-preview"),
		).toHaveCount(1);

		await fileRow(dialog, linkedName)
			.getByRole("button", { name: `Remove ${linkedName} from this project` })
			.click();

		await expect(fileRow(dialog, linkedName)).toHaveCount(0);
		await expect(dialog.getByTestId("project-file-row")).toHaveCount(4);
		// The link is gone and the Document is not: it is still in the chat that
		// made it, and the chat's own item is untouched.
		const [stillThere] = await db
			.select({ id: artifacts.id })
			.from(artifacts)
			.where(eq(artifacts.id, linkedId));
		expect(stillThere?.id).toBe(linkedId);
		const [chatMade] = await db
			.select({ id: artifacts.id })
			.from(artifacts)
			.where(eq(artifacts.id, ids.document));
		expect(chatMade?.id).toBe(ids.document);
	});
});

test.describe("Project bundle — phone", () => {
	test.use({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true,
	});

	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("stacks a made item's kind and chat under its name inside the sheet", async ({
		page,
	}) => {
		const { projectId, names } = await seedBundleProject(page);

		const dialog = await openFilesDialog(page, projectId);
		await waitForSheetToSettle(page);

		const widths = await page.evaluate(() => ({
			scroll: document.documentElement.scrollWidth,
			client: document.documentElement.clientWidth,
		}));
		expect(widths.scroll).toBeLessThanOrEqual(widths.client + 1);

		const row = fileRow(dialog, names.document);
		await expect(row).toBeVisible();
		const nameBox = await row.getByTestId("project-file-name").boundingBox();
		for (const fact of [
			row.getByTestId("project-file-type"),
			row.getByTestId("project-file-origin"),
		]) {
			const box = await fact.boundingBox();
			expect(
				Math.round(box?.x ?? 0),
				"a fact belongs in the name's column, under it",
			).toBe(Math.round(nameBox?.x ?? 0));
			expect(box?.y ?? 0).toBeGreaterThanOrEqual(
				(nameBox?.y ?? 0) + (nameBox?.height ?? 0) - 1,
			);
			expect(
				Math.round((box?.x ?? 0) + (box?.width ?? 0)),
				"nothing may sit past the right edge of a 390px screen",
			).toBeLessThanOrEqual(390);
		}
		// The way in is a 44px target on a phone, as every control the panel's
		// own rows offer is: the button is drawn small and its hit area is not.
		const open = await tapArea(
			row.getByRole("button", { name: `Open ${names.document}` }),
		);
		expect(open.height).toBeGreaterThanOrEqual(44);
		expect(open.width).toBeGreaterThanOrEqual(44);
	});
});
