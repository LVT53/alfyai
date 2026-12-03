import { tick } from "svelte";
import { derived, get, writable } from "svelte/store";
import { updateUserPreferences } from "$lib/client/api/settings";
import { persist } from "./_local-storage";

export type Theme = "light" | "dark" | "system";

export const theme = writable<Theme>("system");

export const isDark = derived(theme, ($theme) => {
	if (typeof window === "undefined") return false;
	if ($theme === "dark") return true;
	// An environment with no `matchMedia` (a test's DOM) has no dark preference to follow.
	if ($theme === "system")
		return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
	return false;
});

let currentTransition: { dark: boolean; animation: ViewTransition } | undefined;
let paletteRequest = 0;

function applyTheme(t: Theme, animate = true) {
	if (typeof window === "undefined") return;
	const dark =
		t === "dark" ||
		(t === "system" &&
			window.matchMedia("(prefers-color-scheme: dark)").matches);
	const root = document.documentElement;
	if (
		currentTransition?.dark === dark ||
		(!currentTransition && root.classList.contains("dark") === dark)
	)
		return;
	const request = ++paletteRequest;
	currentTransition?.animation.skipTransition();
	currentTransition = undefined;
	root.removeAttribute("data-theme-crossfade");
	root.removeAttribute("data-applying-theme");
	const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	const applyPalette = async () => {
		if (request !== paletteRequest) return;
		if (reduced) root.setAttribute("data-applying-theme", "");
		root.classList.toggle("dark", dark);
		await tick();
		if (request !== paletteRequest) return;
		if (reduced) {
			// Commit inherited colours while the reduced-motion rule cannot start
			// another 0.01ms transition on a child or pseudo-element.
			void root.offsetWidth;
			root.removeAttribute("data-applying-theme");
		}
		// The root snapshot owns the colour change. The new snapshot must
		// contain its complete destination palette, including portalled menus.
		for (const animation of document.getAnimations?.() ?? []) {
			if (
				typeof CSSTransition !== "undefined" &&
				animation instanceof CSSTransition &&
				/color$|^(fill|stroke|box-shadow|text-shadow)$/.test(
					animation.transitionProperty,
				)
			)
				animation.finish();
		}
	};
	if (
		!animate ||
		reduced ||
		!document.startViewTransition ||
		document.visibilityState !== "visible"
	) {
		void applyPalette();
		return;
	}
	root.setAttribute("data-theme-crossfade", "");
	const animation = document.startViewTransition(applyPalette);
	currentTransition = { dark, animation };
	// A second choice before the first snapshot has been captured skips it.
	void animation.ready.catch(() => {});
	void animation.finished.finally(() => {
		if (request !== paletteRequest) return;
		currentTransition = undefined;
		root.removeAttribute("data-theme-crossfade");
	});
}

export function initTheme(serverTheme?: Theme) {
	if (typeof window === "undefined") return;

	const stored = localStorage.getItem("theme") as Theme | null;
	// Server-provided preference takes priority over localStorage
	const initialTheme: Theme =
		serverTheme ??
		(stored && ["light", "dark", "system"].includes(stored)
			? stored
			: "system");

	theme.set(initialTheme);
	applyTheme(initialTheme, false);
	persist("theme", initialTheme);

	window
		.matchMedia("(prefers-color-scheme: dark)")
		.addEventListener("change", () => {
			if (get(theme) === "system") {
				applyTheme("system");
			}
		});
}

function setTheme(t: Theme) {
	theme.set(t);
	persist("theme", t);
	applyTheme(t);
}

export async function setThemeAndSync(t: Theme): Promise<void> {
	setTheme(t);
	try {
		await updateUserPreferences({ theme: t });
	} catch {
		// Non-fatal: local theme already applied
	}
}
