<script module lang="ts">
export type SlideRailItem = {
	localId: string;
	title: string;
	thumbnailUrl: string | null;
	failing: boolean;
	isSetup: boolean;
	/** What stands where the slide's number does; "" for none. A tour's steps are 1, 2, 3 and its summary slide has no number. */
	label?: string;
	/** A word after the title, instead of the setup tag. */
	tag?: string | null;
	/** False for a slide that can have no picture (a tour's), so the rail holds no empty picture slot for it. */
	picture?: boolean;
};
</script>

<script lang="ts">
import { Image as ImageIcon, Plus, TriangleAlert } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type { I18nKey } from "$lib/i18n";

let {
	slides,
	activeIndex = 0,
	editable = true,
	eyebrow = "admin.campaigns.slides",
	onSelect,
	onAdd,
}: {
	slides: SlideRailItem[];
	activeIndex?: number;
	editable?: boolean;
	/** i18n key for the rail's heading: "Slides", or "Note" for a note's one card. */
	eyebrow?: I18nKey;
	onSelect: (index: number) => void;
	onAdd: () => void;
} = $props();
</script>

<div class="slide-rail">
	<p class="eyebrow">{$t(eyebrow)}</p>

	<div class="rail-list">
		{#each slides as slide, index (slide.localId)}
			<button
				type="button"
				class="slide-item list-row list-row--option list-row--active-fill"
				class:is-active={index === activeIndex}
				aria-pressed={index === activeIndex}
				data-testid="admin-campaign-slide-thumb"
				onclick={() => onSelect(index)}
			>
				{#if slide.picture !== false}
					<span class="thumb">
						{#if slide.thumbnailUrl}
							<img src={slide.thumbnailUrl} alt="" loading="lazy" />
						{:else}
							<span class="thumb-empty"><ImageIcon size={16} strokeWidth={1.8} aria-hidden="true" /></span>
						{/if}
					</span>
				{/if}
				<span class="slide-item-row">
					{#if slide.label !== ''}
						<span class="slide-index">{slide.label ?? index + 1}</span>
					{/if}
					<span class="slide-title">{slide.title}</span>
					{#if slide.isSetup && !slide.tag}
						<span class="chip chip--status chip--muted">{$t('admin.campaigns.slideKind.setup')}</span>
					{/if}
					{#if slide.failing}
						<span class="slide-warning" title={$t('admin.campaigns.checklist.slideHasIssues')}>
							<TriangleAlert size={11} strokeWidth={2.2} aria-hidden="true" />
						</span>
					{/if}
				</span>
				<!-- Under the title, not beside it: the column is too narrow to share a line with a word. -->
				{#if slide.tag}
					<span class="slide-tag chip chip--status chip--muted">{slide.tag}</span>
				{/if}
			</button>
		{/each}

		{#if slides.length === 0}
			<p class="rail-note">{$t('admin.campaigns.noSlides')}</p>
		{/if}
	</div>

	{#if editable}
		<button type="button" class="add-slide btn-secondary btn-sm btn-touch" onclick={onAdd}>
			<Plus size={12} strokeWidth={2} aria-hidden="true" />
			{$t('admin.campaigns.addSlide')}
		</button>
	{/if}
</div>

<style>
	.slide-rail {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.eyebrow {
		font-size: 0.625rem;
		font-weight: 600;

		letter-spacing: 0.08em;
		color: var(--text-muted);
	}

	.rail-list {
		display: flex;
		flex-direction: column;
		gap: 3px;
		max-height: min(60vh, 34rem);
		overflow-y: auto;
	}

	.rail-note {
		padding: 0.5rem 0.25rem;
		font-size: var(--text-2xs);
		color: var(--text-muted);
		line-height: 1.5;
	}

	.slide-item { flex-direction: column; align-items: stretch; }

	.thumb {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 10;
		overflow: hidden;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		background: var(--surface-elevated);
	}

	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.thumb-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		color: var(--text-muted);
		opacity: 0.7;
	}

	.slide-item-row {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		min-width: 0;
	}

	.slide-index {
		font-size: 0.66rem;
		color: var(--text-muted);
		opacity: 0.75;
	}

	.slide-title {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-2xs);
		font-weight: 500;
		color: var(--text-primary);
	}

	.slide-tag {
		align-self: flex-start;
	}

	.slide-warning {
		flex-shrink: 0;
		display: inline-flex;
		color: var(--danger);
	}

	/* Stacked layout: the rail becomes a filmstrip instead of a column of
	   full-width thumbnails. */
	@media (max-width: 1023px) {
		.rail-list {
			flex-direction: row;
			max-height: none;
			overflow-x: auto;
			padding-bottom: 0.25rem;
		}

		.slide-item {
			/* `min-width: 0` as well as the basis: a flex item's automatic minimum
			   size is its min-content width, which the slide title pushes past
			   140px — leaving every frame a different width and, through the
			   16:10 thumbnail, a different height. */
			flex: 0 0 140px;
			min-width: 0;
		}

		.add-slide {
			width: auto;
			align-self: flex-start;

		}
	}
</style>
