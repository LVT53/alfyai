<script lang="ts">
import { Pencil, Trash2 } from "@lucide/svelte";
import { tick } from "svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import { ALFY_EMPTY_REPLY_MARKER, ALFY_PARTIAL_REFUSAL_SUFFIX, ALFY_REFUSED_MARKER } from "$lib/shared/artifact-document/alfy-reply";

let { comment, active, onGoto, onSave, onDelete }: {
	comment: ArtifactComment;
	active: boolean;
	onGoto: (() => void) | undefined;
	onSave: (body: string) => Promise<void>;
	onDelete: () => void;
} = $props();

let editing = $state(false);
let saving = $state(false);
let failed = $state(false);
let draft = $state("");
let field = $state<HTMLTextAreaElement>();
let editButton = $state<HTMLButtonElement>();
const quote = $derived(comment.anchor?.kind === "text" ? comment.anchor.quote : null);
const date = $derived(new Date(comment.createdAt));
const formattedDate = $derived(new Intl.DateTimeFormat($uiLanguage, { dateStyle: "medium", timeStyle: "short" }).format(date));

async function edit(): Promise<void> {
	draft = comment.body;
	failed = false;
	editing = true;
	await tick();
	field?.focus();
}

async function stopEditing(): Promise<void> {
	editing = false;
	await tick();
	editButton?.focus();
}

async function save(event: SubmitEvent): Promise<void> {
	event.preventDefault();
	if (saving || !draft.trim()) return;
	saving = true;
	failed = false;
	try {
		await onSave(draft.trim());
		await stopEditing();
	} catch {
		failed = true;
	} finally {
		saving = false;
	}
}

function legacyText(body: string): string {
	const partial = body.endsWith(ALFY_PARTIAL_REFUSAL_SUFFIX);
	const text = partial ? body.slice(0, -ALFY_PARTIAL_REFUSAL_SUFFIX.length) : body;
	const words = text === ALFY_EMPTY_REPLY_MARKER
		? $t("artifacts.document.comment.alfyDone")
		: text === ALFY_REFUSED_MARKER ? $t("artifacts.document.comment.alfyRefused") : text;
	return partial ? words + "\n" + $t("artifacts.document.comment.alfyPartialRefusal") : words;
}
</script>

<article class="note-card" class:is-current={active} data-testid="document-note">
	{#if quote && onGoto}
		<button type="button" class="note-card-quote" title={quote} onclick={onGoto}>“{quote}”</button>
	{:else if quote}
		<p class="note-card-quote" title={quote}>“{quote}”</p>
	{/if}
	{#if !onGoto}
		<p class="note-card-gone">{$t('artifacts.document.note.gone')}</p>
	{/if}
	{#if editing}
		<form onsubmit={save}>
			<textarea class="input" rows="3" bind:this={field} bind:value={draft}
				aria-label={$t('artifacts.document.note.editLabel')}
				placeholder={$t('artifacts.document.note.placeholder')} disabled={saving}></textarea>
			{#if failed}<p class="inline-error" role="alert">{$t('artifacts.document.note.saveFailed')}</p>{/if}
			<div class="note-card-actions">
				<button type="button" class="btn-ghost" disabled={saving} onclick={stopEditing}>{$t('common.cancel')}</button>
				<button type="submit" class="btn-primary" disabled={saving || !draft.trim()}>{$t('artifacts.document.note.save')}</button>
			</div>
		</form>
	{:else}
		<p class="note-card-text">{comment.body}</p>
	{/if}
	{#each comment.replies as reply (reply.id)}
		<div class="note-card-earlier">
			<strong>{reply.author === 'alfy' ? $t('artifacts.document.note.alfyEarlier') : $t('artifacts.document.note.youEarlier')}</strong>
			<p class="note-card-text">{reply.author === 'alfy' ? legacyText(reply.body) : reply.body}</p>
		</div>
	{/each}
	<div class="note-card-footer">
		<time datetime={date.toISOString()} title={formattedDate}>{formattedDate}</time>
		{#if !editing && comment.author === 'user'}
			<div class="note-card-actions">
				<button type="button" class="btn-icon-bare" bind:this={editButton} onclick={edit}
					aria-label={$t('artifacts.document.note.editLabel')} title={$t('artifacts.document.note.edit')}>
					<Pencil size={16} aria-hidden="true" />
				</button>
				<button type="button" class="btn-icon-bare" onclick={onDelete}
					aria-label={$t('artifacts.document.note.deleteLabel')} title={$t('artifacts.document.note.delete')}>
					<Trash2 size={16} aria-hidden="true" />
				</button>
			</div>
		{/if}
	</div>
</article>
