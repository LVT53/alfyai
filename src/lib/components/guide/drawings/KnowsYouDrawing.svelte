<script lang="ts">
/**
 * The Memory page's subject index (scope, Add, the Overview row, search,
 * subjects and the Earlier row) sits beside Preferences and Assistant.
 * The Memory spot lights the Knowledge list and the settings switch. The other
 * spots follow the model, style, instructions, Pictures and videos, and Skills rows.
 */
import { ChevronRight, Pencil } from "@lucide/svelte";
import DrawingFrame from "$lib/components/drawings/DrawingFrame.svelte";
import DrawnBar from "$lib/components/drawings/DrawnBar.svelte";
import DrawnButton from "$lib/components/drawings/DrawnButton.svelte";
import DrawnMemoryProfile from "$lib/components/drawings/DrawnMemoryProfile.svelte";
import DrawnSelect from "$lib/components/drawings/DrawnSelect.svelte";
import DrawnSettingsCard from "$lib/components/drawings/DrawnSettingsCard.svelte";
import DrawnSettingsRow from "$lib/components/drawings/DrawnSettingsRow.svelte";
import DrawnSpot from "$lib/components/drawings/DrawnSpot.svelte";
import DrawnSwitch from "$lib/components/drawings/DrawnSwitch.svelte";
import DrawnIndex from "$lib/components/drawings/DrawnIndex.svelte";
import { t } from "$lib/i18n";

let { lit = null }: { lit?: string | null } = $props();
</script>

<DrawingFrame>
	<div class="knowledge">
		<DrawnIndex active="memory" {lit} spot="memory" />
		<DrawnMemoryProfile {lit} spot="memory" />
	</div>
	<div class="settings">
		<DrawnSettingsCard>
			<DrawnSpot spot="style" {lit} bleed={4}>
				<DrawnSettingsRow label="settings_defaultModel" stacked>
					<DrawnSelect />
				</DrawnSettingsRow>
				<DrawnSettingsRow label="settings_conversationStyle" stacked divider>
					<DrawnSelect />
				</DrawnSettingsRow>
			</DrawnSpot>
			<DrawnSpot spot="memory" {lit} bleed={4}>
				<DrawnSettingsRow label="profileTab.learnFromChats" divider>
					<DrawnSwitch />
					<span class="state">{$t('profileTab.memoryOn')}</span>
				</DrawnSettingsRow>
			</DrawnSpot>
		</DrawnSettingsCard>
		<DrawnSettingsCard>
			<DrawnSpot spot="instructions" {lit} bleed={4}>
				<DrawnSettingsRow label="profileTab.personalInstructions" stacked>
					<div class="instructions">
						<span class="preview"><DrawnBar width="54%" tone="soft" /></span>
						<DrawnButton word="profileTab.personalInstructionsEdit" icon={Pencil} />
					</div>
				</DrawnSettingsRow>
			</DrawnSpot>
			<DrawnSpot spot="pictures" {lit} bleed={4}>
				<DrawnSettingsRow label="profileTab.picturesAndVideos" divider>
					<DrawnSwitch />
					<span class="state">{$t('profileTab.picturesAndVideosOn')}</span>
				</DrawnSettingsRow>
			</DrawnSpot>
			<DrawnSpot spot="skills" {lit} bleed={4}>
				<DrawnSettingsRow label="settings_skillsManagerSummaryLabel" divider>
					<span class="drawn-ic text-text-muted" style:--ic="9"><ChevronRight size="100%" strokeWidth={2} aria-hidden="true" /></span>
				</DrawnSettingsRow>
			</DrawnSpot>
		</DrawnSettingsCard>
	</div>
</DrawingFrame>

<style>
	/* Two pages side by side, as the Make drawing sets its chat beside its panel. */
	.knowledge,
	.settings {
		position: absolute;
		top: 0;
		bottom: 0;
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 5);
		box-sizing: border-box;
		padding: calc(var(--u) * 8) calc(var(--u) * 9);
		background: var(--surface-page);
	}

	.knowledge {
		flex-direction: row;
		align-items: flex-start;
		left: 0;
		width: 50%;
		border-right: 1px solid var(--border-default);
	}

	.settings {
		right: 0;
		left: 50%;
	}

	.instructions {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 4);
	}

	/* What is saved, shown on one line: a box with its start in it. */
	.preview {
		display: flex;
		flex: 1;
		align-items: center;
		min-width: 0;
		height: calc(var(--u) * 14);
		padding: 0 calc(var(--u) * 5);
		border: 1px solid var(--border-subtle);
		border-radius: calc(var(--u) * 4);
		background: var(--surface-page);
	}

	.state {
		color: var(--text-muted);
		font-size: calc(var(--u) * 7.5);
	}
</style>
