<script lang="ts">
/**
 * The Your account section's drawing: four sections from the Settings page. At the left, the account card's password and two-step rows and the Your Activity card; at the right, the
 * Preferences card's Appearance and Interface language and the Data & privacy
 * card's Import and Download rows.
 *
 * The spot ids are the guide's `drawingSpot`s for this section
 * (`section-drawing-spots.ts`): `twoStep` is the row, `activity` and `data`
 * their whole cards, and `language` the two rows of the look and the language
 * (the row of the guide is about both).
 */
import { ChevronRight, ShieldCheck } from "@lucide/svelte";
import DrawingFrame from "$lib/components/drawings/DrawingFrame.svelte";
import DrawnBar from "$lib/components/drawings/DrawnBar.svelte";
import DrawnButton from "$lib/components/drawings/DrawnButton.svelte";
import DrawnSegmented from "$lib/components/drawings/DrawnSegmented.svelte";
import DrawnSettingsCard from "$lib/components/drawings/DrawnSettingsCard.svelte";
import DrawnSettingsRow from "$lib/components/drawings/DrawnSettingsRow.svelte";
import DrawnSpot from "$lib/components/drawings/DrawnSpot.svelte";
import { t } from "$lib/i18n";

let { lit = null }: { lit?: string | null } = $props();
</script>

<DrawingFrame>
	<div class="page">
		<div class="column">
			<DrawnSettingsCard title="settings_sectionAccount">
				<DrawnSettingsRow label="account.password">
					<DrawnButton variant="secondary" word="account.changePassword" />
				</DrawnSettingsRow>
				<DrawnSpot spot="twoStep" {lit} bleed={4}>
					<DrawnSettingsRow label="profileTab.twoStepTitle" help={['92%', '66%']} stacked divider>
						<span class="drawn-status">{$t('account.twoStepOff')}</span>
						<DrawnButton variant="secondary" word="profileTab.twoStepTurnOn" icon={ShieldCheck} />
					</DrawnSettingsRow>
				</DrawnSpot>
			</DrawnSettingsCard>
			<DrawnSpot spot="activity" {lit}>
				<DrawnSettingsCard title="analytics.period.thisMonth">
 <div class="stats">
  <span class="stat"><DrawnBar width="38%" thick /><span>{$t("profileTab.messages")}</span></span>
  <span class="stat"><DrawnBar width="26%" thick /><span>{$t("profileTab.conversations")}</span></span>
  <span class="stat"><DrawnBar width="52%" thick /><span>{$t("analytics.cost")}</span></span>
 </div>
 <DrawnSettingsRow label="profileTab.activityOpen" divider>
  <ChevronRight size={11} aria-hidden="true" />
 </DrawnSettingsRow>
</DrawnSettingsCard>
			</DrawnSpot>
		</div>
		<div class="column">
			<DrawnSettingsCard title="settings_sectionPreferences">
				<DrawnSpot spot="language" {lit} bleed={4}>
					<DrawnSettingsRow label="settings_appearance" stacked>
						<DrawnSegmented options={['settings_system', 'settings_light', 'settings_dark']} />
					</DrawnSettingsRow>
					<DrawnSettingsRow label="settings_interfaceLanguage" stacked divider>
						<DrawnSegmented options={['profileTab.langEnglish', 'profileTab.langHungarian']} />
					</DrawnSettingsRow>
				</DrawnSpot>
			</DrawnSettingsCard>
			<DrawnSpot spot="data" {lit}>
				<DrawnSettingsCard title="settings_sectionDataPrivacy">
					<DrawnSettingsRow label="chatgptImport.settingsButton" stacked>
						<DrawnButton variant="secondary" word="profileTab.importChooseZip" />
					</DrawnSettingsRow>
					<DrawnSettingsRow label="settings_downloadMyData" stacked divider>
						<DrawnButton variant="secondary" word="profileTab.prepareArchive" />
					</DrawnSettingsRow>
				</DrawnSettingsCard>
			</DrawnSpot>
		</div>
	</div>
</DrawingFrame>

<style>
	.page {
		position: absolute;
		inset: 0;
		display: flex;
		gap: calc(var(--u) * 8);
		box-sizing: border-box;
		padding: calc(var(--u) * 10) calc(var(--u) * 10) 0;
		background: var(--surface-page);
	}

	.column {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: calc(var(--u) * 6);
		min-width: 0;
	}

	.drawn-status {
		padding: 0 calc(var(--u) * 4);
		color: var(--text-muted);
		font-size: calc(var(--u) * 8);
	}


	.stats {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: calc(var(--u) * 5);
		margin-top: calc(var(--u) * 5);
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 4);
		font-size: calc(var(--u) * 7);
		color: var(--text-secondary);
		overflow-wrap: anywhere;
	}
</style>
