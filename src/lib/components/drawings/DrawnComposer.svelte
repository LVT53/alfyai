<script lang="ts">
import {
	ChevronDown,
	Circle,
	Cpu,
	Paperclip,
	Plug,
	Plus,
	Send,
} from "@lucide/svelte";
import { t } from "$lib/i18n";
import DrawnBar from "./DrawnBar.svelte";
import { isLit } from "./drawing-spot";

let {
	lit = null,
	attachSpot,
	menuOpen = false,
}: {
	lit?: string | null;
	attachSpot?: string;
	menuOpen?: boolean;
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
		<span class="ring drawn-ic"><Circle size="100%" aria-hidden="true" /></span>
	</div>
</div>

<style>
	.drawn-composer {
		display: grid;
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
		color: var(--accent);
	}

	@container (max-width: 220px) {
		.model {
			display: none;
		}
	}
</style>
