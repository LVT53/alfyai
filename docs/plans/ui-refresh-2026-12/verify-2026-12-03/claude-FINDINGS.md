# Claude's own findings (gate, evidence checks, root causes)

## Release gate on 24a6ffd79 (my run, 06:11-06:27 GMT)
`scripts/gates.sh release ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/gate --port 5600`, exit 1, 15m26s. Logs: `~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/gate/run-oSHp9w/`.
- check 0 errors 0 warnings (10,762 files); biome 5 infos; migrations ok; python 38 ok; vitest 30,508 passed, 10 skipped (1,599 files passed, 5 skipped);
  build ok (unused-css 0, aria 0); chunks ok; fallow 3.33.1 total 1 (the known cycle), 0 new, 0 gone.
- playwright: 1,811 passed, 77 skipped, **1 failed**, 0 flaky, 5 workers:
  `home-compact.spec.ts:273 › Home › glides when the board collapses and skips the glide with reduced motion`.
- Mac was loaded (load 7-10, swap 1.18 GB before start; my 8 review servers started during the browser step).

## F1 [major] The Home glide lasts 0.25 ms in the production build (and its test is flaky)
- Root cause: `glideHomeColumn` in `src/lib/components/home/HomeSurface.svelte:569-580` sets
  `duration: Number.parseFloat(style.getPropertyValue("--duration-emphasis"))`, which assumes milliseconds. The production
  CSS minifier rewrites `--duration-emphasis: 250ms` (`src/app.css:287`) as `--duration-emphasis:.25s`
  (`build/client/_app/immutable/assets/0.D9Z9jsnB.css`), so the glide is created with duration 0.25 (ms).
- Measured on the production build (port 5890, `claude/glide-duration.mjs`): computed token `".25s"`, every Home glide
  created with `getTiming().duration === 0.25`. A person sees the Home column jump when Incognito turns on or off, cards
  arrive, or the running line appears, instead of the 250 ms glide of SPEC section 4 ("Motion").
- The e2e test only checks that some translate animation exists two frames after the click, so it passes when it catches the
  one-frame animation and fails otherwise: failed in my release gate, then 1 of 10 in isolation
  (`E2E_PORT=5700 E2E_WORKERS=1 npx playwright test tests/e2e/home-compact.spec.ts:273 --repeat-each=10 --workers=1`,
  failure at repeat9, screenshot `test-results/home-compact-Home-glides-w-7be05-e-glide-with-reduced-motion-chromium-repeat9/test-failed-1.png`
  in the verify worktree). An instrumented copy (20 runs) logged each glide created about 4 ms after the click.
- Only this component reads a duration token in script (`grep getPropertyValue src`), so it is the one instance.
- Fix for Codex: read the token with its unit (s or ms) through one shared helper, and make the test assert the glide's
  `effect.getTiming().duration` (about 250) on the production build, not only that an animation exists.

## Evidence checks
- K7 / Z1 / Z2 baseline: `tests/integration/ui-kit-baseline.json` holds 187 findings in 29 files (179 restyles, 8 family
  definitions), as Z2-SWEEP.md says. The conventions test (`tests/integration/ui-kit-conventions.test.ts`, @always-run) has
  the probe `.btn-primary { padding: 3px }` rejected as a restyle (line ~567) and passed in the gate's full Vitest run.
- Z1 rules: all nine rules of SPEC section 5 are in `src/lib/components/AGENTS.md` (lines 212-220), with a pointer from the
  root AGENTS.md. PLAN.md, CODEX-PROMPT.md and the whole design package (mockups tree 8ac94ab85) are unchanged from the
  approved `claude/ui-refresh-design`.
- Z1 independent probe (06:40 GMT): a real untracked `src/lib/components/ZzVerifyProbe.svelte` with
  `<style>.btn-primary { padding: 3px }</style>` made `tests/integration/ui-kit-conventions.test.ts` fail with
  `src/lib/components/ZzVerifyProbe.svelte: restyle .btn-primary (padding)` (1 failed, 49 passed); removed, 50/50 passed;
  worktree clean afterwards.

## My own whole-product pass (port 5890; 1440 EN light and 390 HU dark; montages in claude/montage/)
- F2 [major] Home at 390, every cell (EN and HU, light and dark): the admin tool-health strip (`DegradedCapabilitiesBanner`
  `variant="strip"`, kit `notice notice--band notice--warning`) keeps its button and close beside the text, so the title runs in a
  144 px column in English and a 92 px column in Hungarian (strip 366 px wide) and breaks words mid-word: EN
  "document_extractio|n", HU "korlátozotta|n működik", "document_e|xtraction" (claude/montage/f2-strip-390.png,
  claude/shots/f2-strip-390-{en,hu}-{light,dark}.png, measured by claude/strip-cells.mjs). Steps: sign in as admin with a
  degraded tool (locally Docker is off, so file production, run_python and document_extraction are degraded), open / at
  390x844. Expected: a kit band moves its actions under the text at narrow widths (SPEC 4 "narrow column", "Hungarian";
  PLAN S22 makes this strip a kit notice). Admin-only, but the owner is the admin.
- F3 [minor] The same tool-health message has two looks. Home draws the kit band (icon tile, soft button, X); the chat column
  still draws the pre-3.0 hand-styled box (`DegradedCapabilitiesBanner.svelte` lines 90-115: a Tailwind outlined box, a text
  "Dismiss" button and an orange link), claude/montage/chat-desktop.png. SPEC 1 rule 1 ("one kit, one source": notices exist
  once). PLAN S22 moved only the Home variant, so this is a gap in the plan as much as in the build. Admin-only.
- F4 [minor; merged with the settings walker's m3] Settings › Account. At 390 Hungarian the per-row buttons squeeze the photo hint into a
  ~60 px column ("A neved mellett je-|lenik meg.") and push Two-step's "Ki / Bekapcsolás" onto its own line
  (claude/montage/settings-phone.png). At every width the rows differ from the approved prefs#account drawing: a soft button
  per row ("Change photo", "Change email", "Change password") where the mockup has a compact "Change" for the photo and whole-row
  links with a chevron for Email and Password (claude/montage/settings-desktop.png). The button words themselves are PLAN S5's
  strings, and "Last changed …" is omitted for a recorded reason (PROGRESS.md:160, no stored date), so those are fine.
- F5 [withdrawn, mostly] Knowledge Base: Documents before Memory is what PLAN K8 asks ("Documents first, as today"; the gallery's
  Memory-first order is overruled), and the missing Memory count is Codex's recorded choice for legacy-memory accounts
  (PROGRESS.md:124, "Omit an unavailable legacy memory count"). Left open: the mockup's Documents heading and subtitle;
  reconcile with the files walker's S11 verdict (S11 removes the eyebrow and summary line on purpose).
- F6 [minor] Administration › General keeps the old technical copy (EN "Enable Composer Command Registry … until later
  slices are enabled"; HU "… a későbbi szeletekig inaktív marad"), where the mockup has plain words ("Composer commands —
  Show the command list when someone types / in a chat."); App version field lacks its "Real version" placeholder; the HU
  search placeholder is cut ("Keresés minden beállításban, kulcsban v…"); on the phone the switch drops under the text.
- F7 [minor] Composer Send while the field is empty: the app draws a bare arrow (`MessageInput.svelte:5016` `btn-icon submit-action`;
  only the enabled state gets a fill, lines 5497-5504) where the mockup's disabled Send keeps a soft square
  (`mockups/kit/kit.css:6671` `.composer-send:disabled`: 6% ink fill, muted icon). All cells. Evidence: claude/montage/chat-desktop.png.
- F8 [note] The composer shows the heavy clay double ring when the chat page focuses it on load without a prior pointer
  action (page.goto); with a pointer click first it should not. Check with the chat walker's S15 result.
- Fine / environment: sidebar starts collapsed for a new browser (default unchanged since before 3.0; the owner's browsers
  keep their choice); Home shows no project cards until a project's chat has a message (one rule, `listRecentlyActiveProjects`);
  Read aloud is missing from Settings because no speech service is configured locally; the degraded notice itself is
  there because Docker is not running locally; page titles (Knowledge Base, Settings, Administration) on desktop are
  consistent app-wide.

## 320 px stress pass (Hungarian, dark; claude/montage/narrow-320.png, claude/narrow.mjs)
- No surface scrolls sideways at 320 (document scroll excess 0 on Home, chat, Knowledge Base, Settings, Administration).
- F2 is much worse at 320: the degraded strip's title runs one syllable per line ("Néhán|y képes|ség korlát|ozotta|n…").
- F4 at 320: the photo hint takes five lines in a ~40 px column ("A ne-|ved mel-|lett je-|lenik|meg.").
- [note] Knowledge Base search placeholder cut to "Fájlkeresé" at 320 (whole at 390, the target width).
- [note] Administration: the setting key "COMPOSER_COMMAND_REGISTRY_ENABLED" breaks its last letter onto a new line at 320 (part of F6's old copy).
- [note, predates 3.0] The chat action tooltip (`MessageBubble.svelte` `.action-tooltip`, styles unchanged since 2026-09-25) is
  centred over its button, so the hidden box of the last action reaches 10 px past a 320 px screen. It is hidden until hover or
  focus and causes no sideways scroll; I did not get it shown on a phone (my tap probe `claude/tooltip-edge.mjs` timed out).
