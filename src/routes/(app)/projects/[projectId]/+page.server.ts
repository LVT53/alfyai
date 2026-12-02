import { error, redirect } from "@sveltejs/kit";
import { getProjectPageData } from "$lib/server/services/projects";
import type { PageServerLoad } from "./$types";

/**
 * The project page's data: the project, its chats, and the two numbers the
 * heading needs. Everything else the page renders (the composer's own limits,
 * the user, the personality) arrives from the `(app)` layout.
 *
 * Missing projects and projects owned by another user produce the same 404.
 */
export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) {
		throw redirect(302, "/login");
	}
	// Read again when a chat is deleted in the sidebar (the page's own
	// listener), so the list and its count drop the chat at once.
	event.depends(`app:project-page:${event.params.projectId}`);

	const pageData = await getProjectPageData({
		userId: user.id,
		projectId: event.params.projectId,
	});
	if (!pageData) {
		error(404, { message: "Project not found", resource: "project" });
	}

	return pageData;
};
