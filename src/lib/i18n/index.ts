import { derived } from "svelte/store";
import { uiLanguage } from "$lib/stores/settings";
import aboutDict from "./about";
import artifactsDict from "./artifacts";
import chatDict from "./chat";
import commonDict from "./common";
import connectionsDict from "./connections";
import guideDict from "./guide";
import instructionsDict from "./instructions";
import knowledgeDict from "./knowledge";
import legalDict from "./legal";
import projectsDict from "./projects";
import readAloudDict from "./read-aloud";
import settingsDict from "./settings";
import skillsDict from "./skills";
import toolRowsDict from "./tool-rows";

/**
 * Key Naming Convention
 * --------------------
 * All i18n keys use dot-separated hierarchical naming:
 *   {group}.{subgroup}.{specificName}
 *
 * Examples:
 *   sidebar.newChat        -> sidebar New Chat button
 *   analytics.stats.messagesSent  -> analytics stats label
 *   settings.avatar        -> settings Avatar section
 *   login.welcomeBack      -> login page welcome text
 *   common.confirm         -> shared confirm button
 *   common.cancel          -> shared cancel button
 *
 * Group categories:
 *   - sidebar, header, layout (navigation/layout)
 *   - chat, messageArea, messageInput (chat components)
 *   - knowledge, filePreview (knowledge components)
 *   - settings, settingsAnalytics, settingsAdministration (settings)
 *   - admin (admin panel)
 *   - analytics (analytics tab)
 *   - login (login page)
 *   - common (shared UI components like ConfirmDialog, ErrorMessage)
 *   - fileProduction (job-backed produced-file components)
 *   - pageTitle (HTML <title> tags)
 *   - legal (privacy policy content — PrivacyPolicy.svelte, rendered at the
 *     public /privacy route; the Settings entry row just links there)
 *
 * All keys must exist in BOTH en and hu dictionaries.
 */

const dictionary = {
	en: {
		...commonDict.en,
		...aboutDict.en,
		...artifactsDict.en,
		...chatDict.en,
		...connectionsDict.en,
		...guideDict.en,
		...instructionsDict.en,
		...knowledgeDict.en,
		...legalDict.en,
		...projectsDict.en,
		...readAloudDict.en,
		...settingsDict.en,
		...skillsDict.en,
		...toolRowsDict.en,
	},
	hu: {
		...commonDict.hu,
		...aboutDict.hu,
		...artifactsDict.hu,
		...chatDict.hu,
		...connectionsDict.hu,
		...guideDict.hu,
		...instructionsDict.hu,
		...knowledgeDict.hu,
		...legalDict.hu,
		...projectsDict.hu,
		...readAloudDict.hu,
		...settingsDict.hu,
		...skillsDict.hu,
		...toolRowsDict.hu,
	},
} as const;

export type I18nKey = keyof typeof dictionary.en;

export const t = derived(uiLanguage, ($uiLanguage) => {
	const lang = dictionary[$uiLanguage] ?? dictionary.en;
	return (key: I18nKey, params?: Record<string, string | number>) => {
		let value: string = lang[key] ?? dictionary.en[key] ?? key;
		for (const [name, replacement] of Object.entries(params ?? {})) {
			// Minimal ICU-style plural: {name, plural, one {...} other {...}}.
			const count = Number(replacement);
			value = value.replace(
				new RegExp(
					`\\{${name}, plural, one \\{([^{}]*)\\} other \\{([^{}]*)\\}\\}`,
					"g",
				),
				(_, one: string, other: string) => (count === 1 ? one : other),
			);
			// A function, so the text goes in as it is: a string replacement would read
			// `$$`, `$&`, `$`` and `$'` in it as patterns, and a parameter is often a
			// person's words, a label, a filename or a title.
			value = value.replaceAll(`{${name}}`, () => String(replacement));
		}
		return value;
	};
});
