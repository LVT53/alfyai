import { load as loadSettings } from "../settings/+page.server";

export const load = (event: Parameters<typeof loadSettings>[0]) =>
	loadSettings(event);
