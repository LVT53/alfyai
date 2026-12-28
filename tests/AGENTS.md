# Test Organization

Unit tests co-located with source (`*.test.ts`). E2E tests in `e2e/` using Playwright.

## Structure

| Location | Type | Runner |
|----------|------|--------|
| `tests/e2e/*.spec.ts` | Playwright E2E (production build, a server and a database per worker; the `@smoke` subset: `npm run test:e2e:smoke`) | `npm run test:e2e`, `scripts/gates.sh` |
| `tests/integration/*.test.ts` | Vitest integration | `npm test` |
| `src/**/*.test.ts` | Vitest unit | `npm test` |
| `tests/mocks/` | Shared mocks | imported by tests |

## Where to Look

| Test Type | Location |
|-----------|----------|
| Chat/streaming | `tests/e2e/chat.spec.ts`, `tests/e2e/streaming.spec.ts` |
| Conversation lifecycle | `tests/e2e/conversation.spec.ts` |
| Settings/admin | `tests/e2e/settings-admin.spec.ts` |
| Auth/login | `tests/e2e/login.test.ts`, `tests/e2e/auth.spec.ts` |
| Shared UI kit | `tests/e2e/ui-kit.spec.ts` for Soft controls, focus, motion, toasts and section-index layout at desktop and phone widths. `tests/integration/ui-kit-conventions.test.ts` holds the source rules and shrink-only baseline. |
| Knowledge | `tests/e2e/knowledge.spec.ts` |
| Search modal | `tests/e2e/search-modal.spec.ts` |
| Sidebar selection (picking several chats, the bar, bulk delete, move and pin) | `tests/e2e/sidebar-multi-select.spec.ts` |
| The sidebar helper's promise (`ensureSidebarExpanded` returns with the sidebar open and at rest, so a click or a measurement right after meets it settled) | `tests/e2e/sidebar-expand-helper.spec.ts` |
| Seeing images (image attachments, the "Can see images" tick) | `tests/e2e/vision.spec.ts` |
| Making pictures (the `make_image` tool against the fake ComfyUI: card, take, Image item, PNG file; and the card, panel, History, Attach and marks end to end) | `tests/e2e/images-pipeline.spec.ts`, `tests/e2e/images.spec.ts`, `tests/e2e/images-composer.spec.ts`, plus the motion and History checks in `images-motion-*.spec.ts` and `images-history.spec.ts` (helpers: `images-helpers.ts`; markers: `AI_SMOKE_MAKE_IMAGE_MARKER` in `tests/fixtures/ai/openai-compatible-scenarios.ts`, the late-picture markers in `tests/fixtures/ai/late-picture-scenario.ts`; the fake renders RGBA for a transparent request) |
| Asking the person (the `ask_user` card and its folded line, the resume that carries the reply on, a reload, a second tab, Retry, a queued message, the sidebar mark, an update) | `tests/e2e/ask-me-first.spec.ts` (the fake model's ask: `askTurnMessage` and `AI_SMOKE_ASK_MARKER` in `tests/fixtures/ai/chat-turn-scenarios.ts`, `askTurnReply` in `tests/mocks/ai-provider/chat-turn-scripts.ts`) |
| The Feature Guide (the "?" that opens it, Try it, every Show me, Back to the page, the page at 360 and 390 px, the keyboard and the dark theme) | `tests/e2e/feature-guide.spec.ts` (its `SHOW_ME` table and the guard test that holds it to the guide's own list: `src/lib/components/guide/AGENTS.md`; a row with `readAloud: true` switches read aloud on for itself, against the fake speech service) |
| Read aloud (the speaker on a reply, the floating player, the scrubber, Read from here and every failure of the design's §4.8; the Read aloud card in Settings, the voice editor and personal voices; a Document read aloud from the side panel's header, a long one with headings and the phone's panel player; a standard report read aloud through its bridge, its marks drawn in the frame, Read from here on a selection in it, a message from another window ignored, under the enforced CSP too; against the fake speech service) | `tests/e2e/read-aloud.spec.ts`, `tests/e2e/read-aloud-failures.spec.ts`, `tests/e2e/read-aloud-voices.spec.ts`, `tests/e2e/read-aloud-document.spec.ts`, `tests/e2e/read-aloud-report.spec.ts` (helpers: `read-aloud-helpers.ts`, whose `resetReadAloudVoices` a voices spec calls in its cleanup while read aloud is still on; the fake: `src/lib/server/services/read-aloud/testing/fake-speech-service.ts`, also run by hand with `scripts/run-fake-speech-service.ts`; the fake holds a sentence until the browser reports its position, so a spec that reads to the end proves the reports) |
| Memory (the page and its changes; that it sits still while it refreshes; Administration's Memory page with its five actions; the notice on Home and in chat; a new account that learns with nobody preparing anything, and a picture reply that carries what was learned without calling it a source) | `tests/e2e/memory-replacement.spec.ts`, `tests/e2e/memory-subjects.spec.ts`, `tests/e2e/memory-refresh-still.spec.ts`, `tests/e2e/admin-memory-health.spec.ts`, `tests/e2e/admin-memory-notice.spec.ts`, `tests/e2e/memory-new-account.spec.ts` (helpers: `memory-helpers.ts`, whose `plantMemoryAccount` makes an account with learned, blocking, waiting and withdrawn chats and `removeMemoryAccounts` takes it away again; the fake Hindsight: `tests/mocks/hindsight/fake-hindsight.ts`) |
| Mobile/responsive | `tests/e2e/mobile-*.spec.ts`, `tests/e2e/responsive*.spec.ts` |
| Server routes | `src/routes/api/**/*.test.ts` |
| Services/stores | `src/lib/**/*.test.ts` |
| Components | `src/lib/components/**/*.test.ts` |

## Conventions

**E2E selectors**: Use `data-testid` attributes. Prefer `page.getByTestId('name')` or `page.getByRole()` over CSS selectors.

**E2E helpers**: Import helpers from `tests/e2e/helpers.ts`. Use `login(page)` when the test needs a signed-in person. It uses the isolated worker database and opens the ready composer. Runs with a reused server use HTTP sign-in. Use the real form or `loginThroughForm(page)` when the test needs to exercise authentication, including the login endpoint, password changes, sign-out, two-step sign-in and session expiry. Keep the real login smoke test. Reuse `logout`, `sendMessage` and `createEmptyConversation` for their respective flows. Use `openAdministration` to follow the Settings index to the admin page and optionally select a pane. Use `openKnowledgeSection` for Documents or Memory. These helpers handle the desktop index and narrow-column sheet.

**New browser tests**: Use browser tests for layout and geometry, focus and keyboard, motion, and user flows across pages. Put logic, parsing, formatting and server behaviour in unit tests. Extend an existing flow when it can cover the new assertion with the same sign-in and page load.

**Splitting slow specs**: Use the measured worker timeline. When a worker sits idle more than 90 seconds and a spec on the remaining workers takes more than three minutes, split that spec along top-level suites into files of about three minutes or less. Keep shared setup in a helper. Compare the sorted Playwright test titles and counts before and after, preserve every assertion, move any snapshots with their tests, and update quarantine entries and live references to the original file.

**Mocking**: Use `page.route()` to intercept API calls in E2E. Mock servers live in `tests/mocks/`.

**Acting while a reply runs**: hold the reply, never wait a fixed time. A scripted reply (`ScriptedChatTurnReply`, `tests/mocks/ai-provider/chat-turn-scripts.ts`) can name a `hold`: the fake provider records the request at once, then waits until the test calls the harness's `release(name)` (`tests/mocks/ai-provider/openai-compatible-provider.ts`). A test that must reload, queue a message, race a second tab or look at the page while a reply is still being written holds it and releases when its step is done; polling the provider's `requests()` tells it the reply is there. A fixed delay ties a test to the speed of the machine, and the release gate runs 6 to 8 workers beside vitest. A released hold stays open until `reset()`, and `reset()` and `stop()` let go of every hold, so a failed test cannot leave a reply open (the server waits for its open replies); a hold has no timeout of its own. The ask spec's two holds are `AI_SMOKE_ASK_HOLD_ASK` and `AI_SMOKE_ASK_HOLD_RESUME` (`tests/fixtures/ai/chat-turn-scenarios.ts`: the `slow` and `slowresume` modes of `askTurnMessage`).

**Test mode**: Playwright sets `PLAYWRIGHT_TEST=1`. No conversation is named in this mode (`ensureConversationTitle` returns `null`), to avoid external service deps.

**Global setup**: `tests/e2e/global-setup.ts` makes one freshly migrated, freshly seeded SQLite file and one server (the production build) per worker slot, then checks that the build hydrates. A worker keeps its database from one spec file to the next, so a spec that changes shared state (an admin override, a language, a provider) puts it back in its own cleanup. A spec that only needs a conversation uses `createEmptyConversation`. The whole story: AGENTS.md, "Mandatory Verification".

**Snapshots**: Visual regression tests store snapshots in `tests/e2e/*.spec.ts-snapshots/`.

**Motion videos**: set `MOTION_VIDEO_DIR` to a folder to keep the image specs' videos, numbers and contact sheets there (`images-motion-*.spec.ts`, `images.spec.ts`, `images-composer.spec.ts`). Unset, nothing is recorded or written and the specs hold the same bars.

## Anti-Patterns

- Do not use hardcoded waits (`page.waitForTimeout`). Use explicit conditions or `expect().toBeVisible()`.
- Do not test implementation details in E2E. Test user-visible behavior.
- Do not duplicate mock setups. Reuse helpers or mock factories.
- Do not skip cleanup in integration tests. Use `beforeAll`/`afterAll` to manage test data.
- Do not rely on production services in tests. Mock external APIs.

## Running E2E Specs

- **Iterating on UI code** (a rebuild per change would be slower): `E2E_SERVER=dev E2E_PORT=<port> npx playwright test <spec>`: `vite dev`, one worker by default, one optimizer cache per server.
- **One spec on the build:** `E2E_PORT=<port> E2E_WORKERS=2 npx playwright test <spec>`. Run multiple specs with `scripts/gates.sh agent` so they use the Mac queue. A browser run takes one port per worker from its base port.
- **The smoke tier** (tests tagged `@smoke`, listed by `npx playwright test --list --grep @smoke`, cover sign in, chat and streaming, a failed stream and its Retry, seeing images, making pictures, each artifact kind in the panel, a Document edit and its version, a Canvas block and its review, a tour, knowledge, search, settings, projects, the feature guide's way in, an update during a turn and asking the person): `E2E_PORT=<port> npm run test:e2e:smoke`.
- A spec that makes a conversation only to put things in it uses `createEmptyConversation` (no first message, so no first turn to a model the server cannot reach racing everything after it), not `createConversation`. A block that gets a poster (map, App, photos, live web) has a hidden copy of itself in `<body>` meanwhile: address it as `liveBlock(page, testId)`, not `page.getByTestId(testId)`. Both are held by `tests/integration/e2e-conventions.test.ts`, which names the file and the fix.

Playwright note:

- E2E runs set `PLAYWRIGHT_TEST=1` and `HOME_SUMMARY_CACHE_TTL_MS=0` on every server.
- In that mode, [`src/lib/server/services/chat-turn/conversation-title.ts`](../src/lib/server/services/chat-turn/conversation-title.ts) short-circuits, so neither the end of a turn nor the title route calls a title model, and the route answers `title: null`: browser tests do not depend on a live title-generator service.
- Each server's log is `data/e2e-servers/slot-N.log`, every line with the seconds since that server started: a failing spec's server-side story is there. `PLAYWRIGHT_REUSE_EXISTING_SERVER=true` uses a server already listening on a slot's port (its database is reset in place); without it a busy port is an error. A SIGTERM or SIGHUP to the runner stops its servers and frees the run lock.
- The spec's own process seeds rows through the app's services into the file its server also writes, so both load `tests/e2e/sqlite-immediate.cjs` (transactions take their write lock at BEGIN): a deferred read-then-write transaction that meets the other process's commit fails at once with "database is locked", and the busy timeout does not help (one whole-suite run in ten).
- The slots' servers run no Memory worker and know no Hindsight, so a chat's delivery waits there, and an administrator of a slot that holds one sees "Memory has stopped learning" on Home and in chat. A spec about that notice makes an administrator of its own. A spec that needs a server set up differently starts one on a free slot past the workers' (`startSlotServer(slot, mode, extraEnv)` in `e2e-servers.ts`, as `memory-new-account.spec.ts` does) and stops it in its own cleanup.
- A spec that matches a request for a lazily loaded module by its source path (`vite dev` serves `/src/lib/...`) must ask `moduleUrlPattern` in `tests/e2e/build-assets.ts`: the build serves hashed chunks, which its manifest names.
