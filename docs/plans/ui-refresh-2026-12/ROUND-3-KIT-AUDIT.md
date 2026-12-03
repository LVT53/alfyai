# Round 3 UI kit audit

The owner found a locally styled Restore button in the selected media History view after the Z2 sweep. Z2 checked selectors that used a reserved kit name or restyled a known kit piece. A feature could still define the entire appearance of a button under a name such as `.action-restore` or `.bar-restore`.

## Coverage

At `41772cb09`, the Svelte template inventory counted 1,198 native interactive elements in 392 production components. It included buttons, links, form controls, disclosure elements and interactive ARIA roles in conditional blocks and snippets. The independent CSS pass found 155 distinct feature-local class names across 85 files whose rendered controls defined paint, border, dimensions and type. One shared class can affect several instances. A control can also receive its kit style from a parent, as a native select does inside a kit wrapper. Each candidate therefore needs a source check.

The guard in `tests/integration/ui-kit-conventions.test.ts` also examines the classes of actual native controls against the component's CSS. It catches a differently named local button with a complete visual style. The existing kit guard still checks local overrides of kit pieces, including their focus and hover rules.

| Surface | Inspection and verification |
| --- | --- |
| Shared kit | The profile photo dialog had separately painted rotation and zoom sliders. They now use the kit range field. Its upload target is a native keyboard-operable button using the kit's drop-zone field. The focused browser check selects a synthetic image via Space and changes both sliders with the arrow keys. |
| Selected media History | The old Restore actions were independently styled in the preview toolbar and phone action bar. The owner identified the timestamp, version, edit-mode Mark and toolbar gaps in a selected earlier version. |
| Settings, Administration, profile, Connections, Guide, campaign administration and public app pages | Surface audit in progress. |
| Chat, composer, files, artifacts, workspace, read aloud, Home, navigation, projects, Search and Knowledge | Surface audit in progress. |

## Separate rendering environments

- Google's sign-in button implements the provider's branding contract in one shared component. Both app callers use that same owner.
- The SvelteKit fatal error page and the maintenance page can be served before the app's styles load. They embed their light and dark Soft control styles. The error page's Reload action and the maintenance page's retry action use their standalone rendering paths.
- The Document editor's status selector is emitted by a ProseMirror node view. It must keep its document transaction and editable-state behavior during the audit.
- Generated reports carry their own viewer inside the delivered file. The Bosch companion pairing page is served by its own local runner. These surfaces run outside the SvelteKit app. The host app's report viewer controls and Connections setup remain part of the app audit.

## Evidence

The initial source inventory and browser checks for the profile editor are under `/private/tmp/alfyai-r3-kit-audit`. The two inventories use different criteria and overlap. Counts are evidence of coverage, rather than a count of defects.
