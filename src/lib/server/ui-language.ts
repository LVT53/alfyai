import type { Cookies } from "@sveltejs/kit";
import type { UiLanguage } from "$lib/server/services/auth-types";

const COOKIE = "alfyai-ui-language";
const YEAR_IN_SECONDS = 60 * 60 * 24 * 365;

export function isUiLanguage(value: unknown): value is UiLanguage {
	return value === "en" || value === "hu";
}

export function readUiLanguage(cookies: Cookies): UiLanguage {
	const value = cookies.get(COOKIE);
	return isUiLanguage(value) ? value : "en";
}

export function writeUiLanguage(cookies: Cookies, language: UiLanguage): void {
	cookies.set(COOKIE, language, { path: "/", maxAge: YEAR_IN_SECONDS });
}

export function isAppPage(routeId: string | null): boolean {
	return routeId === "/(app)" || routeId?.startsWith("/(app)/") === true;
}
