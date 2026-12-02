<script lang="ts">
/**
 * One feature note shared by the landing page and the admin preview.
 *
 * Presentational only: the shell owns eligibility, the showing event and the
 * terminal completion calls, and hands this component callbacks. The note is
 * a labelled region that leaves page focus where it was.
 * The admin preview renders the same card with `preview`, inside an inert
 * wrapper (Task 3), so its X and CTA stay visible but do nothing.
 */
import { ArrowRight, Sparkles } from "@lucide/svelte";
import {
	INTERNAL_ACTION_PREFIX,
	isAllowedActionDestination,
} from "$lib/campaign-action-destinations";
import type { CampaignLocale, FeatureNote } from "$lib/client/api/campaigns";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";

let {
	note,
	locale = "en",
	preview = false,
	onDismiss,
	onAction,
}: {
	note: FeatureNote;
	locale?: CampaignLocale;
	preview?: boolean;
	onDismiss?: () => void;
	onAction?: (destination: string) => void;
} = $props();

// The reader's language first, the other one only as a defensive fallback: a
// published note always carries both, and a draft preview may not yet.
function localized(
	value: { en: string; hu: string } | null | undefined,
): string {
	if (!value) return "";
	const preferred = value[locale]?.trim();
	if (preferred) return preferred;
	return value[locale === "hu" ? "en" : "hu"]?.trim() ?? "";
}

let title = $derived(localized(note.title));
let body = $derived(localized(note.body));
let actionLabel = $derived(localized(note.actionLabel));

/**
 * The stored destination is admin-authored data that becomes a navigation
 * target for every reader, so the shared allow-list is checked here as well
 * as at publish time. A note never uses an `internal:` action: notes link to
 * app routes only (the campaign modal owns in-app actions).
 */
let actionDestination = $derived((note.actionDestination ?? "").trim());
let hasAction = $derived(
	actionDestination.length > 0 &&
		!actionDestination.startsWith(INTERNAL_ACTION_PREFIX) &&
		isAllowedActionDestination(actionDestination) &&
		actionLabel.length > 0,
);

/**
 * The live region mounts empty and receives its text in this effect: a
 * `role="status"` that already carries text when it mounts is commonly not
 * announced, while a later text change on the mounted region is.
 */
let announcement = $state("");
$effect(() => {
	announcement = title ? $t("featureNote.announcement", { title }) : "";
});

function dismiss(): void {
	if (preview) return;
	onDismiss?.();
}

// No preventDefault: the `<a>` itself navigates, and the shell's callback
// only latches the note and writes the terminal state before it does.
function followAction(): void {
	if (preview || !hasAction) return;
	onAction?.(actionDestination);
}
</script>

{#snippet noteAction()}
	<a class="btn-secondary btn-sm" href={actionDestination} onclick={followAction}>
		{actionLabel}<ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
	</a>
{/snippet}

<Notice
	shape="note"
	tone="accent"
	role="region"
	testId="feature-note"
	{title}
	text={body}
	label={$t("featureNote.region")}
	badge={$t("featureNote.new")}
	close={{ label: $t("featureNote.dismiss"), onclick: dismiss }}
	action={hasAction ? noteAction : undefined}
>
	{#snippet icon()}<Sparkles size={20} strokeWidth={1.9} />{/snippet}
	<p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
		{announcement}
	</p>
</Notice>
