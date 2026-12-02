import type { ServerLoad } from "@sveltejs/kit";
import { redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import {
	getAvailableModelsWithProviders,
	getConfig,
	getReadAloudUrl,
} from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { users } from "$lib/server/db/schema";
import {
	drivePilotEnabled,
	gmailPilotEnabled,
	googleCalendarWriteReviewEnabled,
} from "$lib/server/env";
import type { UserSettings } from "$lib/server/services/auth-types";
import { resolveUserModelPreference } from "$lib/server/services/model-preferences";
import {
	listBuiltInVoices,
	readAloudSettingsFor,
} from "$lib/server/services/read-aloud";
import { getTwoStepStatus } from "$lib/server/services/two-step";
import { legacySettingsDestination } from "./legacy-settings-links";

export const load = async (event: Parameters<ServerLoad>[0]) => {
	if (!event.locals.user) throw redirect(302, "/login");

	const legacy =
		event.url.searchParams.get("section") ?? event.url.searchParams.get("tab");
	if (legacy) {
		const destination = legacySettingsDestination(
			legacy,
			event.url.searchParams,
		);
		if (destination) redirect(307, destination);
	}
	const [userRow] = await db
		.select()
		.from(users)
		.where(eq(users.id, event.locals.user.id));
	if (!userRow) throw redirect(302, "/login");

	const runtime = getConfig();
	const resolvedModelPreference = await resolveUserModelPreference(
		userRow.preferredModel,
		userRow.modelPreferenceMode,
		runtime,
	);

	const userSettings: UserSettings = {
		id: userRow.id,
		email: userRow.email,
		name: userRow.name,
		role: userRow.role as "user" | "admin",
		preferences: {
			preferredModel: resolvedModelPreference.preference,
			effectiveModel: resolvedModelPreference.effectiveModel,
			systemDefaultModel: resolvedModelPreference.systemDefaultModel,
			theme: (userRow.theme ?? "system") as "system" | "light" | "dark",
			titleLanguage: (userRow.titleLanguage ?? "auto") as "auto" | "en" | "hu",
			uiLanguage: (userRow.uiLanguage ?? "en") as "en" | "hu",
			timeZone: userRow.timeZone ?? null,
			preferredPersonalityId: userRow.preferredPersonalityId ?? null,
			sidebarProjectsExpanded: userRow.sidebarProjectsExpanded ?? true,
			sidebarChatsExpanded: userRow.sidebarChatsExpanded ?? true,
			memoryEnabled: userRow.memoryEnabled ?? true,
			picturesAndVideosEnabled: userRow.picturesAndVideosEnabled ?? true,
			sendWithEnter: userRow.sendWithEnter ?? false,
			personalInstructions: userRow.personalInstructions ?? null,
		},
		profilePicture: userRow.profilePicture ?? null,
	};

	// The Account card's row (spec §3.2). A timestamp, not a formatted date:
	// the reader's own language formats it in the browser (R17).
	const twoStepStatus = await getTwoStepStatus(userRow.id);
	const twoStep = {
		enabled: twoStepStatus.enabled,
		since: twoStepStatus.since?.getTime() ?? null,
		backupCodesLeft: twoStepStatus.backupCodesLeft,
	};

	// The Read aloud card's voices, in the page's own data: the card draws them in
	// its first paint, so nothing below it moves when they would have arrived.
	const readAloudVoices =
		getReadAloudUrl() === ""
			? null
			: {
					builtIn: listBuiltInVoices(),
					...(await readAloudSettingsFor(userRow.id)),
				};

	const availableModels = await getAvailableModelsWithProviders();
	const modelNames: Record<string, string> = {
		model1: runtime.model1.displayName,
		model2: runtime.model2.displayName,
	};
	for (const m of availableModels) {
		modelNames[m.id] = m.displayName;
	}

	return {
		userSettings,
		drivePilotEnabled: drivePilotEnabled(userRow.id),
		gmailPilotEnabled: gmailPilotEnabled(userRow.id),
		googleCalendarWriteReviewEnabled: googleCalendarWriteReviewEnabled(
			userRow.id,
		),
		twoStep,
		modelNames,
		availableModels,
		composerCommandRegistryEnabled: runtime.composerCommandRegistryEnabled,
		readAloudVoices,
	};
};
