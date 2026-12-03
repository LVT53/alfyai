# Z2 UI kit sweep

The starting point is the Z1 integration at `bfd3d4150`. Z1 recorded 721 findings in 69 files. The Z2 baseline records **189 findings in 29 files**. The sweep removed **532 findings**. The table counts declaration occurrences, including repeated declarations in different selectors or media queries.

| Finding | Z1 | Z2 |
| --- | ---: | ---: |
| Shared-piece restyle | 590 | 181 |
| Reserved family definition | 92 | 8 |
| Literal hex color | 39 | 0 |
| Layer literal at or above 50 | 0 | 0 |
| Native browser dialog | 0 | 0 |
| **Total** | **721** | **189** |

## What moved to the kit

- Administration System uses kit cards, small Soft buttons, status chips, editable tables, rows, empty states and notices while retaining the groups, save bar, error paths, field widths and navigation. The shared pieces reach General, Models & providers, AI tasks, Integrations & keys, Limits, Skills, Advanced and Diagnostics through the System components. Provider and model forms retain their fields, choices and action order.
- Campaign editing keeps the rail, slide editing flow, localized field feedback and template actions. Form labels, help, metadata and empty-state actions use the kit. Campaign performance and user details use shared stats. User-details feedback uses a shared inline notice.
- Read aloud speed, Skills actions, Document tab actions, Image and Video take actions, Atlas downloads, the Composer main menu, Canvas insertion and the staged Artifact delete menu use `Menu.svelte`. Canvas insertion and staged deletion use its embedded menu inside the existing enclosing popover, which continues to own the layer and focus return. The composer keeps its action grid and nested listbox pickers.
- Search, History, Board and Document previews use kit controls, links, loading placeholders and feedback. Feature-specific arrangements remain with their components. Profile Connections uses the flush kit card, shared empty-state and feedback patterns, and Soft recovery buttons. Header targets and review navigation use shared button variants.
- Removed CSS uppercasing and the provider region input's uppercase visual transform. Region normalization on save remains. Existing hover and keyboard-focus affordances, including message actions, table row highlighting and provider rows, stay in place. The message action row still appears through hover, focus within and pinned reading state, and remains visible on touch. No long-lived suppression was added to the Z1 check.
- `PageSwitcher`, `DrawnSwitcher`, `ChangeBar`, `RefusalNotice`, `CommentThread` and `CommentCard` have no live components. Removed the retired review Keep dictionary entries. The current Document tour names Undo this change and Done in English and Hungarian. Archived decks still test their published captions. Earlier note replies remain readable as history and have no composer that creates an Alfy comment.
- Actual black and white media colors, the slide badge and the prescribed Google sign-in palette are tokenized with their existing colors. Checked application CSS and Tailwind layer classes for indices of 50 or higher. Higher literals in sanitizer test payloads exercise their boundary and are excluded from the application UI count.

## Why the remaining findings stay

These rows account for the full Z2 baseline. Each count covers all occurrences for that file. The selectors and individual properties remain in `tests/integration/ui-kit-baseline.json`.

| Component | Count | Reason |
| --- | ---: | --- |
| `canvas/CommentPins.svelte` | 2 | Counter-scales markers against board zoom and makes a draft marker inert until it has a saved note. |
| `canvas/DrawTray.svelte` | 7 | The block drawing toolbar shows the actual ink in each swatch. Its small dot and selection ring represent an editor ink state, with a surrounding tool button as the hit target. |
| `canvas/nodes/ChartNode.svelte` | 2 | The chart frame needs border-box sizing and inset for the board's resize handles and fitted content. |
| `document/DocumentBody.svelte` | 1 | ProseMirror starts the landing animation only for a newly applied decoration. Global arrival effects on ordinary rerenders would replay saved changes. |
| `tour/illustrations/TourArtCanvas.svelte` | 1 | The selector fills an SVG group in a scaled tour illustration. It does not style a live kit heading. |
| `campaigns/CampaignModal.svelte` | 5 | The modal coordinates the welcome or release page's own scrolling and fits its tall slides into the viewport. The properties apply only to that campaign stage. |
| `chat/ComposerToolbar.svelte` | 1 | The model chip has a maximum width so long model names leave room for nearby controls. |
| `chat/ImageLightbox.svelte` | 2 | The zoom command keeps its numeric multiplier and sign together and reserves space for the adjacent zoom buttons in the overlay. |
| `chat/MessageInput.svelte` | 7 | The composer owns its own background, text inset and viewport-dependent control gap. Pointer focus on its textarea suppresses the double outline while keyboard focus keeps it. The dock uses a different inset for the toolbar. |
| `drawings/DrawnChatCard.svelte` | 8 | The trailing tile is a decorative scaled attachment/icon silhouette. It needs the drawing frame’s design units and never receives focus. |
| `drawings/DrawnComposer.svelte` | 8 | The copied draft field is an inert illustration. Its border and dimensions scale with the drawing frame. |
| `drawings/DrawnConnections.svelte` | 13 | The tile and text recreate connection rows at illustration scale, including the localized title and hint fit. |
| `drawings/DrawnDocuments.svelte` | 19 | The list, search frame, search adornment and toolbar are drawings with scaled borders, spacing and text positions. The live Knowledge controls are separate. |
| `drawings/DrawnHomeProjects.svelte` | 7 | Decorative project tiles use frame-sized dimensions and their layout remains independent of the runtime cards. |
| `drawings/DrawnRunning.svelte` | 9 | Copies the running job meter with an illustrative fixed fill and label, without binding a live progress value. |
| `drawings/DrawnSidebar.svelte` | 5 | The illustrated chat list uses scaled gaps and surface boundaries. |
| `drawings/DrawnWriteCard.svelte` | 8 | A decorative service icon tile is sized to the permission-card picture rather than the live card's hit target. |
| `guide/drawings/AccountDrawing.svelte` | 6 | The static account statistics are visual samples laid out in design pixels. |
| `guide/drawings/AskDrawing.svelte` | 1 | Positions the menu depiction over the drawn composer within the guide frame. |
| `guide/drawings/YourThingsDrawing.svelte` | 23 | The pictured chat card and menu are drawn on a small composed frame. Their scaling and positioning hold the associated spotlight on the matching picture. |
| `home/HomeRunning.svelte` | 2 | The app uses a native progressbar role and the kit's fill. The inline running row keeps the track and fill from partaking in surrounding inline layout. |
| `home/HomeSurface.svelte` | 6 | The landing-to-chat handoff moves and fades the complete composer shell so the handoff does not jump or double-render on navigation. |
| `layout/Sidebar.svelte` | 15 | The sidebar owns drawer translation, persisted resizing, collapsed and wide rails, interaction during drag, and reduced-motion behavior at the shell boundary. These are geometry and gesture rules for the sidebar itself. |
| `read-aloud/voices/VoiceEditor.svelte` | 1 | Scroll padding keeps a focused voice form control visible below its sticky editor header. |
| `chat/[conversationId]/_components/ChatComposerPanel.svelte` | 12 | The queued-for-answer state visibly dims the chrome while leaving the draft surface active. The route also owns dock and fixed-layer geometry, collision behavior, background and pointer delivery to the composer. |
| `knowledge/_components/DocumentsList.svelte` | 6 | The document grid and table share aligned column and overflow spacing. The table reserves width for its row menu, its checkbox has a full hit target and a docked column can shrink its Search. |
| `settings/_components/SettingsProfileTab.svelte` | 5 | Name padding shrinks while the inline status control is absent. The two linked setting rows keep a readable multi-line label/hint and a distinct hover affordance across a full row. |
| `settings/_components/SettingsSystemAnalytics.svelte` | 2 | The header's period navigation and heading children shrink or fill their grid slots without forcing a horizontal scroll in narrow columns. |
| `settings/_components/UserSkillsSettingsSurface.svelte` | 5 | Long bilingual policy action labels wrap and stay reachable. In a narrow column the action moves onto its own row aligned with the metadata. |
