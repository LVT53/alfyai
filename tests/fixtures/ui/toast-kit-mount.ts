import { mount } from "svelte";
import { get } from "svelte/store";
import Toast from "$lib/components/ui/Toast.svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { clearToasts, showToast } from "$lib/stores/toast";

export type ToastFixtureWindow = Window & {
	toastKit: {
		push(message: string, action?: "common.tryAgain" | "common.undo"): void;
		clear: typeof clearToasts;
		actions: string[];
	};
};

uiLanguage.set(document.documentElement.lang === "hu" ? "hu" : "en");
mount(Toast, { target: document.body });

const actions: string[] = [];
Object.assign(window, {
	toastKit: {
		push(message, action) {
			showToast({
				type: action === "common.tryAgain" ? "error" : "success",
				message,
				duration: 0,
				actionLabel: action && get(t)(action),
				onAction: action ? () => actions.push(action) : undefined,
			});
		},
		clear: clearToasts,
		actions,
	} satisfies ToastFixtureWindow["toastKit"],
});
