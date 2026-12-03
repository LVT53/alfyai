# Visual battery

The release gate runs the main state matrix, the supplemental inventory and the formerly missing states as ordinary Playwright specs. Each uses the production build and the active Playwright worker’s own SQLite database, with synthetic fixtures. The cells are 1440 px English light, 390 px Hungarian dark, 1024 px Hungarian light and 320 px Hungarian dark. The main matrix runs twice per cell. The reduced-motion pass evaluates all nine enforced rules. The normal-motion pass guards R10 for every captured state using the Chromium animation listener. Supplemental inventory and service states use reduced motion.

Run the three specs through the agent gate. Add `UI_BATTERY_EVIDENCE=/absolute/path` to retain one PNG and one JSON report for each measured state. The JSON retains raw flags and the indices of flags classified as noise, including informational file-card names and Board handles. Normal test output attaches new findings to the failing test. An unsuccessful state setup or probe fails its test. A desktop-only or phone-only control is exercised at the widths where the product offers it. For example, the desktop attachment button opens the native file chooser. Its check picks a synthetic file and measures the attachment chip. The phone check measures the open attachment sheet. The file drop overlay is visible from 768 px.

```sh
export PLAYWRIGHT_SKIP_BROWSER_GC=1
scripts/gates.sh agent /private/tmp/alfyai-visual --port 4400 \
  tests/e2e/visual-battery.spec.ts \
  tests/e2e/visual-gap-battery.spec.ts \
  tests/e2e/visual-missing-states.spec.ts
```

## Rules

| Rule | Measurement | Calibration and limits |
| --- | --- | --- |
| R1 | A word breaks across lines. | Ignores words with an intentional break opportunity and fitting words with automatic hyphenation. |
| R2 | A text node or placeholder is clipped. | Informational. Ellipses can be deliberate, especially for filenames. |
| R3 | A control label wraps across lines. | Informational. A file card's name is user content. |
| R4 | The page or a scroll container overflows horizontally. | New overflow fails. Intentional existing scrollers are identified individually by the baseline. |
| R5 | Another element covers a control's centre. Inert previews contain no interactive controls. | Ignores a toast, the Board's toolbar above a note, canvas objects and connection handles. An overlay over unrelated background content is expected. Covers inside the same overlay are checked. |
| R6 | A filled button loses its background or contrast under forced hover, focus-visible or active. | Checks up to eight distinct controls with Chromium's CSS domain. Missing protocol measurements fail. |
| R7 | A destructive control has initial dialog focus. | Informational. Dedicated dialog specs assert the intended initial focus. |
| R8 | A class on an element has no matching selector in the stylesheets. | Informational. Styling hooks can share a class with scripts. |
| R9 | A CSS variable used without a fallback has no value. | New unresolved references fail. |
| R10 | A CSS or Chromium animation has a duration of at most 16 ms. | Reduced-motion overrides below 1 ms are deliberate. In normal motion CDP reports *remaining* time for retargeted CSS transitions. The declared CSS duration still runs through the rule. |
| R11 | Visible text falls below its WCAG AA size-specific contrast threshold. | Ignores the third-party Svelte Flow attribution. The calculation uses computed paint and ancestor backgrounds. Review effects, images and layered transparency in the screenshot. |
| R12 | A touch target is smaller than 44 px. | Informational. Canvas handles and other canvas objects are measured separately in Board tests. |
| R13 | Hungarian UI contains a matching English label from the app dictionary. | English and Magyar language choices and the names Model 1 and Model 2 are intentional. The dictionary is built from the current source for each test run. |
| R14 | The browser reports a console error or page error. | The original four intentional resource-failure states retain their 404/503/504 exception. Built asset hashes, local ports and stack line numbers are unstable. The baseline preserves the message and state. |

Chromium keeps every finding for enforced rules and samples up to ten for information-only rules. The JSON reports include the counts before sampling. The guard enforces R1, R4, R5, R6, R9, R10, R11, R13 and R14. A synthetic overflowing page tests the guard independently.

## Baseline

The reference build is `f6b7073d1`, after Claude's two merges and before the Round 3 product fixes. The baseline contains the calibrated flags measured in the archived captures and in a detached copy of that revision running the same worker-isolated fixtures. Entries are scoped to a state and cell. Within a state, the fingerprint uses the rule and selector, with the offending word, property, message, animation or forced button state when relevant. Each enforced rule returns every measured flag. The ten-example display limit applies only to informational rules. Only stable selector parts are compared. A missing entry means zero expected findings.

Run the *same* fixtures on the reference SHA and candidate when investigating a new finding. Retain the raw JSON and screenshot for each. Check the control on both builds before changing a baseline entry. Adding a fixture can expose an existing defect that was outside the earlier captures.

## Previously missing states

| Inventory | Required state |
| --- | --- |
| Seven gap states | Second release slide, import dialog from a slide action, campaign image crop, Atlas activity row, video card, Video side panel, extraction status on a Library row |
| Five mistimed states | Server error inside the app, restarting sign-in, signed-out public 404, desktop file drop, attachment picker or selected file |
| Three service-dependent states | SvelteKit's standalone error page after a failed root loader, chat read-aloud player with a live fake speech session, Settings voice controls against that same service |

The standalone error and public 404 fixtures run the built SvelteKit server in a separate Node process with the worker's test database. The test changes a private copy of its route manifest and delivers the real server response to Chromium. The regular app server keeps its ordinary routes. Signed-out contexts set the same language cookie that the public layout reads.

The media fixture functions accept the owner's synthetic user ID and a fresh conversation ID. `seedDemoPictures` stores three takes. `seedDemoVideo` makes two different five-second MP4s, attaches both to the same artifact and writes a message with the playable video card. They use local Sharp and ffmpeg. The retired Home memory notice has no live state to measure.

Intermediate scroll captures focus a representative row and check its centre with hit testing. Guide illustrations and the section navigator intentionally stay pinned as other rows scroll beneath. R5 still records those overlaps. For a covered control outside the current focus, the probe scrolls it into view, focuses it and hit-tests again. Only a control that actually moves and becomes topmost is classified as reachable scroll content. This check includes the Bosch, Other email, Plex, Immich and OneDrive provider cards at the last two Settings scroll stops and the final captured position. Direct section links also verify the preceding section’s final row (Skills before Activity, CalDAV before Privacy) when it falls under the index. A focused or unreachable control remains a finding.

R13 excludes rendered assistant Markdown along with other authored content. Interface labels next to the reply are still checked.

The picture History capture selects an earlier take, opens its prompt dialog, verifies the complete synthetic prompt and dismisses it with Escape in each cell. The reference capture shows the corresponding pre-refresh disclosure.
