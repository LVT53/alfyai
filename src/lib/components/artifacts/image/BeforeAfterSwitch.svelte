<script lang="ts">
// Before / After, as the card and the panel both draw it (plan 2b T2, T3): two
// equal halves and one thumb that slides under the chosen half (transform only,
// MOTION-PARITY 3); the words swap colour at once. One control, so the card's
// switch and the panel's never drift apart.
import SegmentedControl from "$lib/components/ui/SegmentedControl.svelte";
import { t } from "$lib/i18n";

let {
	showing,
	onChange,
	label,
	size = "sm",
	testIdPrefix,
}: {
	showing: "before" | "after";
	onChange: (next: "before" | "after") => void;
	/** The group's accessible name. */
	label: string;
	/** `md` is the panel's: a 44 px target on a touch screen. */
	size?: "sm" | "md";
	/** `image-card` gives `image-card-before` / `image-card-after`. */
	testIdPrefix: string;
} = $props();
</script>

<SegmentedControl
	items={[
		{ id: 'before', label: $t('artifacts.image.card.before'), testId: testIdPrefix + '-before' },
		{ id: 'after', label: $t('artifacts.image.card.after'), testId: testIdPrefix + '-after' },
	]}
	value={showing}
	ariaLabel={label}
	testId={testIdPrefix + '-flip'}
	size={size === 'md' ? 'default' : 'sm'}
	equal
	immediateLabels
	{onChange}
>
	{#snippet option(choice)}
		{@const word = choice === 'before' ? $t('artifacts.image.card.before') : $t('artifacts.image.card.after')}
		<span class="seg-label-stable" data-label={word}><span>{word}</span></span>
	{/snippet}
</SegmentedControl>
