import {
	type ConnectionRevocation,
	isPublicGitHubConnection,
} from "$lib/shared/connection-disconnect";
import { requestGitHubCredentialRevocation } from "./providers/github";
import { revokeGoogleConnection } from "./providers/google";
import { revokeImmichApiKey } from "./providers/immich";
import { revokeNextcloudAppPassword } from "./providers/nextcloud-files";
import {
	type ConnectionPublic,
	deleteConnection,
	getConnectionWithCredential,
	getConnectionWriteSecret,
} from "./store";

async function revokeConnection(
	connection: ConnectionPublic,
): Promise<ConnectionRevocation> {
	const { userId, id, provider, config } = connection;
	if (
		provider === "apple" ||
		provider === "onedrive" ||
		(provider === "github" && !isPublicGitHubConnection(config))
	) {
		return "manual";
	}
	if (
		provider !== "google" &&
		provider !== "nextcloud" &&
		provider !== "immich" &&
		provider !== "github"
	) {
		return "unavailable";
	}

	const snapshot = await getConnectionWithCredential(userId, id);
	if (!snapshot || snapshot.connection.provider !== provider) return "failed";
	const secret = snapshot.credential?.value;
	if (provider === "immich") {
		const writeRevocation = snapshot.connection.hasWriteSecret
			? getConnectionWriteSecret(userId, id).then((value) =>
					value
						? revokeImmichApiKey(snapshot.connection, value, "write")
						: false,
				)
			: true;
		const settled = await Promise.allSettled([
			secret ? revokeImmichApiKey(snapshot.connection, secret, "read") : false,
			writeRevocation,
		]);
		return settled.every(
			(result) => result.status === "fulfilled" && result.value,
		)
			? "revoked"
			: "failed";
	}
	if (!secret) return "failed";
	switch (provider) {
		case "google":
			return (await revokeGoogleConnection(secret)) ? "revoked" : "failed";
		case "nextcloud":
			return (await revokeNextcloudAppPassword(snapshot.connection, secret))
				? "revoked"
				: "failed";
		case "github":
			if (!isPublicGitHubConnection(snapshot.connection.config))
				return "manual";
			return (await requestGitHubCredentialRevocation(secret))
				? "requested"
				: "failed";
	}
}

export async function disconnectOwnedConnection(
	connection: ConnectionPublic,
): Promise<ConnectionRevocation | null> {
	// A provider outage or unreadable credential must still let the owner
	// erase our copy. Do not retain or expose the provider response or secret.
	const revocation = await revokeConnection(connection).catch(
		() => "failed" as const,
	);
	const deleted = await deleteConnection(connection.userId, connection.id);
	return deleted ? revocation : null;
}
