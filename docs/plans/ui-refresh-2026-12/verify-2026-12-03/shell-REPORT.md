REPORT: walker "shell" (S1, S2, S3, S22, P1-P4), AlfyAI 3.0 UI refresh, commit 24a6ffd79
Agent ID: a500fcf4f9f261ae4. Model: Sonnet 5.5 (claude-sonnet-5-5). Walk 06:29 to about 07:05 GMT, production build on http://127.0.0.1:5820, fake "Review Model" provider, nothing outside 127.0.0.1, nothing changed in the worktree.

FINDINGS.md STATUS: the harness refused my last write of the full report ("return findings as text"), so THIS MESSAGE IS THE COMPLETE REPORT. ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/FINDINGS.md (and notes/findings-draft.md) hold only an early partial copy (06:50: S1, S2, S3, S22, no P-checks). Where that file differs from this message, this message wins: the S22 Hungarian notice is major here (minor there), "section heads 12px apart" is only the first head, the dev-build remark is an inference, and P1-P4 plus the Not verified and Fine lists exist only here.

VERDICTS
- S1 Sidebar: PARTIAL (every owner step passes in 8 cells; the collapsed rail's tooltips never show)
- S2 Phone header: PASS (4 phone cells)
- S3 Projects: PASS (8 cells; delete flow walked in all 8)
- S22 Home: PARTIAL (every owner step passes in 8 cells; Home glide lasts 0.25 ms in the production build; Hungarian tool-health strip breaks words at 390)
- P1 Public language: PASS
- P2 Sign in: PASS
- P3 Errors: PASS
- P4 About and Privacy: PASS (1 note)
COUNTS: blocker 0, major 3, minor 6, note 8 (17 findings).

Setup facts: cells 1440x900 and 390x844 (touch), EN and HU, light and dark. Fixture: admin@local; 5 projects (Q3 Revenue Program has 25 chats incl. 1 pinned), 32 Recent chats, 12 weeks of messages, a seeded running Atlas job, member@local empty. The review box has no Docker socket, so the admin tool-health notice shows on Home and in chats (fixture state, but a real state the strip must handle).
Folders: shots = ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots, mocks = .../shell/mocks, montages = .../shell/montages, measurements = .../shell/notes/*.json, scripts = .../shell/*.mjs and seed.mts.

====================================================================
S1 - Sidebar: PARTIAL
Per-cell: 1440 (4 cells): sidebar 300 wide; New chat 275x38 soft button with clay icon; Search 275x38 with the Cmd-K hint; Knowledge Base | Guide on ONE row (134.5px halves, icon + label); first section head (Pinned) starts 12px under the pair (pair bottom y=200, head top y=212), then Projects, Recent; Recent starts with 7 rows and "Show more 25 left" (HU "Tovább... még 25"); one press adds 20 and says "5 left" (HU "még 5"); profile row = avatar + name + email + gear; avatar menu = Settings, Log out; Log out asks first (Cancel / Log out). Width 240: pair shows labels only (104.5px halves, no wrap, no overflow); 480: icons + labels (224.5px). Keyboard resize (Home=300, Right +16, Left -16) and mouse drag work (drag to 420 lands on 421). 390 (4 cells): drawer rows 44-46px; New chat/Search/KB/Guide 44px; Projects collapsed, Pinned and Recent open; "Show more" 44px; row menus 44x44; avatar menu = account line + Settings + Log out at 44px. Collapsed rail (1440): 64px, order = expand (brand mark), New chat, Search, Knowledge Base, Guide, avatar; same order as the open sidebar.
Findings:
- [major] Collapsed-rail tooltips never show. The six rail tips (Expand sidebar, New chat, Search, Knowledge Base, Guide, Account menu) stay display:none on hover and on keyboard focus (computed display none, 0x0, although opacity becomes 1); the title attributes of Knowledge Base and Guide are removed while collapsed, so a mouse user sees no name at all.
  Steps: 1. Sign in as admin at 1440x900. 2. Press the chevron at the top of the sidebar to collapse it. 3. Hover New chat for over a second (or Tab to Guide).
  Where: 1440, measured in EN light (CSS is language- and theme-independent; the same tip elements were found in all four desktop cells).
  Expected: nav mock topic side-nav: "The collapsed desktop rail keeps the order of the open sidebar, with tooltips" (partial sidebar-rail.html draws a tooltip per icon); PLAN S1 line 324 "The collapsed rail keeps the order and has tooltips"; SPEC line 264.
  Cause: .tooltip-bubble is display:none (src/lib/styles/kit/40-menus.css); the rail rule in src/lib/styles/kit/90-chrome.css (.sb-rail-action:is(:hover,:focus-within) .sb-rail-tip) sets only visibility and opacity, never display.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s1x-rail-hover-newchat-1440-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s1x-rail-focus-guide-1440-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/probe-rail.json, montages ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s1-rail-app-vs-mock.png and s1-rail-tip-compare.png.
- [minor] The collapsed rail has no Settings gear and expands from the brand mark. The mock rail has a chevron-right expand button at the top and a Settings gear above the avatar; the app rail uses the brand mark as the expand control (an in-code comment says intended; it carries the unseen-activity dot) and only the avatar at the foot (Settings is two taps away through the avatar menu).
  Steps: 1. Sign in. 2. Collapse the sidebar. 3. Compare top and foot of the rail.
  Where: 1440, all four language/theme cells (EN light compared).
  Expected: mock nav side-nav rail (partial sidebar-rail.html: Expand sidebar chevron, Settings gear above the avatar).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s1-rail-1440-en-light.png, mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/frame-nav-side-nav-desktop-light-rail.png, montage ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s1-rail-app-vs-mock.png.
- [note] The project badge in the sidebar counts only chats listed in the folder (Q3 Revenue Program 24) while the project page says "25 chats": the project's pinned chat is listed under Pinned and not counted in the badge. Where: 1440 and 390. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3-desktop-en-light.png.
- [note] Log out confirm wording differs from the mock ("Log out? End your session? You can sign back in anytime." vs "Log out / You will need to sign in again to use Alfy."); structure (Cancel + Log out) matches. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s1-logout-confirm-1440-en-light.png.
Pictures read: s1-rail-1440-en-light.png, s1-hu-dark-open-menu.png, s1-drawer-390-all.png, s1-rail-tip-compare.png, s1-rail-app-vs-mock.png (all in the montages folder).

====================================================================
S2 - Phone header: PASS (4 phone cells; phone-only check)
Measured: header bar 60px (44 | 1fr | 44 grid); menu button 44x44 at x=8; Incognito button 44x44 at x=338; title block centred on the screen (offset 0.0 to -0.01 px), project name above (11px muted), title 15px with a chevron; no logo or user button in a chat header; long titles (EN and HU) end in an ellipsis inside a 270px title box; incognito chat: dashed bottom border and the mask before the title. Tapping the title opens the chat menu as a bottom sheet (bottom = 844, handle bar, 390 wide): Rename, Move to project (chevron), Pin to sidebar / Unpin, Delete (danger colour), rows 44px, label = full title. On Home: logo mark in the middle, Incognito mask on the right (aria-pressed toggles). HU strings fit (Átnevezés, Áthelyezés projektbe, Rögzítés, Törlés).
Findings:
- [minor] On every admin chat page the tool-health banner still has the old look (Tailwind utility box, orange border, plain "Dismiss", orange text link) while Home renders the kit notice for the same component: two designs for the same data in one refresh.
  Steps: 1. Sign in as admin (fixture is degraded). 2. Open any chat at 390 (or 1440). 3. Compare with Home.
  Where: 390 and 1440, all languages and themes.
  Expected: SPEC section 5 rule 1 "One kit, one source ... a page arranges kit pieces and never restyles them"; the component's own strip variant (notice notice--band notice--warning) is what Home renders.
  Cause: src/lib/components/chat/DegradedCapabilitiesBanner.svelte renders the strip variant only on Home; src/routes/(app)/chat/[conversationId]/+page.svelte:5811 uses the default variant.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s2-hu-dark.png, s2-en-dark.png, s2-hu-light.png (banner under each header); Home version ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s22-home-1440-en-light.png.
- [note] A title over about 26 characters ("Explain gradient descent simply", 31) is cut with an ellipsis at 390: the title box is limited to 270px to stay centred between two 60px gutters. Follows from the symmetrical grid; the mock shows only a short title. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s2-headers-en-light.png.
Pictures read: s2-en-light.png, s2-en-dark.png, s2-hu-light.png, s2-hu-dark.png, s2-headers-en-light.png; mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/frame-nav-phone-header-phone-light.png and ...-dark.png.

====================================================================
S3 - Projects: PASS (8 cells; delete flow walked in all 8; picture-checked EN light desktop, EN light phone, HU dark phone)
Measured: one centred column (identical left edges for title, controls, composer, "Chats" and list; no horizontal overflow); H1 serif 28px (24px phone) with a 44px ellipsis button; line "25 chats - active 3 hours ago"; two soft buttons "Instructions - Set" and "Files - 1" (no border, 6% tint, half width each on a phone); composer ("Start a chat in Q3 Revenue Program...") with its chip row; "Chats" then ONE list, newest first, 56px rows, 0 date group headings; 20 rows then "Show all (25)" / "Show fewer"; search appears above 10 chats. Title menu: Rename, Delete project. Instructions = dialog (sheet at 390) with counter and Cancel + Save; Files = sheet with search, Add from library, Upload, table, Done.
Delete (Disposable test project, 3 chats): menu > Delete project > "Delete this project? Its 3 chats move to Recent." with the unticked "Also delete its 3 chats" box, Cancel + Delete (sheet on a phone). Then toast "Project deleted" with Undo and Close (8 s window), page shows "Disposable test project was deleted - Its 3 chats move to Recent.", sidebar row gone. Undo restores the page. After the window the API shows the 3 chats with projectId null, the project gone from /api/projects, the chats in Recent (all 8 cells; Recent needs Show more, it lists 7).
Findings:
- [minor] On a phone in English the project composer placeholder wraps and its second line is cut off when the project name is long ("Start a chat in Disposable test project..." shows "Start a chat in Disposable test" and half of "project..." clipped). Hungarian truncates with an ellipsis instead.
  Steps: 1. Sign in as admin at 390x844, EN. 2. Open Projects > Disposable test project (any name over about 22 characters).
  Where: 390, EN (light and dark).
  Expected: mock nav "project" frame: one-line placeholder "Start a chat in <name>...".
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s3d2-before-390-en-light.png, crop ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3-placeholder-compare.png, mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/frame-nav-project-phone-light.png.
- [minor] Hungarian uses two words for a chat on the same page: stats line and placeholder say "csevegés" ("25 csevegés - aktív: 3 órával ezelőtt", "Kezdj csevegést itt: ..."), the list heading, search status and delete confirm say "beszélgetés" ("Beszélgetések", "11 találat 25 beszélgetésből", "A projekt 3 beszélgetése..."). App-wide HU strings use "beszélgetés" 279 times, "csevegés" 30.
  Steps: 1. Sign in with HU. 2. Open Q3 Revenue Program. 3. Read the stats line, then the list heading.
  Where: 1440 and 390, HU (light and dark).
  Expected: one word for a chat (HU copy rule: short, natural, consistent).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3-dialogs-390-hu-dark.png; strings src/lib/i18n/projects.ts lines 145-153.
- [minor] On a phone the "Project deleted - Undo" toast sits over the folder icon and the first line of the "was deleted" notice (toast y 76-130, notice icon about y 116).
  Steps: 1. Sign in at 390. 2. Open Disposable test project > menu > Delete project > confirm. 3. Look at the top of the page during the 8 s window.
  Where: 390 (EN light shown).
  Expected: toast clear of the page content (SPEC section 4 notices and toasts).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3d-390.png (second picture), ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s3d2-toast-390-en-light.png.
- [note] Row times are relative text ("3 hours ago", "yesterday") where the mock draws clock time and weekday ("14:30", "Yesterday", "Mon"); no date groups or labels, as specified. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3-desktop-en-light.png and s3-phone-en-light.png.
- [note] The project composer is the compact one-line field with a chip row (the Home composer); the nav mock's project frame draws a taller card with the toolbar inside. The Home mock draws the compact form, so this follows Home. Evidence: same montages.
- [note] After the undo window the page stays on the deleted project's address showing only "was deleted - Its 3 chats move to Recent." with nothing to tap (the sidebar is the way out); a reload would be the 404 page. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s3d-1440-en-light.png (third picture).
Pictures read: s3-desktop-en-light.png, s3-phone-en-light.png, s3-dialogs-1440-en-light.png, s3-dialogs-390-hu-dark.png, s3d-1440-en-light.png, s3d-390.png, s3-placeholder-compare.png.

====================================================================
S22 - Home: PARTIAL
Measured (8 cells): greeting in serif (28px desktop, 22px phone) with the weekly bars (12 bars, "48 messages this week" / "48 üzenet a héten"); composer + chip row (+, Attach, model, Connections, Incognito chip 96x32; a 44x44 mask on a phone); "Projects" heading and three cards (252px desktop, 264px phone; name, "4 chats - active 2 hours ago", "Instructions - 2 files"); no recent-chats row and no "All conversations" (checked absent; the chats are in the sidebar's Recent). Block centred vertically (offset -0.1 px at 1440; -30 px at 390 = the header's 30px nudge the home-compact spec expects). Running line (seeded job, as the home specs do): under the composer, above the cards, spinner + title + phase ("Writing" / "Írás") + progress bar + "6 min" / "6 perc", in all 8 cells. Incognito on: chip turns accent (pressed), stage goes grey, greeting turns italic ("No lessons learned here." / "Ez nem számít."), dashed field, placeholder "Incognito - nothing here is remembered", cards and notice hide (as before). Phone: cards swipe sideways (scrollLeft 276 of 820), every card text fits in EN and HU. Widths: 1280x720, 1024x768, sidebar 240 and 480 at 1440 and 1280: no overflow, block still centred, three cards. A new account sees only greeting and composer.
Findings:
- [major] The Home block does not glide in the production build; it jumps. SPEC 2.15: "it eases back to the middle when a part appears or goes (none under reduced motion)". HomeSurface.svelte (glideHomeColumn, lines 575-578) sets the animation duration with Number.parseFloat(getComputedStyle(column).getPropertyValue("--duration-emphasis")); the production CSS minifies 250ms to ".25s" (build/client/_app/immutable/assets: --duration-emphasis:.25s), so parseFloat gives 0.25 and the animation lasts 0.25 ms (getAnimations shows duration 0). Per frame after toggling the Incognito chip: the column moves 150 px (with the running line) or 123 px (without) in one frame, 0 to 2 intermediate frames of 30, in 14 of 14 toggles with the running line. This is the likely root cause of the gate's one failure, tests/e2e/home-compact.spec.ts:273 ("glides when the board collapses"): it passes only when it catches the 0.25 ms animation in the two frames after the click. FLAKY, reported as such: my first probe saw the translate animation in 3 of 12 toggles, the second in 0 to 2 frames of 30; the e2e is flaky because the glide is effectively absent, not because of load.
  Steps: 1. Sign in as admin, open Home at 1440 with motion allowed (not reduced). 2. Press the Incognito chip and watch the block. 3. Press it again.
  Where: 1440 (390 runs the same code), EN light measured, unaffected by language or theme. A dev build (CSS not minified) should keep "250ms" and glide: inferred from the source, I did not run a dev build.
  Expected: SPEC 2.15 (block "eases back to the middle when a part appears or goes"), PLAN S22 acceptance, kit README 7.5.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/probe-glide3.json (per-frame tops, durations, token ".25s"), probe-glide2.json, probe-glide.json; scripts ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/probe-glide2.mjs and probe-glide3.mjs; end states ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/s22-home-1440-en-light.png and s22-incognito-1440-en-light.png. A unit-aware parse of the token would fix it.
- [major] The admin tool-health notice breaks words on a phone in Hungarian: the action "Eszközállapot megnyitása" and the X take about 170px of the 366px strip, so the text column is about 100px and wraps mid-word in four to six lines ("korlátozotta / n működik", "document_e / xtraction"); English breaks "document_extractio / n" the same way for the raw id. Major by the brief's rubric (Hungarian text wrapping badly, clear mismatch with SPEC section 4); the strip is admin-only and shows only while a tool is degraded.
  Steps: 1. Sign in as admin at 390x844 with HU. 2. Open Home while a tool is degraded (here the box has no Docker socket; or stub /api/system/capabilities as home-compact.spec.ts does).
  Where: 390, HU light and dark (dark shown); EN breaks only the raw ids.
  Expected: SPEC section 4: "Toasts and notices with long text wrap to two or three lines; the icon, action and X stay centred on the block".
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s22-phone-hu-dark.png (first and last pictures), ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s22-running-390.png.
- [minor] The notice lists unmapped tool ids raw: only eight tools have plain names (chat.degradedBanner.tool.*), so run_python and document_extraction appear as ids in both languages ("fájlkészítés, run_python, document_extraction"). Pre-existing copy, visible now because the strip is promoted to Home.
  Steps: 1. Sign in as admin with a degraded tool set. 2. Open Home.
  Where: 1440 and 390, EN and HU.
  Expected: plain words in both languages (AGENTS.md tool-words rule).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s22-home-1440-en-light.png; dark/HU desktop view ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/dark-hu-desktop-check.png.
- [note] The Incognito dashed field is faint in light mode (visible at 150% zoom, hard to see at 100%). Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/s22-incognito-field-1440-en-light.png.
Pictures read: s22-home-1440-en-light.png, s22-phone-en-light.png, s22-phone-hu-dark.png, s22-incognito-field-1440-en-light.png, s22-running-1440.png, s22-running-390.png, s22-widths.png, dark-hu-desktop-check.png. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/home-home-1440-en-light.png, home-home-390-en-light.png, home-cards-390-en-light.png.

====================================================================
P1 - Public language: PASS (logic is theme- and width-independent; pictures at 1440 EN and HU, phone switch seen at 390 EN and HU)
1. A fresh context (no cookies, browser locale hu-HU) opens /login: English ("Sign in", "Welcome back.", html lang=en). English is the default even with a Hungarian browser.
2. Click Magyar (plain ?lang=hu link): Hungarian ("Bejelentkezés", "Üdv újra!", "E-mail-cím", "Jelszó", "Emlékezz rám", foot "Rólunk · Adatvédelem"). Cookie alfyai-ui-language=hu: httpOnly, Secure, SameSite=Lax, path /, 365 days.
3. Reload: still Hungarian. /about and /privacy open in Hungarian. A signed-out missing app address redirects to /login?next=%2Fnope%2Fnot-here, in Hungarian.
4. Click English: English (cookie en). A brand-new context: English again.
5. The switch keeps the rest of the address: /login?next=%2Fguide&session=expired keeps both parameters, and the expired line is translated ("Lejárt a bejelentkezésed. Jelentkezz be újra, és ott folytathatod, ahol abbahagytad.").
6. An account whose language is Hungarian gets the Hungarian sign-in page after sign-out.
Findings: none.
Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/p1-fresh-hu-locale-1440-en-light.png, p1-after-magyar-1440-hu-light.png, p1-after-reload-1440-hu-light.png, p1-after-signout-hu-1440-light.png, p1-expired-390-en-light.png, p1-expired-390-hu-light.png (all read); numbers ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/p1.json and probe-lang.json.

P2 - Sign in: PASS (8 cells, full flow in each: sign out, open a test chat's address, wrong password, correct password; once more through the real UI: avatar menu > Log out > confirm)
- Signed out, the chat address goes to /login?next=%2Fchat%2F<id> (303). The page is flat, no card (border 0, no shadow): brand mark, serif H1 (34px at 1440, 26px at 390; "Sign in" / "Bejelentkezés"), "Welcome back." / "Üdv újra!", labelled fields, "Remember me" / "Emlékezz rám", a clay submit button, "Forgot your password? Ask your admin.", foot About · Privacy (HU Rólunk · Adatvédelem), language switch at the top right.
- Sizes: fields 38px at 1440 (14px text) and 44px at 390 (16px text, so no zoom); the eye is a real 44x44 button with a label ("Show password" / "Jelszó megjelenítése"), keyboard reachable and it toggles the field to text; remember row 24px (1440) / 44px (390); submit 38 / 44px; foot and language links are 44px targets on a phone. Tab order: AlfyAI, English, Magyar, email, password, eye, remember, submit, About.
- Wrong password: notice (notice notice--error, role=alert) "Wrong email or password." / "Hibás e-mail-cím vagy jelszó." directly under the password and remember rows (y 552 at 1440, 568 at 390), above the button, which moves down 48px. Red border on the fields, password selected for retyping.
- Correct password: returns to the same chat address in all 8 cells and the real-UI run.
- Other states (stubbed): throttle (429, Retry-After 8) "Too many tries. Wait 8 seconds, then try again." (HU "Túl sok próbálkozás. Várj 8 másodpercet, aztán próbáld újra.") with a warning icon and a disabled dimmed button; restart (503) "AlfyAI is restarting. Try again in a minute." (HU "Az AlfyAI újraindul. Próbáld újra egy perc múlva.") with a server icon; expired session with a clock icon and the full sentence.
Findings: none. (The throttle notice's second DOM sentence, "Too many failed sign-in attempts. Please wait a moment and try again.", is a screen-reader-only status line; the visible text is one sentence.)
Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/p2-1440-en-light.png (sign-in, wrong password, chat reached, mock), p2-390.png (EN light sign-in and wrong password, HU dark sign-in and wrong password, chat reached, mock), p2-states-1440-en-light.png and p2-states-390-hu-dark.png (throttle, restart, expired); mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/public-signin-1440-en-light.png and public-signin-390-en-light.png; numbers ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/p2-*.json and p2-real-signout.json. All four montages read.

P3 - Errors: PASS (8 cells)
- 1440 (4 cells): with the sidebar collapsed (default on desktop) a missing app address (/missing-page/with-a-typo) shows the error page inside the app: icon tile, serif "This page doesn't exist", "It may have moved, or the address has a typo.", one clay "Go home" button (38px); the sidebar stays the 64px rail. After opening the sidebar (300px), loading a missing address again keeps it open (300px); a client-side navigation to another missing address while open keeps it open too. "Go home" returns to Home with the composer.
- 390 (4 cells): drawer closed (x = -409.5) on the error page with the menu button; opening it puts the 390-wide drawer over the page; a repeat load closes it (phone drawers do not persist, by design); "Go home" 44px.
- Own words: unknown address "This page doesn't exist" (HU "Ez az oldal nem létezik" / "Lehet, hogy áthelyezték, vagy elírás van a címben." / "Vissza a főoldalra"), unknown chat "This chat doesn't exist" / "It may have been deleted." (HU "Ez a beszélgetés nem létezik" / "Lehet, hogy törölték."), unknown project "This project doesn't exist" (HU "Ez a projekt nem létezik"); each with its own icon.
- Status codes (curl, signed in): 404 for the missing address, unknown chat, unknown project and a missing /api path; signed out: 303 to /login?next=....
- A missing /api/... address (signed in) renders the same wording on the public page frame (brand bar, language switch, About · Privacy foot, no sidebar), both languages and themes.
- Against the mock "errors" frame: icon tile + serif heading + line + Go home match; the mock's rail draws a Settings gear (see the S1 minor).
Findings: none beyond the S1 rail minor.
Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/p3-1440-en-light.png (closed rail, opened sidebar, repeat, mock), p3-390.png (EN light closed, EN light drawer, HU dark unknown address, HU dark unknown chat, mock), p3-api-missing-public.png (public frame EN light 1440, HU dark 390, mock desktop and phone); shots p3-closed-*, p3-opened-*, p3-repeat-open-*, p3-drawer-390-*, p3-unknownChat-*, p3-unknownProject-*, p3-api-missing-* in ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots; mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/public-errors-1440-en-light.png and public-errors-390-en-light.png; numbers ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/p3-*.json and p3-collapse.json. All three montages read.

P4 - About and Privacy: PASS (8 cells; old wording is expected by the owner's rule, so layout, index, date and both languages were judged)
- /privacy at 1440: serif H1 "Privacy Policy" (34px), "Last updated: November 30, 2026" (HU "Adatvédelmi irányelvek", "Utolsó frissítés: 2026. november 30."), intro paragraph, then a sticky 304px index column left of the text (13 entries = the 13 section headings). Clicking entries (middle, last, third): the hash changes, the entry is marked current (aria-current), the heading lands about 24px under the top; the last section (Contact) cannot reach the top (heading at y 625-650) and its entry is still marked current. The index stays pinned while scrolling (y 360 at the top, 24 after scrolling). No overflow.
- /privacy at 390: no side index; a 44px current-section button under the intro ("Information we collect"); tapping opens a bottom sheet with 13 rows of 44px, the current one tinted; picking "Security" closes the sheet, scrolls to #security and the button reads "Security" (HU "Biztonság").
- /about at 1440 and 390: hero "Your AI assistant" (56px; 36px phone), "Ask in English or Hungarian.", clay "Open AlfyAI", "Example" conversation figure, Ask / Research / Create, "Google access" with the Privacy policy button and Calendar and Contacts rows; top bar with a soft "Sign in" (44px on a phone) and the language switch. Matches the mock's About frame at both widths.
- /about?lang=hu: "Személyes AI-asszisztens", "Kérdezz magyarul vagy angolul.", "AlfyAI megnyitása", "Példa" with "Merre sétáljunk Budapesten?", "Beszélgetés / Kutatás / Alkotás", "Google-fiók", "Adatvédelmi tájékoztató", foot "Rólunk · Adatvédelem". No English left in the Hungarian About or Privacy pages (visible text scanned).
- Updating screen (deploy/maintenance/index.html; the notices "updating" topic): byte-identical to the mock's copy; renders "AlfyAI is updating" / "Az AlfyAI frissül" with the retry line and a button (38px; 44px on a phone) in EN and HU, light and dark, no overflow.
Findings:
- [note] The Hungarian site names the privacy page three ways: page title and H1 "Adatvédelmi irányelvek", About link "Adatvédelmi tájékoztató", foot link "Adatvédelem". English also varies by case (H1 "Privacy Policy", About button "Privacy policy", foot "Privacy"). The wording is the owner's separate approval; reported so the revised text can settle one name.
  Steps: 1. Open /about?lang=hu. 2. Read the Google access link, then the foot. 3. Open /privacy and read the H1.
  Where: 1440 and 390, HU (light and dark); EN case difference in all cells.
  Expected: mock public privacy and about topics use "Privacy policy" and "Privacy" (EN only; Hungarian not drawn).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/p4-390.png (fourth picture, HU dark About) and p4-about-1440-en-light.png; mock ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/mocks/public-privacy-1440-en-light.png and public-about-1440-en-light.png.
Evidence (all read): ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/montages/p4-1440-en-light.png (privacy top, index click, About, mock), p4-390.png (EN privacy top, sheet, after jump, HU dark About, mock), p4-about-1440-en-light.png and p4-about-390-en-light.png (About against the mock), maint-all.png (updating screen), and ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/shots/p4x-sheet-tap-390-en-light.png; numbers ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/shell/notes/p4-*.json, maint.json, probe-sheet.json.

====================================================================
ENGLISH LEFT IN HUNGARIAN MODE
- The raw tool ids in the Home and chat tool-health notice (run_python, document_extraction): S22 minor.
- Fixture content only: the model name "Review Model", seeded chat messages and a few project and chat titles; the "AlfyAI" brand and the "v2.3.0" badge (the mock shows the same badge).
- Nothing else found on Home, Project, the sidebar and its menus, the sign-in, error, About and Privacy pages or the updating screen at 390 and 1440.

NOT VERIFIED
- src/error.html (last-resort template with SvelteKit placeholders): not rendered; it needs a failure the app cannot be made to produce without breaking the server.
- Real-device behaviour (Safari, iOS sticky hover, momentum): headless Chromium with touch emulation only; clicks arrive as mouse clicks.
- Starting a task from the UI: the S22 running line came from a seeded Atlas job (the way home-compact.spec.ts seeds it), because the fake provider cannot run research. Row, position and wording are real; the start gesture was not walked.
- Reloading the exact address of a just-deleted project: not walked separately; the unknown-project address shows the 404 page (same route).
- A dev build, to confirm the glide works there: not run (the brief forbids builds).
- Pictures: every cell was measured by script; pictures were read for all four phone cells in S2 and for EN light plus HU dark (or EN light and HU) in the other checks, not all 8 pictures of every check. The rail tooltip probe was measured in EN light only (language- and theme-independent CSS).
- Production, real accounts and real data: not touched by design.

DIFFERENCES THAT ARE FINE
- Fixture data against the mock's sample content (names, titles, counts, times); the sidebar "v2.3.0" badge equals the mock's.
- Relative row times on project rows against the mock's clock times (noted in S3; no date groups, as specified).
- The 270px title box on phone (symmetrical grid), so titles over about 26 characters are cut with an ellipsis.
- Phone Home block centre -30px from the column centre: the header's 30px nudge the home-compact spec expects.
- Toast and notice X: a 16px icon in a 32px button with a 44px hit area on touch (SPEC section 4); the measured 32px is not a miss.
- The board and cards hide while Incognito is armed on Home (as before); the Incognito chip folds to a 44px mask on a phone.
- The throttle notice's second sentence is screen-reader-only text (visible text is one sentence).
- After a wrong password the password field is selected for retyping with a red ring: deliberate.
- In emulated phone Chromium a mouse click on the Privacy section button also tints the sheet row under the pointer (hover); a real touch tap leaves only the current row tinted (notes/probe-sheet.json, shots/p4x-sheet-tap-390-en-light.png).
- A missing /api/... address answers with the public-frame error page (HTML, 404) and no sidebar: expected for a path outside the app group.
- Log out confirm wording and the compact project composer differ from the mock's text and frame (S1, S3 notes); structure matches.
- Old Privacy wording and its date "November 30, 2026" against the mock's placeholder "(the day this version ships)": expected by the owner's rule.

Agent ID: a500fcf4f9f261ae4. Model: Sonnet 5.5 (claude-sonnet-5-5).
