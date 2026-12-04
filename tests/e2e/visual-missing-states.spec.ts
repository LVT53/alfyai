import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	atlasJobs,
	conversations,
	documentExtractionJobs,
	messages,
	users,
} from "../../src/lib/server/db/schema";
import {
	createTourUser,
	markToursSeen,
	openItem,
	panelShell,
} from "./artifact-tours-helpers";
import { login, selectAdministrationSection } from "./helpers";
import {
	deleteReadAloudChat,
	openReadAloudChat,
	startFakeSpeechForSpec,
	stopFakeSpeechForSpec,
} from "./read-aloud-helpers";
import { sameOriginHeader } from "./request-origin";
import { cells, checkState } from "./visual-battery/check";
import { seedDemoPictures, seedDemoVideo } from "./visual-battery/demo-media";
import { serverError } from "./visual-battery/error-response";
import { strings } from "./visual-battery/language-pairs";
import { attachBattery } from "./visual-battery/probes.mjs";

test.describe.configure({ mode: "parallel" });
for (const { width, height, theme, language } of cells)
	test.describe(`missing states ${width} ${language}`, () => {
		const cell = `${width}-${theme}-${language}`;
		test.use({
			viewport: { width, height },
			locale: language,
			colorScheme: theme,
			hasTouch: width < 500,
			reducedMotion: "reduce",
		});
		test.beforeEach(async ({ page }) => {
			await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
		});
		test("server-rendered static fallback", async ({ page }) => {
			await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
			const html = await serverError("fallback", language);
			await page.route("**/login", (route) =>
				route.fulfill({ status: 500, contentType: "text/html", body: html }),
			);
			await attachBattery(page);
			const response = await page.goto("/login");
			expect(response?.status()).toBe(500);
			await expect(page.locator("html")).toHaveAttribute("lang", language);
			await expect(
				page.locator(`.fb-copy[lang="${language}"] h1`),
			).toBeVisible();
			await checkState(page, "pub-static-error", cell);
		});
		test("read aloud in chat and Settings", async ({ page }) => {
			await login(page);
			const original = await (await page.request.get("/api/settings")).json();
			await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
			const fake = await startFakeSpeechForSpec(page, { secondsPerChar: 0.15 });
			let chatId: string | undefined;
			try {
				await page.request.patch("/api/settings/preferences", {
					data: { uiLanguage: language, theme },
				});
				await attachBattery(page);
				const opened = await openReadAloudChat(
					page,
					[
						language === "hu"
							? "Reggel indul a vonat. Délután együtt sétálunk a folyóparton."
							: "The train leaves in the morning. We will walk by the river together.",
					],
					language === "hu" ? "Felolvasás" : "Read aloud",
				);
				chatId = opened.chatId;
				await page.getByTestId("read-aloud-speaker").first().click();
				await expect.poll(() => fake.sessions.length).toBeGreaterThan(0);
				await expect(
					page.locator("[data-read-aloud-player]").first(),
				).toBeVisible();
				await checkState(page, "chat-read-aloud", cell);
				await page.goto("/settings#readaloud");
				const card = page.locator("#readaloud");
				await expect(card.getByRole("combobox").first()).toBeEnabled();
				await card.scrollIntoViewIfNeeded();
				await checkState(page, "set-readaloud", cell);
			} finally {
				if (chatId) await deleteReadAloudChat(page, chatId);
				await page.request.patch("/api/settings/preferences", {
					data: {
						uiLanguage: original.preferences?.uiLanguage ?? "en",
						theme: original.preferences?.theme ?? "system",
					},
				});
				await stopFakeSpeechForSpec(page, fake);
			}
		});

		test("campaign second slide, import action, and image crop", async ({
			page,
		}) => {
			const admin = await createTourUser(language, "admin");
			await markToursSeen(admin);
			await db.update(users).set({ theme }).where(eq(users.id, admin.id));
			await login(page, admin.email, admin.password);
			await attachBattery(page);
			const labels = strings[language];
			const name =
				(language === "hu" ? "Újdonságok a családnak" : "Family update") +
				" " +
				randomUUID().slice(0, 8);
			const created = await page.request.post("/api/admin/campaigns", {
				data: { type: "release_update", name, releaseVersion: "0.0.1" },
			});
			expect(created.ok()).toBe(true);
			const {
				campaign: { id },
			} = await created.json();
			const slides = [1, 2, 3].map((n) => ({
				sortOrder: n,
				layoutType: "standard",
				title: { en: `Family news ${n}`, hu: `Családi hírek ${n}` },
				body: { en: "Demo news", hu: "Bemutató hír" },
				...(n === 3
					? {
							actionLabel: {
								en: "Import chats",
								hu: "Beszélgetések importálása",
							},
							actionDestination: "internal:chatgpt-import",
						}
					: {}),
			}));
			try {
				expect(
					(
						await page.request.patch(`/api/admin/campaigns/${id}`, {
							data: { slides },
						})
					).ok(),
				).toBe(true);
				await page.goto("/admin");
				await selectAdministrationSection(page, "campaigns");
				await page
					.getByTestId("admin-campaign-row")
					.filter({ hasText: name })
					.click();
				await page
					.getByTestId("campaign-asset-desktop")
					.locator('input[type=file][accept="image/*"]')
					.setInputFiles("tests/e2e/visual-battery/photo.png");
				await expect(page.getByRole("dialog")).toBeVisible();
				await checkState(page, "adm-campaign-crop", cell);
				await page.keyboard.press("Escape");
				expect(
					(await page.request.post(`/api/admin/campaigns/${id}/publish`)).ok(),
				).toBe(true);
				await page.goto("/");
				const first = page.getByRole("heading", {
					name: slides[0].title[language],
				});
				if (
					!(await first.waitFor({ state: "visible", timeout: 1800 }).then(
						() => true,
						() => false,
					))
				) {
					if (width < 500) await page.locator(".mobile-sidebar-toggle").click();
					else {
						const expand = page.getByRole("button", {
							name: labels["sidebar.expandSidebar"],
						});
						if (await expand.isVisible()) await expand.click();
					}
					await page
						.getByRole("button", { name: /App version|Alkalmazásverzió/ })
						.click();
				}
				await expect(first).toBeVisible();
				const next = page.getByRole("button", {
					name: labels["campaignModal.next"],
					exact: true,
				});
				await next.click();
				await expect(
					page.getByRole("heading", { name: slides[1].title[language] }),
				).toBeVisible();
				await checkState(page, "shell-campaign-slide-2", cell);
				await next.click();
				await page
					.getByText(slides[2].actionLabel[language], { exact: true })
					.click();
				await expect(
					page.getByRole("dialog", { name: labels["chatgptImport.title"] }),
				).toBeVisible();
				await checkState(page, "set-import", cell);
			} finally {
				await page.request.post(`/api/admin/campaigns/${id}/archive`);
			}
		});
		test("playable video card and panel, Atlas activity, and a failed extraction", async ({
			page,
		}) => {
			const admin = await createTourUser(language, "admin");
			await markToursSeen(admin);
			await db.update(users).set({ theme }).where(eq(users.id, admin.id));
			await login(page, admin.email, admin.password);
			const [pictureChat, videoChat, atlasChat] = [
				randomUUID(),
				randomUUID(),
				randomUUID(),
			];
			await db.insert(conversations).values(
				[pictureChat, videoChat, atlasChat].map((id, index) => ({
					id,
					userId: admin.id,
					title: ["Harbour pictures", "Harbour clip", "Train research"][index],
				})),
			);
			const picture = await seedDemoPictures(admin.id, pictureChat);
			expect(picture.takeIds).toHaveLength(3);
			await seedDemoVideo(admin.id, videoChat);
			await attachBattery(page);
			await page.goto(`/chat/${videoChat}`);
			await expect(page.getByTestId("video-card-stage")).toBeVisible();
			await checkState(page, "chat-video-card", cell);
			await openItem(page, "Slow tide at the harbour");
			await expect(
				panelShell(page).getByTestId("video-body-stage"),
			).toBeVisible();
			await checkState(page, "art-video-panel", cell);
			const reply = randomUUID();
			await db.insert(messages).values({
				id: reply,
				conversationId: atlasChat,
				role: "assistant",
				messageSequence: 1,
				content: "Rail timetable review",
			});
			await db.insert(atlasJobs).values({
				id: randomUUID(),
				userId: admin.id,
				conversationId: atlasChat,
				assistantMessageId: reply,
				action: "create",
				profile: "overview",
				normalizedQueryHash: "train-research",
				clientAtlasTurnId: randomUUID(),
				idempotencyKey: randomUUID(),
				title: "Rail timetable",
				status: "succeeded",
				stage: "render",
				progressPercent: 100,
				progressDetailsJson: "{}",
			});
			await page.goto(`/chat/${atlasChat}`);
			await expect(page.getByTestId("atlas-activity-row")).toBeVisible();
			await checkState(page, "chat-atlas", cell);
			const filename = "Synthetic notes.txt",
				body = "Spring notes";
			const response = await page.request.post("/api/knowledge/upload/raw", {
				headers: {
					...sameOriginHeader(),
					"content-type": "text/plain",
					"x-alfyai-upload-name": encodeURIComponent(filename),
					"x-alfyai-upload-size": String(body.length),
					"x-alfyai-upload-trace-id": randomUUID(),
				},
				data: body,
			});
			expect(response.ok()).toBe(true);
			const upload = await response.json();
			const artifactId =
				upload.artifactId ?? upload.artifact?.id ?? upload.document?.id;
			expect(artifactId).toBeTruthy();
			await db
				.delete(documentExtractionJobs)
				.where(eq(documentExtractionJobs.sourceArtifactId, artifactId));
			await db.insert(documentExtractionJobs).values({
				id: randomUUID(),
				userId: admin.id,
				sourceArtifactId: artifactId,
				intakeRoute: "mineru",
				fileName: filename,
				mimeType: "text/plain",
				status: "failed",
				retryable: true,
				errorCode: "unavailable",
				completedAt: new Date(),
			});
			await page.goto("/knowledge");
			await expect(page.getByTestId("extraction-status").first()).toBeVisible();
			await checkState(page, "kb-extraction", cell);
		});
	});
