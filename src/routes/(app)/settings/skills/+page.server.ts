import { load as loadSettings } from "../+page.server";

export const load = (event: Parameters<typeof loadSettings>[0]) =>
	loadSettings(event);
