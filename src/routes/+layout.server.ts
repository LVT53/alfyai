import type { UiLanguage } from "$lib/server/services/auth-types";
import { isAppPage, readUiLanguage } from "$lib/server/ui-language";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({
	cookies,
	locals,
	route,
}): { publicUiLanguage?: UiLanguage; publicUserIsSignedIn?: boolean } => {
	if (isAppPage(route.id)) return {};

	return {
		publicUiLanguage: readUiLanguage(cookies),
		publicUserIsSignedIn: locals.user != null,
	};
};
