<script lang="ts">
/** The Documents toolbar and the first visible library rows. */
import {
	Ellipsis,
	Image,
	LayoutList,
	ListFilter,
	Search,
	SquarePen,
	Table,
	Upload,
} from "@lucide/svelte";
import type { Component } from "svelte";
import { t } from "$lib/i18n";
import DrawnBar from "./DrawnBar.svelte";
import DrawnButton from "./DrawnButton.svelte";

const ROWS: readonly { icon: Component; name: string; when: string }[] = [
	{ icon: SquarePen, name: "58%", when: "30%" },
	{ icon: Image, name: "44%", when: "34%" },
];
</script>

<div class="drawn-documents">
	<div class="toolbar">
		<span class="search">
			<span class="drawn-ic" style:--ic="9"><Search size="100%" aria-hidden="true" /></span>
			<span>{$t("knowledge.searchPlaceholder")}</span>
		</span>
		<DrawnButton word="knowledge.filter" icon={ListFilter} variant="secondary" />
		<DrawnButton word="knowledge.list" icon={LayoutList} variant="secondary" />
		<DrawnButton word="knowledge.tableView" icon={Table} variant="secondary" />
		<DrawnButton word="knowledge.upload" icon={Upload} variant="positive" />
	</div>
	<div class="day">{$t("knowledge.thisWeek")}</div>
	<div class="list">
		{#each ROWS as row}
			<div class="row">
				<span class="drawn-ic kind"><row.icon size="100%" strokeWidth={2} aria-hidden="true" /></span>
				<span class="name"><DrawnBar width={row.name} /><DrawnBar width={row.when} tone="soft" /></span>
    <span class="drawn-ic kind"><Ellipsis size="100%" aria-hidden="true" /></span>
			</div>
		{/each}
	</div>
</div>

<style>
	.drawn-documents {
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 5);
	}

	.toolbar {
		display: flex;
		gap: calc(var(--u) * 3);
	}

	.search {
		display: flex;
		flex: 1;
		align-items: center;
		min-width: 0;
		gap: calc(var(--u) * 3);
		padding-inline: calc(var(--u) * 6);
		border: 1px solid var(--border-subtle);
		border-radius: min(var(--radius-control), calc(var(--u) * 4));
		background: var(--surface-elevated);
		color: var(--text-muted);
		font-size: calc(var(--u) * 7.5);
		white-space: nowrap;
	}

	.search > span:last-child {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.day { font-size: calc(var(--u) * 6); color: var(--text-muted); }

	.list {
		border: 1px solid var(--border-default);
		border-radius: calc(var(--u) * 5);
		background: var(--surface-elevated);
	}

	.row {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 6);
		height: calc(var(--u) * 15);
		padding: 0 calc(var(--u) * 7);
	}

	.row + .row {
		border-top: 1px solid var(--border-subtle);
	}

	.kind {
		--ic: 9;
		color: var(--icon-muted);
	}

	.name {
		display: flex;
		flex: 1;
		min-width: 0;
		flex-direction: column;
		gap: calc(var(--u) * 2);
	}
</style>
