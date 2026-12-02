import { redirect } from "@sveltejs/kit";
import { getConfig } from "$lib/server/config-store";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(302, "/login");

	return {
		skillsEnabled: getConfig().composerCommandRegistryEnabled,
		skillId: url.searchParams.get("skill"),
	};
};
