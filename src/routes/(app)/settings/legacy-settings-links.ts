const anchors = new Map([
	["connections", "connections"],
	["memory", "assistant"],
	["danger", "privacy"],
]);

export function legacySettingsDestination(
	section: string,
	search: URLSearchParams,
) {
	const query = new URLSearchParams(search);
	query.delete("section");
	query.delete("tab");
	const suffix = query.size ? `?${query}` : "";
	const anchor = anchors.get(section);
	if (anchor) return `/settings${suffix}#${anchor}`;
	switch (section) {
		case "profile":
			return `/settings${suffix}`;
		case "skills":
			return `/settings/skills${suffix}`;
		case "admin":
		case "administration":
			return `/admin${suffix}`;
		case "integrations":
			return `/admin${suffix}#integrations`;
		case "tool-health":
			return `/admin${suffix}#diagnostics`;
		default:
			return undefined;
	}
}
