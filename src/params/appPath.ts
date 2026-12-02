import type { ParamMatcher } from "@sveltejs/kit";

export const match: ParamMatcher = (path) =>
	path !== "api" && !path.startsWith("api/");
