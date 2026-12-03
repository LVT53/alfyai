<script lang="ts">
import { Bolt, MoreVertical, Pencil, Plus } from "@lucide/svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import type { AdminSystemSkill } from "$lib/client/api/admin";
import { t } from "$lib/i18n";
import SystemCard from "./SystemCard.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import "./system.css";

let {
	skills = [],
	loading = false,
	error = "",
	message = "",
	onNew,
	onEdit,
	onToggleEnabled,
	onTogglePublished,
}: {
	skills?: AdminSystemSkill[];
	loading?: boolean;
	error?: string;
	message?: string;
	onNew: () => void;
	onEdit: (skill: AdminSystemSkill) => void;
	onToggleEnabled: (skill: AdminSystemSkill, enabled: boolean) => void;
	onTogglePublished: (skill: AdminSystemSkill, published: boolean) => void;
} = $props();

let menuSkillId = $state<string | null>(null);
let menuTrigger = $state<HTMLButtonElement>();
</script>

<SystemCard
	title={$t('admin.system.skills.title')}
	description={$t('admin.system.skills.description')}
	testId="system-page-skills"
>
	{#snippet actions()}
		<button type="button" class="btn-primary btn-sm" onclick={onNew}>
			<Plus size={13} strokeWidth={2} aria-hidden="true" />
			{$t('admin.system.skills.new')}
		</button>
	{/snippet}

	{#if loading}
		<p class="sys-sm sys-muted">{$t('admin.systemSkills.loading')}</p>
	{:else if error}
		<p class="sys-error" role="alert">{error}</p>
	{:else if skills.length === 0}
		<div class="empty empty--compact" data-kit>{$t('admin.systemSkills.empty')}</div>
	{:else}
		<div class="sys-list">
			{#each skills as skill (skill.id)}
				<div class="list-row list-row--settings sys-list-row" data-testid={`skill-row-${skill.id}`}>
					<span
						class="sys-dot"
						class:sys-dot-on={skill.enabled}
						class:sys-dot-off={!skill.enabled}
					></span>
					<span class="sys-grow" style="min-width: 0">
						<span class="sys-label">
							<span class="sys-truncate">{skill.displayName}</span>
							<span
								class="chip chip--status"
								class:chip--success={skill.published}
								class:chip--muted={!skill.published}
							>
								{skill.published
									? $t('admin.systemSkills.status.published')
									: $t('admin.systemSkills.status.draft')}
							</span>
						</span>
						<p class="sys-help">{skill.description}</p>
					</span>

					<Toggle
						ariaLabel={skill.enabled
							? $t('skills.disableA11y', { name: skill.displayName })
							: $t('skills.enableA11y', { name: skill.displayName })}
						checked={skill.enabled}
						onChange={(next) => onToggleEnabled(skill, next)}
					/>
					<span
						class="chip chip--status chip--success"
						title={$t('admin.system.appliesImmediately')}
						aria-label={$t('admin.system.appliesImmediately')}
						role="img"
					>
						<Bolt size={10} strokeWidth={2.5} aria-hidden="true" />
					</span>

					<button
						type="button"
						class="btn-secondary btn-sm"
						aria-label={$t('skills.editA11y', { name: skill.displayName })}
						onclick={() => onEdit(skill)}
					>
						<Pencil size={12} strokeWidth={2} aria-hidden="true" />
						{$t('common.edit')}
					</button>

					<span style="position: relative">
						<button
							type="button"
							class="btn-icon-bare btn-sm"
							aria-haspopup="menu"
							aria-expanded={menuSkillId === skill.id}
							aria-label={$t('admin.system.skills.menu', { name: skill.displayName })}
							onclick={(event) => {
								menuTrigger = event.currentTarget;
								menuSkillId = menuSkillId === skill.id ? null : skill.id;
							}}
						>
							<MoreVertical size={14} strokeWidth={2} aria-hidden="true" />
						</button>
						<Menu
							open={menuSkillId === skill.id}
							trigger={menuTrigger}
							label={$t('admin.system.skills.menu', { name: skill.displayName })}
							align="end"
							onClose={() => (menuSkillId = null)}
						>
								<button
									type="button"
									role="menuitem"
									class="menu-item"
									aria-label={skill.published
										? undefined
										: $t('admin.systemSkills.publishA11y', { name: skill.displayName })}
									onclick={() => {
										menuSkillId = null;
										menuTrigger?.focus();
										onTogglePublished(skill, !skill.published);
									}}
								>
									{skill.published
										? $t('admin.system.skills.unpublish')
										: $t('admin.systemSkills.publish')}
								</button>
						</Menu>
					</span>
				</div>
			{/each}
		</div>
	{/if}

	{#if message}
		<p class="sys-sm" style="color: var(--success); margin-top: var(--space-sm)" role="status">
			{message}
		</p>
	{/if}
</SystemCard>
