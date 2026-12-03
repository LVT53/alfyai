<script lang="ts">
import { ChevronDown, ChevronUp, Search } from "@lucide/svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { intlLocale } from "$lib/utils/locale";
import type { Snippet } from "svelte";
import { untrack } from "svelte";
import {
	type ColumnType,
	filterRows,
	type SortDir,
	sortRows,
	type TableColumn,
	type TableRow,
} from "./table-sort";

interface DataTableProps {
	label?: string;
	freeLabel?: string;
	dense?: boolean;
	compactSort?: boolean;
	rowHeaders?: boolean;
	columns: TableColumn[];
	rows: TableRow[];
	/** Initial sort column + direction. */
	initialSort?: { key: string; dir: SortDir };
	/** Show a filter input above the table. */
	filterable?: boolean;
	/** Restrict filtering to these keys (defaults to all columns). */
	filterKeys?: string[];
	/** Placeholder text for the filter input (pass a localized string). */
	filterPlaceholder?: string;
	/** Optional pinned summary row (rendered last, not sorted/filtered). */
	totalRow?: TableRow;
	/**
	 * Optional custom cell renderers keyed by column key. When a column has a
	 * matching snippet, its body cells render the snippet — receiving
	 * `(row, value)` — instead of the default formatted text. Sorting and
	 * filtering still operate on the underlying `row[key]` value, so custom
	 * rendering (e.g. a leading icon) stays decoupled from the data. Kept
	 * generic: the caller decides which column opts in and what it renders.
	 * The pinned `totalRow` always uses the default text (never a custom cell).
	 */
	cells?: Record<string, Snippet<[TableRow, unknown]>>;
	/**
	 * Cap the body to this many rows (from the current sort/filter) until
	 * expanded. Omit for the previous unbounded behaviour. Pairs with
	 * `showAllLabel`/`showFewerLabel` for the footer line — both are plain,
	 * pre-localized strings so this component stays i18n-agnostic.
	 */
	maxRows?: number;
	/** Footer link text shown while collapsed, e.g. "Showing 10 of 34 · View all 34 →". */
	showAllLabel?: string;
	/** Footer link text shown while expanded, e.g. "Show fewer". */
	showFewerLabel?: string;
}

let {
	label,
	freeLabel,
	dense = false,
	compactSort = false,
	rowHeaders = false,
	columns,
	rows,
	initialSort,
	filterable = false,
	filterKeys,
	filterPlaceholder = "Filter…",
	totalRow,
	cells,
	maxRows,
	showAllLabel = "View all",
	showFewerLabel = "Show fewer",
}: DataTableProps = $props();

// Capture the initial sort once; the input props are not meant to be reactive
// after mount (the header buttons drive sortKey/sortDir thereafter).
let sortKey = $state(
	untrack(
		() =>
			initialSort?.key ??
			columns.find((column) => column.sortable !== false)?.key ??
			"",
	),
);
let sortDir = $state<SortDir>(untrack(() => initialSort?.dir ?? "desc"));
let query = $state("");
let expanded = $state(false);

const activeColumn = $derived(
	columns.find((column) => column.key === sortKey && column.sortable !== false),
);

let visibleRows = $derived.by(() => {
	const filtered = filterable
		? filterRows(rows, query, filterKeys ?? columns.map((c) => c.key))
		: rows;
	if (!activeColumn) return filtered;
	const type = activeColumn.sortType ?? activeColumn.type;
	return sortRows(
		filtered,
		activeColumn.sortKey ?? sortKey,
		sortDir,
		type,
		intlLocale($uiLanguage),
	);
});

// The cap only applies while the row set is actually longer than it, so a row
// set that shrinks below `maxRows` (e.g. a filter change) shows every row and
// drops the footer, whether or not it was expanded at the time. `expanded` is
// deliberately left alone: it is the reader's own choice, and re-applies if
// the rows grow past the cap again.
let isCappable = $derived(
	Boolean(maxRows) && visibleRows.length > (maxRows ?? 0),
);
let displayRows = $derived(
	isCappable && !expanded ? visibleRows.slice(0, maxRows) : visibleRows,
);

function toggleSort(key: string) {
	if (sortKey === key) {
		sortDir = sortDir === "asc" ? "desc" : "asc";
	} else {
		sortKey = key;
		sortDir = "desc";
	}
}

function alignClass(align: TableColumn["align"]): string {
	if (align === "right") return "text-right";
	if (align === "center") return "text-center";
	return "text-left";
}

const numberFmt = $derived(
	new Intl.NumberFormat(intlLocale($uiLanguage), { useGrouping: "always" }),
);
const usdFmt = $derived(
	new Intl.NumberFormat(intlLocale($uiLanguage), {
		style: "currency",
		currency: "USD",
		currencyDisplay: "narrowSymbol",
		useGrouping: "always",
	}),
);

function formatCell(
	value: unknown,
	type: ColumnType,
	allowFree = true,
): string {
	if (value == null) return "";
	if (type === "usd") {
		const n =
			typeof value === "number" ? value : Number.parseFloat(String(value));
		return n === 0 && allowFree && freeLabel
			? freeLabel
			: Number.isFinite(n)
				? usdFmt.format(n)
				: String(value);
	}
	if (type === "tokens" || type === "number") {
		const n =
			typeof value === "number" ? value : Number.parseFloat(String(value));
		return Number.isFinite(n) ? numberFmt.format(n) : String(value);
	}
	return String(value);
}

function isNumeric(type: ColumnType): boolean {
	return type !== "text";
}
</script>

{#if filterable}
	<label class="search mb-3">
		<Search size={16} aria-hidden="true" />
		<input
			type="search"
			aria-label={filterPlaceholder}
			bind:value={query}
			placeholder={filterPlaceholder}
			class="input--bare"
		/>
	</label>
{/if}

<div class="table-wrap data-table data-table--records" class:has-compact-sort={compactSort} class:has-total={totalRow} class:is-dense={dense} style:--record-cols={Math.min(4, Math.max(1, columns.length - 1))}>
	<!-- Explicit table roles preserve the accessible table when the narrow layout changes display. -->
 <!-- svelte-ignore a11y_no_redundant_roles -->
 <table class="table" aria-label={label} role="table">
		<!-- svelte-ignore a11y_no_redundant_roles -->
  <thead role="rowgroup">
			{#if compactSort}
				<tr class="table-compact-sort">
					<td colspan={columns.length}>
						<label class="select">
							<select aria-label={$t('analytics.sortBy')} value={sortKey} onchange={(e) => toggleSort(e.currentTarget.value)}>
								{#each columns.filter((column) => column.sortable !== false) as column (column.key)}
									<option value={column.key}>{column.label}</option>
								{/each}
							</select>
							<ChevronDown size={16} aria-hidden="true" />
						</label>
						<button type="button" class="btn-secondary" onclick={() => toggleSort(sortKey)}
							aria-label={$t(sortDir === 'asc' ? 'analytics.sortDescending' : 'analytics.sortAscending')}>
							{#if sortDir === 'asc'}<ChevronUp size={16} aria-hidden="true" />{:else}<ChevronDown size={16} aria-hidden="true" />{/if}
						</button>
					</td>
				</tr>
			{/if}
			<!-- svelte-ignore a11y_no_redundant_roles -->
   <tr role="row">
				{#each columns as col (col.key)}
					<th
 role="columnheader" scope="col" aria-label={col.label} aria-sort={col.sortable !== false && sortKey === col.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
						class="border-b border-border py-2 pr-3 text-[0.8rem] font-medium text-text-muted {alignClass(
							col.align ?? (isNumeric(col.type) ? 'right' : 'left'),
						)}"
					>
						{#if col.sortable !== false}<button
							type="button"
							class="table-sort"
							onclick={() => toggleSort(col.key)}
						>
							<span>{col.label}</span>
							{#if sortKey === col.key}
								{#if sortDir === "asc"}<ChevronUp size={14} aria-hidden="true" />{:else}<ChevronDown size={14} aria-hidden="true" />{/if}
							{/if}
						</button>{:else}{col.label}{/if}
					</th>
				{/each}
			</tr>
		</thead>
		<!-- svelte-ignore a11y_no_redundant_roles -->
  <tbody role="rowgroup">
			{#each displayRows as row (row)}
				<!-- svelte-ignore a11y_no_redundant_roles -->
   <tr role="row">
					{#each columns as col, index (col.key)}
						{@const rowHeader = rowHeaders && index === 0}
						<svelte:element
							this={rowHeader ? "th" : "td"}
							role={rowHeader ? "rowheader" : "cell"}
							scope={rowHeader ? "row" : undefined}
							data-label={rowHeader ? undefined : col.label}
							class="border-b border-border py-2 pr-3 text-text-secondary {alignClass(
								col.align ?? (isNumeric(col.type) ? 'right' : 'left'),
							)} {isNumeric(col.type) ? 'table-num tabular-nums' : ''}"
						>
							{#if cells?.[col.key]}
								{@render cells[col.key](row, row[col.key])}
							{:else}
								{formatCell(row[col.key], col.type)}
							{/if}
						</svelte:element>
					{/each}
				</tr>
			{/each}
		</tbody>
			{#if totalRow}
 <!-- svelte-ignore a11y_no_redundant_roles -->
  <tfoot role="rowgroup">
				<!-- svelte-ignore a11y_no_redundant_roles -->
   <tr role="row" class="font-medium text-text-primary">
					{#each columns as col (col.key)}
						<td
 role="cell" data-label={col.label}
							class="py-2 pr-3 {alignClass(
								col.align ?? (isNumeric(col.type) ? 'right' : 'left'),
							)} {isNumeric(col.type) ? 'table-num tabular-nums' : ''}"
						>
							{formatCell(totalRow[col.key], col.type, false)}
						</td>
					{/each}
				</tr>
 </tfoot>
			{/if}
	</table>
</div>
{#if isCappable}
	<div class="mt-2 text-[0.8rem]">
		{#if expanded}
			<button
				type="button"
				class="text-text-muted underline-offset-2 rounded-sm transition-colors duration-150 hover:text-accent hover:underline focus-visible:text-accent focus-visible:underline"
				onclick={() => (expanded = false)}
			>
				{showFewerLabel}
			</button>
		{:else}
			<button
				type="button"
				class="text-text-muted underline-offset-2 rounded-sm transition-colors duration-150 hover:text-accent hover:underline focus-visible:text-accent focus-visible:underline"
				onclick={() => (expanded = true)}
			>
				{showAllLabel}
			</button>
		{/if}
	</div>
{/if}
