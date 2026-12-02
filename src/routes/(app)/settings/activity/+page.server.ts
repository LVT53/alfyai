import { redirect } from "@sveltejs/kit";
import { getAvailableModelsWithProviders } from "$lib/server/config-store";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(302, "/login");
	const availableModels = await getAvailableModelsWithProviders();
	return { availableModels };
};
