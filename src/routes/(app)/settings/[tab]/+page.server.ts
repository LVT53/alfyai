import { error, redirect } from "@sveltejs/kit";
import { legacySettingsDestination } from "../legacy-settings-links";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ params, url }) => {
	const destination = legacySettingsDestination(params.tab, url.searchParams);
	if (!destination) error(404);
	redirect(307, destination);
};
