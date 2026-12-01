import { error, redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ params, url }) => {
	const query = new URLSearchParams(url.search);
	switch (params.tab) {
		case "profile":
			query.delete("section");
			break;
		case "connections":
			query.set("section", "connections");
			break;
		case "admin":
		case "administration":
			query.set("section", "administration");
			break;
		default:
			error(404);
	}
	const search = query.toString();
	redirect(307, search ? `/settings?${search}` : "/settings");
};
