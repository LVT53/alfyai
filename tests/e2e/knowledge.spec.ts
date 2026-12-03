import { randomUUID } from "node:crypto";
import {
	type APIRequestContext,
	expect,
	type Page,
	test,
} from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	artifacts,
	chatGeneratedFiles,
	conversations,
	fileProductionJobs,
	projectKnowledgeLinks,
	projects,
	users,
} from "../../src/lib/server/db/schema";
import {
	buildGeneratedDocumentSource,
	createDocumentArtifact,
	updateArtifactBody,
} from "../../src/lib/server/services/artifacts";
import { parseDocument } from "../../src/lib/shared/artifact-document/blocks";
import { formatByteSize } from "../../src/lib/utils/format";
import {
	APP_HTML,
	APP_TITLE,
	bytesOf,
	cleanUpConversation,
	jobDto,
	seedApp,
	seedDocument,
	seedSucceededAppJob,
	TITLE,
} from "./artifact-download-helpers";
import {
	ensureSidebarExpanded,
	login,
	openKnowledgeSection,
	TEST_EMAIL,
	waitForHydration,
	waitForMotionToSettle,
	waitForStableBoundingBox,
} from "./helpers";

/**
 * The page opens on Documents (friction audit F23, ruling 77); the Memory
 * Profile is its first tab and one real click away.
 */
async function openMemoryProfile(page: Page) {
	await openKnowledgeSection(page, "memory");
	await expect(page).toHaveURL(/tab=memory/);
	await expect(
		page.getByRole("heading", { name: "What Alfy remembers", exact: true }),
	).toBeVisible();
}

/**
 * A source-first PDF the way `produce_file` makes one for a reply (the produce route,
 * a normal job): the library lists it as a generated row. An EXPORT is not a way to
 * get one any more (FB-8: a Download is delivery, it makes no row of the library).
 * Resolves with the job's file once it has been made.
 */
async function produceGeneratedPdf(
	request: APIRequestContext,
	conversationId: string,
	title: string,
): Promise<{ id: string; sizeBytes: number }> {
	const produced = await request.post("/api/chat/files/produce", {
		data: {
			conversationId,
			idempotencyKey: randomUUID(),
			requestTitle: title,
			sourceMode: "document_source",
			documentSource: buildGeneratedDocumentSource({
				title,
				blocks: parseDocument("Book the hotel. Then the museum.", {
					mint: false,
				}).blocks,
			}),
			requestedOutputs: [{ type: "pdf" }],
		},
	});
	expect(produced.status()).toBe(202);
	const { job } = (await produced.json()) as { job: { id: string } };
	let file: { id: string; sizeBytes: number } | null = null;
	await expect
		.poll(
			async () => {
				const read = await request.get(`/api/chat/files/jobs/${job.id}`);
				const body = (await read.json()) as {
					job: {
						status: string;
						files: { id: string; sizeBytes: number }[];
					};
				};
				file =
					body.job.status === "succeeded" ? (body.job.files[0] ?? null) : null;
				return file?.sizeBytes ?? null;
			},
			{ timeout: 30_000 },
		)
		.toBeGreaterThan(1_000);
	if (!file) throw new Error("the produced PDF is missing");
	return file;
}

test.describe("Knowledge page", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
		await expect(
			page.getByRole("heading", { name: "Knowledge Base" }),
		).toBeVisible();
		await waitForHydration(page);
	});

	test("opens on Documents, and the Memory Profile is one click away and reopens on a reload", {
		tag: "@smoke",
	}, async ({ page }) => {
		const documentsSection = page.getByTestId("knowledge-section-documents");
		const memorySection = page.getByTestId("knowledge-section-memory");
		await expect(documentsSection).toHaveAttribute("aria-current", "true");
		await expect(memorySection).not.toHaveAttribute("aria-current", "true");
		await expect(page.getByRole("region", { name: "Documents" })).toBeVisible();
		await expect(page).not.toHaveURL(/[?&]tab=/);

		await openKnowledgeSection(page, "memory");
		await expect(page).toHaveURL(/tab=memory/);
		await expect(
			page.getByRole("heading", { name: "What Alfy remembers", exact: true }),
		).toBeVisible();

		// The URL is the page's own state: the reload opens where the reader was.
		await page.reload({ waitUntil: "domcontentloaded" });
		await waitForHydration(page);
		await expect(memorySection).toHaveAttribute("aria-current", "true");

		await openKnowledgeSection(page, "documents");
		await expect(documentsSection).toHaveAttribute("aria-current", "true");
		await expect(page).not.toHaveURL(/[?&]tab=/);
	});

	test("the Documents toolbar is visible for every library", {
		tag: "@smoke",
	}, async ({ page }) => {
		await openKnowledgeSection(page, "documents");
		const region = page.getByRole("region", { name: "Documents" });
		await expect(
			region.getByRole("searchbox", { name: "Search documents" }),
		).toBeVisible();
		await expect(region.getByTestId("documents-filter")).toBeVisible();
		await expect(
			region.getByRole("button", { name: "Upload", exact: true }),
		).toBeVisible();
	});

	test("Show more appends beyond 200, restores on reload and recovers legacy pages", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const token = `s11batch${randomUUID().replaceAll("-", "")}`;
		const now = new Date();
		const seeds = Array.from({ length: 425 }, (_, index) => ({
			id: `${token}-${index}`,
			userId: user.id,
			type: "source_document" as const,
			retrievalClass: "durable" as const,
			name: `${token}-${String(index).padStart(3, "0")}.pdf`,
			mimeType: "application/pdf",
			createdAt: now,
			updatedAt: now,
		}));
		try {
			for (let offset = 0; offset < seeds.length; offset += 50) {
				await db.insert(artifacts).values(seeds.slice(offset, offset + 50));
			}
			await page.goto(`/knowledge?q=${token}&sort=name&dir=asc`);
			await waitForHydration(page);
			const rows = page.locator(".document-row");
			const first = page.getByText(seeds[0].name, { exact: true });
			await expect(rows).toHaveCount(20);
			const original = await first.elementHandle();
			await page.getByRole("button", { name: /^Show more/ }).click();
			await expect(rows).toHaveCount(40);
			expect(await original?.evaluate((row) => row.isConnected)).toBe(true);
			await page.reload();
			await waitForHydration(page);
			await expect(rows).toHaveCount(40);
			const libraryUrl = `/knowledge?q=${token}&sort=name&dir=asc`;
			await page.goto(`${libraryUrl}&page=2`);
			await waitForHydration(page);
			await expect(rows).toHaveCount(20);
			const legacyFirst = page.getByText(seeds[20].name, { exact: true });
			await expect(legacyFirst).toBeVisible();
			await expect(
				page.getByRole("button", { name: "Show more 385 left" }),
			).toBeVisible();
			await page.getByRole("button", { name: /^Show more/ }).click();
			await expect(rows).toHaveCount(40);
			await expect(rows.first()).toContainText(seeds[20].name);
			await page.goBack();
			await expect(rows).toHaveCount(20);

			await page.goto(`${libraryUrl}&page=10&more=1`);
			await waitForHydration(page);
			await expect(rows).toHaveCount(200);
			const capFirst = await rows.first().elementHandle();
			await page.getByRole("button", { name: "Show more 225 left" }).click();
			await expect(rows).toHaveCount(220);
			expect(await capFirst?.evaluate((row) => row.isConnected)).toBe(true);
			await page.reload();
			await waitForHydration(page);
			await expect(rows).toHaveCount(220);
			await expect(rows.first()).toContainText(seeds[0].name);
			await page.goBack();
			await expect(rows).toHaveCount(200);

			const coldRequests: URL[] = [];
			page.on("request", (request) => {
				const url = new URL(request.url());
				if (
					url.pathname === "/knowledge/__data.json" &&
					url.searchParams.get("q") === token
				) {
					coldRequests.push(url);
				}
			});
			await page.goto(`${libraryUrl}&page=999999&more=1`);
			await waitForHydration(page);
			await expect(rows).toHaveCount(385);
			await expect(rows.first()).toContainText(seeds[40].name);
			expect(coldRequests).toHaveLength(1);
			await expect(
				page.getByRole("button", { name: "Earlier results" }),
			).toBeVisible();

			await page.goto(`${libraryUrl}&page=22`);
			await waitForHydration(page);
			await expect(rows).toHaveCount(5);
			await expect(rows.first()).toContainText(seeds[420].name);
			await page.getByRole("button", { name: "Earlier results" }).click();
			await expect(rows).toHaveCount(20);
			await page.goBack();
			await expect(rows).toHaveCount(5);
			await page.getByRole("searchbox").fill(`${token}-199`);
			await expect(rows).toHaveCount(1);
			await expect(
				page.getByRole("button", { name: /^Show more/ }),
			).toHaveCount(0);
		} finally {
			await db.delete(artifacts).where(
				inArray(
					artifacts.id,
					seeds.map((seed) => seed.id),
				),
			);
		}
	});

	test("project-only filters both linked files and files from project chats before paging", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const token = `s11project${randomUUID().replaceAll("-", "")}`;
		const projectId = randomUUID();
		const conversationId = randomUUID();
		const incognitoId = randomUUID();
		const now = new Date();
		const common = {
			userId: user.id,
			type: "source_document" as const,
			retrievalClass: "durable" as const,
			mimeType: "application/pdf",
			createdAt: now,
			updatedAt: now,
		};
		const linked = `${token}-linked`;
		const fromChat = `${token}-chat`;
		const personal = `${token}-personal`;
		const incognito = `${token}-incognito`;
		try {
			await db
				.insert(projects)
				.values({ id: projectId, userId: user.id, name: token });
			await db.insert(conversations).values([
				{ id: conversationId, userId: user.id, title: token, projectId },
				{
					id: incognitoId,
					userId: user.id,
					title: token,
					projectId,
					memoryIncognito: true,
				},
			]);
			await db.insert(artifacts).values([
				{ ...common, id: linked, name: `${linked}.pdf` },
				{ ...common, id: fromChat, name: `${fromChat}.pdf`, conversationId },
				{ ...common, id: personal, name: `${personal}.pdf` },
				{
					...common,
					id: incognito,
					name: `${incognito}.pdf`,
					conversationId: incognitoId,
				},
			]);
			await db.insert(projectKnowledgeLinks).values({
				id: randomUUID(),
				artifactId: linked,
				userId: user.id,
				projectId,
			});
			await page.goto(`/knowledge?q=${token}`);
			await waitForHydration(page);
			const rows = page.locator(".document-row");
			await expect(rows).toHaveCount(3);
			await page.getByTestId("documents-filter").click();
			await page
				.getByRole("checkbox", { name: "Only items in a project" })
				.check();
			await expect(page).toHaveURL(/[?&]project=1/);
			await page.getByRole("button", { name: "Done" }).click();
			await expect(rows).toHaveCount(2);
			await page.getByTestId("documents-filter").click();
			const files = page.getByRole("checkbox", {
				name: "Filter: Files, 2 items",
			});
			await files.check();
			await expect(
				page.getByTestId("documents-file-family-option-pdf"),
			).toHaveAccessibleName("PDF 2");
			await files.uncheck();
			await page.getByRole("button", { name: "Done" }).click();
			await expect(rows.filter({ hasText: linked })).toHaveCount(1);
			await expect(rows.filter({ hasText: fromChat })).toHaveCount(1);
			await expect(rows.filter({ hasText: incognito })).toHaveCount(0);
			await page
				.getByRole("button", { name: "Remove filter: Only items in a project" })
				.click();
			await expect(rows).toHaveCount(3);
		} finally {
			await db
				.delete(projectKnowledgeLinks)
				.where(eq(projectKnowledgeLinks.projectId, projectId));
			await db
				.delete(artifacts)
				.where(inArray(artifacts.id, [linked, fromChat, personal, incognito]));
			await db
				.delete(conversations)
				.where(inArray(conversations.id, [conversationId, incognitoId]));
			await db.delete(projects).where(eq(projects.id, projectId));
		}
	});

	test("delivers a failed delete as a retry toast", async ({ page }) => {
		const fixture = await seedDocument({
			title: "Retry delete from Documents",
		});
		try {
			await page.goto("/knowledge");
			await waitForHydration(page);
			const row = page.locator(".document-row", {
				hasText: fixture.title,
			});
			let requests = 0;
			await page.route("**/api/knowledge/**", async (route) => {
				if (route.request().method() === "DELETE" && ++requests === 1) {
					await route.fulfill({ status: 503, json: { success: false } });
					return;
				}
				await route.fallback();
			});
			await row.getByTestId("knowledge-row-menu").click();
			await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
			await page
				.getByRole("dialog")
				.getByRole("button", { name: "Delete", exact: true })
				.click();
			await expect(row).toBeVisible();
			await page
				.getByRole("button", { name: "Try again", exact: true })
				.click();
			await expect(row).toHaveCount(0);
			expect(requests).toBe(2);
		} finally {
			await cleanUpConversation(fixture.conversationId);
		}
	});

	test("fits Documents in Hungarian and keeps the first file near the top on a phone", async ({
		page,
	}, testInfo) => {
		test.setTimeout(90_000);
		const fixture = await seedDocument({
			title: `Toolbar ${"report".repeat(12)}`,
		});
		const [user] = await db
			.select({ id: users.id, uiLanguage: users.uiLanguage })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const filter = page.getByTestId("documents-filter");
		const toolbar = page.locator(".documents-toolbar");
		try {
			for (const language of ["en", "hu"] as const) {
				await db
					.update(users)
					.set({ uiLanguage: language })
					.where(eq(users.id, user.id));
				for (const [width, height] of [
					[1440, 900],
					[390, 844],
					[360, 800],
					[320, 640],
				] as const) {
					if ((width === 360 || width === 320) && language !== "hu") continue;
					await page.setViewportSize({ width, height });
					for (const colorScheme of ["light", "dark"] as const) {
						for (const reducedMotion of ["no-preference", "reduce"] as const) {
							if (
								width <= 360 &&
								(colorScheme !== "dark" || reducedMotion !== "reduce")
							)
								continue;
							await page.emulateMedia({ colorScheme, reducedMotion });
							await page.goto("/knowledge");
							await waitForHydration(page);
							await page.evaluate((theme) => {
								localStorage.setItem("theme", theme);
								document.documentElement.classList.toggle(
									"dark",
									theme === "dark",
								);
							}, colorScheme);
							const first = page.locator(".document-row").first();
							await waitForMotionToSettle(page);
							await waitForStableBoundingBox(first);
							const row = await first.boundingBox();
							expect(row).not.toBeNull();
							if (width === 390) expect(row?.y).toBeLessThan(height * 0.43);
							const toolbarRect = await toolbar.boundingBox();
							const search = toolbar.getByRole("searchbox");
							const buttons = toolbar.getByRole("button");
							if (width < 640) {
								expect(toolbarRect?.height).toBeGreaterThanOrEqual(44);
								for (const control of [search, filter, buttons.last()]) {
									const bounds = await control.boundingBox();
									expect(bounds?.height).toBeGreaterThanOrEqual(42);
									expect(bounds?.x).toBeGreaterThanOrEqual(0);
									expect(
										(bounds?.x ?? 0) + (bounds?.width ?? 0),
									).toBeLessThanOrEqual(width);
								}
							}
							if (process.env.S11_CAPTURE_DIR) {
								await page.screenshot({
									path: `${process.env.S11_CAPTURE_DIR}/app-${width}-${language}-${colorScheme}-${reducedMotion}.png`,
								});
							}
							await filter.click();
							const popover = page.getByRole("dialog", {
								name: language === "en" ? "Filter" : "Szűrő",
							});
							await expect(popover).toBeVisible();
							await waitForMotionToSettle(page);
							const box = await popover.boundingBox();
							expect(box?.x).toBeGreaterThanOrEqual(0);
							expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
								width,
							);
							if (width < 640) {
								const done = await popover
									.getByRole("button", {
										name: language === "en" ? "Done" : "Kész",
									})
									.boundingBox();
								expect(done?.height).toBeGreaterThanOrEqual(44);
							}
							if (process.env.S11_CAPTURE_DIR) {
								await page.screenshot({
									path: `${process.env.S11_CAPTURE_DIR}/filter-${width}-${language}-${colorScheme}-${reducedMotion}.png`,
								});
							}
							await page.keyboard.press("Escape");
							await expect(filter).toBeFocused();
							testInfo.annotations.push({
								type: "verified",
								description: `${width} × ${height} ${language} ${colorScheme} ${reducedMotion}: first row at ${row?.y}px`,
							});
						}
					}
				}
			}
		} finally {
			await db
				.update(users)
				.set({ uiLanguage: user.uiLanguage })
				.where(eq(users.id, user.id));
			await cleanUpConversation(fixture.conversationId);
		}
	});

	test("keeps the toolbar and Filter within a docked column and at 200% zoom", async ({
		page,
	}) => {
		const fixture = await seedDocument({
			title: "Readable with a docked panel",
		});
		const toolbar = page.locator(".documents-toolbar");
		async function expectToolbarInsideColumn() {
			await waitForMotionToSettle(page);
			const [content, controls] = await Promise.all([
				page.getByTestId("knowledge-scroller").boundingBox(),
				toolbar.boundingBox(),
			]);
			expect(content).not.toBeNull();
			expect(controls).not.toBeNull();
			if (!content || !controls)
				throw new Error("Missing Documents toolbar bounds");
			expect(controls.x).toBeGreaterThanOrEqual(content.x);
			expect(controls.x + controls.width).toBeLessThanOrEqual(
				content.x + content.width + 1,
			);
		}
		try {
			await page.setViewportSize({ width: 1280, height: 720 });
			await ensureSidebarExpanded(page);
			await page.evaluate(() => localStorage.setItem("sidebarWidth", "480"));
			await page.goto("/knowledge");
			await waitForHydration(page);
			await expectToolbarInsideColumn();
			await page.getByText(fixture.title, { exact: true }).click();
			await page
				.getByRole("button", {
					name: `Return ${fixture.title} to the docked workspace`,
				})
				.click();
			await expectToolbarInsideColumn();
			await page
				.getByRole("button", { name: "Close document workspace" })
				.click();

			await page.setViewportSize({ width: 720, height: 450 });
			await page.locator("html").evaluate((root) => {
				root.style.zoom = "200%";
			});
			await expectToolbarInsideColumn();
			await page.getByTestId("documents-filter").click();
			const popover = page.getByRole("dialog", { name: "Filter" });
			await expect(popover).toBeVisible();
			await waitForMotionToSettle(page);
			const box = await popover.boundingBox();
			expect(box).not.toBeNull();
			expect(box?.x).toBeGreaterThanOrEqual(0);
			expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(720);
			await popover.getByRole("button", { name: "Done" }).click();
			await expect(page.getByTestId("documents-filter")).toBeFocused();
		} finally {
			await cleanUpConversation(fixture.conversationId);
		}
	});

	test("memory profile section is visible", async ({ page }) => {
		await openMemoryProfile(page);
		await expect(page.getByTestId("knowledge-section-memory")).toBeVisible();
		// exact: true — the persona summary card heading ("What I remember about
		// you") otherwise also matches the "About You" substring.
		await expect(
			page.getByRole("heading", { name: "What Alfy remembers", exact: true }),
		).toBeVisible();
		await expect(
			page.getByRole("combobox", { name: "Memory space" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Manage", exact: true }),
		).toHaveCount(0);
	});

	// Settings' Memory switch pauses all learning and all use of the profile; the
	// memories are kept and stay listed here, so the tab has to say they are idle.
	test.describe("when the person has switched memory off", () => {
		async function setMemoryEnabled(enabled: boolean) {
			await db
				.update(users)
				.set({ memoryEnabled: enabled })
				.where(eq(users.email, TEST_EMAIL));
		}

		// A worker keeps its database from one spec file to the next.
		test.afterEach(async () => {
			await setMemoryEnabled(true);
		});

		test("the Memory tab says so in its first paint, and links to the switch", async ({
			page,
		}) => {
			await setMemoryEnabled(false);

			await page.goto("/knowledge?tab=memory", {
				waitUntil: "domcontentloaded",
			});
			const notice = page.getByTestId("memory-off-notice");
			await expect(notice).toBeVisible();
			await expect(notice).toContainText("Memory is off");
			await expect(
				page.getByRole("heading", { name: "What Alfy remembers", exact: true }),
			).toBeVisible();

			await expect(notice).toContainText("Profile settings");
		});

		test("says nothing while memory is on", async ({ page }) => {
			await setMemoryEnabled(true);

			await openMemoryProfile(page);

			await expect(page.getByTestId("memory-off-notice")).toHaveCount(0);
		});
	});

	test("opening a knowledge document does not trigger runtime page errors", async ({
		page,
	}) => {
		const pageErrors: string[] = [];
		page.on("pageerror", (error) => {
			pageErrors.push(error.message);
		});

		await openKnowledgeSection(page, "documents");
		const firstDocumentRow = page.locator(".document-row").first();
		if ((await firstDocumentRow.count()) === 0) {
			// Exact: see the note in "documents section is visible" above.
			await expect(
				page.getByText("No documents", { exact: true }),
			).toBeVisible();
			expect(pageErrors).toEqual([]);
			return;
		}
		await expect(firstDocumentRow).toBeVisible();
		await firstDocumentRow.locator(".document-open").click();
		// Opening a row requests the document workspace. Whether the preview
		// surface actually mounts depends on the document's retrievable content
		// (uploads without served preview content will not), so treat the
		// workspace as best-effort — the assertion under test is that opening a
		// document does not throw a runtime page error.
		await page
			.getByTestId("workspace-main")
			.waitFor({ state: "visible", timeout: 10000 })
			.catch(() => {});

		expect(pageErrors).toEqual([]);
	});

	test("the page title is the shared serif size", async ({ page }) => {
		const size = await page
			.getByRole("heading", { name: "Knowledge Base" })
			.evaluate((node) => getComputedStyle(node).fontSize);
		// 1.75rem against a 16px root.
		expect(size).toBe("28px");
	});

	test("Table sorts its data columns and returns to the list when the pane narrows", async ({
		page,
	}) => {
		const prefix = `KnowledgeTable${randomUUID().slice(0, 8)}`;
		const titles = [`${prefix} Alpha`, `${prefix} Zebra`];
		const fixtures: Awaited<ReturnType<typeof seedDocument>>[] = [];
		try {
			for (const title of titles) {
				fixtures.push(await seedDocument({ title }));
			}
			await page.setViewportSize({ width: 1440, height: 900 });
			await openKnowledgeSection(page, "documents");
			await page
				.getByRole("searchbox", { name: "Search documents" })
				.fill(prefix);
			await expect(page).toHaveURL(new RegExp(`[?&]q=${prefix}`));
			await expect(page.getByRole("table", { name: "Documents" })).toHaveCount(
				0,
			);
			await page.getByRole("button", { name: "Table", exact: true }).click();
			const table = page.getByRole("table", { name: "Documents" });
			await expect(table.getByRole("columnheader")).toHaveText([
				"Name",
				"Type",
				"Date",
				"Size",
				"Actions",
			]);
			await table.getByRole("button", { name: "Name", exact: true }).click();
			await expect(page).toHaveURL(/[?&]sort=name/);
			await expect(
				table.getByRole("columnheader", { name: "Name" }),
			).toHaveAttribute("aria-sort", "ascending");
			const names = new RegExp(`^${prefix}`);
			const tableNames = table.getByRole("button", { name: names });
			await expect(tableNames).toHaveCount(2);
			await expect(tableNames.nth(0)).toHaveAccessibleName(titles[0]);
			await expect(tableNames.nth(1)).toHaveAccessibleName(titles[1]);

			await page.setViewportSize({ width: 390, height: 844 });
			await expect(table).toHaveCount(0);
			const listNames = page
				.getByRole("list")
				.getByRole("button", { name: names });
			await expect(listNames).toHaveCount(2);
			await expect(listNames.nth(0)).toHaveAccessibleName(titles[0]);
			await expect(listNames.nth(1)).toHaveAccessibleName(titles[1]);
		} finally {
			await Promise.all(
				fixtures.map((fixture) => cleanUpConversation(fixture.conversationId)),
			);
		}
	});

	test("Filter includes sort and returns focus to the toolbar", async ({
		page,
	}) => {
		await openKnowledgeSection(page, "documents");
		const filter = page.getByTestId("documents-filter");
		await expect(
			page.getByRole("searchbox", { name: "Search documents" }),
		).toBeVisible();
		const upload = page.getByRole("button", { name: "Upload", exact: true });
		await expect(upload).toHaveAttribute("title", /100 MB/);
		await expect(page.getByTestId("drop-hint")).toHaveCount(0);
		await filter.click();
		await page.getByRole("radio", { name: "Oldest" }).check();
		await expect(page).toHaveURL(/dir=asc/);
		await page.getByRole("button", { name: "Done" }).click();
		await expect(filter).toBeFocused();
		await expect(filter).toHaveAccessibleName("Filter, 1 on");
		await page.getByRole("button", { name: "Remove filter: Oldest" }).click();
		await expect(page).not.toHaveURL(/dir=/);
	});

	test("the memory filter keeps what you type", async ({ page }) => {
		await openMemoryProfile(page);
		// The subject index's search (an account whose labels are verified).
		const filter = page.getByRole("searchbox", { name: "Search Memory" });
		await filter.fill("nextcloud");
		await expect(filter).toHaveValue("nextcloud");
	});

	test("offers each supported kind inside Filter", async ({ page }) => {
		await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
		await waitForHydration(page);
		const filter = page.getByTestId("documents-filter");
		await filter.click();
		const popover = page.getByRole("dialog", { name: "Filter" });
		for (const kind of [
			"Documents",
			"Canvases",
			"Apps",
			"Pictures",
			"Videos",
			"Files",
		]) {
			await expect(
				popover.getByRole("checkbox", {
					name: new RegExp(`^Filter: ${kind},`),
				}),
			).toBeEnabled();
		}
		await expect(popover.getByRole("checkbox", { name: /Slides/ })).toHaveCount(
			0,
		);
		await page.keyboard.press("Escape");
		await expect(filter).toBeFocused();
	});

	// Task 20: any `?type=` deep link was a 500 (the page read its kind
	// allowlist before declaring it), and the page's copy of the allowlist
	// lacked "image" even though the server filters by it.
	for (const type of ["image", "document"] as const) {
		test(`a ?type=${type} link opens the page with that filter checked`, async ({
			page,
		}) => {
			const response = await page.goto(`/knowledge?type=${type}`, {
				waitUntil: "domcontentloaded",
			});
			expect(response?.status()).toBe(200);
			await waitForHydration(page);

			await page.getByTestId("documents-filter").click();
			await expect(
				page.getByTestId(`documents-filter-option-${type}`),
			).toBeChecked();
		});
	}

	// The option keeps Videos distinct from Files even before a query returns a clip.
	test("Videos counts clips, can be combined with Documents and stays selectable at zero", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const documentTitle = `Paperwork zzdoc${Date.now()}`;
		const { conversationId } = await seedDocument({ title: documentTitle });
		// A token no other row on this worker carries: the query below must
		// match this clip alone, or the counts would count someone else's rows.
		const videoName = `Videofile zzvideo${Date.now()}`;
		const now = new Date();
		await db.insert(artifacts).values({
			id: `e2e-video-${Date.now()}`,
			userId: user.id,
			conversationId,
			type: "artifact",
			retrievalClass: "durable",
			name: videoName,
			metadataJson: JSON.stringify({
				artifactType: "video",
				title: videoName,
			}),
			createdAt: now,
			updatedAt: now,
		});

		try {
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);

			// A query narrows the counts to this clip alone, so the numbers are
			// the chip's own and not another spec's leftovers on this worker.
			const search = page.getByRole("searchbox", {
				name: "Search documents",
			});
			await search.fill(videoName);
			await expect(page).toHaveURL(/[?&]q=/);

			const filter = page.getByTestId("documents-filter");
			await filter.click();
			const videos = page.getByTestId("documents-filter-option-video");
			await expect(videos).toHaveAccessibleName("Filter: Videos, 1 item");
			await expect(
				page.getByTestId("documents-filter-option-uploaded"),
			).toHaveAccessibleName("Filter: Files, 0 items");
			await videos.check();
			await expect(page).toHaveURL(/[?&]type=video/);
			await page.getByRole("button", { name: "Done" }).click();
			const videoRow = page.locator(".document-row", { hasText: videoName });
			await expect(videoRow).toBeVisible();
			await expect(videoRow.getByTestId("document-kind")).toHaveText("Video");

			await search.fill("");
			await expect(page).not.toHaveURL(/[?&]q=/);
			const documentRow = page.locator(".document-row", {
				hasText: documentTitle,
			});
			await expect(videoRow).toBeVisible();
			await expect(documentRow).toHaveCount(0);

			await filter.click();
			await page.getByTestId("documents-filter-option-document").check();
			await expect(page).toHaveURL(/[?&]type=video&type=document/);
			await page.getByRole("button", { name: "Done" }).click();
			await expect(filter).toHaveAccessibleName("Filter, 2 on");
			await expect(documentRow).toBeVisible();
			await expect(videoRow).toBeVisible();
			await page.getByRole("button", { name: "Remove filter: Videos" }).click();
			await expect(videoRow).toHaveCount(0);
			await expect(documentRow).toBeVisible();

			await search.fill(`zzzznosuch${Date.now()}`);
			await expect(page.getByText("No matching documents")).toBeVisible();
			await filter.click();
			await expect(videos).toHaveAccessibleName("Filter: Videos, 0 items");
			await videos.check();
			await expect(page).toHaveURL(/type=video/);
		} finally {
			await cleanUpConversation(conversationId);
		}
	});

	// Slice 7 (Feature 2, ADR-0066): the artifact family (Document/App/Canvas/
	// Slides) joins the Documents tab. Neither this spec nor any other seeded
	// a document/generated-file/artifact row before this slice, so this is
	// real end-to-end pipeline coverage, not a fixture that only proves the
	// seed worked — direct db writes, matching the repo's existing E2E
	// seeding convention (see conversation-title-refresh.spec.ts).
	test("shows a seeded artifact-family row with its kind filter, type pill, Open and no download action", {
		tag: "@smoke",
	}, async ({ page }) => {
		// A bare conversation row, seeded directly like several other E2E specs
		// already do (see conversation-title-refresh.spec.ts) — no messages, no
		// live chat round trip, just an id for the artifact's ownership scope.
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const conversationId = `e2e-canvas-conv-${Date.now()}`;
		const artifactId = `e2e-canvas-${Date.now()}`;
		const artifactName = "Vienna trip board (e2e)";
		const now = new Date();
		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the Documents tab e2e case",
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(artifacts).values({
			id: artifactId,
			userId: user.id,
			conversationId,
			type: "artifact",
			retrievalClass: "durable",
			name: artifactName,
			metadataJson: JSON.stringify({
				artifactType: "canvas",
				title: artifactName,
			}),
			createdAt: now,
			updatedAt: now,
		});

		try {
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			await openKnowledgeSection(page, "documents");

			const row = page.locator(".document-row", { hasText: artifactName });
			await expect(row).toBeVisible();
			await expect(row.getByTestId("document-kind")).toHaveText("Canvas");

			await page.getByTestId("documents-filter").click();
			await page.getByTestId("documents-filter-option-canvas").check();
			await expect(page).toHaveURL(/type=canvas/);
			await page.getByRole("button", { name: "Done" }).click();
			await expect(row).toBeVisible();

			// A board opens by its title. Its menu offers Delete, while the board
			// itself draws the picture to download.
			await expect(
				row.getByRole("button", { name: artifactName, exact: true }),
			).toBeVisible();
			await row.getByTestId("knowledge-row-menu").click();
			await expect(
				page.getByRole("menuitem", { name: /download/i }),
			).toHaveCount(0);
			await expect(
				page.getByRole("menuitem", { name: /delete/i }),
			).toBeVisible();
		} finally {
			await db.delete(artifacts).where(eq(artifacts.id, artifactId));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	// Friction audit F23: every size read "0 B", the 364 KB PDF included. A
	// generated file's row says how big the file it downloads is; a Document, a
	// Canvas and an App have no size of their own, and say so with a dash.
	test("a generated file's row shows the size of its file, and a Document's row shows no size at all", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const conversationId = `e2e-sizes-conv-${Date.now()}`;
		const now = new Date();
		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the sizes case",
			createdAt: now,
			updatedAt: now,
		});
		const title = `Sizes walk ${Date.now()}`;
		await createDocumentArtifact({
			userId: user.id,
			conversationId,
			title,
			markdown: "Book the hotel. Then the museum.",
			author: "user",
			summary: "Seeded for E2E",
		});

		try {
			// A real PDF, made the way produce_file makes one for a reply.
			await produceGeneratedPdf(page.request, conversationId, title);
			const [file] = await db
				.select({ sizeBytes: chatGeneratedFiles.sizeBytes })
				.from(chatGeneratedFiles)
				.where(eq(chatGeneratedFiles.conversationId, conversationId));
			const expected = formatByteSize(file.sizeBytes, {
				trimWholeUnits: true,
			});
			expect(expected).not.toBe("0 B");

			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);

			const generatedRow = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-origin=generated]"));
			await expect(generatedRow).toHaveCount(1);
			await expect(generatedRow.getByTestId("document-size")).toHaveText(
				expected,
			);

			// The Document itself is live-edited: no size, and no "0 B" claiming one.
			const documentRow = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-kind]"));
			await expect(documentRow).toHaveCount(1);
			await expect(documentRow.getByTestId("document-size")).toHaveCount(0);
		} finally {
			await db
				.delete(fileProductionJobs)
				.where(eq(fileProductionJobs.conversationId, conversationId));
			await db
				.delete(chatGeneratedFiles)
				.where(eq(chatGeneratedFiles.conversationId, conversationId));
			await db
				.delete(artifacts)
				.where(eq(artifacts.conversationId, conversationId));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	// FB-8 (FB-1's concern 2): a Download is delivery, not something the chat made.
	// Each press used to leave a "Generated" row in the library, one per press, under
	// the Document's own name (which already has its own Download).
	test("a Document's exports are no rows of the library, whatever the format and however often it is pressed", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const conversationId = `e2e-exports-conv-${Date.now()}`;
		const now = new Date();
		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the exports case",
			createdAt: now,
			updatedAt: now,
		});
		const title = `Exports walk ${Date.now()}`;
		const created = await createDocumentArtifact({
			userId: user.id,
			conversationId,
			title,
			markdown: "Book the hotel. Then the museum.",
			author: "user",
			summary: "Seeded for E2E",
		});

		try {
			for (const format of ["pdf", "docx", "markdown", "pdf"]) {
				const exported = await page.request.post(
					`/api/artifacts/${created.id}/export`,
					{ data: { format } },
				);
				expect(exported.status()).toBe(202);
				const { job } = (await exported.json()) as { job: { id: string } };
				await expect
					.poll(
						async () => {
							const read = await page.request.get(
								`/api/chat/files/jobs/${job.id}`,
							);
							return ((await read.json()) as { job: { status: string } }).job
								.status;
						},
						{ timeout: 30_000 },
					)
					.toBe("succeeded");
			}

			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			await expect(
				page
					.locator(".document-row", { hasText: title })
					.and(page.locator("[data-document-kind]")),
			).toHaveCount(1);
			// Nothing else of that name: no generated row, whatever the file.
			await expect(
				page.locator(".document-row", { hasText: title }),
			).toHaveCount(1);
		} finally {
			await db
				.delete(fileProductionJobs)
				.where(eq(fileProductionJobs.conversationId, conversationId));
			await db
				.delete(chatGeneratedFiles)
				.where(eq(chatGeneratedFiles.conversationId, conversationId));
			await db
				.delete(artifacts)
				.where(eq(artifacts.conversationId, conversationId));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	// FB-8 (FB-1's finding 3): a source-first generated row is listed as the source
	// document it was rendered from, and opening it said "Preview not available for
	// this file type" for a PDF that downloads fine. It opens the file it downloads.
	test("a source-first generated row opens a preview of its file, not 'Preview not available'", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const conversationId = `e2e-preview-conv-${Date.now()}`;
		const now = new Date();
		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the preview case",
			createdAt: now,
			updatedAt: now,
		});
		const title = `Preview walk ${Date.now()}`;

		try {
			await produceGeneratedPdf(page.request, conversationId, title);
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);

			const generatedRow = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-origin=generated]"));
			await expect(generatedRow).toHaveCount(1);
			await generatedRow.getByText(title).first().click();

			await expect(page.locator(".pdf-canvas").first()).toBeVisible({
				timeout: 30_000,
			});
			await expect(page.getByText(/Preview not available/)).toHaveCount(0);
		} finally {
			await db
				.delete(fileProductionJobs)
				.where(eq(fileProductionJobs.conversationId, conversationId));
			await db
				.delete(chatGeneratedFiles)
				.where(eq(chatGeneratedFiles.conversationId, conversationId));
			await db
				.delete(artifacts)
				.where(eq(artifacts.conversationId, conversationId));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	// Friction audit F23: a Document, a Canvas and an App had a trash can and
	// nothing else, while a generated file's row had its actions. The row opens the
	// item by a button of its own, and the kinds that have a file to hand over
	// download it the way the panel's Download does.
	test("a Document's row opens it and downloads it in the format asked for", async ({
		page,
	}) => {
		const { conversationId, title } = await seedDocument({
			title: `${TITLE} ${Date.now()}`,
		});
		try {
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			const row = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-kind]"));
			await expect(row).toHaveCount(1);

			await row.getByTestId("knowledge-row-menu").click();
			await page.getByTestId("artifact-row-download").click();
			// Painted in <body>, so the table cannot cut it off.
			const menu = page.getByTestId("artifact-row-download-menu");
			await expect(menu.getByRole("menuitem")).toHaveText([
				"PDF",
				"Word",
				"Markdown",
			]);
			const downloaded = page.waitForEvent("download", { timeout: 20_000 });
			await menu.getByRole("menuitem", { name: "Markdown" }).click();
			const download = await downloaded;
			expect(download.suggestedFilename().normalize("NFC")).toBe(
				`${title}.md`.normalize("NFC"),
			);
			expect((await bytesOf(download)).toString("utf8")).toContain(
				"Szombat: Naschmarkt",
			);

			// Its own Open, by name, opens the Document in the panel.
			await row.getByRole("button", { name: title, exact: true }).click();
			await expect(
				page.locator('[data-testid="artifact-panel-title"]:visible'),
			).toHaveText(title, { timeout: 15_000 });
		} finally {
			await cleanUpConversation(conversationId);
		}
	});

	test("a Document that cannot be exported explains the failure in a toast", async ({
		page,
	}) => {
		const { conversationId, title } = await seedDocument({
			title: `${TITLE} ${Date.now()}`,
		});
		try {
			// The server refuses it (a source past the export limit).
			await page.route("**/api/artifacts/*/export*", async (route) => {
				await route.fulfill({
					status: 413,
					json: { ok: false, reason: "source_too_large" },
				});
			});
			let downloadStarted = false;
			page.on("download", () => {
				downloadStarted = true;
			});
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			const row = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-kind]"));
			await row.getByTestId("knowledge-row-menu").click();
			await page.getByTestId("artifact-row-download").click();
			await page
				.getByTestId("artifact-row-download-menu")
				.getByRole("menuitem", { name: "PDF" })
				.click();

			await expect(
				page.getByText("This document is too long to export."),
			).toBeVisible();
			expect(downloadStarted).toBe(false);
		} finally {
			await cleanUpConversation(conversationId);
		}
	});

	test("an App's row downloads its .html file in one press, with the file the job made", async ({
		page,
	}) => {
		const { conversationId, title } = await seedApp({
			title: `${APP_TITLE} ${Date.now()}`,
		});
		const { job } = await seedSucceededAppJob(conversationId);
		try {
			await page.route("**/api/artifacts/*/app/download", async (route) => {
				await route.fulfill({
					status: 202,
					json: { ok: true, job, reused: false },
				});
			});
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			const row = page
				.locator(".document-row", { hasText: title })
				.and(page.locator("[data-document-kind]"));
			await expect(row).toHaveCount(1);

			const downloaded = page.waitForEvent("download", { timeout: 20_000 });
			await row.getByTestId("knowledge-row-menu").click();
			await page.getByTestId("artifact-row-download").click();
			const download = await downloaded;

			expect(download.suggestedFilename()).toBe("app.html");
			expect((await bytesOf(download)).toString("utf8")).toBe(APP_HTML);
		} finally {
			await cleanUpConversation(conversationId);
		}
	});

	test("an App whose sandbox run failed offers a retry toast", async ({
		page,
	}) => {
		const { conversationId, title } = await seedApp({
			title: `${APP_TITLE} ${Date.now()}`,
		});
		try {
			await page.route("**/api/artifacts/*/app/download", async (route) => {
				await route.fulfill({
					status: 202,
					json: {
						ok: true,
						job: jobDto("job-failed", conversationId, "failed"),
						reused: false,
					},
				});
			});
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			await page
				.locator(".document-row", { hasText: title })
				.getByTestId("knowledge-row-menu")
				.click();
			await page.getByTestId("artifact-row-download").click();

			await expect(
				page.getByText("Could not prepare this app for download."),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "Try again", exact: true }),
			).toBeVisible();
		} finally {
			await cleanUpConversation(conversationId);
		}
	});

	// RV-V M-3: History is the only way to an item's versions, and its button exists
	// when the panel can say what changed last. An item opened from the library carried
	// no latest moment, so it had no History button at all.
	test("a Document opened from the library has its History button, and History opens", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const conversationId = `e2e-history-conv-${Date.now()}`;
		const now = new Date();
		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the library History case",
			createdAt: now,
			updatedAt: now,
		});
		const title = `Library history walk ${Date.now()}`;
		const created = await createDocumentArtifact({
			userId: user.id,
			conversationId,
			title,
			markdown: "Book the hotel.",
			author: "user",
			summary: "Seeded for E2E",
		});
		await updateArtifactBody({
			userId: user.id,
			artifactId: created.id,
			conversationId,
			body: "Book the hotel. Late checkout.",
			author: "alfy",
			summary: "Added a late checkout",
		});

		try {
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			await openKnowledgeSection(page, "documents");
			await page
				.locator(".document-row", { hasText: title })
				.locator(".document-open")
				.click();

			const historyButton = page
				.locator('[data-testid="artifact-history-button"]:visible')
				.first();
			await expect(historyButton).toBeVisible({ timeout: 15_000 });
			await expect(historyButton).toHaveAttribute("title", /Changed by Alfy/);
			await historyButton.click();
			const region = page.getByRole("region", {
				name: `History of ${title}`,
			});
			await expect(region.getByRole("option")).toHaveCount(2);
		} finally {
			await db.delete(artifacts).where(eq(artifacts.id, created.id));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	// Ruling 60: the Documents tab's second-tier file-family filter, live only
	// under Files. Real end-to-end pipeline coverage of the actual registry ->
	// store -> route -> UI chain, like the artifact-family case above — no
	// earlier spec seeds this mix of real file types.
	test("the PDF family narrows Files while keeping selected Documents and fits a 390px phone", async ({
		page,
	}) => {
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, TEST_EMAIL));
		const stamp = Date.now();
		const conversationId = `e2e-file-family-conv-${stamp}`;
		const now = new Date();
		const pdfName = `Q1 report ${stamp}.pdf`;
		const docxName = `Meeting notes ${stamp}.docx`;
		const documentArtifactName = `Trip plan ${stamp}`;

		await db.insert(conversations).values({
			id: conversationId,
			userId: user.id,
			title: "Seeded for the file-family e2e case",
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(artifacts).values([
			{
				id: `e2e-ff-pdf-${stamp}`,
				userId: user.id,
				conversationId,
				type: "source_document",
				retrievalClass: "durable",
				name: pdfName,
				mimeType: "application/pdf",
				sizeBytes: 100,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: `e2e-ff-docx-${stamp}`,
				userId: user.id,
				conversationId,
				type: "source_document",
				retrievalClass: "durable",
				name: docxName,
				mimeType:
					"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				sizeBytes: 100,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: `e2e-ff-xlsx-${stamp}`,
				userId: user.id,
				conversationId,
				type: "source_document",
				retrievalClass: "durable",
				name: `Budget ${stamp}.xlsx`,
				mimeType:
					"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
				sizeBytes: 100,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: `e2e-ff-image-${stamp}`,
				userId: user.id,
				conversationId,
				type: "source_document",
				retrievalClass: "durable",
				name: `Photo ${stamp}.png`,
				mimeType: "image/png",
				sizeBytes: 100,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: `e2e-ff-md-${stamp}`,
				userId: user.id,
				conversationId,
				type: "source_document",
				retrievalClass: "durable",
				name: `Ideas ${stamp}.md`,
				mimeType: "text/markdown",
				sizeBytes: 100,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: `e2e-ff-document-${stamp}`,
				userId: user.id,
				conversationId,
				type: "artifact",
				retrievalClass: "durable",
				name: documentArtifactName,
				metadataJson: JSON.stringify({
					artifactType: "document",
					title: documentArtifactName,
				}),
				createdAt: now,
				updatedAt: now,
			},
		]);

		try {
			await page.goto("/knowledge", { waitUntil: "domcontentloaded" });
			await waitForHydration(page);
			await openKnowledgeSection(page, "documents");

			const filter = page.getByTestId("documents-filter");
			await filter.click();
			const files = page.getByTestId("documents-filter-option-uploaded");
			await files.check();
			await expect(page).toHaveURL(/type=uploaded/);

			const families = page.getByTestId("documents-file-family-options");
			await expect(families).toBeVisible();
			await families.getByTestId("documents-file-family-option-pdf").check();
			await expect(page).toHaveURL(/family=pdf/);
			const documentsOption = page.getByTestId(
				"documents-filter-option-document",
			);
			await documentsOption.check();
			await expect(page).toHaveURL(/type=uploaded&type=document/);
			await page.getByRole("button", { name: "Done" }).click();
			await expect(
				page.locator(".document-row", { hasText: pdfName }),
			).toBeVisible();
			await expect(
				page.locator(".document-row", { hasText: docxName }),
			).toHaveCount(0);
			await expect(
				page.locator(".document-row", { hasText: documentArtifactName }),
			).toBeVisible();

			await page.getByRole("button", { name: "Remove filter: Files" }).click();
			await expect(page).not.toHaveURL(/family=/);
			await expect(
				page.locator(".document-row", { hasText: pdfName }),
			).toHaveCount(0);
			await expect(
				page.locator(".document-row", { hasText: documentArtifactName }),
			).toBeVisible();

			await page.setViewportSize({ width: 390, height: 844 });
			await filter.click();
			await files.check();
			await expect(families).toBeVisible();
			const hasHorizontalOverflow = await page.evaluate(
				() =>
					document.documentElement.scrollWidth >
					document.documentElement.clientWidth,
			);
			expect(hasHorizontalOverflow).toBe(false);
		} finally {
			await db
				.delete(artifacts)
				.where(eq(artifacts.conversationId, conversationId));
			await db
				.delete(conversations)
				.where(eq(conversations.id, conversationId));
		}
	});

	test.describe("touch selection", () => {
		test.use({
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: true,
		});

		test("opens one 44px menu and docks the selection bar", async ({
			page,
		}) => {
			const fixture = await seedDocument({
				title: "Select a document on a phone",
			});
			try {
				await page.goto("/knowledge");
				await waitForHydration(page);
				const menu = page.getByRole("button", {
					name: `More for ${fixture.title}`,
				});
				await waitForStableBoundingBox(menu);
				const box = await menu.boundingBox();
				expect(box?.width).toBeGreaterThanOrEqual(44);
				expect(box?.height).toBeGreaterThanOrEqual(44);
				await menu.click();
				await page
					.getByRole("menuitem", { name: "Select", exact: true })
					.click();
				await expect(
					page.getByRole("checkbox", { name: `Select ${fixture.title}` }),
				).toBeChecked();
				const dock = page.getByRole("toolbar", { name: /bulk actions/i });
				await expect(dock).toContainText("1 selected");
				await dock.getByRole("button", { name: "Done selecting" }).click();
				await expect(dock).toBeHidden();
			} finally {
				await cleanUpConversation(fixture.conversationId);
			}
		});
	});
});
