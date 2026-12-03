<script lang="ts">
import { Pencil, Trash2 } from "@lucide/svelte";
import { tick } from "svelte";
import { type I18nKey, t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import {
	ALFY_EMPTY_REPLY_MARKER,
	ALFY_PARTIAL_REFUSAL_SUFFIX,
	ALFY_REFUSED_MARKER,
	splitSkippedOps,
} from "$lib/shared/artifact-document/alfy-reply";

let {
	comment,
	active,
	onGoto,
	onSave,
	onDelete,
	location,
	goneText,
	testId = "document-note",
}: {
	comment: ArtifactComment;
	location?: string;
	goneText?: string;
	testId?: string;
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
const quote = $derived(
	comment.anchor?.kind === "text" ? comment.anchor.quote : null,
);
const date = $derived(new Date(comment.createdAt));
const formattedDate = $derived(
	new Intl.DateTimeFormat($uiLanguage, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(date),
);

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

function legacyText(raw: string): string {
	const { text: body, skipped } = splitSkippedOps(raw);
	const partial = body.endsWith(ALFY_PARTIAL_REFUSAL_SUFFIX);
	const text = partial
		? body.slice(0, -ALFY_PARTIAL_REFUSAL_SUFFIX.length)
		: body;
	let words = text;
	if (text === ALFY_EMPTY_REPLY_MARKER) words = $t("artifacts.note.alfyDone");
	if (text === ALFY_REFUSED_MARKER) {
		words = $t(
			location
				? "artifacts.canvas.note.alfyRefused"
				: "artifacts.note.alfyRefused",
		);
	}
	const lines = [words];
	if (partial) lines.push($t("artifacts.note.alfyPartialRefusal"));
	for (const item of skipped) {
		const key = `artifacts.canvas.refusal.${item.reason}` as I18nKey;
		const reason = $t(key);
		lines.push(
			$t("artifacts.canvas.note.skippedItem", {
				target: item.target,
				reason:
					reason === key ? $t("artifacts.note.alfyPartialRefusal") : reason,
			}),
		);
	}
	return lines.join("\n");
}
</script>

<article class="note-card" class:is-current={active} data-testid={testId}>
	{#if location && onGoto}
		<button type="button" class="note-card-quote" onclick={onGoto}>{location}</button>
	{:else if quote && onGoto}
		<button type="button" class="note-card-quote" title={quote} onclick={onGoto}>“{quote}”</button>
	{:else if quote}
		<p class="note-card-quote" title={quote}>“{quote}”</p>
	{/if}
	{#if !onGoto}
		<p class="note-card-gone">{goneText ?? $t('artifacts.note.gone')}</p>
	{/if}
	{#if editing}
		<form onsubmit={save}>
			<textarea class="input" rows="3" bind:this={field} bind:value={draft}
				aria-label={$t('artifacts.note.editLabel')}
				placeholder={$t('artifacts.note.placeholder')} disabled={saving}></textarea>
			{#if failed}<p class="inline-error" role="alert">{$t('artifacts.note.saveFailed')}</p>{/if}
			<div class="note-card-actions">
				<button type="button" class="btn-ghost" disabled={saving} onclick={stopEditing}>{$t('common.cancel')}</button>
				<button type="submit" class="btn-primary" disabled={saving || !draft.trim()}>{$t('artifacts.note.save')}</button>
			</div>
		</form>
	{:else}
		<p class="note-card-text">{comment.body}</p>
	{/if}
	{#each comment.replies as reply (reply.id)}
		<div class="note-card-earlier">
			<strong>{reply.author === 'alfy' ? $t('artifacts.note.alfyEarlier') : $t('artifacts.note.youEarlier')}</strong>
			<p class="note-card-text">{reply.author === 'alfy' ? legacyText(reply.body) : reply.body}</p>
		</div>
	{/each}
	<div class="note-card-footer">
		<time datetime={date.toISOString()} title={formattedDate}>{formattedDate}</time>
		{#if !editing && comment.author === 'user'}
			<div class="note-card-actions">
				<button type="button" class="btn-icon-bare" bind:this={editButton} onclick={edit}
					aria-label={$t('artifacts.note.editLabel')} title={$t('artifacts.note.edit')}>
					<Pencil size={16} aria-hidden="true" />
				</button>
				<button type="button" class="btn-icon-bare" onclick={onDelete}
					aria-label={$t('artifacts.note.deleteLabel')} title={$t('artifacts.note.delete')}>
					<Trash2 size={16} aria-hidden="true" />
				</button>
			</div>
		{/if}
	</div>
</article>
