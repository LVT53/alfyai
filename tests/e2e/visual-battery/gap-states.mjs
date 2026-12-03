import { serverError } from "./error-response";
import { pictureHistoryPrompt } from "./seed";
// The states gaps.mjs captures: one entry per catalog id (catalog.mjs rows with impl=1).
//   add(id, role, run, {only, cells})
//   role : full | empty | tour | memory | out (a throw-away session) | anon (signed out)
//   run(h): h is the helper object of gaps.mjs (page, goto, click, id, T, re, reAny, seed, u, shot, ...).
//           Return "done" when run() took its own pictures with h.shot(); otherwise the runner shoots once.
//   Nothing here confirms a destructive dialog, saves a setting, or leaves data behind that other states read.
export const STATES = {};
const add = (id, as, run, extra = {}) => {
	STATES[id] = { as, run, ...extra };
};
const NIL = "00000000-0000-4000-8000-000000000000";

// ------------------------------------------------------------------------------------------ helpers
async function toolsMenu(h) {
	await h.chat(h.u.vienna.id);
	await h.click(h.id("composer-tools-trigger"));
	await h.menu().catch(() => {});
}
async function openAdminPane(h, id) {
	await h.goto("/admin");
	if (id !== "general") {
		const trigger = h
			.id("admin-scroller")
			.locator("nav[data-mode=switch]")
			.getByRole("button");
		const link = h.id(`admin-section-${id}`);
		await h.ready(trigger.or(link).filter({ visible: true }).first());
		if (await trigger.isVisible().catch(() => false)) await trigger.click();
		await link.click();
		await h.page
			.waitForURL(new RegExp(`#${id}$`), { timeout: 5000 })
			.catch(() => {});
	}
	await h.ready(h.id("admin-scroller"));
	await h.settleAll();
}
async function expandProjects(h) {
	// The Projects section starts collapsed in the phone drawer: open it so its rows exist.
	const expand = h.page.getByRole("button", {
		name: h.reAny("sidebar.expandProjectsSection"),
	});
	if (
		await expand
			.first()
			.isVisible()
			.catch(() => false)
	) {
		await h.click(expand.first());
		await h.sleep(500);
	}
}
async function rowMenu(h, chatId) {
	await h.chat(h.u.vienna.id);
	await h.sidebar();
	const row = h.page
		.locator(`[data-conversation-id="${chatId}"]`)
		.filter({ visible: true })
		.first();
	// The Recent list is cut after a few rows ("Show more"): open it until the row is there.
	for (let i = 0; i < 6 && !(await row.isVisible().catch(() => false)); i++) {
		const more = h.page
			.getByRole("button", { name: h.reAny("sidebar.showMore") })
			.filter({ visible: true })
			.first();
		if (!(await more.isVisible().catch(() => false))) break;
		await h.click(more);
		await h.sleep(400);
	}
	await row.scrollIntoViewIfNeeded();
	await row.hover();
	await h.click(row.locator('button[aria-haspopup="menu"]'), {
		force: h.mobile,
	});
	await h.menu();
	return row;
}
async function openPane(h, title, then) {
	await h.chat(h.u.vienna.id);
	await h.openItem(title);
	if (then) await then();
}
const switchHistory = async (h) => {
	await h.click(h.panelShell().getByTestId("artifact-history-button"));
	await h.ready(h.id("artifact-history").filter({ visible: true }).first());
	await h
		.ready(h.id("history-option").filter({ visible: true }).first())
		.catch(() => {});
};

// ------------------------------------------------------------------------------------------ public
add("pub-login-wrong", "anon", async (h) => {
	await h.goto("/login?notice=login.wrongCredentials");
	await h.ready(h.page.locator("input[type=password]"));
});
add("pub-login-fill", "anon", async (h) => {
	await h.goto("/login?notice=login.pleaseFillAllFields");
	await h.ready(h.page.locator("input[type=password]"));
});
add("pub-login-locked", "anon", async (h) => {
	await h.goto("/login");
	const now = await h.pageNow();
	await h.goto(
		`/login?notice=login.tooManyAttempts&retryAt=${now + 7 * 60_000}`,
	);
	await h.ready(h.page.locator("input[type=password]"));
	await h.sleep(500);
});
add("pub-login-expired", "anon", async (h) => {
	await h.goto("/login?session=expired");
	await h.ready(h.page.locator("input[type=password]"));
});
add("pub-login-restarting", "anon", async (h) => {
	await h.page.route("**/api/auth/login", (route) =>
		route.fulfill({
			status: 503,
			contentType: "text/plain",
			body: "Synthetic gateway restart",
		}),
	);
	await h.goto("/login");
	await h.page
		.locator("input:not([type=hidden]):not([type=checkbox])")
		.first()
		.fill("someone@example.test");
	await h.page.locator("input[type=password]").fill("not-a-real-password");
	await h.click(h.page.locator("button[type=submit]"));
	await h.ready(h.page.getByText(h.re("login.restarting")));
});
add("pub-login-two-step", "anon", async (h) => {
	await h.goto("/login?step=two-step");
	await h.ready(h.page.locator("input").first());
});
add("pub-login-two-step-wrong", "anon", async (h) => {
	await h.goto("/login?step=two-step&notice=login.twoStepWrongCode&tries=2");
	await h.ready(h.page.locator("input").first());
});
add("pub-login-backup", "anon", async (h) => {
	await h.goto("/login?step=backup");
	await h.ready(h.page.locator("input").first());
});
add("pub-about-full", "anon", async (h) => {
	await h.goto("/about");
	await h.ready(h.page.locator("h1").first());
	await h.shot("", { fullPage: true });
	return "done";
});
add("pub-privacy-full", "anon", async (h) => {
	await h.goto("/privacy");
	await h.ready(h.page.locator("h1").first());
	await h.shot("", { fullPage: true });
	return "done";
});
add("pub-404-public", "anon", async (h) => {
	const html = await serverError("public404", h.cell.lang);
	await h.page.route("**/about", (route) =>
		route.fulfill({ status: 404, contentType: "text/html", body: html }),
	);
	await h.goto("/about", { status: true });
	await h.ready(
		h.page.getByRole("heading", { name: h.re("errorPage.notFoundTitle") }),
	);
});
add("pub-chat-missing", "full", async (h) => {
	await h.goto(`/chat/${NIL}`, { status: true });
	await h.sleep(600);
});
add("pub-project-missing", "full", async (h) => {
	await h.goto(`/projects/${NIL}`, { status: true });
	await h.sleep(600);
});

// ------------------------------------------------------------------------------------------ shell
add(
	"shell-sidebar-collapsed",
	"full",
	async (h) => {
		await h.chat(h.u.vienna.id);
		const collapse = h.page.getByRole("button", {
			name: h.reAny("sidebar.collapseSidebar"),
		});
		if (
			await h
				.vis(collapse)
				.isVisible()
				.catch(() => false)
		)
			await h.click(collapse);
		await h.ready(
			h.page.getByRole("button", { name: h.reAny("sidebar.expandSidebar") }),
		);
	},
	{ only: "desktop" },
);
add("shell-sidebar-row-menu", "full", async (h) => {
	await rowMenu(h, h.u.plain[1]);
});
add("shell-sidebar-rename", "full", async (h) => {
	await rowMenu(h, h.u.plain[1]);
	await h.click(h.id("rename-option"));
	await h.ready(h.id("title-input"));
});
add("shell-sidebar-select", "full", async (h) => {
	await rowMenu(h, h.u.plain[1]);
	await h.click(h.id("select-option"));
	await h.ready(h.id("sidebar-selection-bar"));
});
add("shell-sidebar-move-menu", "full", async (h) => {
	await rowMenu(h, h.u.plain[1]);
	await h.click(h.id("select-option"));
	await h.ready(h.id("sidebar-selection-bar"));
	await h
		.click(h.id("conversation-select-checkbox"), { force: true })
		.catch(() => {});
	await h.click(h.id("selection-move"));
	await h.menu();
});
add("shell-sidebar-project-menu", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.sidebar();
	await expandProjects(h);
	const row = h.page
		.locator(`[data-project-id="${h.u.projects[0]}"]`)
		.filter({ visible: true })
		.first();
	await row.scrollIntoViewIfNeeded();
	await row.hover();
	await h.click(row.locator('button[aria-haspopup="menu"]'), {
		force: h.mobile,
	});
	await h.menu();
});
add("shell-sidebar-project-delete", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.sidebar();
	await expandProjects(h);
	const row = h.page
		.locator(`[data-project-id="${h.u.projects[0]}"]`)
		.filter({ visible: true })
		.first();
	await row.scrollIntoViewIfNeeded();
	await row.hover();
	await h.click(row.locator('button[aria-haspopup="menu"]'), {
		force: h.mobile,
	});
	await h.menu();
	await h.click(
		h.page.getByRole("menuitem", { name: h.reAny("sidebar.delete") }),
	);
	await h.dialog();
});
add("shell-sidebar-empty", "empty", async (h) => {
	await h.goto("/");
	await h.sidebar();
});
add("shell-account-menu", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.sidebar();
	await h.click(
		h.page.getByRole("button", { name: h.re("sidebar.accountMenu") }),
	);
	await h.menu();
});
add("shell-logout-confirm", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.sidebar();
	await h.click(
		h.page.getByRole("button", { name: h.re("sidebar.accountMenu") }),
	);
	await h.menu();
	await h.click(h.page.getByRole("menuitem", { name: h.re("sidebar.logout") }));
	await h.dialog();
});
add(
	"shell-header-menu",
	"full",
	async (h) => {
		await h.chat(h.u.plain[0]);
		await h.click(
			h.page.getByRole("button", { name: h.re("header.chatMenu") }),
		);
		await h.menu();
	},
	{ only: "phone" },
);
add("shell-incognito-chat", "full", async (h) => {
	await h.goto("/");
	await h.click(h.id(h.mobile ? "incognito-arm-phone" : "incognito-arm"));

	await h.ready(h.id("message-input"));
	await h.sendMessage("A private question about the weekend plan.");
	await h.page.waitForURL(/\/chat\//, { timeout: 15000 });
	await h.ready(h.id("message-input"));
	await h.ready(
		h.id("assistant-message").last().locator(".markdown-container .prose"),
	);
	await h.id("stop-button").waitFor({ state: "hidden" });
	await h.readLatestReply();
});
add("shell-search-empty", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.page.keyboard.press("ControlOrMeta+k");
	await h.dialog();
	await h.sleep(500);
});
add("shell-search-none", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.page.keyboard.press("ControlOrMeta+k");
	const dialog = await h.dialog();
	await dialog.locator("input").first().fill("zzqqxx nothing matches this");
	await h.sleep(1500);
});
add("shell-toast-error", "full", async (h) => {
	await h.page.route(/\/api\/conversations\/[^/]+$/, (route) =>
		route.request().method() === "PATCH"
			? route.fulfill({
					status: 500,
					contentType: "application/json",
					body: JSON.stringify({ error: "Controlled failure" }),
				})
			: route.continue(),
	);
	await rowMenu(h, h.u.plain[2]);
	await h.click(h.id("pin-option"));
	await h.ready(h.id("toast-entry"), 8000);
});
add("shell-signed-out", "out", async (h) => {
	const [landingNote] = await Promise.all([
		h.page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === "/api/campaigns/feature-note",
		),
		h.goto("/"),
	]);
	if (!landingNote.ok())
		throw new Error(
			`The signed-in landing check returned ${landingNote.status()}`,
		);
	await h.context.addCookies([
		{
			name: "session",
			value: "expired-session-token-for-e2e",
			url: h.page.url(),
		},
	]);
	const [search] = await Promise.all([
		h.page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === "/api/workspace-search",
		),
		h.page.keyboard.press("ControlOrMeta+k"),
	]);
	if (search.status() !== 401)
		throw new Error(`The expired search returned ${search.status()}`);
	await h.ready(h.id("session-expired-notice"), 15000);
});

// ------------------------------------------------------------------------------------------ home
add("home-empty", "empty", async (h) => {
	await h.goto("/");
	await h.sleep(800);
});

// ------------------------------------------------------------------------------------------ chat
add("chat-empty", "full", async (h) => {
	const created = await h.api("POST", "/api/conversations", {});
	if (!created.json?.id)
		throw new Error(`create conversation -> ${created.status}`);
	await h.chat(created.json.id);
});
add("chat-long-thread", "full", async (h) => {
	await h.chat(h.u.long);
	await h.sleep(800);
	const trigger = h
		.id("jump-rail-trigger")
		.or(h.id("conversation-jump-rail"))
		.filter({ visible: true })
		.first();
	if (await trigger.isVisible().catch(() => false))
		await trigger.click().catch(() => {});
	await h.sleep(600);
});
add("chat-rich-markdown", "full", async (h) => {
	await h.chat(h.u.rich);
	await h.ready(h.page.locator("table").first());
	await h.sleep(2500);
});
add("chat-message-actions", "full", async (h) => {
	await h.chat(h.u.plain[0]);
	const message = h.page.locator(`[data-message-id="${h.u.plain[0]}-2"]`);
	await h.ready(message);
	await message.hover();
	await h.sleep(500);
});
add("chat-user-edit", "full", async (h) => {
	await h.chat(h.u.plain[0]);
	const message = h.page.locator(`[data-message-id="${h.u.plain[0]}-1"]`);
	await h.ready(message);
	await message.hover();
	await h.click(
		h.page.getByRole("button", { name: h.re("messageBubble.editMessage") }),
	);
	await h.ready(h.id("composer-edit-strip"));
});
add("chat-fork-marker", "full", async (h) => {
	if (!h.u.fork) h.skip("no fork was seeded");
	await h.chat(h.u.fork);
	await h.ready(h.id("fork-boundary-marker"));
});
const liveTurn =
	(marker, waitFor, suffix = "") =>
	async (h) => {
		const created = await h.api("POST", "/api/conversations", {});
		await h.chat(created.json.id);
		await h.sendMessage((h.fixtures[marker] ?? marker) + suffix);
		await waitFor(h);
		await h.sleep(800);
	};
add(
	"chat-ask-card",
	"full",
	liveTurn(
		"AI_SMOKE_ASK_MARKER",
		(h) => h.ready(h.id("ask-card"), 25000),
		" ask:one",
	),
);
add(
	"chat-skill-draft",
	"full",
	liveTurn("AI_SMOKE_SKILL_DRAFT_MARKER", (h) =>
		h.ready(
			h.page
				.getByText(
					h.fixtures.AI_SMOKE_SKILL_DRAFT_NAME ?? "Weekly status digest",
				)
				.first(),
			25000,
		),
	),
);
add(
	"chat-instruction-suggestion",
	"full",
	liveTurn("AI_SMOKE_STANDING_INSTRUCTION_MARKER", async (h) => {
		await h.ready(h.id("instruction-suggestion"), 25000);
		await h.ready(h.id("send-button"));
	}),
);

// ------------------------------------------------------------------------------------------ composer
add("comp-style-submenu", "full", async (h) => {
	await toolsMenu(h);
	await h.click(h.id("composer-menu-style"));
	await h.sleep(500);
});
add("comp-attach", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	const toggle = h.id("attach-toggle");
	if (!h.mobile) {
		const chooser = h.page.waitForEvent("filechooser");
		await h.click(toggle);
		await (await chooser).setFiles({
			name: "Synthetic notes.txt",
			mimeType: "text/plain",
			buffer: Buffer.from("Synthetic notes"),
		});
		await h.ready(
			h.page.getByText("Synthetic notes.txt", { exact: true }).first(),
		);
	} else {
		if (await toggle.isVisible()) await toggle.click();
		else {
			await h.click(h.id("composer-tools-trigger"));
			await h.click(h.id("composer-menu-attach"));
		}
		await h.ready(h.id("attachment-picker"));
	}
});
add("comp-skills-picker", "full", async (h) => {
	await toolsMenu(h);
	await h.click(h.id("composer-menu-skills"));
	await h.ready(h.id("skills-picker"));
});
add("comp-library-picker", "full", async (h) => {
	await toolsMenu(h);
	await h.click(h.id("composer-menu-library"));
	await h.dialog();
	await h.sleep(600);
});
// An attachment is uploaded to the account's Knowledge Base and stays a draft attachment of the chat, so a state that attaches
// must delete the upload when it is done and runs last (`last: true`): the next state would otherwise show the chip.
async function withUpload(h, file, run) {
	const uploaded = h.page.waitForResponse(
		(r) =>
			r.request().method() === "POST" &&
			r.url().endsWith("/api/knowledge/upload/raw"),
		{ timeout: 20000 },
	);
	await h.page.locator('input[type="file"]').first().setInputFiles(file);
	const response = await uploaded;
	const artifactId = (await response.json().catch(() => ({})))?.artifact?.id;
	try {
		await run();
	} finally {
		if (artifactId)
			await h.api("DELETE", `/api/knowledge/${artifactId}`).catch(() => {});
	}
}
add(
	"comp-chip",
	"full",
	async (h) => {
		await h.chat(h.u.vienna.id);
		await withUpload(
			h,
			{
				name: "weekend-notes.txt",
				mimeType: "text/plain",
				buffer: Buffer.from(
					"Notes for the Vienna weekend: market on Friday, park on Saturday.",
				),
			},
			async () => {
				await h.sleep(2500);
				await h.shot("");
			},
		);
		return "done";
	},
	{ last: true },
);
add("comp-over-length", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.id("message-input").fill("word ".repeat(14000));
	await h.sleep(900);
});
add("comp-slash", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.id("message-input").fill("/");
	await h.sleep(900);
});

// ------------------------------------------------------------------------------------------ artifacts
add("art-panel-list", "full", async (h) => {
	await h.chat(h.u.vienna.id);
	await h.openList();
	await h.settleAll();
});
add("art-panel-empty", "empty", async (h) => {
	const created = await h.api("POST", "/api/conversations", {});
	await h.chat(created.json.id);
	const count = h.id(
		h.mobile ? "artifact-count-button-compact" : "artifact-count-button",
	);
	if (await count.isVisible().catch(() => false)) await count.click();
	await h.sleep(700);
});
add("art-document-download", "full", async (h) => {
	await openPane(h, "Vienna itinerary");
	await h.click(h.panelShell().getByTestId("artifact-download-button"));
	await h.sleep(700);
});
add("art-document-delete", "full", async (h) => {
	await openPane(h, "Vienna itinerary");
	await h.click(h.panelShell().getByTestId("artifact-delete-button"));
	await h.sleep(700);
});
add("art-document-change", "full", async (h) => {
	await openPane(h, "Vienna itinerary");
	await h.click(h.panelShell().locator(".change-mark"));
	await h.sleep(700);
});
add("art-document-comments", "full", async (h) => {
	await openPane(h, "Vienna itinerary");
	await h.click(h.panelShell().getByTestId("artifact-comments-button"));
	await h.sleep(700);
});
add("art-app", "full", async (h) => {
	await openPane(h, "Tip calculator");
	await h
		.ready(h.panelShell().locator("iframe").first(), 10000)
		.catch(() => {});
	await h.sleep(1500);
});
add("art-app-history", "full", async (h) => {
	await openPane(h, "Tip calculator", () => switchHistory(h));
});
add("art-canvas-insert", "full", async (h) => {
	await openPane(h, "Vienna board");
	await h.click(h.panelShell().getByTestId("canvas-insert-button"));
	await h.sleep(600);
});
add("art-canvas-draw", "full", async (h) => {
	await openPane(h, "Vienna board");
	await h.click(h.panelShell().getByTestId("canvas-tool-draw"));
	await h.ready(h.id("canvas-draw-tray"));
});
add("art-canvas-download", "full", async (h) => {
	await openPane(h, "Vienna board");
	await h.click(h.panelShell().getByTestId("artifact-download-button"));
	await h.sleep(700);
});
add("art-image-panel", "full", async (h) => {
	await openPane(h, "Danube at dusk");
	await h.ready(h.id("image-body"), 10000).catch(() => {});
	await h.sleep(800);
});
add("art-image-history", "full", async (h) => {
	await openPane(h, "Danube at dusk", () => switchHistory(h));
	const moment = h.id("history-option").filter({ visible: true }).last();
	await h.ready(moment);
	await h.shot("");
	await h.click(moment);
	await h.ready(h.id("image-version-frame-box"));
	const trigger = h.id("image-version-prompt");
	await h.click(trigger);
	const dialog = h.page
		.getByRole("dialog")
		.filter({ hasText: pictureHistoryPrompt })
		.last();
	await h.ready(dialog.getByText(pictureHistoryPrompt, { exact: true }));
	await h.shot("prompt");
	await h.page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	return "done";
});
add("art-file-text", "full", async (h) => {
	await openPane(h, "Itinerary v1.txt");
	await h.sleep(1200);
});
add("art-file-menu", "full", async (h) => {
	await openPane(h, "Vienna itinerary.pdf");
	await h.click(h.panelShell().getByTestId("file-options-button"));
	await h.menu().catch(() => {});
});
for (const [kind, title] of [
	["document", "Vienna itinerary"],
	["app", "Tip calculator"],
	["canvas", "Vienna board"],
	["image", "Danube at dusk"],
]) {
	add(`art-tour-${kind}`, "tour", async (h) => {
		await h.chat(h.u.chat.id);
		await h.openItem(title);
		await h.ready(h.id("artifact-tour"), 12000);
	});
}

// ------------------------------------------------------------------------------------------ knowledge
add("kb-empty", "empty", async (h) => {
	await h.goto("/knowledge");
	await h.ready(h.id("knowledge-scroller"));
	await h.sleep(800);
});
add(
	"kb-grid",
	"full",
	async (h) => {
		// The List / Table density options live on the wide layout only; a phone has the section index instead.
		await h.goto("/knowledge");
		await h.ready(h.id("knowledge-scroller"));
		const table = h.vis(
			h.page.getByRole("button", { name: h.re("knowledge.tableView") }),
		);
		await table
			.waitFor({ state: "visible", timeout: 4000 })
			.catch(() => h.skip("no Table option at this width"));
		await h.click(table);
		await h.sleep(700);
	},
	{ only: "desktop" },
);
// The section index sheet: the phone's way to move between sections of Knowledge, Settings, Administration and the privacy policy.
for (const [id, as, path, scroller] of [
	["kb-section-index", "full", "/knowledge", "knowledge-scroller"],
	["set-section-index", "full", "/settings", "settings-scroller"],
	["adm-section-index", "full", "/admin", "admin-scroller"],
	["pub-privacy-section-index", "anon", "/privacy", null],
]) {
	add(
		id,
		as,
		async (h) => {
			await h.goto(path);
			await h.ready(scroller ? h.id(scroller) : h.page.locator("h1").first());
			await h.sleep(800);
			await h.click(
				h.page
					.locator(".section-index-current")
					.filter({ visible: true })
					.first(),
			);
			await h.dialog();
			await h.sleep(500);
		},
		{ only: "phone" },
	);
}
add("kb-filter", "full", async (h) => {
	await h.goto("/knowledge");
	await h.ready(h.id("knowledge-scroller"));
	await h.click(h.id("documents-filter"));
	await h.sleep(600);
});
add("kb-row-menu", "full", async (h) => {
	await h.goto("/knowledge");
	await h.ready(h.id("knowledge-scroller"));
	await h.click(h.id("knowledge-row-menu"));
	await h.menu();
});
add("kb-bulk", "full", async (h) => {
	await h.goto("/knowledge");
	await h.ready(h.id("knowledge-scroller"));
	await h.click(h.id("knowledge-row-menu"));
	await h.menu();
	await h.click(
		h.page.getByRole("menuitem", { name: h.re("knowledge.select") }),
	);
	await h.sleep(800);
});
add(
	"kb-drop",
	"full",
	async (h) => {
		await h.goto("/knowledge");
		await h.ready(h.id("knowledge-scroller"));
		const target = h.page.locator(".documents-list-wrapper");
		await h.ready(target);
		const dataTransfer = await h.page.evaluateHandle(() => {
			const data = new DataTransfer();
			data.items.add(new File(["demo"], "demo.txt", { type: "text/plain" }));
			return data;
		});
		await target.dispatchEvent("dragenter", { dataTransfer });
		await h.ready(h.id("drop-zone-overlay"));
	},
	{ only: "desktop" },
);
// Memory: the same browser-contract fixtures tests/e2e/memory-replacement.spec.ts uses.
const MEMORY_REF = {
	scope: { kind: "personal" },
	generation: "g1",
	rowId: "kayak",
};
const MEMORY_ROW = {
	ref: MEMORY_REF,
	text: "You own a green touring kayak and a white racing kayak.",
	updatedAt: "2026-11-18T09:00:00Z",
	sourceCount: 1,
};
const MEMORY_PAGE = {
	authority: "hindsight",
	scope: MEMORY_REF.scope,
	generation: "g1",
	rows: [MEMORY_ROW],
	nextCursor: null,
	total: 1,
	status: "ready",
};
const MEMORY_DETAIL = {
	row: MEMORY_ROW,
	sources: [
		{
			id: "source",
			conversationId: "fixture-chat",
			messageId: "fixture-message",
			title: "Kayak setup",
			quote: "My touring kayak is green. My racing kayak is white.",
			assertedAt: MEMORY_ROW.updatedAt,
			available: true,
		},
	],
	versions: [
		{ text: "A yellow touring kayak.", changedAt: "2026-11-16T09:00:00Z" },
	],
	canEdit: true,
	canRemove: true,
};
async function memoryList(h) {
	await h.page.route("**/api/knowledge/memory?*", (route) =>
		route.fulfill({ json: MEMORY_PAGE }),
	);
	await h.page.route("**/api/knowledge/memory/kayak?*", (route) =>
		route.fulfill({ json: MEMORY_DETAIL }),
	);
	await h.goto("/knowledge?tab=memory");
	await h.ready(h.id("memory-list"), 12000);
}
const openMemoryRow = async (h) => {
	await memoryList(h);
	await h.click(h.page.getByRole("button", { name: /kayak|kajak/i }));
	await h.ready(h.id("memory-detail"));
};
add("kb-memory-list", "memory", memoryList);
add("kb-memory-detail", "memory", openMemoryRow);
add("kb-memory-editor", "memory", async (h) => {
	await openMemoryRow(h);
	await h.click(
		h
			.id("memory-detail")
			.getByRole("button", { name: h.reAny("memoryNew.edit") }),
	);
	await h.sleep(700);
});
add("kb-memory-remove", "memory", async (h) => {
	await openMemoryRow(h);
	await h.click(h.page.getByRole("button", { name: h.re("memoryNew.remove") }));
	await h.sleep(900);
});

// ------------------------------------------------------------------------------------------ projects
add("proj-empty", "full", async (h) => {
	await h.goto(`/projects/${h.u.projects[2]}`);
	await h.ready(h.id("project-greeting"));
});
add("proj-menu", "full", async (h) => {
	await h.goto(`/projects/${h.u.project}`);
	await h.ready(h.id("project-greeting"));
	await h.click(h.page.getByRole("button", { name: h.re("projects.options") }));
	await h.menu();
});
add("proj-files", "full", async (h) => {
	await h.goto(`/projects/${h.u.project}`);
	await h.click(h.id("project-files-button"));
	await h.dialog();
	await h.sleep(700);
});
add("proj-files-empty", "full", async (h) => {
	await h.goto(`/projects/${h.u.projects[2]}`);
	await h.click(h.id("project-files-button"));
	await h.ready(h.id("project-files-empty"));
});
add("proj-files-loading", "full", async (h) => {
	await h.page.route(/\/api\/projects\/[^/]+\/knowledge/, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 20000));
		await route.continue().catch(() => {});
	});
	await h.goto(`/projects/${h.u.project}`);
	await h.click(h.id("project-files-button"));
	await h.ready(h.id("project-files-loading"));
});
add("proj-files-error", "full", async (h) => {
	await h.page.route(/\/api\/projects\/[^/]+\/knowledge/, (route) =>
		route.request().method() === "GET"
			? route.fulfill({
					status: 500,
					contentType: "application/json",
					body: JSON.stringify({ error: "Controlled failure" }),
				})
			: route.continue(),
	);
	await h.goto(`/projects/${h.u.project}`);
	await h.click(h.id("project-files-button"));
	await h.ready(h.id("project-files-error"));
});
add("proj-add-library", "full", async (h) => {
	await h.goto(`/projects/${h.u.projects[2]}`);
	await h.click(h.id("project-files-button"));
	await h.dialog();
	await h.click(
		h.page.getByRole("button", {
			name: h.reAny("projects.filesAddFromLibrary"),
		}),
	);
	await h.ready(h.id("add-from-library-search"));
	await h.sleep(500);
});
add("proj-instructions", "full", async (h) => {
	await h.goto(`/projects/${h.u.project}`);
	await h.click(h.id("project-instructions-button"));
	await h.dialog();
});

// ------------------------------------------------------------------------------------------ settings
for (const [id, anchor] of [
	["set-preferences", "preferences"],
	["set-assistant", "assistant"],
	["set-activity-section", "activity"],
	["set-privacy", "privacy"],
]) {
	add(id, "full", async (h) => {
		await h.goto(`/settings#${anchor}`);
		await h.ready(h.id("settings-scroller"));
		await h.page.waitForLoadState("load");
		await h.page.evaluate(() => document.fonts.ready);
		await h.page.waitForFunction((anchor) => {
			const root = document.querySelector('[data-testid="settings-scroller"]');
			const heading = document.querySelector(`[data-section="${anchor}"] h2`);
			if (!heading || !root) return false;
			const rect = heading.getBoundingClientRect();
			const x = rect.left + rect.width / 2;
			const y = rect.top + rect.height / 2;
			return heading.contains(document.elementFromPoint(x, y));
		}, anchor);
	});
}
add("set-scroll", "full", async (h) => {
	await h.goto("/settings");
	await h.ready(h.id("settings-scroller"));
	await h.sleep(1000);
	await h.scrollSteps('[data-testid="settings-scroller"]', 6);
});
add("set-instructions", "full", async (h) => {
	await h.goto("/settings#assistant");
	await h.click(h.id("personal-instructions-open"));
	await h.dialog();
});
add("set-picture", "full", async (h) => {
	await h.goto("/settings#account");
	await h.click(
		h.page.getByRole("button", { name: h.re("account.changePhoto") }),
	);
	await h.dialog();
	await h.sleep(500);
});
for (const [id, key] of [
	["set-privacy-archive", "settings_downloadMyData"],
	["set-privacy-memory", "settings_clearMemoryAndKnowledge"],
	["set-privacy-workspace", "settings_clearWorkspaceData"],
	["set-privacy-delete", "settings_deleteAccountPrivacy"],
]) {
	add(id, "full", async (h) => {
		await h.goto("/settings#privacy");
		await h.ready(h.id("settings-scroller"));
		await h.click(h.page.getByRole("button", { name: h.re(key) }));
		await h.dialog();
	});
}
add("set-twostep", "full", async (h) => {
	await h.goto("/settings#account");
	await h.click(
		h.page.getByRole("button", { name: h.re("profileTab.twoStepTurnOn") }),
	);
	await h.ready(h.id("two-step-setup-step"), 12000);
});
add("set-password-error", "full", async (h) => {
	await h.goto("/settings#account");
	await h.click(
		h.page
			.getByRole("button", { name: /password|jelsz/i })
			.filter({ hasNotText: /show|hide|mutat|elrejt/i }),
	);
	await h.dialog();
	await h.click(
		h.page.locator('button[type="submit"]').filter({ visible: true }).last(),
	);
	await h.sleep(800);
});
add("set-connect-wizard", "full", async (h) => {
	await h.goto("/settings#connections");
	await h.ready(h.id("settings-scroller"));
	await h.click(h.page.locator("#connections button", { hasText: "Google" }));
	await h.dialog();
});
add("set-connections-loading", "full", async (h) => {
	await h.page.route("**/api/connections", async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 20000));
		await route.continue().catch(() => {});
	});
	await h.goto("/settings#connections");
	await h.ready(h.id("settings-scroller"));
	await h.sleep(1500);
});
add("set-connections-error", "full", async (h) => {
	await h.page.route("**/api/connections", (route) =>
		route.fulfill({
			status: 500,
			contentType: "application/json",
			body: JSON.stringify({ error: "Controlled failure" }),
		}),
	);
	await h.goto("/settings#connections");
	await h.ready(h.id("settings-scroller"));
	await h.sleep(1500);
});
add("set-skills-new", "full", async (h) => {
	await h.goto("/settings/skills");
	await h.click(h.page.getByRole("button", { name: h.re("skills.newSkill") }));
	await h.dialog();
});
add("set-skills-empty", "empty", async (h) => {
	await h.goto("/settings/skills");
	await h.sleep(900);
});
add("set-activity-error", "full", async (h) => {
	await h.page.route(/\/api\/analytics(\?|$)/, (route) =>
		route.fulfill({
			status: 500,
			contentType: "application/json",
			body: JSON.stringify({ error: "Controlled failure" }),
		}),
	);
	await h.goto("/settings#activity");
	await h.ready(h.id("activity-error"), 10000);
});

// ------------------------------------------------------------------------------------------ administration
for (const pane of [
	"general",
	"models",
	"ai-tasks",
	"integrations",
	"limits",
	"advanced",
	"diagnostics",
]) {
	add(`adm-scroll-${pane}`, "full", async (h) => {
		await openAdminPane(h, pane);
		await h.scrollSteps(
			'[data-testid="admin-scroller"]',
			3,
			pane === "advanced" ? "input[id^=adv-]:enabled" : undefined,
		);
	});
}
add("adm-search", "full", async (h) => {
	await openAdminPane(h, "general");
	const input = h
		.id("system-search")
		.locator("input")
		.or(h.page.locator("input[type=search]"))
		.filter({ visible: true })
		.first();
	await input.fill("model");
	await h.sleep(900);
});
add("adm-save-bar", "full", async (h) => {
	await openAdminPane(h, "general");
	await h.click(h.id("admin-scroller").getByRole("switch"));
	await h.ready(h.id("system-save-bar"), 5000);
});
add("adm-leave-guard", "full", async (h) => {
	await openAdminPane(h, "general");
	await h.click(h.id("admin-scroller").getByRole("switch"));
	await h.ready(h.id("system-save-bar"), 5000);
	if (h.mobile) await h.sidebar();
	await h.click(h.page.getByRole("button", { name: h.re("sidebar.guide") }));
	await h.dialog();
});
add("adm-provider-edit", "full", async (h) => {
	await openAdminPane(h, "models");
	await h.click(h.page.locator('[data-testid^="provider-menu-"]').last());
	await h.click(
		h.page.getByRole("menuitem", {
			name: h.reAny("admin.editProvider", "common.edit"),
		}),
	);
	await h.dialog();
});
add("adm-model-form", "full", async (h) => {
	await openAdminPane(h, "models");
	await h.click(h.page.locator('[data-testid^="provider-models-"]').last());
	await h.sleep(800);
	await h.click(
		h.page
			.getByRole("button", { name: /edit|szerkeszt|configure|beállít/i })
			.filter({ hasNotText: /provider|szolgáltató/i })
			.last(),
	);
	await h.dialog();
});
add("adm-user-create", "full", async (h) => {
	await openAdminPane(h, "users");
	await h.click(h.page.getByRole("button", { name: h.re("admin.createUser") }));
	await h.dialog();
});
add("adm-user-detail", "full", async (h) => {
	await openAdminPane(h, "users");
	await h.click(h.page.getByRole("button", { name: /Gaps/ }));
	await h.ready(h.id("admin-user-detail"));
});
add("adm-skill-dialog", "full", async (h) => {
	await openAdminPane(h, "skills");
	await h.click(
		h.page.getByRole("button", { name: h.re("admin.system.skills.new") }),
	);
	await h.dialog();
});
const draftCampaign = async (h) => {
	const made = await h.api("POST", "/api/admin/campaigns", {
		type: "feature_note",
		name: `Gaps draft ${h.cell.key}`,
	});
	if (made.status >= 400) throw new Error(`create campaign -> ${made.status}`);
	await openAdminPane(h, "campaigns");
};
add("adm-campaign-menu", "full", async (h) => {
	await draftCampaign(h);
	await h.click(
		h.id("admin-campaign-row").filter({ hasText: `Gaps draft ${h.cell.key}` }),
	);
	await h.click(h.id("campaign-menu"));
	await h.menu();
});
add("adm-campaign-slide-options", "full", async (h) => {
	await draftCampaign(h);
	await h.click(
		h.id("admin-campaign-row").filter({ hasText: `Gaps draft ${h.cell.key}` }),
	);
	await h.click(h.id("campaign-slide-menu"));
	await h.menu();
});
add("adm-period-menu", "full", async (h) => {
	await openAdminPane(h, "overview");
	await h.click(
		h.id("admin-scroller").locator("button", { hasText: /month|hónap/i }),
	);
	await h.sleep(800);
});

// ------------------------------------------------------------------------------------------ feature guide
add("guide-top", "full", async (h) => {
	await h.goto("/guide");
	await h.ready(h.id("guide-page"));
	await h.sleep(600);
});
for (const [id, section] of [
	["guide-make", "make"],
	["guide-knows-you", "knowsYou"],
	["guide-organized", "organized"],
	["guide-your-things", "yourThings"],
	["guide-account", "account"],
]) {
	add(id, "full", async (h) => {
		await h.goto(`/guide#guide-section-${section}`);
		const drawing = h.page
			.locator(`#guide-section-${section}`)
			.getByTestId("drawing-frame");
		await h.ready(drawing);
		await drawing.scrollIntoViewIfNeeded();
		await h.sleep(500);
	});
}
add("guide-scroll", "full", async (h) => {
	await h.goto("/guide");
	await h.ready(h.id("guide-page"));
	await h.scrollSteps(
		'[data-testid="guide-scroller"]',
		8,
		'[data-testid="guide-row"] button',
	);
});
add("guide-show-me", "full", async (h) => {
	await h.goto("/guide");
	await h.ready(h.id("guide-page"));
	const show = h.page
		.locator(".guide-row__action--show")
		.filter({ visible: true })
		.first();
	await show.scrollIntoViewIfNeeded();
	await show.click();
	await h.sleep(1800);
});
add("guide-try-it", "full", async (h) => {
	await h.goto("/guide");
	await h.ready(h.id("guide-page"));
	const tryIt = h.page
		.locator(".guide-row__action--try")
		.filter({ visible: true })
		.first();
	await tryIt.scrollIntoViewIfNeeded();
	await tryIt.click();
	await h.sleep(1800);
});
add("guide-shortcuts", "full", async (h) => {
	await h.goto("/guide");
	await h.ready(h.id("guide-page"));
	const block = h.id("guide-shortcuts");
	await block.scrollIntoViewIfNeeded();
	await h.sleep(500);
});

// =========================================================================================== second batch
// Scripted turns (the fake provider's marker scenarios), stream mocks, and small states that needed only a selector.
import { readFileSync } from "node:fs";

const PHOTO = readFileSync(new URL("./photo.png", import.meta.url));
const WITH_PROVIDER_FIXTURE = (h, key) => h.fixtures[key] ?? key;

// A mocked reply for the browser's own /api/chat/stream request (the AI SDK UI stream the page reads):
// optional reasoning, the text word by word, a transient metadata part (follow-up chips ride there), finish.
function mockedReply({ text, reasoning, metadata = {} }) {
	const parts = [];
	if (reasoning)
		parts.push(
			{ type: "reasoning-start", id: "think" },
			{ type: "reasoning-delta", id: "think", delta: reasoning },
			{ type: "reasoning-end", id: "think" },
		);
	const words = text.split(" ");
	parts.push({ type: "text-start", id: "answer" });
	for (const [i, word] of words.entries())
		parts.push({
			type: "text-delta",
			id: "answer",
			delta: word + (i < words.length - 1 ? " " : ""),
		});
	parts.push(
		{ type: "text-end", id: "answer" },
		{ type: "data-stream-metadata", data: metadata, transient: true },
		{ type: "finish", finishReason: "stop" },
		"[DONE]",
	);
	return parts
		.map(
			(part) =>
				`data: ${typeof part === "string" ? part : JSON.stringify(part)}\n\n`,
		)
		.join("");
}
async function mockedTurn(h, reply, question) {
	await h.page.route("**/api/chat/stream", (route) =>
		route.fulfill({
			status: 200,
			headers: {
				"Content-Type": "text/event-stream",
				"Cache-Control": "no-cache",
				Connection: "keep-alive",
			},
			body: mockedReply(reply),
		}),
	);
	const created = await h.api("POST", "/api/conversations", {});
	await h.chat(created.json.id);
	await h.sendMessage(question);
}
add("chat-follow-ups", "full", async (h) => {
	await mockedTurn(
		h,
		{
			text: "Both flats are fine; the second has the shorter commute.",
			metadata: {
				followUps: [
					"Compare the two options in a table",
					"Draft the email to my landlord",
				],
			},
		},
		"Which flat should I take?",
	);
	await h.ready(h.id("follow-up-chips"), 15000);
	await h.sleep(900);
});
const thinkingReply = {
	text: "The second flat is the better fit: it is closer to the office.",
	reasoning:
		"Weighing the two flats: the second is smaller, but the commute is half as long, and the commute is what the person asked about.",
};
add("chat-thinking", "full", async (h) => {
	await mockedTurn(h, thinkingReply, "Which flat should I take?");
	await h.ready(
		h.page.locator("button.thinking-header").filter({ visible: true }).first(),
		15000,
	);
	await h.sleep(900);
});
add("chat-thinking-open", "full", async (h) => {
	await mockedTurn(h, thinkingReply, "Which flat should I take?");
	await h.click(h.page.locator("button.thinking-header"));
	await h.sleep(900);
});

// The model's own scripted turns, from a new conversation (see tests/fixtures/ai/*.ts for what each marker does).
const itemTurn = (mode, waitFor) =>
	liveTurn("AI_SMOKE_ITEM_TURN_MARKER", waitFor, ` mode:${mode}`);
const ITEM_FINAL = (h) =>
	h.page
		.getByText(h.fixtures.AI_SMOKE_ITEM_TURN_FINAL_TEXT ?? "Kész, átnézheted.")
		.first();
add(
	"chat-tool-rows-done",
	"full",
	itemTurn("edit", async (h) => {
		await h.ready(ITEM_FINAL(h), 30000);
		await h.ready(h.vis(h.id("tool-activity-row")), 10000);
		await h.readLatestReply();
	}),
);
add(
	"chat-tool-rows-stopped",
	"full",
	itemTurn("giveup", async (h) => {
		await h.ready(
			h.vis(
				h.page.locator(
					'[data-testid="tool-activity-row"][data-status="skipped"]',
				),
			),
			30000,
		);
		await h.readLatestReply();
	}),
);
add(
	"chat-tool-rows-retry",
	"full",
	itemTurn("retry", async (h) => {
		await h.ready(ITEM_FINAL(h), 30000);
		await h.readLatestReply();
	}),
);
add(
	"chat-error-reply",
	"full",
	liveTurn("AI_SMOKE_REFUSE_SLOWLY_MARKER", async (h) => {
		await h.ready(h.id("chat-thread-error"), 30000);
		await h.sleep(600);
	}),
);

// Held turns: the provider holds the final answer until the control port lets it go. A hold is shared by every cell of
// the server, so these run one cell at a time (--include-serial) and reset the provider when they are done.
async function heldTurn(h) {
	await h.provider.reset();
	const created = await h.api("POST", "/api/conversations", {});
	await h.chat(created.json.id);
	await h.sendMessage(
		WITH_PROVIDER_FIXTURE(h, "AI_SMOKE_LATE_CARD_HELD_MARKER"),
	);
	await h.ready(h.id("stop-button"), 20000);
	// the intro text and the late card have arrived; the final answer is held
	await h.ready(h.page.getByText(/Rendben, összeállítom/).first(), 20000);
	await h.sleep(3500);
}
const releaseHeld = async (h) => {
	h.provider.release("late-card-final");
	await h
		.id("stop-button")
		.waitFor({ state: "hidden", timeout: 20000 })
		.catch(() => {});
	await h.sleep(1200);
};
add(
	"chat-streaming",
	"full",
	async (h) => {
		try {
			await heldTurn(h);
			await h.readLatestReply();
			if (h.mobile)
				await h.id("artifact-card-head").first().tap({ trial: true });
			await h.shot("");
			await releaseHeld(h);
			await h.readLatestReply();
			await h.shot("done");
		} finally {
			await h.provider.reset();
		}
		return "done";
	},
	{ serial: true },
);
add(
	"comp-queued",
	"full",
	async (h) => {
		try {
			await heldTurn(h);
			const input = h.id("message-input");
			await input.fill("And add a packing list for Sunday");
			await h.click(h.id("queue-button"));
			await h.ready(h.id("queued-message-banner"), 10000);
			await h.readLatestReply();
			await h.shot("");
			await releaseHeld(h);
		} finally {
			await h.provider.reset();
		}
		return "done";
	},
	{ serial: true },
);

add("shell-degraded-banner", "full", async (h) => {
	// A review server has no sandbox, so every chat shows the banner; this one is for the eyes pass of the banner alone.
	await h.chat(h.u.vienna.id);
	await h.ready(h.id("degraded-capabilities-banner"), 12000);
	await h.sleep(500);
});
add("pub-500", "full", async (h) => {
	// The error page for a server failure, inside the app (the sidebar stays): a client navigation whose data request fails.
	await h.page.route("**/knowledge/__data.json*", (route) =>
		route.fulfill({
			json: {
				type: "data",
				nodes: [
					{ type: "skip" },
					{ type: "skip" },
					{
						type: "error",
						status: 500,
						error: { message: "Synthetic server failure" },
					},
				],
			},
		}),
	);
	await h.goto("/");
	await h.sidebar();
	await h.click(
		h.page.getByRole("button", { name: h.reAny("sidebar.openKnowledgeBase") }),
	);
	await h.page
		.locator('meta[name="alfyai-route-error-status"][content="500"]')
		.waitFor({ state: "attached" });
	await h.ready(h.page.getByRole("heading", { name: h.re("errorPage.title") }));
});
add("kb-memory-off", "memory", async (h) => {
	const patch = (memoryEnabled) =>
		h.context.request.patch(`${h.base}/api/settings/preferences`, {
			data: { memoryEnabled },
			headers: { origin: h.base },
		});
	try {
		await patch(false);
		await h.goto("/knowledge?tab=memory");
		await h.ready(
			h.page
				.getByText(h.reAny("memoryNew.off", "memoryProfile.offTitle"))
				.first(),
			12000,
		);
		await h.sleep(600);
		await h.shot("");
	} finally {
		await patch(true);
	}
	return "done";
});
add("kb-what-ai-sees", "full", async (h) => {
	// The menu of a plain text row; when the AI version exists the item opens it, otherwise the menu shows the item greyed out.
	await h.goto("/knowledge");
	await h.ready(h.id("knowledge-scroller"));
	await h.click(
		h.page.getByRole("button", { name: /Itinerary v2\.txt/ }).last(),
	);
	await h.menu();
	const item = h.vis(h.id("what-ai-sees-button"));
	await h.ready(item);
	if (await item.isEnabled()) {
		await item.click();
		await h.sleep(1500);
	}
});
async function drawBox(h, from, to) {
	const box = await h.id("image-body-frame").boundingBox();
	if (!box) throw new Error("no picture frame on screen");
	const at = ([fx, fy]) => ({
		x: box.x + box.width * fx,
		y: box.y + box.height * fy,
	});
	const start = at(from);
	const end = at(to);
	await h.page.mouse.move(start.x, start.y);
	await h.page.mouse.down();
	for (let step = 1; step <= 10; step++)
		await h.page.mouse.move(
			start.x + ((end.x - start.x) * step) / 10,
			start.y + ((end.y - start.y) * step) / 10,
		);
	await h.page.mouse.up();
	await h.sleep(500);
}
add("art-image-marks", "full", async (h) => {
	await openPane(h, "Danube at dusk");
	await h.ready(h.id("image-body"), 10000);
	await h.click(
		h.page.getByRole("button", { name: h.re("artifacts.image.panel.mark") }),
	);
	await h.ready(h.id("image-body-frame"), 8000);
	await h.shot("empty");
	await drawBox(h, [0.2, 0.25], [0.65, 0.7]);
});
add(
	"comp-photo-mark",
	"full",
	async (h) => {
		// On Home (no chat yet) a click on the picture's chip opens the mark dialog; in a chat it opens the preview (comp-photo-preview).
		await h.goto("/");
		await h.ready(h.id("message-input"));
		await withUpload(
			h,
			{ name: "balcony-photo.png", mimeType: "image/png", buffer: PHOTO },
			async () => {
				const open = h.page
					.getByRole("button", { name: /balcony-photo/ })
					.first();
				await open.waitFor({ state: "visible", timeout: 15000 });
				await h.sleep(1500);
				await h.click(open);
				await h.ready(h.id("photo-mark-dialog"), 10000);
				await h.ready(h.id("image-body-frame"), 8000);
				await h.shot("empty");
				await drawBox(h, [0.2, 0.2], [0.7, 0.7]);
				await h.shot("");
			},
		);
		return "done";
	},
	{ last: true },
);
add(
	"comp-photo-preview",
	"full",
	async (h) => {
		await h.chat(h.u.vienna.id);
		await withUpload(
			h,
			{ name: "balcony-photo.png", mimeType: "image/png", buffer: PHOTO },
			async () => {
				const open = h.page
					.getByRole("button", { name: /balcony-photo/ })
					.first();
				await open.waitFor({ state: "visible", timeout: 15000 });
				await h.sleep(1500);
				await h.click(open);
				await h.ready(h.id("image-preview-stage"), 10000);
				await h.sleep(800);
				await h.shot("");
			},
		);
		return "done";
	},
	{ last: true },
);

// The Memory page once labels are verified: subject index, subject pane, overview sheet (fixtures: memory-fixtures.ts).
async function memorySubjects(h) {
	const { stub: stubMemory } = await import("../memory-subjects-fixtures");
	await stubMemory(h.page);
	await h.goto("/knowledge?tab=memory");
	await h.ready(h.id("memory-subjects"), 12000);
	await h.sleep(500);
}
add("kb-memory-subjects", "memv", memorySubjects);
add("kb-memory-subject-pane", "memv", async (h) => {
	await memorySubjects(h);
	const { WORDS: MEMORY_WORDS } = await import("../memory-subjects-fixtures");
	await h.click(
		h
			.id("memory-subjects")
			.getByRole("button", { name: new RegExp(MEMORY_WORDS[h.cell.lang].pane) })
			.first(),
	);
	await h.ready(h.id("memory-subject-pane"), 8000);
	await h.sleep(500);
});
add("kb-memory-overview", "memv", async (h) => {
	await memorySubjects(h);
	const { WORDS: MEMORY_WORDS } = await import("../memory-subjects-fixtures");
	await h.click(
		h.page
			.getByRole("button", {
				name: new RegExp(MEMORY_WORDS[h.cell.lang].overview),
			})
			.first(),
	);
	await h.ready(h.id("memory-overview-sheet"), 8000);
	await h.sleep(500);
});

// A paired Bosch eBike connection (a real, local pairing flow: tests/e2e/bosch-connection.spec.ts) gives a connected account without any outside service.
add("set-connection-detail", "full", async (h) => {
	const start = await h.api("POST", "/api/connections/bosch/start");
	const id = start.json?.connectionId;
	if (!id) throw new Error(`pairing did not start (status ${start.status})`);
	try {
		await fetch(`${h.base}/api/connections/bosch/sync`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${start.json.pairingToken}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({
				bikes: [
					{ id: "synthetic-bike", name: "Test bike" },
					{ id: "other-bike", name: null },
				],
				rides: [],
				complete: true,
			}),
		});
		await h.goto("/settings#connections");
		await h.click(h.id(`connection-details-${id}`));
		await h.ready(h.id(`connection-detail-${id}`), 8000);
		await h.sleep(800);
		await h.shot("");
	} finally {
		await h.api("DELETE", `/api/connections/${id}`).catch(() => {});
	}
	return "done";
});

// ============================================================================================ second batch (added after the first full run)
// A board whose save or load is refused: route mocks on the board's own save/load addresses, as tests/e2e/artifact-canvas.spec.ts does
// (the real server is never asked, so nothing in the database changes).
async function boardSaveRefused(h, answer, notice) {
	await h.page.route("**/api/artifacts/*/body**", (route) =>
		route.request().method() === "GET" ? route.continue() : answer(route),
	);
	await openPane(h, "Vienna board");
	await h.ready(h.panelShell().getByTestId("canvas-board"), 15000);
	await h.click(h.panelShell().getByTestId("canvas-insert-button"));
	await h.click(h.id("canvas-insert-sticky"));
	await h.ready(h.id(notice), 14000);
	await h.sleep(500);
}
const refusal = (status, reason) => (route) =>
	route.fulfill({
		status,
		contentType: "application/json",
		body: JSON.stringify({ ok: false, reason }),
	});
add("art-canvas-offline", "full", (h) =>
	boardSaveRefused(
		h,
		(route) => route.abort("connectionrefused"),
		"canvas-offline",
	),
);
add("art-canvas-save-failed", "full", (h) =>
	boardSaveRefused(h, refusal(400, "invalid_patch"), "canvas-save-failed"),
);
add("art-canvas-conflict", "full", (h) =>
	boardSaveRefused(h, refusal(409, "version_conflict"), "canvas-conflict"),
);
add("art-canvas-too-large", "full", (h) =>
	boardSaveRefused(h, refusal(413, "too_large"), "canvas-too-large"),
);
add("art-canvas-deleted", "full", (h) =>
	boardSaveRefused(h, refusal(404, "not_found"), "canvas-deleted"),
);
for (const [id, status, notice] of [
	["art-canvas-load-error", 500, "canvas-load-error"],
	["art-canvas-no-access", 404, "canvas-no-access"],
]) {
	add(id, "full", async (h) => {
		await h.page.route(/\/api\/artifacts\/[^/?]+(\?.*)?$/, (route) =>
			route.request().method() === "GET"
				? route.fulfill({ status, contentType: "application/json", body: "{}" })
				: route.continue(),
		);
		await h.chat(h.u.vienna.id);
		await h.openItem("Vienna board");
		await h.ready(h.id(notice), 14000);
		await h.sleep(400);
	});
}

// Memory: the quarantine review (candidates waiting for the person's yes), over the same memory-list fixtures as kb-memory-list.
add("kb-memory-quarantine", "memory", async (h) => {
	const source = {
		conversationId: "fixture-chat",
		messageId: "fixture-message",
		assertedAt: "2026-11-18T09:00:00Z",
	};
	await h.page.route("**/api/knowledge/memory/quarantine", (route) =>
		route.request().method() === "GET"
			? route.fulfill({
					json: {
						status: "pending",
						approvals: [],
						candidates: [
							{
								id: "q1",
								text: "You prefer the window seat on night trains.",
								scope: { kind: "personal" },
								source,
							},
							{
								id: "q2",
								text: "Your sister's birthday dinner is on the 14th.",
								scope: { kind: "personal" },
								source,
							},
						],
					},
				})
			: route.continue(),
	);
	await memoryList(h);
	const notice = h.id("memory-quarantine-notice"); // collapsed to one button until the person opens it
	await h.ready(notice, 12000);
	await h.shot("closed");
	await h.click(notice.getByRole("button").first());
	await h.ready(h.page.getByText(/window seat on night trains/).first(), 8000);
	await h.sleep(500);
});

// Sources under a reply: a project turn that reads a project file the question names (tests/e2e/live-evidence-metadata.spec.ts).
// The file, the project and the chat are made here and removed again.
async function evidenceTurn(h, run) {
	const project = await h.api("POST", "/api/projects", {
		name: "Evidence trip",
	});
	const projectId = project.json?.id;
	if (!projectId) throw new Error(`no project (status ${project.status})`);
	let artifactId = null;
	let conversationId = null;
	try {
		const body =
			"Hotel Motto, Vienna. Two nights, 12-14 October. Booking reference HM-88421.\n";
		const upload = await h.context.request.post(
			`${h.base}/api/knowledge/upload/raw`,
			{
				headers: {
					origin: h.base,
					"content-type": "text/plain",
					"x-alfyai-upload-name": encodeURIComponent("Hotel Motto booking.txt"),
					"x-alfyai-upload-size": String(Buffer.byteLength(body, "utf8")),
					"x-alfyai-upload-trace-id": `gaps-${Date.now()}`,
				},
				data: body,
			},
		);
		artifactId = (await upload.json().catch(() => ({})))?.artifact?.id ?? null;
		if (!artifactId)
			throw new Error(`upload failed (status ${upload.status()})`);
		await h.api("POST", `/api/projects/${projectId}/knowledge`, {
			artifactIds: [artifactId],
		});
		await h.sleep(6000); // normalising the file is a background pass
		await h.goto(`/projects/${projectId}`);
		await h.ready(h.id("project-greeting"), 15000);
		await h.sendMessage(
			"Summarise what Hotel Motto booking.txt says about the stay.",
		);
		await h.page.waitForURL(/\/chat\//, { timeout: 20000 });
		conversationId = h.page.url().split("/chat/")[1]?.split(/[/?#]/)[0] ?? null;
		await run();
	} finally {
		if (conversationId)
			await h
				.api("DELETE", `/api/conversations/${conversationId}`)
				.catch(() => {});
		await h.api("DELETE", `/api/projects/${projectId}`).catch(() => {});
		if (artifactId)
			await h.api("DELETE", `/api/knowledge/${artifactId}`).catch(() => {});
	}
}
add("chat-evidence", "full", async (h) => {
	await evidenceTurn(h, async () => {
		const toggle = h.page.locator("button.evidence-toggle").first();
		await toggle.waitFor({ state: "visible", timeout: 45000 });
		await h.sleep(600);
		await h.shot("closed");
		await h.click(toggle);
		await h.readLatestReply();
		await h.shot("");
		if (h.mobile) {
			const group = h.page
				.locator(".evidence-row-button[aria-expanded]")
				.first();
			await group.tap();
			await h.ready(h.page.locator(".evidence-memory-group-items").first());
			await group.focus();
			await group.press("Enter");
			await h.page
				.locator('.evidence-row-button[aria-expanded="false"]')
				.first()
				.waitFor();
		}
	});
	return "done";
});
// The same panel after a turn that made a Document: its "Made in this chat" rows.
add("art-made-in-chat", "full", async (h) => {
	const created = await h.api("POST", "/api/conversations", {});
	await h.chat(created.json.id);
	await h.sendMessage(
		h.fixtures.AI_SMOKE_CREATE_ARTIFACT_MARKER ??
			"AI_SMOKE_CREATE_ARTIFACT_MARKER",
	);
	const toggle = h.page.locator("button.evidence-toggle").first();
	await toggle.waitFor({ state: "visible", timeout: 50000 });
	await h.sleep(600);
	await h.click(toggle);
	await h.readLatestReply();
});

// Home with real use: twelve weeks of questions (the weekly bars at different heights) and, on "busy", a file job in flight
// (the "running now" line). Both accounts are made by seedGapCell.
add("home-running", "busy", async (h) => {
	await h.goto("/");
	await h.ready(h.id("home-running-line"), 12000);
	await h.sleep(600);
});
add("home-week-data", "weeks", async (h) => {
	await h.goto("/");
	await h.ready(h.id("home-weekly-mark"), 12000);
	await h.sleep(600);
});

// Pictures: the repo's own fake ComfyUI (tests/e2e/images-pipeline.spec.ts) stands in for the picture server. run-extra.sh with COMFY=1 starts it
// and exports FAKE_COMFY_URL. The picture settings are global on a review server, so these states are serial (one cell at a time) and put them back.
async function withPictureServer(h, run) {
	const url = h.comfyUrl;
	if (!url)
		throw new Error(
			"FAKE_COMFY_URL is not set (run-extra.sh with COMFY=1 starts the fake ComfyUI)",
		);
	const set = await h.api("PUT", "/api/admin/config", {
		COMFYUI_URL: url,
		IMAGE_MODEL: "qwen",
	});
	if (set.status >= 400) throw new Error(`picture settings -> ${set.status}`);
	try {
		await run();
	} finally {
		await h
			.api("PUT", "/api/admin/config", { COMFYUI_URL: "", IMAGE_MODEL: "" })
			.catch(() => {});
	}
}
add(
	"chat-image-card",
	"full",
	async (h) => {
		await withPictureServer(h, async () => {
			const created = await h.api("POST", "/api/conversations", {});
			await h.chat(created.json.id);
			await h.sendMessage(
				h.fixtures.AI_SMOKE_MAKE_IMAGE_MARKER ?? "AI_SMOKE_MAKE_IMAGE_MARKER",
			);
			await h.ready(h.id("image-card-picture"), 45000);
			await h.sleep(1200);
			await h.shot("");
		});
		return "done";
	},
	{ serial: true },
);

// The cloud-connector warning (tests/e2e/zz-capture-connections.spec.ts): sending with a connector on while the chosen model is a provider model
// (the review server's fake model is one). Two routes are mocked: the active connectors and the warning check. Nothing is changed on the server.
add("comp-cloud-warning", "full", async (h) => {
	await h.page.route("**/api/connections/active-capabilities", (route) =>
		route.fulfill({
			json: {
				served: ["files", "calendar", "email"],
				defaultOn: ["files", "calendar", "email"],
				accounts: [],
				connections: [
					{
						id: "nc",
						label: "Nextcloud",
						provider: "nextcloud",
						accountIdentifier: "cloud.example.test",
						status: "connected",
						defaultOn: true,
						capabilities: ["files"],
					},
				],
			},
		}),
	);
	await h.page.route("**/api/connections/cloud-warning", (route) =>
		route.fulfill({ json: { shouldWarn: true } }),
	);
	const created = await h.api("POST", "/api/conversations", {});
	await h.chat(created.json.id);
	await h.sendMessage("What did I promise Anna about the report?");
	await h.ready(h.id("cloud-connector-warning"), 15000);
	await h.sleep(500);
});

// Cards the browser cannot make by itself, seeded by seedGapCell into the "cards" account (rows as the e2e specs write them):
// connector writes waiting for the person's OK (write-confirm.spec.ts) and a finished map route (map-route-card.spec.ts).
const PAPER_TILE = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN49ugGAAVSAqHeT0GYAAAAAElFTkSuQmCC",
	"base64",
);
add("chat-write-confirm", "cards", async (h) => {
	await h.chat(h.u.errands);
	await h.ready(h.page.getByRole("article").first(), 15000);
	await h.sleep(900);
});
add("chat-map-route", "cards", async (h) => {
	// the tile proxy would reach a public map host: answer every tile with one paper-coloured pixel
	await h.page.route("**/api/map-tiles/**", (route) =>
		route.fulfill({ status: 200, contentType: "image/png", body: PAPER_TILE }),
	);
	await h.chat(h.u.route);
	await h.ready(h.id("map-route-canvas"), 15000);
	await h.page
		.locator('[data-map-route-drawn="true"]')
		.first()
		.waitFor({ state: "attached", timeout: 15000 })
		.catch(() => {});
	await h.sleep(900);
});

// ============================================================================================ two-step sign-in (account "two", made by seedGapCell)
// tests/e2e/two-step-sign-in.spec.ts: the key the setup dialog draws gives the codes (same library as the server: @oslojs/otp, read from the worktree).
// The 'full' account is never touched. The states of one cell run in THIS order and the last one (adm-user-reset) confirms the reset, so two-step
// is off again afterwards and a re-run starts clean: run them together, in a single pass:
//   ./run-extra.sh <side> set-twostep-code,set-backup-codes,set-twostep-newcodes,set-twostep-disable,adm-user-reset rN
const TWO_STEP = new Map(); // cell key -> { secret, codes }: the states of one cell run in one process
async function otpLibs() {
	return {
		...(await import("@oslojs/otp")),
		...(await import("@oslojs/encoding")),
	};
}
// a code for a 30-second step that still has more than five seconds left, so typing it cannot cross the boundary (the server refuses a replayed step)
async function usableCode(generateHOTP, secret) {
	for (;;) {
		const now = Date.now();
		const step = Math.floor(now / 30000);
		if (now - step * 30000 <= 25000)
			return generateHOTP(secret, BigInt(step), 6);
		await new Promise((resolve) => setTimeout(resolve, 400));
	}
}
const twoStepTurnOn = (h) =>
	h.click(
		h.page.getByRole("button", { name: h.re("profileTab.twoStepTurnOn") }),
	);
add("set-twostep-code", "two", async (h) => {
	await h.goto("/settings#account");
	await twoStepTurnOn(h);
	await h.ready(h.id("two-step-setup-step"), 12000);
	const dialog = h.page.getByRole("dialog");
	await h.click(
		dialog.getByRole("button", { name: h.re("profileTab.twoStepNext") }),
	);
	await h.ready(
		dialog.getByLabel(h.reAny("login.twoStepCodeLabel")).first(),
		8000,
	);
	await h.sleep(400);
});
add("set-backup-codes", "two", async (h) => {
	const { generateHOTP, decodeBase32IgnorePadding } = await otpLibs();
	await h.goto("/settings#account");
	await twoStepTurnOn(h);
	const dialog = h.page.getByRole("dialog");
	await h.ready(h.id("two-step-key"), 12000);
	const key = (await h.id("two-step-key").textContent())?.trim();
	if (!key) throw new Error("the setup dialog drew no key");
	const secret = decodeBase32IgnorePadding(key.replaceAll(" ", ""));
	await h.click(
		dialog.getByRole("button", { name: h.re("profileTab.twoStepNext") }),
	);
	await dialog
		.getByLabel(h.reAny("login.twoStepCodeLabel"))
		.first()
		.fill(await usableCode(generateHOTP, secret));
	await h.click(
		dialog.getByRole("button", { name: h.re("profileTab.twoStepVerify") }),
	);
	await h.ready(h.id("backup-codes"), 15000);
	TWO_STEP.set(h.cell.key, {
		secret,
		codes: (await h.id("backup-codes").locator("code").allTextContents()).map(
			(c) => c.trim(),
		),
	});
	await h.sleep(500);
	await h.shot(""); // step 3: the ten backup codes
	await dialog.getByLabel(h.re("profileTab.twoStepSavedAck")).check();
	await h.click(
		dialog.getByRole("button", { name: h.re("profileTab.twoStepDone") }),
	);
	await h.ready(h.id("two-step-row"), 8000);
	await h.sleep(1000);
	await h.shot("on"); // the Account row with two-step on and its codes count
	return "done";
});
add("set-twostep-newcodes", "two", async (h) => {
	await h.goto("/settings#account");
	await h.click(
		h.page.getByRole("button", { name: h.re("profileTab.twoStepNewCodes") }),
	);
	await h.dialog();
	await h.sleep(500);
});
add("set-twostep-disable", "two", async (h) => {
	await h.goto("/settings#account");
	await h.click(
		h.page.getByRole("button", { name: h.re("profileTab.twoStepTurnOff") }),
	);
	await h.dialog();
	await h.sleep(500);
});
// An administrator resets another person's two-step sign-in (the dialog asks for the administrator's own password); confirmed at the end.
add("adm-user-reset", "full", async (h) => {
	await openAdminPane(h, "users");
	const row = h.page.locator(
		`[data-testid="admin-user-row"][data-user-id="${h.seed.two.id}"]`,
	);
	await h.click(row.getByRole("button").first());
	await h.ready(h.id("admin-user-detail"), 8000);
	await h.click(
		h.page.getByRole("button", {
			name: h.re("admin.users.twoStepResetAction"),
		}),
	);
	await h.dialog();
	await h.sleep(500);
	await h.shot("");
	await h.page.locator("#reset-two-step-password").fill(h.password);
	await h.click(
		h.page
			.getByRole("button", { name: h.re("admin.users.twoStepReset") })
			.last(),
	);
	await h.sleep(1500);
	return "done";
});
