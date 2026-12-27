# AlfyAI 3.0 UI refresh: the design package

Everything Codex needs to build the AlfyAI 3.0 UI refresh, which the owner designed and approved with Claude on 2026-12-01.

Read in this order:
1. **`SPEC.md`**: every owner decision, the rules for the whole app, the product facts found on the way, the AGENTS.md rules to add, and the open points.
2. **`docs/plans/ui-refresh-2026-12/PLAN.md`**: the build, in small slices, each with its files, tests and acceptance. The shared kit and the section index come first.
3. **`mockups/`**: the approved clickable mockups, the reference for every slice.

The revised privacy policy (SPEC 2.13 and 2.14) is `privacy-policy-draft.md` (English, with its evidence and the decisions as appendices) and `privacy-policy-draft.hu.md` (Hungarian). The owner's facts are filled in; the text replaces today's in `src/lib/i18n/legal.ts` after the privacy fixes H1-H6 land (PLAN R22).

## The mockups
Open a page in Chrome straight from the checkout, for example `mockups/prefs/index.html`. The pages need no server and no network.

| Folder | Surfaces |
| --- | --- |
| `kit/` | The kit: `README.md` (the API), `gallery.html` (the "Building blocks" page), `kit.css`, `kit.js`, `icons.js`, and the sources in `tools/src/` |
| `nav/` | Sidebar, phone header, project page |
| `search/` | The Search palette |
| `chat/` | Room used (the Meter card), errors in the chat, the model guide, dropping files, the app's own dialogs |
| `composer/` | The composer, direction C, in every state; where each of today's functions went |
| `files/` | The file card, the file panel, the viewer, the Knowledge Base |
| `prefs/` | Settings (one page with the section index), Skills, Administration, and Administration's Memory page (built 2026-12-27) |
| `activity/` | Your activity and Admin › Analytics |
| `slides/` | Welcome and release slides, the picture lightbox |
| `notices/` | The updating screen, in-app notices, Memory's notice for administrators (built 2026-12-27), feature notes, and the maintenance page (`notices/maintenance/`) |
| `home/` | Home, the landing page (SPEC 2.15): the greeting band with the week's bars, the composer with the Incognito chip, the project cards, what is running |
| `board/` | The board's notes and review (SPEC 2.12): asking Alfy about blocks through the composer, a change landing with Undo and no Keep, note pins, History |
| `public/` | Sign in, errors, About and Privacy (SPEC 2.13), one family with the updating page; the static error fallback is `public/fallback/error.html` |
| `document/` | The Document editor (SPEC 2.11): asking Alfy through the composer, how a change lands (direction A, picked on 2026-12-02; B and C stay as the record of the choice), Notes, History, and where each of today's pieces went |

On every page the bar at the top switches Before (today's app, as screenshots) and After (the redesign, live), desktop and phone, light and dark, English and Hungarian (the mockup words are English only), and normal or reduced motion. Each topic opens with a "What changes" list.

The two Memory topics (`prefs/index.html#memory`, `notices/index.html#memory`) work the other way round: the app had them first, on 2026-12-27, and they are drawn after it, with its own words. They have no Before, and their list says what the piece does.

The mockups are reference, not code to copy: the app's components are Svelte 5 on Tailwind and `src/app.css`. Port the kit's tokens, sizes and states; keep the app's own structure.

The kit's README has two sections every slice uses: 6.11 "Edge cases" (live on `kit/gallery.html#edge-cases`) and 6.12 "Motion" (one row per moving piece, with its tokens and its reduced-motion state).

The kit also holds the Document editor's pieces (`tools/src/css/91-document.css`, README 6.13; the app ports direction A's only, as 6.13 lists them), the board's (`92-board.css`, README 6.14) and the public frame (`94-public.css`, README 7.8). The D, B and P slices of PLAN.md port them.

## The kit's rule, as a tool
`mockups/kit/tools/check-pages.mjs` fails when a mockup page restyles a kit class, including its `transition` or `animation`: the mockups' version of rule 1 in SPEC.md ("one kit, one source"). The idea carries over to the app (PLAN.md's last slice). The kit's tools load Playwright and the CSS tools from the repository's `node_modules` (run `npm ci` first in a fresh worktree); `node mockups/kit/tools/verify.mjs` is the kit's own check (703 checks, all passing, on 2026-12-27). The mockup pages' own test scripts stayed behind: they tested the mockups, not the app.

**The composer is direction C everywhere.** Only `composer/` draws it. The composer inside the other pages' frames (Sidebar, Search, Chat, Files, Slides, Notices) is the kit's older stand-in partial, kept so those pages could be reviewed for their own topic: build SPEC 2.4's composer in every place it appears. That covers the model trigger too: it is the model chip in the chip row under the field, on desktop and on a phone, and it opens the model guide directly. The chat page draws an older trigger beside Send, reaching the guide on a phone only through +: follow `composer/` and SPEC 2.3 and 2.4, not that drawing.

## Pictures
- `shots/<page>-<topic>-desktop.png` and `-phone.png`: the After frame of every topic (light, English), at 1440×900 and 390×844. The "Where it went" topics of the composer, the Document, the board and the public pages are tables, so they have no picture: open them in the page. The Memory topics have more than one: `prefs-memory-…` is an account that needs attention, `-fine`, `-overlooked`, `-paused`, `-off` and `-unreachable` are the other states, `-person` is an account's dialog, `-retry` is the answer to Try again with some left for later, `-repair`, `-clear` and `-pause` are the questions asked first; `notices-memory-…` is accounts in trouble, `-stopped` is nobody learning. The Document's pictures show direction A; its "Changes land" topic switches to B and C.
- Today's app (Before) is in each page's `img/` folder (mostly `*-before-desktop.png` and `*-before-phone.png`; the page's Before view shows which picture belongs to which topic).
- For dark, Hungarian or reduced motion, open the page and use the bar at the top.
