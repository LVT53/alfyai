<script lang="ts">
// The settings that used to exist only in the environment file. Seven groups
// from the board plus one for the debug flags and stream limits; every row
// says the same four things, and nothing here needs a restart.
import { AlertTriangle, Bolt, Eye, Info, Search } from "@lucide/svelte";
import {
	ADVANCED_GROUP_ORDER,
	ADVANCED_KEY_SPECS,
	type AdminConfigKeySpec,
	type AdvancedGroupId,
	isUnwiredAdminConfigKey,
} from "$lib/config/admin-config-registry";
import { t, type I18nKey } from "$lib/i18n";
import AdvancedRow from "./AdvancedRow.svelte";
import SystemCollapsible from "./SystemCollapsible.svelte";
import { pageForKey } from "./pages";
import "./system.css";

let {
	adminConfig,
	envDefaults = {},
	secretChangedAt = {},
	highlightKey = "",
	isDirty,
	setValue,
	resetValue,
	revertValue,
}: {
	adminConfig: Record<string, string>;
	envDefaults?: Record<string, string>;
	secretChangedAt?: Record<string, string>;
	highlightKey?: string;
	isDirty: (key: string) => boolean;
	setValue: (key: string, value: string) => void;
	resetValue: (key: string) => void;
	revertValue: (key: string) => void;
} = $props();

let filter = $state("");

// Keys a named page already owns (the Atlas per-task model table on AI
// Tasks) are not repeated here — one home per key, or the badges would
// double-count.
const OWNED = ADVANCED_KEY_SPECS.filter(
	(spec) => pageForKey(spec.key) === "advanced",
);

const GROUP_LABEL_KEY: Record<AdvancedGroupId, I18nKey> = {
	limits: "admin.system.advanced.groups.limits",
	atlas: "admin.system.advanced.groups.atlas",
	embeddings: "admin.system.advanced.groups.embeddings",
	memory: "admin.system.advanced.groups.memory",
	routing: "admin.system.advanced.groups.routing",
	models: "admin.system.advanced.groups.models",
	integrations: "admin.system.advanced.groups.integrations",
	debug: "admin.system.advanced.groups.debug",
};

const SANDBOX_CONSTANTS = [
	["SANDBOX_TIMEOUT_MS", "90 s"],
	["SANDBOX_TIMEOUT_JS_MS", "135 s"],
	["SANDBOX_MEMORY_MB", "2 048"],
	["SANDBOX_MAX_FILE_MB", "100"],
	["SANDBOX_MAX_OUTPUT_FILES", "20"],
	["SANDBOX_MAX_TOTAL_OUTPUT_MB", "50"],
] as const;

// Kept out of admin config on purpose — they choose what container runs, where
// it binds, which container gets a command, or they are the key that encrypts
// every stored provider secret.
const ENV_ONLY_KEYS = [
	"SESSION_SECRET",
	"DATABASE_PATH",
	"ALFYAI_API_SIGNING_KEY",
	"PARALLEL_BASE_URL",
	"DOCKER_HOST",
	"ROUTING_ORS_IMAGE",
	"ROUTING_GEOCODER_IMPORT_CONTAINER",
	"ROUTING_REGION_HOST_IP",
	"ROUTING_REGION_XMX",
	"ROUTING_REGIONS_DIR",
	"ROUTING_ON_DEMAND_ENABLED",
	"ROUTING_EXTRACT_MIRRORS",
	"MAP_TILE_UPSTREAM_BASE_URL",
	"MAP_TILES_DIR",
	"TEI_EMBEDDER_API_KEY",
	"TEI_RERANKER_API_KEY",
	"TITLE_GEN_API_KEY",
	"CONTEXT_SUMMARIZER_API_KEY",
	"BODY_SIZE_LIMIT",
];

function labelOf(spec: AdminConfigKeySpec): string {
	return $t(`admin.system.keys.${spec.key}.label` as I18nKey);
}

function meaningOf(spec: AdminConfigKeySpec): string {
	return $t(`admin.system.keys.${spec.key}.meaning` as I18nKey);
}

const matching = $derived.by(() => {
	const needle = filter.trim().toLowerCase();
	if (!needle) return OWNED;
	return OWNED.filter(
		(spec) =>
			spec.key.toLowerCase().includes(needle) ||
			labelOf(spec).toLowerCase().includes(needle) ||
			meaningOf(spec).toLowerCase().includes(needle) ||
			(envDefaults[spec.key] ?? "").toLowerCase().includes(needle),
	);
});

function specsIn(group: AdvancedGroupId): AdminConfigKeySpec[] {
	return matching.filter((spec) => spec.group === group);
}

// The headline used to count every row, inert ones included, under a
// sentence promising "saving here is enough — no restart, no deploy". For a
// key nothing reads, saving here is not enough and never will be. The count
// is now the settings that actually do something; the rest are named
// separately, and only when there are any, so the line disappears by itself
// once they are all wired.
const unwiredKeys = OWNED.filter((spec) => isUnwiredAdminConfigKey(spec.key));
const totalKeys = OWNED.length - unwiredKeys.length;
const unwiredCount = unwiredKeys.length;
</script>

<div class="sys-stack" data-testid="system-page-advanced">
	<section class="card" data-kit>
		<div class="card-head">
			<h3 class="card-title">{$t('admin.system.advanced.title')}</h3>
			<span class="chip chip--status chip--success">
				<Bolt size={9} strokeWidth={2.5} aria-hidden="true" />
				{$t('admin.system.advanced.restartFree')}
			</span>
		</div>
		<p class="card-desc">
			{$t('admin.system.advanced.description', { count: String(totalKeys) })}
			{#if unwiredCount > 0}
				<span data-testid="advanced-unwired-count">
					{$t('admin.system.advanced.unwiredCount', { count: String(unwiredCount) })}
				</span>
			{/if}
		</p>
		<label class="search mt-3">
			<Search size={16} aria-hidden="true" />
			<input
				class="input--bare"
				type="search"
				data-testid="advanced-filter"
				aria-label={$t('admin.system.advanced.search')}
				placeholder={$t('admin.system.advanced.search')}
				bind:value={filter}
			/>
		</label>
	</section>

	{#each ADVANCED_GROUP_ORDER as group (group)}
		{@const specs = specsIn(group)}
		{#if specs.length > 0}
			<SystemCollapsible
				title={$t(GROUP_LABEL_KEY[group])}
				count={specs.length}
				testId={`advanced-group-${group}`}
			>
				{#if group === 'embeddings'}
					<div class="notice notice--card notice--warning" style="margin-bottom: 12px">
						<span class="notice-icon">
							<AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
						</span>
						<span>{$t('admin.system.advanced.teiWarning')}</span>
					</div>
				{:else if group === 'models'}
					<div class="notice notice--card notice--accent" style="margin-bottom: 12px">
						<span class="notice-icon">
							<Info size={14} strokeWidth={2} aria-hidden="true" />
						</span>
						<span>{$t('admin.system.advanced.contextRule')}</span>
					</div>
				{/if}

				<div class="table-wrap">
					<table class="table table--compact table--editable table--stack-settings sys-table">
						<colgroup>
							<col style="width: 37%" />
							<col style="width: 36%" />
							<col style="width: 15%" />
							<col style="width: 12%" />
						</colgroup>
						<thead>
							<tr>
								<th>{$t('admin.system.settingLabel')}</th>
								<th>{$t('admin.system.valueLabel')}</th>
								<th>{$t('admin.system.defaultLabel')}</th>
								<th>{$t('admin.system.takesEffect')}</th>
							</tr>
						</thead>
						<tbody>
							{#each specs as spec (spec.key)}
								<AdvancedRow
									{spec}
									value={adminConfig[spec.key] ?? ''}
									defaultValue={envDefaults[spec.key] ?? ''}
									secretChangedAt={secretChangedAt[spec.key] ?? ''}
									dirty={isDirty(spec.key)}
									highlighted={highlightKey === spec.key}
									onchange={(next) => setValue(spec.key, next)}
									onReset={() => resetValue(spec.key)}
									onRevert={() => revertValue(spec.key)}
								/>
							{/each}
						</tbody>
					</table>
				</div>

				{#if group === 'limits'}
					<div class="notice notice--card" style="margin-top: 12px; display: block">
						<p class="sys-eyebrow" style="margin: 0 0 6px">
							{$t('admin.system.advanced.sandboxTitle')}
						</p>
						<div class="sys-grid3">
							{#each SANDBOX_CONSTANTS as [name, value] (name)}
								<span class="sys-xs">
									<span class="setting-key" style="display: inline">{name}</span>
									<span class="sys-num" style="float: right">{value}</span>
								</span>
							{/each}
						</div>
						<p class="sys-help" style="margin-top: 8px">
							{$t('admin.system.advanced.sandboxNote')}
						</p>
					</div>
				{:else if group === 'routing'}
					<div class="sys-row-control" style="margin-top: 12px">
						<span class="sys-xs sys-muted">
							{$t('admin.system.advanced.routingReference')}
						</span>
						<span class="chip chip--status chip--muted sys-mono-text">
							ORS_BASE_URL · {adminConfig.ORS_BASE_URL || $t('admin.system.emptyValue')}
						</span>
						<span class="chip chip--status chip--muted sys-mono-text">
							GEOCODER_BASE_URL · {adminConfig.GEOCODER_BASE_URL || $t('admin.system.emptyValue')}
						</span>
					</div>
				{/if}
			</SystemCollapsible>
		{/if}
	{/each}

	{#if matching.length === 0}
		<p class="empty empty--compact" data-kit>{$t('admin.system.search.empty', { query: filter })}</p>
	{/if}

	<section class="card" data-kit data-testid="advanced-env-only">
		<div class="sys-card-head">
			<span class="sys-grow">
				<h3 class="card-title">{$t('admin.system.advanced.envOnlyTitle')}</h3>
				<p class="card-desc">{$t('admin.system.advanced.envOnlyNote')}</p>
			</span>
			<span class="sys-card-actions">
				<span class="chip chip--status chip--muted">
					<Eye size={10} strokeWidth={2.5} aria-hidden="true" />
					{$t('admin.system.nav.readOnly')}
				</span>
			</span>
		</div>
		<div class="sys-row-control">
			{#each ENV_ONLY_KEYS as key (key)}
				<span class="chip chip--status chip--muted sys-mono-text">{key}</span>
			{/each}
		</div>
	</section>
</div>
