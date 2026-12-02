<script lang="ts">
import {
	ArrowRight,
	CalendarDays,
	ContactRound,
	FileText,
	MessagesSquare,
	Search,
} from "@lucide/svelte";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import PublicPage from "$lib/components/layout/PublicPage.svelte";
import { t } from "$lib/i18n";

const uses = [
	{
		icon: MessagesSquare,
		title: "about.askPhoto",
		description: "about.askPhotoDescription",
	},
	{
		icon: Search,
		title: "about.research",
		description: "about.researchDescription",
	},
	{
		icon: FileText,
		title: "about.create",
		description: "about.createDescription",
	},
] as const;

const permissions = [
	{ icon: CalendarDays, title: "about.cal", description: "about.calText" },
	{
		icon: ContactRound,
		title: "about.contacts",
		description: "about.contactsText",
	},
] as const;
</script>

<svelte:head>
	<title>{$t("about.pageTitle")} — AlfyAI</title>
	<meta name="description" content={$t("about.intro")} />
</svelte:head>

<PublicPage width="wide" showSignIn>
	<section class="about-hero">
		<div class="public-head">
			<h1 class="public-title public-title--hero">{$t("about.title")}</h1>
			<p class="public-line">{$t("about.intro")}</p>
			<a class="btn-primary about-open" href="/login">{$t("about.open")}<ArrowRight size={18} aria-hidden="true" /></a>
		</div>
		<figure class="public-example" aria-label={$t("about.exampleConversation")}>
			<figcaption class="public-example-cap"><LogoMark size={18} />{$t("about.example")}</figcaption>
			<p class="about-question max-w-[85%] min-w-0 rounded-md bg-[var(--surface-message-user)] p-md text-text-primary md:max-w-[80%]">{$t("about.ask")}</p>
			<p class="about-answer">{$t("about.answer")}</p>
			<div class="card card--flush" data-kit>
				<div class="list-row list-row--wrap">
					<div class="list-main list-main--static">
						<span class="list-lead"><FileText size={18} strokeWidth={1.75} aria-hidden="true" /></span>
						<span class="list-text">
							<span class="list-title">{$t("about.doc")}</span>
							<span class="list-meta">{$t("about.stops")}</span>
						</span>
					</div>
				</div>
			</div>
		</figure>
	</section>
	<section class="about-uses" aria-label={$t("about.examples")}>
		{#each uses as { icon: Icon, title, description } (title)}
			<article class="about-use">
				<span class="tile tile--lg tile--accent" data-kit><Icon size={22} strokeWidth={1.6} aria-hidden="true" /></span>
				<div>
					<h2 class="section-heading">{$t(title)}</h2>
					<p class="section-lede">{$t(description)}</p>
				</div>
			</article>
		{/each}
	</section>
	<section class="about-access">
		<div class="about-access-text">
			<h2 class="section-heading">{$t("about.access")}</h2>
			<p class="section-lede">{$t("about.note")}</p>
			<a class="btn-secondary btn-sm" href="/privacy">{$t("about.privacyLink")}<ArrowRight size={15} aria-hidden="true" /></a>
		</div>
		<div class="list" data-kit>
			{#each permissions as { icon: Icon, title, description } (title)}
				<div class="list-row list-row--wrap">
					<div class="list-main list-main--static">
						<span class="list-lead"><Icon size={20} strokeWidth={1.75} aria-hidden="true" /></span>
						<span class="list-text">
							<span class="list-title">{$t(title)}</span>
							<span class="list-meta">{$t(description)}</span>
						</span>
					</div>
				</div>
			{/each}
		</div>
	</section>
</PublicPage>

<style>
	.about-hero {
		display: flex;
		flex-direction: column;
		gap: 56px;
		padding-top: 40px;
	}

	.about-open {
		margin-top: var(--space-lg);
	}

	.about-question,
	.about-answer {
		margin: 0;
		line-height: 1.6;
		overflow-wrap: anywhere;
	}

	.about-question {
		align-self: flex-end;
	}

	.about-answer {
		padding: var(--space-sm);
	}

	.about-uses,
	.about-access {
		display: grid;
		gap: var(--space-xl);
		margin-top: 72px;
		padding-top: 48px;
		border-top: 1px solid var(--border-subtle);
	}

	.about-uses {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.about-access {
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
		align-items: start;
	}

	.about-use,
	.about-access-text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-md);
		min-width: 0;
	}

	.about-access-text {
		gap: var(--space-sm);
	}

	.about-access-text > a {
		margin-top: var(--space-xs);
	}

	.section-lede {
		margin-bottom: 0;
	}

	@media (width < 640px) {
		.about-hero {
			gap: 32px;
			padding-top: var(--space-sm);
		}

		.about-uses,
		.about-access {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-lg);
			margin-top: 40px;
			padding-top: var(--space-xl);
		}

		.about-use {
			flex-direction: row;
		}
	}
</style>
