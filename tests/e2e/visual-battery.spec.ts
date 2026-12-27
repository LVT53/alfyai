import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	artifacts,
	conversations,
	users,
} from "../../src/lib/server/db/schema";
import * as art from "./artifact-tours-helpers";
import { seedConversationWithContext } from "./context-ring-helpers";
import { e2eBaseUrl, e2eSlot } from "./e2e-env";
import * as helpers from "./helpers";
import { plantMemoryAccount, removeMemoryAccounts } from "./memory-helpers";
import { cells, checkState } from "./visual-battery/check";
import { seedDemoWorkspace } from "./visual-battery/demo-workspace";
import { attachBattery } from "./visual-battery/probes.mjs";

test.describe.configure({ mode: "parallel" });
const text = {
	en: {
		ask: "Ask Alfy",
		note: "Note",
		history: /History|Changed|Created|edited|ago/i,
		download: /Download/,
		auth: "Sign in",
		docs: "Documents",
		memory: "Memory",
		editor: /Notes|Comments/,
		saveNote: /Save/,
		close: /Close/,
	},
	hu: {
		ask: "Alfy megkérdezése",
		note: "Jegyzet",
		history: /Előzmények|módosít|létrehoz|szerkeszt/i,
		download: /Letölt/,
		auth: "Bejelentkezés",
		docs: "Dokumentumok",
		memory: "Memória",
		editor: /Jegyzet|Megjegyzés/,
		saveNote: /Mentés/,
		close: /Bezár/,
	},
};

const groups = {
	shell: /^(public-|guide-|home-|nav-|prefs-|activity-)/,
	administration: /^admin-/,
	files: /^(files-|search-)/,
	chat: /^(chat-|composer-|edge-keyboard)/,
	workspace: /^(document-|board-|edge-board)/,
	notices: /^(notices-|slides-)/,
};
for (const { width, height, language, theme } of cells) {
	for (const motion of ["reduce", "no-preference"] as const)
		test.describe(`visual battery ${width} ${theme} ${language} ${motion}`, () => {
			test.use({
				viewport: { width, height },
				hasTouch: width < 500,
				locale: language,
				colorScheme: theme,
				reducedMotion: motion,
			});
			for (const [group, filter] of Object.entries(groups))
				test(group, async ({ page }) => {
					await page.emulateMedia({
						reducedMotion: motion,
						colorScheme: theme,
					});
					await page.addInitScript(() =>
						sessionStorage.removeItem("alfyai-chat-document-workspace"),
					);
					const suffix = `${width}-${theme}-${language}`;
					const _tr = text[language];
					const mobile = width < 500;
					await page.context().addCookies([
						{
							name: "alfyai-ui-language",
							value: language,
							url: e2eBaseUrl(e2eSlot()),
						},
					]);
					await attachBattery(page);
					const measured = new Set<string>();
					const recordBattery = async (
						target: Page,
						_key: string,
						name: string,
					) => {
						await checkState(target, name, suffix, motion === "no-preference");
						measured.add(name);
					};
					const snap = async (
						name: string,
						operation: () => Promise<unknown>,
						_detail?: string,
					) => {
						if (
							!filter.test(name) ||
							(name === "edge-board-toolbar" && width !== 320)
						)
							return;
						await test.step(name, async () => {
							await operation();
							if (!measured.has(name)) {
								await page.evaluate(() => document.fonts.ready);
								await helpers.waitForMotionToSettle(page);
								await recordBattery(page, name, name);
							}
						});
					};
					let visit = 0;
					const goto = async (route: string) => {
						if (route.startsWith("/chat/"))
							route += `${route.includes("?") ? "&" : "?"}z2_visit=${++visit}`;
						const response = await page.goto(route, {
							waitUntil: "domcontentloaded",
							timeout: 12_000,
						});
						if (
							response &&
							response.status() >= 400 &&
							!route.includes("missing-z2-review-page")
						) {
							throw Error(`${route} returned ${response.status()}`);
						}
						await helpers.waitForHydration(page);
					};
					const ready = (locator: Locator) =>
						locator.waitFor({ state: "visible", timeout: 4300 });
					const click = async (locator: Locator) => {
						const first = locator.filter({ visible: true }).first();
						await ready(first);
						await first.click();
					};
					const id = (name: string) => page.getByTestId(name);
					const expandSidebar = async () => {
						const sidebar = page.locator("aside.transitions-enabled");
						await ready(sidebar);
						const expand = page.getByRole("button", {
							name: /Expand sidebar|Oldalsáv kibontása/,
						});
						if (await expand.isVisible()) await click(expand);
						await ready(
							page.getByRole("button", {
								name: /Collapse sidebar|Oldalsáv összecsukása/,
							}),
						);
						await helpers.waitForMotionToSettle(page);
						await helpers.waitForStableBoundingBox(sidebar);
					};
					const waitForHistory = async () => {
						await ready(
							id("artifact-history").filter({ visible: true }).first(),
						);
						await ready(id("history-option").filter({ visible: true }).first());
					};
					const withinPublic = (route: string) =>
						`${route}${route.includes("?") ? "&" : "?"}lang=${language}`;
					await snap("public-signin", async () => {
						await goto(withinPublic("/login"));
						await ready(page.locator("input[type=password]"));
					});
					await snap("public-about", async () => {
						await goto(withinPublic("/about"));
						await ready(page.locator("h1").first());
					});
					await snap("public-privacy", async () => {
						await goto(withinPublic("/privacy"));
						await ready(page.locator("h1").first());
						if (mobile) {
							const nav = page
								.locator('nav[data-mode="scroll"] button')
								.filter({ visible: true })
								.first();
							if (await nav.isVisible()) await nav.click();
						}
					});

					const admin = await art.createTourUser(language, "admin");
					await art.markToursSeen(admin);
					await db.update(users).set({ theme }).where(eq(users.id, admin.id));
					const login = await page.request.post("/api/auth/login", {
						data: { email: admin.email, password: admin.password },
					});
					expect(login.ok()).toBe(true);
					const f = await seedDemoWorkspace(admin, suffix);
					const room = randomUUID();
					await seedConversationWithContext(room, "Room used · Vienna", {
						percent: 92,
						projectId: f.project,
						userId: admin.id,
					});
					await page.route("**/api/connections/active-capabilities", (route) =>
						route.fulfill({
							json: {
								served: ["calendar"],
								defaultOn: ["calendar"],
								accounts: [],
								connections: [
									{
										id: "review-calendar",
										label: "Google",
										provider: "google",
										accountIdentifier: "review@example.test",
										status: "connected",
										defaultOn: true,
										capabilities: ["calendar"],
									},
								],
							},
						}),
					);
					const chat = `/chat/${f.id}`;
					const shell = () => art.panelShell(page);
					const open = async (title: string) => {
						await goto(chat);
						if (await shell().isVisible()) {
							const known = shell().getByText(title, { exact: true });
							if (await known.isVisible()) return;
							const back = shell()
								.getByRole("button", {
									name: /Back|Vissza|chat's items|beszélgetés elemei/i,
								})
								.filter({ visible: true })
								.first();
							if (await back.isVisible()) await back.click();
						}
						await art.openPanelList(page);
						const rows = art.panelList(page).getByTestId("artifact-row");
						await click(
							rows.filter({ has: page.getByText(title, { exact: true }) }),
						);
						await ready(shell().getByText(title, { exact: true }).first());
						await ready(shell());
					};
					const menuText = (regexp: RegExp) =>
						page.getByRole("menuitem", { name: regexp });
					const documentHistory = async () => {
						await open("Vienna itinerary");
						await click(shell().getByTestId("artifact-history-button"));
						await waitForHistory();
					};
					const selectDocText = async () => {
						await open("Vienna itinerary");
						const line = shell()
							.locator(".document-editor-host")
							.getByText(`Friday: market and ${f.searchWord}.`, {
								exact: true,
							});
						await click(line);
						await line.evaluate((node) => {
							const range = document.createRange();
							range.selectNodeContents(node);
							const selection = window.getSelection();
							if (!selection) throw new Error("Cannot select text");
							selection.removeAllRanges();
							selection.addRange(range);
							document.dispatchEvent(new Event("selectionchange"));
						});
						await ready(page.getByTestId("selection-bubble"));
					};

					await snap(
						"guide-composer",
						async () => {
							await goto("/guide#guide-section-ask");
							const drawing = page
								.locator("#guide-section-ask")
								.getByTestId("drawing-frame");
							await ready(drawing);
							await drawing.scrollIntoViewIfNeeded();
							expect(
								await drawing.evaluate(
									(frame) => frame.scrollWidth - frame.clientWidth,
								),
							).toBeLessThanOrEqual(1);
						},
						"Feature Guide composer drawing in its real frame",
					);
					await snap("home-home", async () => {
						await goto("/");
						if (!mobile) await expandSidebar();
						await ready(id("home-project-card").first());
					});
					await snap("home-cards", async () => {
						await goto("/");
						await ready(id("home-project-card").first());
					});
					await snap("home-incognito", async () => {
						await goto("/");
						await click(id("incognito-arm"));
					});
					await snap("nav-side-nav", async () => {
						await goto(chat);
						if (mobile) await click(page.locator(".mobile-sidebar-toggle"));
						else await expandSidebar();
					});
					await snap(
						"nav-phone-header",
						async () => {
							await goto(chat);
							if (mobile) await click(page.locator("button.header-title"));
							else await ready(id("message-input"));
						},
						mobile
							? "Live phone chat title control"
							: "Desktop counterpart, phone-header control absent by design",
					);
					await snap("nav-project", async () => {
						await goto(`/projects/${f.project}`);
						await ready(id("project-greeting"));
					});
					await snap("prefs-structure", async () => {
						await goto("/settings");
						await ready(id("settings-scroller"));
					});
					await snap("prefs-account", async () => {
						await goto("/settings#account");
						await ready(id("settings-scroller"));
					});
					await snap("prefs-skills", async () => {
						await goto("/settings/skills");
						await ready(page.locator("h1").first());
					});
					await snap("prefs-connections", async () => {
						await goto("/settings#connections");
						await ready(id("settings-scroller"));
					});

					for (const name of [
						"general",
						"models",
						"ai-tasks",
						"integrations",
						"limits",
						"skills",
						"advanced",
						"memory",
						"diagnostics",
						"users",
						"campaigns",
						"overview",
						"by-model",
						"tools",
						"parallel",
						"by-user",
					]) {
						await snap(`admin-${name}`, async () => {
							await goto("/admin");
							if (name !== "general")
								await helpers.selectAdministrationSection(page, name);
							await ready(id("admin-scroller"));
							if (name === "users")
								await expect(
									id("admin-users-pane").getByRole("button", {
										name: /Refresh|Frissítés/,
									}),
								).toBeEnabled();
							if (name === "integrations")
								await expect(
									id("mineru-status-card").getByRole("button"),
								).toBeEnabled();
							if (name === "memory") await ready(id("memory-accounts"));
						});
					}
					// An account in trouble and its dialog, away again before the next state.
					const troubled = plantMemoryAccount(
						language === "hu" ? "Olvasó Próba" : "Trial Reader",
						["learned", "blocking", "waiting", "withdrawn"],
					);
					try {
						await snap("admin-memory-account", async () => {
							await goto("/admin#memory");
							await click(
								page.locator(
									`[data-testid="memory-account-row"][data-user-id="${troubled.userId}"] button`,
								),
							);
							await ready(id("memory-problems"));
						});
					} finally {
						removeMemoryAccounts([troubled.userId]);
					}
					await snap("admin-provider-editor", async () => {
						await goto("/admin");
						await helpers.selectAdministrationSection(page, "models");
						await click(
							page.getByRole("button", {
								name: /Add provider|New provider|Új szolgáltató|Szolgáltató hozzáadása/i,
							}),
						);
						await ready(page.getByRole("dialog"));
					});
					await snap("admin-campaign-editor", async () => {
						const payload = await page.request.post("/api/admin/campaigns", {
							data: { type: "feature_note", name: "Visual review draft" },
						});
						expect(payload.ok()).toBe(true);
						await goto("/admin");
						await helpers.selectAdministrationSection(page, "campaigns");
						await click(
							id("admin-campaign-row").filter({
								hasText: "Visual review draft",
							}),
						);
						await ready(
							page.getByText("Visual review draft", { exact: true }).first(),
						);
					});
					await snap("activity-your-activity", async () => {
						await goto("/settings#activity");
						await click(
							page
								.getByRole("button", { name: /See details|Részletek/i })
								.or(page.getByRole("link", { name: /See details|Részletek/i })),
						);
						await ready(page.locator(".activity-stack"));
					});

					await snap("files-documents", async () => {
						await goto("/knowledge");
						await ready(
							id("knowledge-section-documents")
								.or(page.locator("input[type=search]"))
								.filter({ visible: true })
								.first(),
						);
					});
					await snap("files-file-card", async () => {
						await goto(chat);
						await ready(id("file-production-card").first());
					});
					await snap(
						"files-file-panel",
						async () => {
							await goto("/knowledge");
							const [historicalId, currentId] = f.fileArtifactIds;
							// Recreate the retrieval classifications pinned by the server regression.
							// Set them after the Knowledge loader's own reclassification has settled.
							await db
								.update(artifacts)
								.set({ retrievalClass: "archived_duplicate" })
								.where(eq(artifacts.id, historicalId))
								.run();
							await db
								.update(artifacts)
								.set({ retrievalClass: "durable" })
								.where(eq(artifacts.id, currentId))
								.run();
							await open("Itinerary v2.txt");
							const loaded = page.waitForResponse(
								(response) =>
									response.url().endsWith(`${currentId}/file-history`) &&
									response.status() === 200,
							);
							await click(shell().getByTestId("artifact-history-button"));
							const { versions } = await (await loaded).json();
							expect(versions.map((item: { id: string }) => item.id)).toEqual([
								currentId,
								historicalId,
							]);
							const historical = await page.request.get(
								`/api/knowledge/${historicalId}/file-history`,
							);
							expect(historical.status()).toBe(200);
							expect(
								(await historical.json()).versions.map(
									(item: { id: string }) => item.id,
								),
							).toEqual([currentId, historicalId]);
							expect(
								(
									await db
										.select({ eligibility: artifacts.retrievalClass })
										.from(artifacts)
										.where(eq(artifacts.id, historicalId))
										.get()
								).eligibility,
							).toBe("archived_duplicate");
							await ready(
								shell().getByRole("button", {
									name: /Compare with now|Összehasonlítás/i,
								}),
							);
						},
						"Normal File History opens and the archived duplicate remains accessible within the owned family",
					);
					await snap("files-file-compare", async () => {
						await open("Itinerary v2.txt");
						await click(shell().getByTestId("artifact-history-button"));
						await click(
							shell().getByRole("button", {
								name: /Compare with now|Összehasonlítás/i,
							}),
						);
						await ready(shell().getByRole("table"));
					});
					await snap(
						"files-file-restored",
						async () => {
							await open("Itinerary v2.txt");
							await click(shell().getByTestId("artifact-history-button"));
							await click(
								shell().getByRole("button", {
									name: /Compare with now|Összehasonlítás/i,
								}),
							);
							const post = page.waitForResponse(
								(response) =>
									response.url().endsWith("/file-history") &&
									response.request().method() === "POST",
							);
							await click(
								shell().getByRole("button", {
									name: /Restore this version|Változat visszaállítása/i,
								}),
							);
							const response = await post;
							expect(response.status()).toBe(200);
							const { versions } = await response.json();
							expect(
								versions.map((item: { version: number }) => item.version),
							).toEqual([3, 2, 1]);
							expect(versions[0].restoredFrom).toBe(1);
							expect(versions[0].sourceChatFileId).toBe(
								versions[2].sourceChatFileId,
							);
							await ready(
								id("toast-entry")
									.filter({ hasText: /Restored version|visszaállítva/i })
									.first(),
							);
						},
						"Live generated-file Restore on the disposable file family",
					);
					await snap("files-viewer", async () => {
						await open("Vienna itinerary.pdf");
						await ready(
							shell().getByTestId("pdf-preview").locator("canvas").first(),
						);
					});
					await snap(
						"files-viewer-broken",
						async () => {
							await goto(chat);
							const matcher =
								/\/api\/(?:chat\/files|knowledge)\/[^/]+\/preview/;
							await page.route(matcher, (route) =>
								route.fulfill({ status: 404 }),
							);
							try {
								await open("Vienna itinerary.pdf");
								await ready(
									shell().getByText(
										/Couldn.t open this file|Nem sikerült megnyitni a fájlt/,
									),
								);
							} finally {
								await page.unroute(matcher);
							}
						},
						"Live app error renderer, controlled preview 404",
					);
					await snap("search-search", async () => {
						await goto(chat);
						await page.keyboard.press("ControlOrMeta+k");
						const dialog = page
							.getByRole("dialog")
							.filter({ visible: true })
							.first();
						await ready(dialog);
						await dialog
							.getByRole("searchbox")
							.or(dialog.locator("input"))
							.first()
							.fill(f.searchWord);
						await ready(
							dialog
								.locator(".search-row")
								.getByText("Vienna", { exact: false })
								.first(),
						);
						{
							const sentence = `Friday: market and ${f.searchWord}.`;
							const documentRow = dialog
								.locator(".search-row")
								.filter({ hasText: "Vienna itinerary" })
								.filter({ hasText: sentence })
								.first();
							await expect(
								documentRow
									.locator(".list-snip")
									.filter({ hasText: sentence })
									.first(),
							).toBeVisible();
							await expect(documentRow).not.toContainText("<!--b:");
						}
					});
					await snap(
						"edge-keyboard",
						async () => {
							await goto(chat);
							const composer = id("message-input");
							await composer.focus();
							await page.keyboard.press("ControlOrMeta+k");
							const dialog = page
								.getByRole("dialog")
								.filter({ visible: true })
								.first();
							await ready(dialog);
							await expect(
								mobile ? dialog : dialog.locator("input").first(),
							).toBeFocused();
							await page.keyboard.press("Escape");
							await dialog.waitFor({ state: "hidden" });
							await expect(composer).toBeFocused();
							expect(
								await page.evaluate(
									() => matchMedia("(prefers-reduced-motion: reduce)").matches,
								),
							).toBe(motion === "reduce");
						},
						`Keyboard search, Escape and focus return with ${motion}`,
					);
					await snap("composer-composer", async () => {
						await goto(chat);
						await id("message-input").fill(
							"Shorten the itinerary and keep the opening sentence.",
						);
					});
					await snap("composer-places", async () => {
						await open("Vienna itinerary");
						await ready(shell());
					});
					await snap("composer-tools", async () => {
						await goto(chat);
						await click(id("composer-tools-trigger"));
					});
					await snap(
						"composer-connections",
						async () => {
							await goto("/");
							await click(id("connections-toggle"));
							await ready(id("connections-popover"));
						},
						"Live Connections popover with a controlled connected-calendar account",
					);
					await snap("chat-context", async () => {
						await goto(`/chat/${room}`);
						await click(id("context-usage-ring"));
						await ready(id("context-usage-popover"));
					});
					await snap("chat-model-guide", async () => {
						await goto(chat);
						if (!(await id("model-chip").isVisible()))
							await click(id("composer-tools-trigger"));
						await click(id("model-chip").or(id("model-selector-trigger")));
						await ready(
							page.getByRole("dialog").filter({ visible: true }).first(),
						);
					});
					await snap(
						"chat-drop",
						async () => {
							await goto(chat);
							await page.locator(".chat-page").evaluate((element) => {
								const event = new Event("dragenter", {
									bubbles: true,
									cancelable: true,
								});
								Object.defineProperty(event, "dataTransfer", {
									value: {
										types: ["Files"],
										files: { length: 1 },
										dropEffect: "copy",
										effectAllowed: "all",
									},
								});
								element.dispatchEvent(event);
							});
							await ready(id("drop-zone-overlay"));
						},
						"Live composer drag surface, same controlled browser drag event as its E2E spec",
					);
					await snap(
						"chat-error",
						async () => {
							await goto(chat);
							const route = "**/api/chat/stream";
							await page.route(route, (r) =>
								r.fulfill({
									status: 504,
									json: { error: "Controlled provider timeout" },
								}),
							);
							try {
								await helpers.sendMessage(page, "Show a controlled timeout.");
								await ready(
									page
										.getByRole("button", { name: /Try again|Próbáld újra/i })
										.filter({ visible: true })
										.last(),
								);
							} finally {
								await page.unroute(route);
							}
						},
						"Live inline error surface, controlled stream timeout",
					);
					await snap(
						"chat-popups",
						async () => {
							const popupChat = randomUUID();
							await db
								.insert(conversations)
								.values({
									id: popupChat,
									userId: admin.id,
									title: "Disposable confirmation chat",
								})
								.run();
							await goto(`/chat/${popupChat}`);
							if (mobile) {
								await click(page.locator("button.header-title"));
							} else {
								await expandSidebar();
								const row = page
									.locator(`[data-conversation-id="${popupChat}"]`)
									.filter({ visible: true })
									.first();
								await ready(row);
								await row.hover();
								await click(row.locator("button[aria-haspopup=menu]"));
							}
							await click(menuText(/Delete|Törlés/i));
							await ready(
								page.getByRole("dialog").filter({ visible: true }).first(),
							);
						},
						"Opened an app confirmation for a disposable chat, without confirming",
					);
					await snap("document-ask", async () => {
						await selectDocText();
						await click(
							id("selection-bubble").getByRole("button", {
								name: /Ask Alfy|Alfy/i,
							}),
						);
						await ready(id("composer-passage-quote"));
					});
					await snap(
						"document-landing",
						async () => {
							await open("Vienna itinerary");
							await ready(shell().locator(".change-mark").first());
						},
						"Live Document loading an applied edit and its persisted review state",
					);
					await snap("document-notes", async () => {
						await selectDocText();
						await click(
							id("selection-bubble").getByRole("button", {
								name: /Note|Jegyzet/i,
							}),
						);
						await ready(shell());
					});
					await snap("document-history", documentHistory);
					await snap("board-ask", async () => {
						await open("Vienna board");
						await click(
							shell().getByTestId("canvas-node").filter({ hasText: "Note 3" }),
						);
						await click(shell().getByTestId("canvas-selection-ask"));
						await ready(id("composer-board-quote"));
					});
					await snap("board-notes", async () => {
						await open("Vienna board");
						await click(
							shell().getByTestId("canvas-node").filter({ hasText: "Note 3" }),
						);
						await click(shell().getByTestId("canvas-selection-comment"));
						await ready(id("board-note-composer"));
					});
					await snap(
						"board-landing",
						async () => {
							await open("Vienna board");
							await ready(shell().getByTestId("canvas-alfy-ring").first());
						},
						"Live board restoring a seeded Alfy version and its persisted markings",
					);
					await snap("board-history", async () => {
						await open("Vienna board");
						await click(shell().getByTestId("artifact-history-button"));
						await waitForHistory();
						const preview = id("history-preview").filter({ visible: true });
						if (await preview.count())
							await ready(preview.getByTestId("canvas-node").first());
					});
					await snap(
						"edge-board-toolbar",
						async () => {
							await open("Vienna board");
							const ask = shell().getByTestId("canvas-tool-ask");
							await ready(ask);
							const box = await ask.boundingBox();
							expect(box).toBeTruthy();
							expect(box?.x).toBeGreaterThanOrEqual(0);
							expect(box?.x + box?.width).toBeLessThanOrEqual(width);
							expect(box?.width).toBeGreaterThanOrEqual(44);
							await click(ask);
							await ready(id("composer-board-quote"));
						},
						"Board toolbar Ask Alfy target is fully visible and works on the narrow phone",
					);
					await snap("slides-lightbox", async () => {
						await open("Danube at dusk");
						await click(shell().getByTestId("image-body-enlarge"));
						await ready(id("image-lightbox"));
					});
					await snap("public-errors", async () => {
						await goto("/missing-z2-review-page");
						await ready(page.locator("h1").first());
					});
					await snap(
						"notices-maintenance",
						async () => {
							const route = "**/__z2-maintenance";
							const body = await readFile(
								"deploy/maintenance/index.html",
								"utf8",
							);
							await page.route(route, (r) =>
								r.fulfill({ status: 503, contentType: "text/html", body }),
							);
							try {
								await page.goto("/__z2-maintenance");
								await ready(page.locator(".copy:visible").first());
							} finally {
								await page.unroute(route);
							}
						},
						"Actual deployed maintenance HTML served as a local controlled HTTP 503",
					);
					await snap(
						"notices-popups",
						async () => {
							const route = "**/_app/version.json";
							await page.route(route, (r) =>
								r.fulfill({ json: { version: "visual-fixture-new" } }),
							);
							try {
								await goto(chat);
								await ready(id("server-update-notice"));
							} finally {
								await page.unroute(route);
							}
						},
						"Live update notice, controlled newer client version response",
					);
					await snap(
						"notices-draining",
						async () => {
							await goto(chat);
							await page.request.post("/api/admin/drain", {
								data: { draining: true },
							});
							try {
								await page.evaluate(() =>
									window.dispatchEvent(new Event("focus")),
								);
								await ready(id("server-draining-notice"));
								await recordBattery(
									page,
									`notices-draining-${suffix}`,
									"notices-draining",
								);
							} finally {
								await page.request.post("/api/admin/drain", {
									data: { draining: false },
								});
							}
						},
						"Local disposable server drain fixture",
					);
					const campaign = async (
						type: string,
						name: string,
						slides: unknown[],
						releaseVersion?: string,
					) => {
						const result = await page.request.post("/api/admin/campaigns", {
							data: { type, name, releaseVersion },
						});
						expect(result.ok()).toBe(true);
						const campaignId = (await result.json()).campaign.id;
						try {
							expect(
								(
									await page.request.patch(
										`/api/admin/campaigns/${campaignId}`,
										{
											data: { slides },
										},
									)
								).ok(),
							).toBe(true);
							expect(
								(
									await page.request.post(
										`/api/admin/campaigns/${campaignId}/publish`,
									)
								).ok(),
							).toBe(true);
							return campaignId;
						} catch (error) {
							await page.request.post(
								`/api/admin/campaigns/${campaignId}/archive`,
							);
							throw error;
						}
					};
					const bilingual = (en: string, hu: string) => ({ en, hu });
					await snap(
						"notices-feature-notes",
						async () => {
							const campaignId = await campaign(
								"feature_note",
								"Visual review · feature note",
								[
									{
										layoutType: "standard",
										semanticRole: "feature",
										sortOrder: 1,
										title: bilingual(
											"Read aloud is here",
											"Megérkezett a felolvasás",
										),
										body: bilingual(
											"Alfy can read replies and Documents aloud.",
											"Alfy fel tudja olvasni a válaszokat és a dokumentumokat.",
										),
										actionLabel: bilingual(
											"Open Settings",
											"Beállítások megnyitása",
										),
										actionDestination: "/settings",
									},
								],
							);
							try {
								await goto("/");
								await ready(id("feature-note"));
							} finally {
								await page.request.post(
									`/api/admin/campaigns/${campaignId}/archive`,
								);
							}
						},
						"Published feature-note campaign on the disposable local database",
					);
					await snap(
						"slides-release",
						async () => {
							const campaignId = await campaign(
								"release_update",
								"Visual review · release",
								[
									{
										layoutType: "standard",
										sortOrder: 1,
										title: bilingual(
											"What is new in AlfyAI",
											"Az AlfyAI újdonságai",
										),
										body: bilingual(
											"A fresh layout for the workspace.",
											"Megújult a munkaterület elrendezése.",
										),
									},
								],
								"0.0.1",
							);
							try {
								await goto("/");
								const releaseHeading = page.getByRole("heading", {
									name: /What is new in AlfyAI|Az AlfyAI újdonságai/,
								});
								if (
									!(await releaseHeading
										.waitFor({ state: "visible", timeout: 1800 })
										.then(
											() => true,
											() => false,
										))
								) {
									if (mobile)
										await click(page.locator(".mobile-sidebar-toggle"));
									else await expandSidebar();
									await click(
										page.getByRole("button", {
											name: /App version|Alkalmazásverzió/,
										}),
									);
								}
								await ready(releaseHeading);
							} finally {
								await page.request.post(
									`/api/admin/campaigns/${campaignId}/archive`,
								);
							}
						},
						"Published release on the disposable database, opened using the version badge",
					);
					await snap(
						"slides-slides",
						async () => {
							const campaignId = await campaign(
								"first_run_onboarding",
								"Visual review · welcome",
								[
									{
										layoutType: "setup",
										sortOrder: 1,
										title: bilingual("Set up AlfyAI", "Az AlfyAI beállítása"),
										body: bilingual(
											"Choose your defaults.",
											"Válaszd ki az alapbeállításokat.",
										),
										setupControls: ["ui_language", "theme", "ai_style"],
									},
									{
										layoutType: "standard",
										sortOrder: 2,
										title: bilingual("What Alfy makes", "Mit készít Alfy?"),
										body: bilingual(
											"Create and edit Documents together.",
											"Készítsetek és szerkesszetek együtt dokumentumokat.",
										),
									},
									{
										layoutType: "standard",
										semanticRole: "data_disclosure",
										sortOrder: 3,
										title: bilingual("Your data", "Az adataid"),
										body: bilingual(
											"Your settings control how connected data is used.",
											"A beállításaid szabályozzák a csatolt adatok használatát.",
										),
									},
								],
							);
							const context = await page
								.context()
								.browser()
								?.newContext({
									baseURL: new URL(page.url()).origin,
									viewport: { width, height: mobile ? 844 : 900 },
									reducedMotion: motion,
									colorScheme: theme as "light" | "dark",
									hasTouch: mobile,
									locale: language,
								});
							try {
								const user = await art.createTourUser(language);
								await db
									.update(users)
									.set({ theme })
									.where(eq(users.id, user.id))
									.run();
								const response = await context.request.post("/api/auth/login", {
									data: { email: user.email, password: user.password },
								});
								expect(response.ok()).toBe(true);
								const fresh = await context.newPage();
								await attachBattery(fresh);
								await fresh.goto("/");
								await ready(
									fresh.getByRole("heading", {
										name:
											language === "hu"
												? "Az AlfyAI beállítása"
												: "Set up AlfyAI",
										exact: true,
									}),
								);
								await recordBattery(
									fresh,
									`slides-slides-${suffix}`,
									"slides-slides",
								);
							} finally {
								await context.close();
								await page.request.post(
									`/api/admin/campaigns/${campaignId}/archive`,
								);
							}
						},
						`Fresh-account welcome setup captured in slides-slides-fresh-${suffix}.png`,
					);
					expect(measured.size).toBeGreaterThan(0);
				});
		});
}

test("the calibrated guard catches a newly covered horizontal overflow", async ({
	page,
}) => {
	await attachBattery(page);
	await page.setContent('<main style="width: 200vw">Synthetic overflow</main>');
	const { runBattery } = await import("./visual-battery/probes.mjs");
	const { newFindings } = await import("./visual-battery/calibration.mjs");
	const { flags, counts } = await runBattery(page, {
		stateKey: "guard",
		cell: "1440-light-en",
	});
	expect(counts.errors).toEqual([]);
	expect(newFindings([], "guard", flags, false).map((f) => f.rule)).toContain(
		"R4",
	);
});

test("the baseline cannot hide the eleventh control with failing contrast", async ({
	page,
}) => {
	await attachBattery(page);
	await page.setContent(
		Array.from(
			{ length: 11 },
			(_, i) =>
				`<button id="sample-${i}" style="color:#aaa;background:#fff">Sample ${i}</button>`,
		).join(""),
	);
	const { runBattery } = await import("./visual-battery/probes.mjs");
	const { fingerprint, newFindings } = await import(
		"./visual-battery/calibration.mjs"
	);
	const { flags } = await runBattery(page, {
		stateKey: "guard",
		cell: "1440-light-en",
	});
	const failures = flags.filter((flag) => flag.rule === "R11");
	expect(failures).toHaveLength(11);
	const known = failures
		.slice(0, 10)
		.map((flag) => fingerprint("guard", flag, false));
	expect(newFindings(known, "guard", failures, false)).toEqual([failures[10]]);
});

for (const { width, height, language, theme } of cells)
	test(`normal motion at ${width} when opening and closing Search`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.emulateMedia({
			reducedMotion: "no-preference",
			colorScheme: theme,
		});
		const admin = await art.createTourUser(language, "admin");
		await art.markToursSeen(admin);
		await db.update(users).set({ theme }).where(eq(users.id, admin.id));
		await helpers.login(page, admin.email, admin.password);
		await attachBattery(page);
		await page.keyboard.press("ControlOrMeta+k");
		await expect(page.getByRole("dialog")).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("dialog")).toBeHidden();
		const { runBattery } = await import("./visual-battery/probes.mjs");
		const { newFindings } = await import("./visual-battery/calibration.mjs");
		const { counts, flags } = await runBattery(page, {
			stateKey: "normal-search",
			cell: `${width}-${theme}-${language}`,
		});
		expect(counts.errors).toEqual([]);
		expect(counts.anim.started).toBeGreaterThan(0);
		expect(
			newFindings(
				[],
				"normal-search",
				flags.filter((flag) => flag.rule === "R10"),
				true,
			),
		).toEqual([]);
	});

test("Guide Try it clears the text contrast threshold with keyboard focus and hover", async ({
	page,
}) => {
	await attachBattery(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	const admin = await art.createTourUser("en", "admin");
	await db.update(users).set({ theme: "light" }).where(eq(users.id, admin.id));
	await helpers.login(page, admin.email, admin.password);
	await page.goto("/guide");
	const action = page.locator(".guide-row__action--try").first();
	await action.focus();
	await action.hover();
	await helpers.waitForMotionToSettle(page);
	const { runBattery } = await import("./visual-battery/probes.mjs");
	const result = await runBattery(page, {
		stateKey: "focused-guide-action",
		cell: "1440-light-en",
	});
	expect(result.counts.errors).toEqual([]);
	expect(
		result.flags.filter(
			(flag) =>
				flag.rule === "R11" && flag.selector.includes("guide-row__action--try"),
		),
	).toEqual([]);
});

for (const [screen, scrollerId, stickyClass, stateKey, markup] of [
	[
		"Guide",
		"guide-scroller",
		"guide-band__drawing",
		"guide-scroll~s1",
		'<div data-testid="guide-row"><button>Try it</button></div>',
	],
	[
		"Connections",
		"settings-scroller",
		"section-index",
		"set-scroll~s5",
		'<button data-testid="connections-add-plex">Try it</button>',
	],
]) {
	test(`a pinned ${screen} index can only excuse a row proven reachable outside focus`, async ({
		page,
	}) => {
		await attachBattery(page);
		await page.setContent(`<div data-testid="${scrollerId}" style="height:300px;overflow:auto">
		<div class="${stickyClass}" style="height:110px;position:sticky;top:0;background:white;z-index:1"></div>
		${markup}<div style="height:900px"></div></div>`);
		const row = page.getByRole("button", { name: "Try it" });
		await page.getByTestId(scrollerId).evaluate((el) => {
			el.scrollTop = 90;
		});
		const { runBattery } = await import("./visual-battery/probes.mjs");
		const { newFindings } = await import("./visual-battery/calibration.mjs");
		const blocked = async (stateKey: string) => {
			const result = await runBattery(page, { stateKey, cell: "390-dark-hu" });
			expect(result.counts.errors).toEqual([]);
			const flags = result.flags.filter(
				(flag) => flag.rule === "R5" && flag.text === "Try it",
			);
			expect(flags).toHaveLength(1);
			return newFindings([], stateKey, flags, false);
		};
		expect(await blocked(stateKey)).toHaveLength(0);
		expect(
			await page.getByTestId(scrollerId).evaluate((el) => el.scrollTop),
		).toBe(90);
		expect(await blocked("unrelated-screen")).toHaveLength(1);
		await row.evaluate((el) => el.focus({ preventScroll: true }));
		expect(await blocked(stateKey)).toHaveLength(1);
		await expect(row).toBeFocused();
	});
}

test("Hungarian chrome is checked independently of the reply's own language", async ({
	page,
}) => {
	await attachBattery(page);
	await page.setContent(
		'<article data-testid="assistant-message"><div class="markdown-container"><div class="prose"><span>Next</span></div></div><button id="real-action">Next</button></article>',
	);
	const { runBattery } = await import("./visual-battery/probes.mjs");
	const result = await runBattery(page, {
		stateKey: "guard",
		cell: "390-dark-hu",
	});
	expect(result.counts.errors).toEqual([]);
	expect(
		result.flags
			.filter((flag) => flag.rule === "R13")
			.map((flag) => flag.selector),
	).toEqual(["button#real-action"]);
});
