<script lang="ts">
import { Folder, Paperclip, Pencil } from "@lucide/svelte";
import type { HomeProjectCard } from "$lib/client/api/home";
import { t } from "$lib/i18n";

let {
	projects = [],
	formatRelative,
}: {
	projects?: HomeProjectCard[];
	/** Unix seconds to a phrase in the reader's language. */
	formatRelative: (unixSeconds: number) => string;
} = $props();

function statsLabel(project: HomeProjectCard): string {
	return $t(project.chatCount === 1 ? "projects.statsOne" : "projects.stats", {
		count: project.chatCount,
		relative: formatRelative(project.lastActivityAt),
	});
}

function filesLabel(project: HomeProjectCard): string {
	const count = project.fileCount;
	// "Items" once anything in the bundle was made by a chat: "3 files" would
	// be a claim about three PDFs.
	if (project.hasMadeItems) return $t("artifacts.bundle.items", { count });
	return $t(count === 1 ? "projects.filesLabelOne" : "projects.filesLabel", {
		count,
	});
}
</script>

{#if projects.length > 0}
	<section
		class="home-projects"
		aria-label={$t('home.projectsHeading')}
		data-testid="home-projects"
	>
		<div class="section-head">
			<span class="section-title" data-testid="home-projects-heading">
				{$t('home.projectsHeading')}
			</span>
		</div>

		<div class="project-cards">
			{#each projects as project (project.id)}
				<a
					class="card card--link project-card" data-kit
					href={`/projects/${project.id}`}
					aria-label={$t('projects.openA11y', { name: project.name })}
					title={project.name}
					data-testid="home-project-card"
				>
					<span class="home-project-name">
						<Folder
							size={16}
							strokeWidth={1.9}
							class="home-project-folder"
							aria-hidden="true"
						/>
						<span class="home-project-label">{project.name}</span>
					</span>

					<span class="project-card-line" data-testid="home-project-stats">
						<span title={statsLabel(project)}>{statsLabel(project)}</span>
					</span>

					{#if project.hasInstructions || project.fileCount > 0}
						<span class="project-card-line">
							{#if project.hasInstructions}
								<span
									class="home-project-indicator"
									data-testid="home-project-instructions"
								>
									<Pencil size={12} strokeWidth={1.9} aria-hidden="true" />
									<span>{$t('projects.instructionsLabel')}</span>
								</span>
							{/if}
							{#if project.hasInstructions && project.fileCount > 0}
								<span class="home-project-separator" aria-hidden="true">·</span>
							{/if}
							{#if project.fileCount > 0}
								<span class="home-project-indicator" data-testid="home-project-files">
									<Paperclip size={12} strokeWidth={1.9} aria-hidden="true" />
									<span>{filesLabel(project)}</span>
								</span>
							{/if}
						</span>
					{/if}
				</a>
			{/each}
		</div>
	</section>
{/if}

<style>
	.home-projects { min-width: 0; }
	.project-cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}
	.project-card {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
		text-decoration: none;
		color: var(--text-primary);
	}
	.home-project-name, .project-card-line, .home-project-indicator {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.home-project-name { font-size: var(--text-sm); font-weight: 600; }
	.home-project-name :global(.home-project-folder) { color: var(--accent); }
	.project-card :global(svg), .home-project-separator { flex: none; }
	.home-project-label, .project-card-line span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.project-card-line { font-size: var(--text-xs); color: var(--text-muted); }
	@media (max-width: 767px) {
		.project-cards {
			display: flex;
			overflow-x: auto;
			scrollbar-width: thin;
			scroll-snap-type: x proximity;
			scroll-padding-inline: 2px;
			overscroll-behavior-x: contain;
			padding: 2px;
		}
		.project-card {
			flex: 0 0 min(16.5rem, 78%);
			scroll-snap-align: start;
		}
	}
</style>
