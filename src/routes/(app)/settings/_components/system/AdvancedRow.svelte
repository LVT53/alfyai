<script lang="ts">
// One Advanced row, saying the same four things every time: what it is in
// plain words, the value, the default, and when the change takes effect.
import { ChevronDown, Bolt, Clock, Pencil, RotateCcw } from "@lucide/svelte";
import {
	type AdminConfigKeySpec,
	fromDisplayNumber,
	toDisplayNumber,
	validateAdminConfigValue,
} from "$lib/config/admin-config-registry";
import { t, type I18nKey } from "$lib/i18n";
import SecretField from "./SecretField.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import ValueField from "./ValueField.svelte";
import { readFieldRefusals } from "./field-refusals";
import "./system.css";

const refusal = readFieldRefusals();

let {
	spec,
	value,
	defaultValue = "",
	secretChangedAt = "",
	dirty = false,
	highlighted = false,
	error = "",
	onchange,
	onReset,
	onRevert,
}: {
	spec: AdminConfigKeySpec;
	value: string;
	defaultValue?: string;
	secretChangedAt?: string;
	dirty?: boolean;
	highlighted?: boolean;
	error?: string;
	onchange: (next: string) => void;
	onReset: () => void;
	onRevert: () => void;
} = $props();

const label = $derived($t(`admin.system.keys.${spec.key}.label` as I18nKey));
const meaning = $derived(
	$t(`admin.system.keys.${spec.key}.meaning` as I18nKey),
);

const unitLabel = $derived(
	(spec.control.kind === "int" || spec.control.kind === "number") &&
		spec.control.unit
		? $t(`admin.system.unit.${spec.control.unit}` as I18nKey)
		: "",
);

const shownValue = $derived(toDisplayNumber(spec, value ?? ""));
const shownDefault = $derived(
	defaultValue === ""
		? $t("admin.system.emptyValue")
		: `${toDisplayNumber(spec, defaultValue)}${unitLabel ? ` ${unitLabel}` : ""}`,
);

const effectLabel = $derived(
	spec.effect === "live"
		? $t("admin.system.effect.live")
		: spec.effect === "next-run"
			? $t("admin.system.effect.nextRun")
			: spec.effect === "unwired"
				? $t("admin.system.effect.unwired")
				: $t("admin.system.effect.restart"),
);

const effectHint = $derived(
	spec.effect === "live"
		? $t("admin.system.effect.liveHint")
		: spec.effect === "next-run"
			? $t("admin.system.effect.nextRunHint")
			: spec.effect === "unwired"
				? $t("admin.system.effect.unwiredHint")
				: $t("admin.system.effect.restartHint"),
);

// A key nothing reads yet. The row still appears — an admin searching for
// the key should find it and learn WHY it does nothing, rather than
// concluding the screen is missing a setting — but every control on it is
// read-only, it is left out of the save payload upstream, and
// PUT /api/admin/config drops it. The chip in the last column already said
// "no effect yet" and was not enough: it sat four columns away from an
// editable field that accepted a number and a Save that said "Configuration
// saved."
const inert = $derived(spec.effect === "unwired");

function write(shown: string) {
	onchange(fromDisplayNumber(spec, shown));
}

const localError = $derived.by(() => {
	if (error) return error;
	const result = validateAdminConfigValue(spec, value ?? "");
	if (result.ok) return "";
	if (result.reason === "not-a-number")
		return $t("admin.system.invalid.number");
	if (result.reason === "below-min") {
		return $t("admin.system.invalid.min", {
			limit: toDisplayNumber(spec, String(result.limit ?? 0)),
		});
	}
	if (result.reason === "above-max") {
		return $t("admin.system.invalid.max", {
			limit: toDisplayNumber(spec, String(result.limit ?? 0)),
		});
	}
	if (result.reason === "invalid-url") return $t("admin.system.invalid.url");
	return $t("admin.system.invalid.option");
});
</script>

<tr
	class:sys-tr-dirty={dirty}
	class:sys-tr-highlight={highlighted}
	data-config-key={spec.key}
	data-unwired={inert ? 'true' : undefined}
	data-testid={`advanced-row-${spec.key}`}
>
	<td class="sys-td-primary">
		<span class="sys-label">
			<!-- A boolean row's control is a `role="switch"` button and a secret
			     row's is a Replace button; neither is a labelable element, so a
			     `for=` on them would be an inert click target. Those two carry
			     their own aria-label instead. -->
			{#if spec.control.kind === 'bool' || spec.control.kind === 'secret'}
				<span>{label}</span>
			{:else}
				<label for={`adv-${spec.key}`}>{label}</label>
			{/if}
			{#if dirty}
				<span class="chip chip--status chip--accent">
					<Pencil size={9} strokeWidth={2.5} aria-hidden="true" />
					{$t('admin.system.unsaved')}
				</span>
			{/if}
		</span>
		<span class="setting-key sys-nowrap">{spec.key}</span>
		<p class="sys-help">{meaning}</p>
		{#if spec.warn}
			<p class="sys-help" style="color: var(--warning)">
				{$t('admin.system.advanced.owntracksWarning')}
			</p>
		{/if}
	</td>

	<td data-label={$t('admin.system.valueLabel')}>
		<div class="sys-row-control">
			{#if spec.control.kind === 'bool'}
				<Toggle
					id={`adv-${spec.key}`}
					ariaLabel={label}
					checked={value === 'true'}
					disabled={inert}
					onChange={(next) => onchange(next ? 'true' : 'false')}
				/>
				<span class="sys-xs sys-muted">
					{value === 'true' ? $t('admin.enabled') : $t('admin.disabled')}
				</span>
			{:else if spec.control.kind === 'secret'}
				<SecretField
					inputId={`adv-${spec.key}`}
					label={label}
					value={value ?? ''}
					lastChanged={secretChangedAt}
					onchange={onchange}
					onCancelReplace={onRevert}
				/>
			{:else if spec.control.kind === 'select'}
				<div class="select sys-input-md">
					<select
						id={`adv-${spec.key}`}
						aria-label={label}
						disabled={inert}
						value={value ?? ''}
						onchange={(event) => onchange(event.currentTarget.value)}
					>
						{#each spec.control.options as option (option)}
							<option value={option}>
								{option === '' ? $t('admin.system.emptyValue') : option}
							</option>
						{/each}
					</select>
					<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
				</div>
			{:else if spec.control.kind === 'int' || spec.control.kind === 'number'}
				<ValueField
					id={`adv-${spec.key}`}
					type="number"
					size="sm"
					label={label}
					unit={unitLabel}
					invalid={Boolean(localError)}
					disabled={inert}
					value={shownValue}
					placeholder={toDisplayNumber(spec, defaultValue)}
					onchange={write}
				/>
			{:else}
				<ValueField
					id={`adv-${spec.key}`}
					label={label}
					mono={spec.control.kind === 'url'}
					disabled={inert}
					value={value ?? ''}
					placeholder={defaultValue}
					onchange={onchange}
				/>
			{/if}

			{#if !inert && (dirty || (value ?? '') !== defaultValue)}
				<button
					type="button"
					class="btn-secondary btn-sm"
					aria-label={$t('admin.system.resetToDefaultA11y', { label })}
					onclick={onReset}
				>
					<RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
					{$t('admin.system.resetToDefault')}
				</button>
			{/if}
		</div>
		{#if inert}
			<p class="sys-help" data-testid={`advanced-unwired-note-${spec.key}`}>
				{$t('admin.system.effect.unwiredNote')}
			</p>
		{:else if localError || refusal?.(spec.key)}
			<p class="sys-error" role="alert">{localError || refusal?.(spec.key)}</p>
		{/if}
	</td>

	<td class="sys-num" data-label={$t('admin.system.defaultLabel')}>{shownDefault}</td>

	<td data-label={$t('admin.system.takesEffect')}>
		<span
			class="chip chip--status"
			class:chip--success={spec.effect === 'live'}
			class:chip--muted={spec.effect !== 'live'}
			title={effectHint}
		>
			{#if spec.effect === 'live'}
				<Bolt size={9} strokeWidth={2.5} aria-hidden="true" />
			{:else}
				<Clock size={9} strokeWidth={2.5} aria-hidden="true" />
			{/if}
			{effectLabel}
		</span>
	</td>
</tr>
