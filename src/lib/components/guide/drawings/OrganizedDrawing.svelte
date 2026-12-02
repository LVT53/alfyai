<script lang="ts">
/**
 * The Stay organized section's drawing: the sidebar beside Home. The sidebar
 * shows New chat, Search, Knowledge Base and Guide above Pinned, Projects and Recent; Home is the
 * incognito mask at its corner and its column: the greeting with the record of
 * your weeks, the composer, the projects row and the Recent list with what is
 * running.
 *
 * The spot ids are the guide's `drawingSpot`s for this section
 * (`section-drawing-spots.ts`): `search` is the Search button, `projects` the Projects
 * head, `sidebarList` the whole list (Pinned, Projects and Recent, which the
 * rows of Tidy the sidebar are about), `incognito` the mask and `home` the
 * column. Show me rings the greeting band; the drawing lights the whole
 * column, since the row names what Home holds.
 */
import { Ellipsis, Search, VenetianMask } from "@lucide/svelte";
import DrawingFrame from "$lib/components/drawings/DrawingFrame.svelte";
import { t } from "$lib/i18n";
import DrawnBar from "$lib/components/drawings/DrawnBar.svelte";
import DrawnComposer from "$lib/components/drawings/DrawnComposer.svelte";
import DrawnHomeBand from "$lib/components/drawings/DrawnHomeBand.svelte";
import DrawnHomeProjects from "$lib/components/drawings/DrawnHomeProjects.svelte";
import DrawnRecent from "$lib/components/drawings/DrawnRecent.svelte";
import DrawnSidebar from "$lib/components/drawings/DrawnSidebar.svelte";
import DrawnSpot from "$lib/components/drawings/DrawnSpot.svelte";
import { isLit } from "$lib/components/drawings/drawing-spot";

let { lit = null }: { lit?: string | null } = $props();
</script>

<DrawingFrame>
	<div class="sidebar">
		<DrawnSidebar {lit} spots={{ search: 'search', projects: 'projects', list: 'sidebarList' }} />
	</div>
	<div class="home">
		{#if lit === 'projects'}
			<div class="drawn-project">
				<div class="drawn-project-title">
					<DrawnBar width="54%" />
					<span class="drawn-ic" style:--ic="14"><Ellipsis size="100%" aria-hidden="true" /></span>
				</div>
				<div class="drawn-project-buttons">
					<span>{$t('projects.instructionsLabel')}</span>
					<span>{$t('projects.filesTitle')}</span>
				</div>
				<DrawnComposer />
				<div class="drawn-project-chats">{$t('projects.chats')}</div>
				<DrawnBar width="77%" />
				<DrawnBar width="61%" />
			</div>
		{:else}
			<div class="arm">
				<span
					class="incognito"
					data-drawing-spot="incognito"
					class:drawing-spot-lit={isLit('incognito', lit)}
				>
					<span class="drawn-ic" style:--ic="10"><VenetianMask size="100%" strokeWidth={1.8} aria-hidden="true" /></span>
				</span>
			</div>
			<DrawnSpot spot="home" {lit} radius={6}>
				<div class="column">
					<DrawnHomeBand />
					<DrawnComposer />
					<DrawnHomeProjects />
					<DrawnRecent />
				</div>
			</DrawnSpot>
		{/if}
	</div>
	{#if lit === 'search'}
		<div class="search-drawing">
			<div class="search-drawing-field">
				<span class="drawn-ic" style:--ic="10"><Search size="100%" aria-hidden="true" /></span>
				<span>{$t('searchModal.title')}</span>
			</div>
			<div class="search-drawing-scopes">
				<span>{$t('searchModal.scopeAll')}</span>
				<span>{$t('searchModal.scopeConversations')}</span>
				<span>{$t('searchModal.scopeDocuments')}</span>
			</div>
			<div class="search-drawing-top">{$t('search.topResult')}</div>
			<div class="search-drawing-row"><span></span><i></i></div>
		</div>
	{/if}
</DrawingFrame>

<style>
	.search-drawing {
		position: absolute;
		inset: 10% 5% auto 39%;
		border: 1px solid var(--border-default);
		border-radius: calc(var(--u) * 8);
		background: var(--surface-page);
		box-shadow: var(--shadow-sm);
		color: var(--text-primary);
		font-size: calc(var(--u) * 10);
	}

	.search-drawing-field,
	.search-drawing-scopes,
	.search-drawing-row {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 4);
		padding: calc(var(--u) * 5);
	}

	.search-drawing-field,
	.search-drawing-scopes {
		border-bottom: 1px solid var(--border-subtle);
	}

	.search-drawing-scopes {
		overflow: hidden;
		white-space: nowrap;
		font-size: calc(var(--u) * 8);
	}

	.search-drawing-scopes span {
		padding: calc(var(--u) * 2) calc(var(--u) * 4);
		border-radius: var(--radius-full);
		background: var(--surface-elevated);
	}

	.search-drawing-scopes span:first-child,
	.search-drawing-row {
		background: var(--accent-tint);
	}

	.search-drawing-top {
		padding: calc(var(--u) * 4) calc(var(--u) * 5);
		color: var(--text-muted);
	}

	.search-drawing-row {
		margin: 0 calc(var(--u) * 4) calc(var(--u) * 4);
		border-radius: calc(var(--u) * 4);
	}

	.search-drawing-row span,
	.search-drawing-row i {
		display: block;
		height: calc(var(--u) * 11);
		border-radius: calc(var(--u) * 3);
		background: var(--surface-elevated);
	}

	.search-drawing-row span { width: calc(var(--u) * 11); }
	.search-drawing-row i { width: 52%; height: calc(var(--u) * 4); }
	.drawn-project { display: grid; gap: calc(var(--u) * 7); }
	.drawn-project-title { min-height: calc(var(--u) * 18); display: flex; align-items: center; justify-content: space-between; }
	.drawn-project-buttons { display: flex; gap: calc(var(--u) * 5); }
	.drawn-project-buttons span { padding: calc(var(--u) * 4) calc(var(--u) * 6); border-radius: var(--radius-md); background: var(--surface-hover); font-size: calc(var(--u) * 9); }
	.drawn-project-chats { color: var(--text-primary); font-size: calc(var(--u) * 10); font-weight: 700; }

	.sidebar {
		position: absolute;
		inset: 0 auto 0 0;
		width: 36%;
	}

	.home {
		position: absolute;
		inset: 0 0 0 36%;
		box-sizing: border-box;
		padding: calc(var(--u) * 34) calc(var(--u) * 14) 0 calc(var(--u) * 12);
		background: var(--surface-page);
	}

	/* The mask is at the page's corner, above the column. */
	.arm {
		position: absolute;
		top: calc(var(--u) * 11);
		right: calc(var(--u) * 12);
	}

	.incognito {
		display: flex;
		align-items: center;
		justify-content: center;
		width: calc(var(--u) * 20);
		height: calc(var(--u) * 20);
		border: 1px solid var(--border-default);
		border-radius: 50%;
		background: var(--surface-elevated);
		box-shadow: var(--shadow-sm);
		color: var(--text-secondary);
	}

	.column {
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 8);
		padding: calc(var(--u) * 5);
	}
</style>
