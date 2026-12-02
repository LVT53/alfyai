import { json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import type { ModelId } from "$lib/model-types";
import { requireAuth } from "$lib/server/auth/hooks";
import {
	getAvailableModelsWithProviders,
	getConfig,
} from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { users } from "$lib/server/db/schema";
import { invalidateHomeSummary } from "$lib/server/services/home-summary";
import { setMemoryEnabled } from "$lib/server/services/memory-profile/migration-policy";
import {
	modelPreferenceStorageForExplicitChoice,
	modelPreferenceStorageForSystemDefault,
} from "$lib/server/services/model-preferences";
import { isUiLanguage, writeUiLanguage } from "$lib/server/ui-language";
import { validateInstructionInput } from "$lib/shared/instructions";
import { isValidTimeZone } from "$lib/shared/time-zone";
import type { RequestHandler } from "./$types";

const VALID_THEMES = ["system", "light", "dark"];
const VALID_TITLE_LANGUAGES = ["auto", "en", "hu"];

export const PATCH: RequestHandler = async (event) => {
	requireAuth(event);
	const userId = event.locals.user?.id;

	let body: {
		preferredModel?: unknown;
		theme?: unknown;
		titleLanguage?: unknown;
		uiLanguage?: unknown;
		timeZone?: unknown;
		preferredPersonalityId?: unknown;
		sidebarProjectsExpanded?: unknown;
		sidebarChatsExpanded?: unknown;
		memoryEnabled?: unknown;
		picturesAndVideosEnabled?: unknown;
		sendWithEnter?: unknown;
		personalInstructions?: unknown;
	};
	try {
		body = await event.request.json();
	} catch {
		return json({ error: "Invalid JSON" }, { status: 400 });
	}

	const updates: Record<string, unknown> = { updatedAt: new Date() };

	if (body.preferredModel !== undefined) {
		if (body.preferredModel === null) {
			Object.assign(
				updates,
				await modelPreferenceStorageForSystemDefault(getConfig()),
			);
		} else {
			const validModels = new Set(
				(await getAvailableModelsWithProviders()).map((model) => model.id),
			);
			if (!validModels.has(body.preferredModel as ModelId)) {
				return json({ error: "Invalid preferredModel" }, { status: 400 });
			}
			Object.assign(
				updates,
				await modelPreferenceStorageForExplicitChoice(
					body.preferredModel as ModelId,
					getConfig(),
				),
			);
		}
	}

	if (body.theme !== undefined) {
		if (!VALID_THEMES.includes(body.theme as string)) {
			return json({ error: "Invalid theme" }, { status: 400 });
		}
		updates.theme = body.theme;
	}

	if (body.titleLanguage !== undefined) {
		if (!VALID_TITLE_LANGUAGES.includes(body.titleLanguage as string)) {
			return json({ error: "Invalid titleLanguage" }, { status: 400 });
		}
		updates.titleLanguage = body.titleLanguage;
	}

	if (body.uiLanguage !== undefined) {
		if (!isUiLanguage(body.uiLanguage)) {
			return json({ error: "Invalid uiLanguage" }, { status: 400 });
		}
		updates.uiLanguage = body.uiLanguage;
	}

	// An IANA name this runtime can read, or nothing is stored: the model is
	// told this zone as the person's clock, and an unreadable one would leave
	// it saying "unknown" for good. There is no null: a zone is replaced, never
	// cleared, and the browser saves its own again whenever none is stored.
	if (body.timeZone !== undefined) {
		if (!isValidTimeZone(body.timeZone)) {
			return json({ error: "Invalid timeZone" }, { status: 400 });
		}
		updates.timeZone = body.timeZone;
	}

	if (body.preferredPersonalityId !== undefined) {
		updates.preferredPersonalityId =
			body.preferredPersonalityId === null
				? null
				: String(body.preferredPersonalityId);
	}

	if (body.sidebarProjectsExpanded !== undefined) {
		updates.sidebarProjectsExpanded = Boolean(body.sidebarProjectsExpanded);
	}

	if (body.sidebarChatsExpanded !== undefined) {
		updates.sidebarChatsExpanded = Boolean(body.sidebarChatsExpanded);
	}

	if (body.memoryEnabled !== undefined) {
		if (typeof body.memoryEnabled !== "boolean")
			return json({ error: "Invalid memoryEnabled" }, { status: 400 });
	}

	// The person's own "Pictures and videos" switch, on their own row: the
	// turn reads it to offer make_image and make_video or not
	// (images/picture-making.ts). Only a boolean: "false" read as truthy would
	// switch it on.
	if (body.picturesAndVideosEnabled !== undefined) {
		if (typeof body.picturesAndVideosEnabled !== "boolean") {
			return json(
				{ error: "Invalid picturesAndVideosEnabled" },
				{ status: 400 },
			);
		}
		updates.picturesAndVideosEnabled = body.picturesAndVideosEnabled;
	}

	// The person's own "Send with Enter" switch, on their own row: the message
	// box reads it to send on Enter (components/chat/composer-keys.ts). Only a
	// boolean, for the same reason as the switch above.
	if (body.sendWithEnter !== undefined) {
		if (typeof body.sendWithEnter !== "boolean") {
			return json({ error: "Invalid sendWithEnter" }, { status: 400 });
		}
		updates.sendWithEnter = body.sendWithEnter;
	}

	if (body.personalInstructions !== undefined) {
		const result = validateInstructionInput(body.personalInstructions);
		if (!result.ok) {
			return json(
				{
					error:
						result.error === "too_long"
							? "Instructions are too long"
							: "Invalid personalInstructions",
				},
				{ status: 400 },
			);
		}
		// Never truncate: over the limit is the 400 above, so what lands here
		// is text the dialog's own counter already accepted.
		updates.personalInstructions = result.value;
	}

	await db.update(users).set(updates).where(eq(users.id, userId));
	if (typeof body.memoryEnabled === "boolean")
		await setMemoryEnabled(userId, body.memoryEnabled);

	// The home screen's figures and running-job labels are written in the UI
	// language and cached per user for 30 seconds: a person who switches
	// language should not see the old one's phase labels for half a minute.
	if (isUiLanguage(body.uiLanguage)) {
		invalidateHomeSummary(userId);
		writeUiLanguage(event.cookies, body.uiLanguage);
	}

	return json({ success: true });
};
