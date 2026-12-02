<script module lang="ts">
import { writable } from "svelte/store";

// Shared across mounts so returning to Settings during the Undo window
// cannot show the row again before its pending delete has settled.
const hiddenSkillIds = writable(new Set<string>());
const removedSkill = writable<string | null>(null);

function setSkillHidden(id: string, hidden: boolean): void {
	hiddenSkillIds.update((ids) => {
		const next = new Set(ids);
		if (hidden) next.add(id);
		else next.delete(id);
		return next;
	});
}
</script>

<script lang="ts">
import { ChevronDown, ChevronRight, Copy, Ellipsis, Pencil, Plus, Sparkles, Trash2, WandSparkles } from "@lucide/svelte";
import { onMount, untrack } from "svelte";
import { get } from "svelte/store";
import { confirmAction } from "$lib/client/confirm-dialog";
import { runUndoable } from "$lib/client/undoable";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { showToast } from "$lib/stores/toast";
import {
	createUserSkill,
	createUserSkillVariant,
	deleteUserSkill,
	deleteUserSkillVariant,
	fetchSystemSkillSummaries,
	fetchUserSkills,
	fetchUserSkillVariants,
	updateUserSkill,
	updateUserSkillVariant,
	type SkillDurationPolicy,
	type SkillNotesPolicy,
	type SkillQuestionPolicy,
	type SkillSourceScope,
	type SystemSkillSummary,
	type UserSkill,
	type UserSkillVariant,
} from "$lib/client/api/skills";


let { skillsEnabled = true, skillId = null }: { skillsEnabled?: boolean; skillId?: string | null } = $props();

// `durationPolicy` and `notesPolicy` stay on the draft (and on the create /
// update payloads) so the persisted skill definition contract keeps its
// shape for rows written before skills moved to on-demand loading, but
// Skill Sessions and Skill Notes no longer exist
// (drizzle/1777140000088_drop_skill_sessions_and_notes.sql), so the form no
// longer lets the user pick either policy — both stay at their defaults.
type Draft = {
	baseSkillId: string;
	displayName: string;
	description: string;
	instructions: string;
	activationExamplesText: string;
	enabled: boolean;
	durationPolicy: SkillDurationPolicy;
	questionPolicy: SkillQuestionPolicy;
	notesPolicy: SkillNotesPolicy;
	sourceScope: SkillSourceScope;
};

const emptyDraft = (): Draft => ({
	baseSkillId: "",
	displayName: "",
	description: "",
	instructions: "",
	activationExamplesText: "",
	enabled: true,
	durationPolicy: "next_message",
	questionPolicy: "none",
	notesPolicy: "none",
	sourceScope: "current_conversation",
});


let skills = $state<(UserSkill | UserSkillVariant)[]>([]);
let helpers = $state<SystemSkillSummary[]>([]);
let draft = $state<Draft>(emptyDraft());
let editor = $state<"new" | "edit" | "helper" | null>(null);
let editingId = $state<string | null>(null);
let editorTitle = $derived(editor === "edit" ? $t("skills.editTitle") : editor === "helper" ? $t("skills.makeMine") : $t("skills.newSkill"));
let loading = $state(false);
let loadFailed = $state(false);
let saving = $state(false);
let moreOptions = $state(false);
let saveFailed = $state(false);
let validationError = $state("");
let pendingRows = $state<string[]>([]);
let menuOpen = $state(false);
let menu = $state<{ item: UserSkill | UserSkillVariant; trigger: HTMLButtonElement }>();
let newButton = $state<HTMLButtonElement>();
let lastOpenedId = $state<string | null>(null);
const formId = $props.id();

const personalSkills = $derived(
	skills.filter((skill) => !$hiddenSkillIds.has(skill.id)),
);
const count = $derived(new Intl.NumberFormat($uiLanguage));

function helperLabel(helper: SystemSkillSummary) {
	return helper.localizedDefaults?.[$uiLanguage] ?? helper;
}

function openEditor(mode: NonNullable<typeof editor>, nextDraft: Draft, id: string | null = null) {
	draft = nextDraft;
	editingId = id;
	saveFailed = false;
	validationError = "";
	moreOptions = nextDraft.questionPolicy !== "none" || nextDraft.sourceScope !== "current_conversation";
	editor = mode;
}

function editSkill(skill: UserSkill | UserSkillVariant) {
	openEditor("edit", {
		baseSkillId: skill.baseSkillId ?? "",
		displayName: skill.displayName,
		description: skill.description,
		instructions: skill.instructions,
		activationExamplesText: skill.activationExamples.join("\n"),
		enabled: skill.enabled,
		durationPolicy: skill.durationPolicy,
		questionPolicy: skill.questionPolicy,
		notesPolicy: skill.notesPolicy,
		sourceScope: skill.sourceScope,
	}, skill.id);
}

function makeVersion(helper: SystemSkillSummary) {
	const label = helperLabel(helper);
	openEditor("helper", {
		...emptyDraft(),
		baseSkillId: helper.id,
		displayName: $t("skills.myVersionName", { name: label.displayName }),
		description: label.description,
		activationExamplesText: helper.activationExamples.join("\n"),
	});
}

function closeEditor() {
	if (!saving) editor = null;
}

let loadVersion = 0;

async function loadSkills() {
	if (!skillsEnabled) return;
	const version = ++loadVersion;
	loading = true;
	loadFailed = false;
	try {
		const [loadedSkills, loadedVariants, loadedHelpers] = await Promise.all([
			fetchUserSkills(),
			fetchUserSkillVariants(),
			fetchSystemSkillSummaries(),
		]);
		if (loadVersion !== version) return;
		skills = [...loadedSkills, ...loadedVariants];
		helpers = loadedHelpers.filter((helper) => helper.enabled && helper.published);
	} catch {
		if (loadVersion === version) loadFailed = true;
	} finally {
		if (loadVersion === version) loading = false;
	}
}

function storeSkill(skill: UserSkill | UserSkillVariant, replace: boolean) {
	skills = replace
		? skills.map((item) => item.id === skill.id ? skill : item)
		: [skill, ...skills];
}

async function saveSkill() {
	if (saving) return;
	saveFailed = false;
	validationError = "";
	const name = draft.displayName.trim();
	if (!name) {
		validationError = $t("skills.validation.displayNameRequired");
		return;
	}
	if (skills.some((skill) => skill.id !== editingId && skill.displayName.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
		validationError = $t("skills.duplicateWarning");
		return;
	}
	if (!draft.baseSkillId && !draft.instructions.trim()) {
		validationError = $t("skills.validation.instructionsRequired");
		return;
	}

	const id = editingId;
	const input = {
		displayName: name,
		description: draft.description,
		instructions: draft.instructions,
		activationExamples: draft.activationExamplesText.split("\n").map((item) => item.trim()).filter(Boolean),
		enabled: draft.enabled,
	};
	saving = true;
	try {
		let saved: UserSkill | UserSkillVariant;
		if (draft.baseSkillId) {
			saved = id
				? await updateUserSkillVariant(id, input)
				: await createUserSkillVariant({ ...input, baseSkillId: draft.baseSkillId });
		} else {
			const policies = {
				durationPolicy: draft.durationPolicy,
				questionPolicy: draft.questionPolicy,
				notesPolicy: draft.notesPolicy,
				sourceScope: draft.sourceScope,
			};
			saved = id
				? await updateUserSkill(id, { ...input, ...policies })
				: await createUserSkill({ ...input, ...policies });
		}
		storeSkill(saved, Boolean(id));
		editor = null;
		showToast({ type: "success", message: $t(id ? "skills.updated" : "skills.created") });
	} catch {
		saveFailed = true;
	} finally {
		saving = false;
	}
}

async function toggleSkill(item: UserSkill | UserSkillVariant, enabled: boolean) {
	if (pendingRows.includes(item.id) || !personalSkills.some((skill) => skill.id === item.id)) return;
	pendingRows = [...pendingRows, item.id];
	try {
		const update = item.skillKind === "skill_variant" ? updateUserSkillVariant : updateUserSkill;
		storeSkill(await update(item.id, { enabled }), true);
	} catch {
		showToast({
			type: "error",
			message: $t("skills.errors.toggle"),
			actionLabel: $t("common.tryAgain"),
			onAction: () => void toggleSkill(item, enabled),
		});
	} finally {
		pendingRows = pendingRows.filter((id) => id !== item.id);
	}
}

async function duplicateSkill(item: UserSkill | UserSkillVariant) {
	if (pendingRows.includes(item.id) || !personalSkills.some((skill) => skill.id === item.id)) return;
	const existingNames = new Set(skills.map((skill) => skill.displayName.trim().toLocaleLowerCase()));
	const copyName = $t("skills.copyName", { name: item.displayName.slice(0, 100) });
	let displayName = copyName;
	for (let sequence = 2; existingNames.has(displayName.toLocaleLowerCase()); sequence++) {
		displayName = `${copyName} ${count.format(sequence)}`;
	}
	const { description, instructions, activationExamples, enabled } = item;
	const copy = { displayName, description, instructions, activationExamples, enabled };
	pendingRows = [...pendingRows, item.id];
	try {
		const saved = item.baseSkillId
			? await createUserSkillVariant({ ...copy, baseSkillId: item.baseSkillId })
			: await createUserSkill({
					...copy,
					durationPolicy: item.durationPolicy,
					questionPolicy: item.questionPolicy,
					notesPolicy: item.notesPolicy,
					sourceScope: item.sourceScope,
				});
		storeSkill(saved, false);
		showToast({ type: "success", message: $t("skills.duplicated") });
	} catch {
		showToast({
			type: "error",
			message: $t("skills.errors.duplicate"),
			actionLabel: $t("common.tryAgain"),
			onAction: () => void duplicateSkill(item),
		});
	} finally {
		pendingRows = pendingRows.filter((id) => id !== item.id);
	}
}

async function removeSkill(item: UserSkill | UserSkillVariant) {
	if (get(hiddenSkillIds).has(item.id) || !personalSkills.some((skill) => skill.id === item.id)) return;
	const confirmed = await confirmAction({
		title: $t("skills.deleteConfirm", { name: item.displayName }),
		message: $t("skills.deleteUndoHint"),
		confirmText: $t("common.delete"),
		danger: true,
	});
	if (!confirmed) return;

	setSkillHidden(item.id, true);
	newButton?.focus({ preventScroll: true });
	const remove = item.skillKind === "skill_variant" ? deleteUserSkillVariant : deleteUserSkill;
	runUndoable({
		message: $t("skills.deleted"),
		commit: async () => {
			await remove(item.id, undefined, true);
			removedSkill.set(item.id);
			setSkillHidden(item.id, false);
		},
		onUndo: () => setSkillHidden(item.id, false),
		onError: () => {
			setSkillHidden(item.id, false);
			showToast({
				type: "error",
				message: $t("skills.errors.delete"),
				actionLabel: $t("common.tryAgain"),
				onAction: () => void removeSkill(item),
			});
		},
	});
}

function chooseAction(action: "edit" | "copy" | "delete") {
	if (!menu) return;
	const { item, trigger } = menu;
	trigger.focus({ preventScroll: true });
	menuOpen = false;
	if (action === "delete") void removeSkill(item);
	else if (action === "copy") void duplicateSkill(item);
	else editSkill(item);
}

onMount(() => {
	let observedRemoval = get(removedSkill);
	const unsubscribe = removedSkill.subscribe((id) => {
		if (!id || id === observedRemoval) return;
		observedRemoval = id;
		skills = skills.filter((skill) => skill.id !== id);
		if (loading) void loadSkills();
	});
	void loadSkills();
	return unsubscribe;
});

$effect(() => {
	if (!skillId) {
		lastOpenedId = null;
		return;
	}
	if (skillId === lastOpenedId) return;
	const item = personalSkills.find((skill) => skill.id === skillId);
	if (item) {
		lastOpenedId = skillId;
		untrack(() => editSkill(item));
	}
});
</script>

<div data-testid="skills-manager">
	<header class="skills-heading">
		<div>
			<h1 class="page-title mb-2">{$t("settings_skillsManagerTitle")}</h1>
			{#if skillsEnabled}<p class="text-sm text-text-secondary hyphens-auto">{$t("skills.pageHelp")}</p>{/if}
		</div>
		{#if skillsEnabled}
			<button bind:this={newButton} class="btn-primary" type="button" disabled={loading || loadFailed} onclick={() => openEditor("new", emptyDraft())}>
				<Plus size={16} strokeWidth={2} aria-hidden="true" />
				{$t("skills.newSkill")}
			</button>
		{/if}
	</header>

	{#if !skillsEnabled}
		<p class="text-sm text-text-secondary">{$t("skills.disabled")}</p>
	{:else if loading}
		<p class="text-sm text-text-secondary" role="status">{$t("skills.loading")}</p>
	{:else if loadFailed}
		<div class="flex flex-wrap items-center gap-3">
			<p class="text-sm text-danger" role="alert">{$t("skills.errors.load")}</p>
			<button class="btn-secondary" type="button" onclick={loadSkills}>{$t("common.tryAgain")}</button>
		</div>
	{:else}
		<section class="mb-6" aria-labelledby="{formId}-personal">
			<div class="section-head mb-2">
				<h2 id="{formId}-personal" class="section-title">{$t("skills.yourSkills")}</h2>
				<span class="section-count">{count.format(personalSkills.length)}</span>
			</div>
			<div class="card card--flush" data-kit>
				{#if personalSkills.length === 0}
					<div class="empty empty--compact" data-kit>
						<span class="empty-icon"><WandSparkles size={20} strokeWidth={1.75} aria-hidden="true" /></span>
						<p class="empty-title">{$t("skills.empty")}</p>
						<p class="empty-text">{$t("skills.emptyHelp")}</p>
					</div>
				{:else}
					<ul class="list" data-kit>
						{#each personalSkills as item (item.id)}
							<li class="list-row">
								<button type="button" class="list-main" aria-label={$t("skills.editA11y", { name: item.displayName })} disabled={pendingRows.includes(item.id)} onclick={() => editSkill(item)}>
									<span class="list-lead"><WandSparkles size={18} strokeWidth={1.75} aria-hidden="true" /></span>
									<span class="list-text">
										<span class="list-title">{item.displayName}</span>
										{#if item.skillKind === "skill_variant"}
											<span class="list-meta">{$t("skills.variant.basedOn", { name: item.baseSkillDisplayName ?? $t("skills.variant.unknownPack") })}</span>
										{/if}
										{#if "baseSkillAvailable" in item && item.baseSkillAvailable === false}
											<span class="list-meta text-danger whitespace-normal">{$t("skills.variant.packUnavailable")}</span>
										{:else if item.description}
											<span class="list-meta">{item.description}</span>
										{/if}
									</span>
								</button>
								<div class="list-trail">
									<Toggle checked={item.enabled} disabled={pendingRows.includes(item.id)} ariaLabel={item.displayName} onChange={(enabled) => void toggleSkill(item, enabled)} />
									<button type="button" class="btn-icon-bare btn-sm" aria-label={$t("skills.options", { name: item.displayName })} aria-haspopup="menu" aria-expanded={menuOpen && menu?.item.id === item.id} disabled={pendingRows.includes(item.id)} onclick={(event) => {
										menuOpen = !menuOpen || menu?.item.id !== item.id;
										menu = { item, trigger: event.currentTarget };
									}}>
										<Ellipsis size={18} strokeWidth={2} aria-hidden="true" />
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</section>
		<section aria-labelledby="{formId}-helpers">
			<div class="section-head mb-2">
				<h2 id="{formId}-helpers" class="section-title">{$t("skills.builtIn")}</h2>
				<span class="section-count">{count.format(helpers.length)}</span>
			</div>
			<div class="card card--flush" data-kit>
				{#if helpers.length === 0}
					<div class="empty empty--compact" data-kit><p class="empty-title">{$t("skills.helpersEmpty")}</p></div>
				{:else}
					<ul class="list" data-kit>
						{#each helpers as helper (helper.id)}
							{@const label = helperLabel(helper)}
							<li class="list-row helper-row">
								<div class="list-main list-main--static">
									<span class="list-lead"><Sparkles size={18} strokeWidth={1.75} aria-hidden="true" /></span>
									<div class="list-text">
										<span class="list-title">{label.displayName}</span>
										<span class="list-meta">{label.description}</span>
									</div>
								</div>
								<div class="list-trail">
									<button type="button" class="btn-secondary btn-sm" aria-label={$t("skills.makeMineA11y", { name: label.displayName })} onclick={() => makeVersion(helper)}>
										{$t("skills.makeMine")}
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</section>
	{/if}
</div>

{#if menu}
	<Menu open={menuOpen} trigger={menu.trigger} label={$t("skills.options", { name: menu.item.displayName })} align="end" onClose={() => (menuOpen = false)}>
		<button class="menu-item" type="button" role="menuitem" onclick={() => chooseAction("edit")}>
			<Pencil size={16} strokeWidth={2} aria-hidden="true" />{$t("skills.edit")}
		</button>
		<button class="menu-item" type="button" role="menuitem" disabled={"baseSkillAvailable" in menu.item && menu.item.baseSkillAvailable === false} onclick={() => chooseAction("copy")}>
			<Copy size={16} strokeWidth={2} aria-hidden="true" />{$t("skills.duplicate")}
		</button>
		<button class="menu-item menu-item--danger" type="button" role="menuitem" onclick={() => chooseAction("delete")}>
			<Trash2 size={16} strokeWidth={2} aria-hidden="true" />{$t("common.delete")}
		</button>
	</Menu>
{/if}

{#if editor}
	<DialogShell title={editorTitle} onClose={closeEditor} phonePresentation="sheet" fixedHeader scrollPanel>
		<form id={formId} class="flex flex-col gap-3" onsubmit={(event) => {
			event.preventDefault();
			void saveSkill();
		}}>
			<fieldset disabled={saving} class="flex min-w-0 flex-col gap-3">
				<div>
					<label class="field-label" for="skill-display-name">{$t("skills.displayName")}</label>
					<input
						id="skill-display-name" maxlength={120}
						class="input"
						type="text"
						bind:value={draft.displayName}
						placeholder={$t("skills.displayNamePlaceholder")}
					/>
				</div>

				<div>
					<label class="field-label" for="skill-description">{$t("skills.description")}</label>
					<textarea
						id="skill-description" maxlength={600}
						class="textarea"
						bind:value={draft.description}
						placeholder={$t("skills.descriptionPlaceholder")}
					></textarea>
				</div>

				<div>
					<label class="field-label" for="skill-instructions">
						{draft.baseSkillId ? $t("skills.variant.overlay") : $t("skills.instructions")}
					</label>
					<textarea
						id="skill-instructions" maxlength={8000}
						class="textarea"
						bind:value={draft.instructions}
						placeholder={draft.baseSkillId ? $t("skills.variant.overlayPlaceholder") : $t("skills.instructionsPlaceholder")}
					></textarea>
				</div>

				<div>
					<label class="field-label" for="skill-activation-examples">
						{$t("skills.activationExamples")}
					</label>
					<textarea
						id="skill-activation-examples"
						class="textarea"
						bind:value={draft.activationExamplesText}
						placeholder={$t("skills.activationExamplesPlaceholder")}
					></textarea>
				</div>

				{#if !draft.baseSkillId}
					<button class="link link--muted self-start" type="button" aria-expanded={moreOptions} aria-controls="{formId}-policies" onclick={() => (moreOptions = !moreOptions)}>
						<ChevronRight size={16} strokeWidth={2} class={moreOptions ? "rotate-90" : ""} aria-hidden="true" />
						{$t("skills.moreOptions")}
					</button>
					<div id="{formId}-policies" class="skills-policy-grid" class:hidden={!moreOptions}>
						<label class="field-label" for="skill-question-policy">
							{$t("skills.beforeActing")}
							<span class="select mt-1">
								<select id="skill-question-policy" bind:value={draft.questionPolicy}>
									<option value="none">{$t("skills.question.none")}</option>
									<option value="ask_when_needed">{$t("skills.question.askWhenNeeded")}</option>
								</select>
								<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
							</span>
						</label>
						<label class="field-label" for="skill-source-scope">
							{$t("skills.canRead")}
							<span class="select mt-1">
								<select id="skill-source-scope" bind:value={draft.sourceScope}>
									<option value="current_conversation">{$t("skills.source.currentConversation")}</option>
									<option value="selected_sources_only">{$t("skills.source.selectedSourcesOnly")}</option>
								</select>
								<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
							</span>
						</label>
					</div>
				{:else}
					<p class="text-sm text-text-secondary">{$t("skills.variant.inheritedPolicyCopy")}</p>
				{/if}
			</fieldset>
			{#if validationError}<p class="text-sm text-danger" role="alert">{validationError}</p>{/if}
			{#if saveFailed}<p class="text-sm text-danger" role="alert">{$t("skills.errors.save")}</p>{/if}
		</form>
		{#snippet footer()}
			<button type="button" class="btn-secondary" disabled={saving} onclick={closeEditor}>{$t("common.cancel")}</button>
			<button type="submit" form={formId} class="btn-primary" disabled={saving}>
				{$t(saving ? "skills.saving" : saveFailed ? "common.tryAgain" : "skills.save")}
			</button>
		{/snippet}
	</DialogShell>
{/if}

<style>
	.skills-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-md);
		margin-block-end: var(--space-xl);
	}

	.helper-row .list-trail {
		padding-inline-end: var(--space-sm);
	}

	.helper-row .btn-secondary {
		white-space: normal;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.skills-policy-grid:not(.hidden) {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
		gap: var(--space-sm);
	}

	@container (max-width: 420px) {
		.helper-row {
			flex-wrap: wrap;
		}

		.helper-row .list-main {
			flex-basis: 100%;
		}

		.helper-row .list-trail {
			margin-inline-start: 62px;
			padding-block-end: var(--space-sm);
		}
	}
</style>
