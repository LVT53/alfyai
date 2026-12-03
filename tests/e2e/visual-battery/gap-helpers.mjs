import { waitForMotionToSettle as settle } from "../helpers";

function words(cell, strings) {
	const dict = strings[cell.lang];
	const T = (key, vars = {}) => {
		const text = dict[key];
		if (text === undefined) throw new Error(`no string ${key}`);
		return text.replace(/\{(\w+)\}/g, (_, name) =>
			String(vars[name] ?? `{${name}}`),
		);
	};
	const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	// exact, case-insensitive match of the word (what getByRole name regexes need)
	const re = (key, vars) => new RegExp(`^\\s*${esc(T(key, vars))}\\s*$`, "i");
	// any of several keys, contains-match (labels that carry an extra count or ellipsis)
	const reAny = (...keys) =>
		new RegExp(
			keys.map((k) => esc(T(k).replace(/[…]+$/, "").trim())).join("|"),
			"i",
		);
	return { T, re, reAny };
}

export function makeHelpers({
	page,
	context,
	cell,
	seedCell,
	role,
	shot,
	fixtures,
	contextFor,
	base,
	provider,
	comfyUrl,
	password,
	strings,
}) {
	const { T, re, reAny } = words(cell, strings);
	const h = {
		page,
		context,
		cell,
		mobile: cell.mobile,
		base,
		provider,
		comfyUrl,
		seed: seedCell,
		password, // the disposable accounts' password (GAPS_PASSWORD): for a dialog that asks the signed-in person to confirm
		u: seedCell[role === "out" ? "empty" : role] ?? {},
		fixtures,
		T,
		re,
		reAny,
		shot,

		skip(reason) {
			throw Error(`Missing required state: ${reason}`);
		},
		id: (testId) => page.getByTestId(testId),
		vis: (locator) => locator.filter({ visible: true }).first(),
		async ready(locator, timeout = 7000) {
			await locator.waitFor({ state: "visible", timeout });
			return locator;
		},
		async click(locator, options = {}) {
			const target = locator.filter({ visible: true }).first();
			await target.waitFor({ state: "visible", timeout: 7000 });
			await target.click(options);
		},
		async hydrated() {
			await page.waitForSelector("#svelte-announcer", {
				state: "attached",
				timeout: 20000,
			});
		},
		async goto(path, { status } = {}) {
			const response = await page.goto(path, {
				waitUntil: "domcontentloaded",
				timeout: 20000,
			});
			if (response && response.status() >= 400 && !status)
				throw new Error(`${path} -> ${response.status()}`);
			await h.hydrated();
			return response;
		},
		sleep: (ms) => page.waitForTimeout(ms),
		async api(method, path, data) {
			const response = await context.request.fetch(`${base}${path}`, {
				method,
				data,
				headers: { origin: base },
			});
			return {
				status: response.status(),
				json: await response.json().catch(() => null),
			};
		},
		async chat(id) {
			await h.goto(`/chat/${id}`);
			await h.ready(h.id("message-input"));
		},
		// The sidebar open: expanded on desktop, the drawer on a phone.
		async sidebar() {
			if (cell.mobile) {
				// The drawer sits off screen (not display:none), so "visible" proves nothing: the toggle's aria-expanded is the truth.
				const toggle = page
					.locator(".mobile-sidebar-toggle, button[aria-controls=app-sidebar]")
					.first();
				if (
					(await toggle.getAttribute("aria-expanded").catch(() => null)) !==
					"true"
				) {
					await h.click(toggle);
					await page.waitForFunction(
						() =>
							document
								.querySelector(
									".mobile-sidebar-toggle, button[aria-controls=app-sidebar]",
								)
								?.getAttribute("aria-expanded") === "true",
						null,
						{ timeout: 8000 },
					);
				}
			} else {
				const expand = page.getByRole("button", {
					name: reAny("sidebar.expandSidebar"),
				});
				if (
					await h
						.vis(expand)
						.isVisible()
						.catch(() => false)
				)
					await h.click(expand);
				await h.ready(
					page.getByRole("button", { name: reAny("sidebar.collapseSidebar") }),
				);
			}
			await h.ready(h.id("sidebar-scroll"));
			await settle(page);
		},
		panelShell: () =>
			cell.mobile
				? page.getByTestId("document-workspace-mobile-shell")
				: page.locator("aside.workspace-shell-desktop"),
		panelList: () =>
			page.getByTestId(
				cell.mobile ? "artifact-panel-list-mobile" : "artifact-panel-list",
			),
		async openList() {
			if (
				await h
					.panelList()
					.isVisible()
					.catch(() => false)
			)
				return;
			await h.click(
				page.getByTestId(
					cell.mobile
						? "artifact-count-button-compact"
						: "artifact-count-button",
				),
			);
			await h.ready(h.panelList(), 12000);
		},
		async openItem(title) {
			const shell = h.panelShell();
			if (await shell.isVisible().catch(() => false)) {
				if (
					await shell
						.getByText(title, { exact: true })
						.first()
						.isVisible()
						.catch(() => false)
				)
					return;
			}
			await h.openList();
			await h.click(
				h
					.panelList()
					.getByTestId("artifact-row")
					.filter({ has: page.getByText(title, { exact: true }) }),
			);
			await h.ready(
				h.panelShell().getByText(title, { exact: true }).first(),
				12000,
			);
		},
		// A menu or dialog that opened: wait for it and return it.
		async menu() {
			return h.ready(page.getByRole("menu").filter({ visible: true }).first());
		},
		async dialog() {
			return h.ready(
				page
					.locator('[role="dialog"],[role="alertdialog"]')
					.filter({ visible: true })
					.first(),
			);
		},
		async sendMessage(text) {
			const input = h.id("message-input");
			await input.fill(text);
			await h.click(h.id("send-button"));
		},
		async readLatestReply() {
			await settle(page);
			await page.evaluate(() => {
				let thread = document.querySelector("[data-message-id]")?.parentElement;
				while (
					thread &&
					!/scroll|auto/.test(getComputedStyle(thread).overflowY)
				)
					thread = thread.parentElement;
				if (!thread) throw new Error("Missing chat thread");
				thread.scrollTo({ top: thread.scrollHeight, behavior: "instant" });
				if (thread.scrollHeight - thread.clientHeight - thread.scrollTop > 1)
					throw new Error("Cannot reach the last reply");
			});
			await settle(page);
		},
		async settleAll() {
			await settle(page);
		},
		async scrollSteps(selector, steps = 3, rowSelector) {
			const box = page.locator(selector).first();
			await box.waitFor({ state: "visible", timeout: 7000 });
			const info = await box.evaluate((el) => ({
				scroll: el.scrollHeight,
				client: el.clientHeight,
			}));
			const pages = Math.min(
				steps,
				Math.max(1, Math.ceil(info.scroll / Math.max(1, info.client)) - 1),
			);
			for (let i = 1; i <= pages; i++) {
				await box.evaluate((el, n) => {
					el.scrollTop = n * el.clientHeight * 0.9;
				}, i);
				await settle(page);
				if (rowSelector) {
					const visible = await box.evaluate((scroller, selector) => {
						const middle =
							scroller.getBoundingClientRect().top + scroller.clientHeight / 2;
						const rows = Array.from(scroller.querySelectorAll(selector)).filter(
							(el) => el.getBoundingClientRect().height > 0,
						);
						const closest = rows.sort(
							(a, b) =>
								Math.abs(a.getBoundingClientRect().top - middle) -
								Math.abs(b.getBoundingClientRect().top - middle),
						)[0];
						if (!closest) return false;
						closest.scrollIntoView({ block: "center", behavior: "instant" });
						closest.focus({ preventScroll: true });
						const rect = closest.getBoundingClientRect();
						const hit = document.elementFromPoint(
							rect.x + rect.width / 2,
							rect.y + rect.height / 2,
						);
						return document.activeElement === closest && closest.contains(hit);
					}, rowSelector);
					if (!visible)
						throw new Error(`Scrolled target is unreachable: ${rowSelector}`);
					await settle(page);
				}
				await shot(`s${i}`);
			}
		},
		async pageNow() {
			return page.evaluate(() => Date.now());
		},
		async contextOf(role2) {
			return contextFor(role2);
		},
	};
	return h;
}
