# AlfyAI 3.0 visual walk

## Browser evidence

Chromium ran the production build on port 4800 with disposable app data. The reference tree is `8ac94ab850bed827bd05d1bd9fda9b8dc4bc74ca`. The tested application revision is `26bebe7f1df2b67b7d064686deb2371592013d73`. Each cell captured 66 application states and 61 reference topics with reduced motion.

| Viewport | Light EN | Dark EN | Light HU | Dark HU |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900 | 66/66 | 66/66 | 66/66 | 66/66 |
| 390 × 844 | 66/66 | 66/66 | 66/66 | 66/66 |

The 528 application captures had zero measured document or main-scroller horizontal overflow. The reference inventory has 488 captures. Five “Where it went” topics account for 40 explanatory views without an application route. The remaining 448 reference cells have related app captures, including actual kit examples. The phone chat title control has a desktop shell comparison only. The gallery's tokens and icons have no standalone app gallery.

Evidence root is `/private/tmp/alfyai-z2-visual/`. The `final-26bebe7f1/` directory contains the consolidated `verified-app.jsonl`, `matrix.txt`, `pairs.json` and `topic-sheets/`. The initial Search probe selected an optional fallback element. The same-revision `search-final-26bebe7f1/` run uses distinct body matches for the eight Document fixtures. The `settled-26bebe7f1/` run waits for loaded Board History previews. The consolidated matrix uses those captures. The reference manifest is in `references/mock.jsonl`, with loaded Search and notice variants in `references-ready/` and `references-updating/`. Each manifest identifies its screenshots and captures any failed attempt.

## Additional interaction checks

- All 15 focused states captured at 320 px in HU dark. The Board toolbar wraps into two rows beneath its zoom controls. The Ask Alfy target measured 44 px fully visible and clicking it attached a Board quote. The earlier capture at the same width exposed 15 px of that target. The Board comparison is under `edge-26bebe7f1/` and `edge-geometry-dae8a87b8/`. The 320 Search result is under `search-edge-26bebe7f1/`.
- At 1440 EN light and 390 HU dark with normal motion, all nine focused states captured in each configuration. Search took focus and Escape returned it to the composer. Inline Board Ask attached Note 3 and inline Note opened its editor. The Guide drawing fit in its frame. Evidence is under `motion-desktop-26bebe7f1/` and `motion-phone-26bebe7f1/`.
- Search returned the body text of the edited native Document. Its internal block anchor had appeared in the earlier Search excerpt. The final excerpt retained the matching sentence and displayed no internal anchor.

## Visual differences and limits

- **Home, navigation and composer.** The app kept the greeting, compact composer and project cards or chat list in the same visual order. Live examples have fewer seeded projects than the reference and can show a degraded-provider band. The phone title opens a sheet in the real chat chrome. Search displays results above the fold in both. The actual count chips and scope labels reflect indexed fixture data. Phone screens in the mockup carry the mockup's frame and topic controls.
- **Files, Document and Board.** The real PDF keeps its white page in dark mode, while the mockup's illustration is darkened. Compare and Restore were exercised on two text versions. The current version and an archived near-duplicate could both anchor History. Restore created a new current version referencing the immutable earlier file, with the two original versions still listed. Document and Board History have actual two-entry timelines, while the references have longer sample lists. The board fixture uses native notes and a real changed-block review with a docked composer, in place of the reference's mix of nodes, image and chart.
- **Settings, analytics and administration.** All 15 admin panes plus the Models & providers and Campaign editors were opened under SPEC rule 1.8. The app preserves pane-specific controls, adds the live settings search, and shows real warning, empty or data states based on its fixtures. Rich reference analytics have cost segments and multiple bars. The disposable app fixture produces fewer series and zero modeled cost. At 390 px, eight Advanced tables scroll in their own containers. The longest extends 162 px in EN and 253 px in HU at both themes.
- **Public pages and notices.** Sign-in keeps the centered soft controls. Privacy renders the approved published copy, so content and section labels differ from the mockup. The authenticated missing-page capture retains the existing app shell. Updating and Maintenance share the deployed standalone HTML. Update and draining notices used local controlled responses. The screenshot matrix does not prove a real deployment restart, session expiration or maintenance recovery.
- **Slides and kit.** Welcome and release rendered disposable published campaigns. The image lightbox showed a seeded gradient where the mockup uses a UI image. Kit scenes are evidence of component usage on real feature surfaces. The walk does not cover every example or sample state shown in the gallery.
- **Reference localization.** Dedicated language controls translate the framed Updating screen and standalone Maintenance. Eight kit topics also translate visible labels (Buttons, Menus, Fields, States, Dialogs, Data, Lists and Edge cases). The other 51 topics retain the same visible control labels across EN and HU in the probe. Compare the app's HU captures for label fit. Standalone Maintenance follows browser color preference.

The browser checks used synthetic data and mocked provider responses. Owner acceptance and the release gate are separate.
