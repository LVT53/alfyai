// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Regression guard for Task 10 ("Route Svelte transitions through
// reduced-motion").
//
// Svelte's JS-driven transition:/in:/out: directives are NOT reached by the
// CSS reduced-motion reset in app.css (it only overrides `animation`/
// `transition` *properties*, and Svelte's `css` transitions interpolate
// styles directly instead of going through those properties — see
// src/lib/utils/motion.ts). These components used bare `fade`/`scale`/
// `slide` in their transition directives, so under
// `prefers-reduced-motion: reduce` they still played in full.
//
// DialogShell — the representative component for this task — gets a full
// behavioral test in DialogShell.test.ts (its wrapped transitions are
// exported and asserted to collapse to `{ duration: 0 }` under reduced
// motion, and to retain full motion otherwise; motion.ts's own unit tests
// cover the wrapper itself). This file guards the remaining call sites: it
// asserts each one is wired through `reducedMotionAware` and that the
// raw, unguarded directive it replaced does not creep back in.

const componentsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(componentsDir, "..", "..", "..");

function readComponent(relativePath: string): string {
	return readFileSync(join(repoRoot, relativePath), "utf-8");
}

type Case = {
	file: string;
	/** Local identifiers the file's transitions must now use. */
	wrappedNames: string[];
	/** Raw svelte/transition directives that must no longer appear. */
	bannedDirectives: RegExp[];
};

const CASES: Case[] = [
	{
		file: "src/lib/components/ui/Notice.svelte",
		wrappedNames: ["move"],
		bannedDirectives: [/in:fly[=|]/, /out:fly[=|]/],
	},
	{
		file: "src/lib/components/ui/Menu.svelte",
		wrappedNames: ["surfaceMotion", "scrimMotion"],
		bannedDirectives: [/in:fade=/, /out:fade=/, /transition:fly=/],
	},
	{
		file: "src/lib/components/chat/ImageLightbox.svelte",
		wrappedNames: ["backdropFade", "figureScale"],
		bannedDirectives: [/transition:fade=/, /transition:scale=/],
	},
	{
		file: "src/lib/components/layout/Sidebar.svelte",
		wrappedNames: ["overlayFade"],
		bannedDirectives: [/transition:fade=/],
	},
	{
		// Workspaces Slice D moved the landing surface — and with it these
		// three transitions — out of the route and into `HomeSurface.svelte`,
		// which now also draws the project page. The file moved; the rule did
		// not.
		file: "src/lib/components/home/HomeSurface.svelte",
		wrappedNames: ["statusFade", "greetingFade", "boardFly"],
		// The status-message fade, the greeting fade and the home board's
		// entrance (chips, Recent and the tool-health strip arriving together
		// once the summary lands) are all routed through reducedMotionAware;
		// guard against any of them regressing to a bare svelte/transition.
		bannedDirectives: [
			/transition:fade=\{\{ duration: 150 \}\}/,
			/in:fade=\{\{ duration: isFromChat/,
			/in:fly=\{\{ y: 6/,
		],
	},
	{
		file: "src/lib/components/sidebar/ConversationList.svelte",
		wrappedNames: ["sectionSlide", "rowFade", "binFly"],
		bannedDirectives: [
			/transition:slide=/,
			/in:fade=/,
			/out:fade=/,
			/in:fly=/,
			/out:fly=/,
		],
	},
	{
		file: "src/lib/components/chat/CodeBlock.svelte",
		wrappedNames: ["bodySlide"],
		bannedDirectives: [/transition:slide=/],
	},
	{
		file: "src/lib/components/ui/TypewriterText.svelte",
		wrappedNames: ["charFade"],
		bannedDirectives: [/in:fade=/],
	},
	{
		// The thinking block's disclosures plus the collapsed summary strip /
		// pinned deliverables fade, all three through the wrappers.
		file: "src/lib/components/chat/ThinkingBlock.svelte",
		wrappedNames: ["slideTransition", "flyTransition", "fadeTransition"],
		bannedDirectives: [
			/transition:slide=/,
			/transition:fade=/,
			/in:fade=/,
			/in:fly=/,
		],
	},
	{
		// Connections redesign — the composer's account list and the
		// connection dialogs' "What went wrong?" / custom-server disclosures.
		file: "src/lib/components/chat/ConnectionsPopover.svelte",
		wrappedNames: ["popoverFly"],
		bannedDirectives: [/transition:fly=/],
	},
	{
		file: "src/routes/(app)/settings/_components/connections/Disclosure.svelte",
		wrappedNames: ["bodySlide"],
		bannedDirectives: [/transition:slide=/],
	},
	{
		// Everyday redesign — the composer's "+" menu, which on a phone
		// becomes a bottom sheet and so flies 260px. A sheet is exactly the
		// kind of motion prefers-reduced-motion is asking us not to make.
		file: "src/lib/components/chat/ComposerToolsMenu.svelte",
		wrappedNames: ["menuFly"],
		bannedDirectives: [/transition:fly=/],
	},
	{
		// The one picker the "+" menu opens for Style and Atlas: a
		// flyout on a desktop, a sheet that flies 260px on a phone.
		file: "src/lib/components/chat/ComposerSubmenu.svelte",
		wrappedNames: ["panelFly"],
		bannedDirectives: [/transition:fly=/],
	},
	{
		// Everyday redesign — the Atlas report's download action sheet.
		file: "src/lib/components/chat/AtlasActivityBody.svelte",
		wrappedNames: ["sheetFly", "scrimFade"],
		bannedDirectives: [/transition:fly=/, /transition:fade=/],
	},
	{
		// Everyday-screens redesign — a memory category discloses the rest of
		// its rows in place, easing open and eased shut.
		file: "src/routes/(app)/knowledge/_components/MemoryDetail.svelte",
		wrappedNames: ["reveal"],
		bannedDirectives: [/transition:slide=/],
	},
	{
		// "Ask me first": the question card rises into place when Alfy's question
		// appears during a reply, the way a toast does. `|global`: the card is
		// created whole by its message, and a local transition would never play.
		file: "src/lib/components/chat/AskQuestionCard.svelte",
		wrappedNames: ["cardRise"],
		bannedDirectives: [/in:fly=/, /in:fly\|global=/, /transition:fly=/],
	},
	{
		// ...and the memory surface's two dialogs (review overflow, remove
		// confirmation), which open and close rather than appearing.
		file: "src/routes/(app)/knowledge/_components/KnowledgeMemoryView.svelte",
		wrappedNames: ["change"],
		bannedDirectives: [/in:fly=/],
	},
	{
		file: "src/routes/(app)/knowledge/_components/MemoryEditor.svelte",
		wrappedNames: ["reveal"],
		bannedDirectives: [/transition:slide=/],
	},
];

describe("Svelte transition directives are routed through reducedMotionAware", () => {
	it.each(CASES)(
		"$file imports reducedMotionAware from $lib/utils/motion",
		({ file }) => {
			const source = readComponent(file);
			expect(source).toMatch(
				/import\s*\{[^}]*\breducedMotionAware\b[^}]*\}\s*from\s*["']\$lib\/utils\/motion["']/,
			);
		},
	);

	it.each(CASES)(
		"$file wraps its transition(s) with reducedMotionAware(...)",
		({ file, wrappedNames }) => {
			const source = readComponent(file);
			for (const name of wrappedNames) {
				expect(source).toMatch(
					new RegExp(`const ${name} = reducedMotionAware\\(`),
				);
			}
		},
	);

	it.each(CASES)(
		"$file's directives use the wrapped transition, not the bare svelte/transition export",
		({ file, wrappedNames, bannedDirectives }) => {
			const source = readComponent(file);
			for (const banned of bannedDirectives) {
				expect(source).not.toMatch(banned);
			}
			// At least one directive actually references each wrapped name —
			// guards against an unused wrapper that never made it into markup.
			for (const name of wrappedNames) {
				const usedAsDirective = new RegExp(
					`(transition|in|out):${name}(\\|(global|local))?=`,
				).test(source);
				expect(usedAsDirective).toBe(true);
			}
		},
	);
});

describe("Search uses the shared dialog motion", () => {
	it("uses the reduced-motion-aware backdrop, scale and sheet transitions from DialogShell", () => {
		const source = readComponent(
			"src/lib/components/search/SearchModal.svelte",
		);
		expect(source).toMatch(
			/import\s*\{[^}]*\bbackdropFade\b[^}]*\bpanelScale\b[^}]*\bpanelSlide\b[^}]*\}\s*from\s*["']\$lib\/components\/ui\/DialogShell\.svelte["']/,
		);
		expect(source).toMatch(
			/paletteTransition = \$derived\(isSheet \? panelSlide : panelScale\)/,
		);
		for (const phase of ["in", "out"]) {
			expect(source).toContain(`${phase}:backdropFade=`);
			expect(source).toContain(`${phase}:paletteTransition=`);
		}
		expect(source).not.toContain("svelte/transition");
	});
});

// The profile photo editor used to be one of the cases above, with its own
// copy of the backdrop, the focus trap and the two wrapped transitions. The
// consistency pass moved it onto DialogShell, which owns all three — so the
// guard here is that it has NOT grown a second set of its own.
describe("ProfilePictureEditor delegates its dialog chassis to DialogShell", () => {
	const source = readComponent(
		"src/lib/components/ui/ProfilePictureEditor.svelte",
	);

	it("renders through DialogShell", () => {
		expect(source).toMatch(
			/import DialogShell from ["']\.\/DialogShell\.svelte["']/,
		);
		expect(source).toMatch(/<DialogShell/);
	});

	it("declares no transition directives of its own", () => {
		expect(source).not.toMatch(/(transition|in|out):[a-zA-Z]+=/);
		expect(source).not.toMatch(/from "svelte\/transition"/);
	});

	it("no longer hand-rolls a focus trap or a body-scroll lock", () => {
		expect(source).not.toMatch(/document\.body\.style\.overflow/);
		expect(source).not.toMatch(/tabindex="-1"\]/);
		expect(source).not.toMatch(/aria-modal/);
	});
});

// The chips redesign (owner-approved boards, 2026-09-15) moves motion the
// OTHER way: instead of adding a wrapped Svelte transition, the chip states
// tint and ease entirely through CSS `transition` properties, which the
// global reduced-motion reset in src/app.css already reaches (it zeroes
// `--duration-*` and forces `transition-duration` to 0.01ms).
//
// That is only true while the chip stays inside the reset's reach. Two things
// would take it back out — a JS-driven `transition:`/`in:`/`out:` directive
// (which interpolates styles directly, bypassing the property override), and
// a CSS `animation`, which the reset does not zero either. This guards both,
// so the chip cannot quietly acquire motion a reader who asked for none still
// has to watch.
describe("the chip's motion stays reachable by the reduced-motion reset", () => {
	const CHIP_FILES = [
		"src/lib/components/chat/ComposerChip.svelte",
		"src/lib/components/chat/ComposerChipRow.svelte",
	];

	it.each(CHIP_FILES)("%s declares no Svelte transition directives", (file) => {
		const source = readComponent(file);
		expect(source).not.toMatch(/(transition|in|out):[a-zA-Z]+=/);
		expect(source).not.toMatch(/from "svelte\/transition"/);
	});

	it.each(CHIP_FILES)("%s declares no CSS animation", (file) => {
		const source = readComponent(file);
		expect(source).not.toMatch(/@keyframes/);
		expect(source).not.toMatch(/\n\s*animation:/);
	});

	it.each(CHIP_FILES)(
		"%s eases through --duration-standard, which the reset zeroes",
		(file) => {
			const source = readComponent(file);
			expect(source).toMatch(/transition:/);
			expect(source).toContain("var(--duration-standard) var(--ease-out)");
		},
	);
});

it("kit button feedback uses the duration collapsed by reduced motion", () => {
	const buttons = readFileSync(
		join(componentsDir, "../styles/kit/20-buttons.css"),
		"utf8",
	);
	const app = readFileSync(join(componentsDir, "../../app.css"), "utf8");
	expect(buttons).toMatch(/background-color var\(--duration-micro\)/);
	expect(app).toMatch(
		/@media \(prefers-reduced-motion: reduce\)[\s\S]*--duration-micro: 0\.01ms/,
	);
});

it("the kit menu's hover motion uses the duration collapsed by reduced motion", () => {
	const menus = readComponent("src/lib/styles/kit/40-menus.css");
	expect(menus).toContain(
		"background-color var(--duration-micro) var(--ease-out)",
	);
	const app = readComponent("src/app.css");
	expect(app).toMatch(
		/@media \(prefers-reduced-motion: reduce\)[\s\S]*--duration-micro: 0\.01ms/,
	);
});

it("the dialog grabber uses the motion token which collapses under reduced motion", () => {
	const dialogs = readComponent("src/lib/styles/kit/50-dialogs.css");
	expect(dialogs).toMatch(
		/transition: background-color var\(--duration-micro\)/,
	);
	const app = readComponent("src/app.css");
	expect(app).toMatch(
		/@media \(prefers-reduced-motion: reduce\)[\s\S]*?--duration-micro: 0\.01ms/,
	);
});

it("the toast action and close button use the shared reduced-motion feedback", () => {
	const toast = readComponent("src/lib/components/ui/Toast.svelte");
	const feedback = readComponent("src/lib/styles/kit/60-feedback.css");
	expect(toast).toContain('class="btn-secondary btn-sm toast-action"');
	expect(toast).toContain('class="btn-icon-bare btn-sm toast-close"');
	const toastRules = feedback.match(/[^{}]*\.toast[^{}]*\{[^{}]*\}/g);
	expect(toastRules?.length).toBeGreaterThan(0);
	expect(toastRules?.join("\n")).not.toMatch(/\b(?:animation|transition):/);
});
