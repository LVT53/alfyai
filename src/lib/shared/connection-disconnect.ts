export type ConnectionRevocation =
	| "revoked"
	| "requested"
	| "failed"
	| "manual"
	| "unavailable";

export const GITHUB_PUBLIC_API = "https://api.github.com";

export function isPublicGitHubConnection(
	config: Record<string, unknown>,
): boolean {
	return config.baseUrl === undefined || config.baseUrl === GITHUB_PUBLIC_API;
}
