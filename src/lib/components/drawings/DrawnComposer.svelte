<script lang="ts">
import {
	ChevronDown,
	Cpu,
	Paperclip,
	Plug,
	Plus,
	Send,
	VenetianMask,
} from "@lucide/svelte";
import { t } from "$lib/i18n";
import DrawnBar from "./DrawnBar.svelte";
import { isLit } from "./drawing-spot";

let {
	lit = null,
	attachSpot,
	roomSpot,
	menuOpen = false,
	showIncognito = false,
}: {
	lit?: string | null;
	attachSpot?: string;
	roomSpot?: string;
	menuOpen?: boolean;
	showIncognito?: boolean;
} = $props();
</script>

<div class="drawn-composer">
	<div class="field">
		<DrawnBar width="38%" tone="soft" />
		<span class="send"><span class="drawn-ic"><Send size="100%" aria-hidden="true" /></span></span>
	</div>
	<div class="tools">
		<span class="pill" class:on={menuOpen}>
			<span class="drawn-ic"><Plus size="100%" aria-hidden="true" /></span>
		</span>
		<span class="pill" data-drawing-spot={attachSpot} class:drawing-spot-lit={isLit(attachSpot, lit)}>
			<span class="drawn-ic"><Paperclip size="100%" aria-hidden="true" /></span>
			{$t('chat.attachPill')}
		</span>
		<span class="pill model">
			<span class="drawn-ic"><Cpu size="100%" aria-hidden="true" /></span>
			<span class="drawn-ic"><ChevronDown size="100%" aria-hidden="true" /></span>
		</span>
		<span class="pill">
			<span class="drawn-ic"><Plug size="100%" aria-hidden="true" /></span>
			{$t('chat.connectionsPill')}
		</span>
		{#if showIncognito}
			<span class="pill" data-drawing-spot="incognito" class:drawing-spot-lit={isLit('incognito', lit)}>
				<span class="drawn-ic"><VenetianMask size="100%" aria-hidden="true" /></span>
				<span class="incognito-word">{$t('chat.incognitoChip')}</span>
			</span>
		{/if}
		<span class="ring" data-drawing-spot={roomSpot} class:drawing-spot-lit={isLit(roomSpot, lit)}><span class="ring-arc"></span></span>
	</div>
</div>

<style>
	.drawn-composer {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: calc(var(--u) * 4);
	}

	.field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: calc(var(--u) * 27);
		padding: 0 calc(var(--u) * 4) 0 calc(var(--u) * 8);
		border: 1px solid var(--field-line);
		border-radius: calc(var(--u) * 7);
		background: var(--field-fill);
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: calc(var(--u) * 3);
	}

	.pill, .send {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
	}

	.pill {
		--ic: 9;
		gap: calc(var(--u) * 3);
		min-height: calc(var(--u) * 16);
		padding-inline: calc(var(--u) * 4);
		border-radius: var(--radius-full);
		background: var(--soft-track);
	}

	.on {
		background: var(--accent-tint);
		color: var(--accent-text);
	}

	.send {
		width: calc(var(--u) * 19);
		height: calc(var(--u) * 19);
		border-radius: calc(var(--u) * 5);
		background: var(--accent-fill);
		color: var(--on-accent);
	}

	.ring {
		margin-inline-start: auto;
		display: grid;
		place-items: center;
		inline-size: calc(var(--u) * 16);
		block-size: calc(var(--u) * 16);
	}
	.ring-arc {
		inline-size: calc(var(--u) * 9);
		block-size: calc(var(--u) * 9);
		border-radius: 50%;
		background: conic-gradient(var(--accent-text) 64%, var(--border-subtle) 0);
		mask: radial-gradient(transparent 48%, black 53%);
	}

	@container (max-width: 220px) {
		.model, .incognito-word {
			display: none;
		}
	}
</style>
