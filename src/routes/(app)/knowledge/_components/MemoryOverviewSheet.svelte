<script lang="ts">
/**
 * The Overview of a scope (Memory part 3): a bottom sheet on a phone, a
 * centred dialog on a computer. Opening it shows the kept Overview, or writes
 * one with the local model ("Writing your overview…"), then the paragraph,
 * what it was written from, Rewrite and Done. Closing it while it is written
 * leaves the writing to finish on the server, so it is there next time.
 */
import { Sparkle, X } from "@lucide/svelte";
import { onMount } from "svelte";
import {
	fetchMemoryOverview,
	writeMemoryOverview,
} from "$lib/client/api/memory";
import { ApiError } from "$lib/client/api/http";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import Spinner from "$lib/components/ui/Spinner.svelte";
import { t } from "$lib/i18n";
import type { MemoryOverview, MemoryScope } from "$lib/memory-types";
import { uiLanguage } from "$lib/stores/settings";
import { mentionedWhen } from "./memory-when";
let {
	scope,
	title,
	onClose,
}: {
	scope: MemoryScope;
	title: string;
	onClose: () => void;
} = $props();
let phase = $state<"loading" | "writing" | "written" | "failed">("loading");
let overview = $state<MemoryOverview | null>(null);
// How many entries the Overview is written from; 0 until the kept Overview's
// read has said (when that read fails it is not known, and the sheet does not
// claim a number).
let count = $state(0);
let changed = $state(false);
const abort = new AbortController();
const JUST_NOW_MS = 120_000;
function aborted(cause: unknown) {
	return cause instanceof Error && cause.name === "AbortError";
}
async function write(rewrite: boolean) {
	phase = "writing";
	changed = false;
	try {
		const result = await writeMemoryOverview(scope, rewrite, abort.signal);
		overview = result;
		count = result.currentCount;
		phase = "written";
	} catch (cause) {
		if (aborted(cause)) return;
		changed =
			cause instanceof ApiError &&
			cause.status === 409 &&
			cause.message === "overview_changed";
		phase = "failed";
	}
}
async function start() {
	try {
		const kept = await fetchMemoryOverview(scope, abort.signal);
		count = kept.currentCount;
		if (kept.state === "written") {
			overview = kept;
			phase = "written";
			return;
		}
	} catch (cause) {
		if (aborted(cause)) return;
	}
	await write(false);
}
onMount(() => {
	void start();
	return () => abort.abort();
});
const footnote = $derived.by(() => {
	if (!overview || overview.text === null) return "";
	const from = overview.writtenFrom ?? overview.currentCount;
	const partial = from < overview.currentCount;
	const writtenAt = overview.writtenAt
		? Date.parse(overview.writtenAt)
		: Number.NaN;
	if (Number.isNaN(writtenAt) || Date.now() - writtenAt < JUST_NOW_MS)
		return partial
			? $t("memorySubjects.writtenNowRecent", {
					count: from,
					total: overview.currentCount,
				})
			: $t("memorySubjects.writtenNow", { count: from });
	const when = mentionedWhen(overview.writtenAt, new Date(), $uiLanguage);
	const words =
		when === null || when.kind === "today"
			? $t("memorySubjects.today")
			: when.kind === "yesterday"
				? $t("memorySubjects.yesterday")
				: when.kind === "daysAgo"
					? $t("memorySubjects.daysAgo", { count: when.count })
					: when.text;
	return partial
		? $t("memorySubjects.writtenEarlierRecent", {
				count: from,
				total: overview.currentCount,
				when: words,
			})
		: $t("memorySubjects.writtenEarlier", { count: from, when: words });
});
</script>
<DialogShell {title} titleVisuallyHidden {onClose} maxWidthClass="max-w-[640px]" phonePresentation="sheet">
 <div class="memory-overview-sheet" data-testid="memory-overview-sheet" aria-busy={phase === "loading" || phase === "writing"}>
  <div class="memory-overview-sheet-head">
   <span class="tile tile--accent" data-kit><Sparkle size={18} strokeWidth={1.75} aria-hidden="true"/></span>
   <span class="memory-overview-sheet-title" aria-hidden="true">{title}</span>
   <button type="button" class="btn-icon btn-touch memory-overview-close" aria-label={$t("common.close")} onclick={onClose}><X size={20} strokeWidth={1.8} aria-hidden="true"/></button>
  </div>
  {#if phase === "writing"}
   <div class="memory-overview-writing" role="status">
    <Spinner size={24} class="memory-overview-spinner" />
    <p class="memory-overview-writing-title">{$t("memorySubjects.writing")}</p>
    {#if count > 0}<p class="memory-overview-writing-from">{$t("memorySubjects.writingFrom", { count })}</p>{/if}
   </div>
  {/if}
  {#if phase === "loading" || phase === "writing"}
   <div class="memory-overview-skeleton" aria-hidden="true"><span class="skeleton skeleton-line" style="--w: 92%"></span><span class="skeleton skeleton-line" style="--w: 82%"></span><span class="skeleton skeleton-line" style="--w: 64%"></span></div>
  {:else if phase === "written" && overview?.text}
   <p class="memory-prose memory-overview-text" data-memory-overview-text>{overview.text}</p>
   <p class="memory-overview-footnote">{footnote}</p>
   <div class="memory-overview-actions"><button type="button" class="btn-secondary memory-overview-action" onclick={() => void write(true)}>{$t("memorySubjects.rewrite")}</button><button type="button" class="btn-primary memory-overview-action" onclick={onClose}>{$t("memorySubjects.done")}</button></div>
  {:else if phase === "failed"}
   <p class="memory-overview-failed" role="alert">{$t(changed ? "memorySubjects.overviewChanged" : "memorySubjects.overviewFailed")}</p>
   <div class="memory-overview-actions"><button type="button" class="btn-secondary memory-overview-action" onclick={() => void write(false)}>{$t("memorySubjects.tryAgain")}</button><button type="button" class="btn-primary memory-overview-action" onclick={onClose}>{$t("memorySubjects.done")}</button></div>
  {/if}
 </div>
</DialogShell>
<style>
.memory-overview-sheet {
	color: var(--text-primary);
}
.memory-overview-sheet-head {
	display: flex;
	align-items: center;
	gap: var(--space-md);
	margin-bottom: var(--space-md);
}
.memory-overview-sheet-title {
	flex: 1;
	min-width: 0;
	font-size: var(--text-lg);
	font-weight: 600;
	line-height: 1.3;
	overflow-wrap: anywhere;
}
.memory-overview-close {
	flex: none;
	margin-inline-end: calc(-1 * var(--space-sm));
}
.memory-overview-writing {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: var(--space-xs);
	padding: var(--space-md) 0 var(--space-sm);
	text-align: center;
}
:global(.memory-overview-spinner) {
	margin-bottom: var(--space-sm);
	color: var(--accent);
}
@media (prefers-reduced-motion: reduce) {
	:global(.memory-overview-spinner) {
		animation: none;
	}
}
.memory-overview-writing-title {
	font-size: var(--text-base);
	font-weight: 600;
	line-height: 1.3;
}
.memory-overview-writing-from {
	font-size: var(--text-sm);
	line-height: 1.5;
	color: var(--text-muted);
}
.memory-overview-skeleton {
	display: flex;
	flex-direction: column;
	padding: var(--space-lg) 0 var(--space-sm);
}
.memory-overview-text {
	margin: 0;
}
.memory-overview-footnote {
	margin-top: var(--space-md);
	font-size: var(--text-sm);
	line-height: 1.5;
	color: var(--text-muted);
}
.memory-overview-failed {
	font-size: var(--text-sm);
	line-height: 1.6;
}
.memory-overview-actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--space-sm);
	margin-top: var(--space-lg);
}
@media (max-width: 639.98px) {
	.memory-overview-actions {
		justify-content: stretch;
	}
	.memory-overview-action {
		flex: 1;
	}
}
</style>
