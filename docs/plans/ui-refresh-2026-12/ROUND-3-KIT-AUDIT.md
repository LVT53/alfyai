# Round 3 UI kit audit

The owner found a locally styled Restore button in the selected media History view after the Z2 sweep. Z2 checked selectors that used a reserved kit name or restyled a known kit piece. A feature could still define the entire appearance of a button under a name such as `.action-restore` or `.bar-restore`.

## Coverage

At `41772cb09`, the Svelte template inventory counted 1,198 native interactive elements in 392 production components. It included buttons, links, form controls, disclosure elements and interactive ARIA roles in conditional blocks and snippets. The independent CSS pass found 155 distinct feature-local class names across 85 files whose rendered controls defined paint, border, dimensions and type. One shared class can affect several instances. A control can also receive its kit style from a parent, as a native select does inside a kit wrapper. Each candidate therefore needs a source check.

The permanent source guard in `tests/integration/ui-kit-conventions.test.ts` parses Svelte templates and CSS. It checks native elements, interactive ARIA roles, custom class names, bare element selectors, utility-styled fields and feature classes that repaint kit controls. Its regression examples include a separately named Restore button, a styled switch, two native fields and a kit button repainted through a second class. The existing guard also checks local overrides of kit pieces and their focus and hover rules.

| Surface | Inspection and verification |
| --- | --- |
| Shared kit | The profile photo dialog had separately painted rotation and zoom sliders. They now use the kit range field. Its upload target is a native keyboard-operable button using the kit's drop-zone field. The focused browser check selects a synthetic image via Space and changes both sliders with the arrow keys. |
| Selected media History | Both Restore actions now use the kit. The selected preview shows the timestamp and version number, with equal gaps between Compare, bookmark and Restore. Mark uses the same dimensions as its neighbouring controls. Prompt Alfy sent opens a kit dialog. |
| Settings, Administration, profile, Connections, Guide, campaign administration and public app pages | Settings lane counted 430 interactions across 72 components. All 13 full local control styles were removed. The follow-up included account security, model editing, time-slot pricing, campaigns, permission checkboxes, analytics, Guide and the public language selector. The native selects remain inside kit select shells. The final lane gate passed 171 browser checks and 5,572 unit tests. |
| Chat, composer, files, artifacts, workspace, read aloud, Home, navigation, projects, Search and Knowledge | The second pass covered popup and viewer surfaces, reply and composer actions, read-aloud controls, search fields, the project library, media actions, editor actions and list navigation. The shared card and thumbnail styles cover Home projects, artifact headers, library and panel galleries, files in a chat and Board photos. |
| Board editing | Annotation text, frame titles, checklist rows and multiline node editing share the Board kit's inline field styling. The feature keeps the dimensions and coordinates that match the drawn content. |

## Separate rendering environments

- Google's sign-in button implements the provider's branding contract in one shared component. Both app callers use that same owner.
- The SvelteKit fatal error page and the maintenance page can be served before the app's styles load. They embed their light and dark Soft control styles. The error page's Reload action and the maintenance page's retry action use their standalone rendering paths.
- The Document editor generates an inline status selector as a ProseMirror node. Its size follows the localized status word, its colour identifies that status, and changing the value updates the document through a transaction. It keeps its text-flow geometry and editor selection.
- Generated reports carry their own viewer inside the delivered file. The Bosch companion pairing page is served by its own local runner. These surfaces run outside the SvelteKit app. The host app's report viewer controls and Connections setup remain part of the app audit.

## Earlier mockup review

The earlier comparison predates the full kit sweep. The final visual comparison awaits the owner’s go-ahead. The mockup matrix spans 1440 and 390 px, English and Hungarian, light and dark. It pairs 448 reference cells with a running-app counterpart. Forty more reference cells are catalog maps. The mockups have fixed examples of accounts, chats, projects, usage and Board blocks. The review uses synthetic records with different titles, counts and dates. The mockup comparison also checks the opened confirmation and Board note, alongside the idle examples.

The owner's decisions govern the selected media History view, prompt dialog, even action spacing, artifact hover, phone side-panel header and notices. Additional runtime differences include the tool-health notice when a demo provider is unreachable, localized accessible text, and the original paper colour in a PDF preview.

## Evidence

The initial source inventory and browser checks for the profile editor are under `/private/tmp/alfyai-r3-kit-audit`. The two inventories use different criteria and overlap. Counts are evidence of coverage, rather than a count of defects.
