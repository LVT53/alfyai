import { redirect } from "@sveltejs/kit";
import { count } from "drizzle-orm";
import {
	ADMIN_CONFIG_KEYS,
	getAvailableModelsWithProviders,
	getConfig,
	getEnvDefaults,
	getResolvedAdminConfigValues,
} from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { adminConfig, users } from "$lib/server/db/schema";
import {
	isSecretConfigKey,
	SECRET_MASK,
} from "$lib/server/services/admin-effective-config";
import { getTwoStepStatus } from "$lib/server/services/two-step";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) redirect(302, "/login");
	if (user.role !== "admin") redirect(307, "/settings");

	const runtime = getConfig();
	const [configRows, availableModels, twoStep, [userCount]] = await Promise.all(
		[
			db.select().from(adminConfig),
			getAvailableModelsWithProviders(),
			getTwoStepStatus(user.id),
			db.select({ value: count() }).from(users),
		],
	);

	return {
		currentUserId: user.id,
		adminHasTwoStep: twoStep.enabled,
		adminConfigKeys: ADMIN_CONFIG_KEYS,
		currentConfigValues: getResolvedAdminConfigValues(runtime),
		configOverrides: Object.fromEntries(
			configRows.map(({ key, value }) => [
				key,
				isSecretConfigKey(key) && value.trim() !== "" ? SECRET_MASK : value,
			]),
		),
		envDefaults: getEnvDefaults(),
		modelNames: {
			model1: runtime.model1.displayName,
			model2: runtime.model2.displayName,
			...Object.fromEntries(
				availableModels.map((model) => [model.id, model.displayName]),
			),
		},
		availableModels,
		userCount: userCount?.value ?? 0,
	};
};
