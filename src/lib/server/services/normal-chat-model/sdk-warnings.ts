import type { LogWarningsFunction, Warning } from "ai";

// Where the AI SDK's warnings go: the server log. A line is built from the
// warning's own words only (feature or setting, the SDK's explanation, provider
// and model), never from the call, so it carries no prompt or reply text.

const loggedDeprecations = new Set<string>();

/**
 * The two deprecations every affected call repeats: the `image` content part,
 * kept so that a stored pause can still be read after a rollback, and a
 * hyphenated provider name as a `providerOptions` key.
 */
function isRepeatingDeprecation(setting: string): boolean {
	return (
		setting === '"image" content part' ||
		/^providerOptions key '[^']*-[^']*'$/.test(setting)
	);
}

function describeWarning(warning: Warning): object {
	switch (warning.type) {
		case "unsupported":
		case "compatibility":
			return {
				type: warning.type,
				feature: warning.feature,
				details: warning.details,
			};
		case "deprecated":
			return {
				type: warning.type,
				setting: warning.setting,
				message: warning.message,
			};
		case "other":
			return { type: warning.type, message: warning.message };
		default:
			// A kind this code does not know: nothing says what its fields hold.
			return { type: (warning as { type: string }).type };
	}
}

export const logSdkWarnings: LogWarningsFunction = ({
	warnings,
	provider,
	model,
}) => {
	for (const warning of warnings) {
		if (
			warning.type === "deprecated" &&
			isRepeatingDeprecation(warning.setting)
		) {
			if (loggedDeprecations.has(warning.setting)) continue;
			loggedDeprecations.add(warning.setting);
		}
		console.warn(
			`[AI_SDK] Warning ${JSON.stringify({ ...describeWarning(warning), provider, model })}`,
		);
	}
};

export function installSdkWarningLog(): void {
	globalThis.AI_SDK_LOG_WARNINGS = logSdkWarnings;
}
