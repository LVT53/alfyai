# AlfyAI mockup kit

The shared look, components and harness for the UI-refresh mockup pages. Everything here is ported from today's app (`src/app.css` and the Svelte components), with the same token names, so a page built on the kit looks like AlfyAI. Work **only** from this file and `template.html`; never edit anything in `kit/` (if the kit lacks something, add page-local CSS under a class of your own and say so in your report).

| File | What it is |
| --- | --- |
| `kit.css` | Fonts (embedded), tokens, every component. Generated; do not edit. |
| `kit.js` | The harness (bar, topics, frames, theme, language, motion, view, log) and the behaviours (menus, dialogs, sheets, toasts, tabs, switches, chips, tooltips). |
| `icons.js` | Lucide icons: `icon()` and `<i data-icon>`. |
| `template.html` | A starter page with one topic, built on the chrome partials. Copy it. |
| `gallery.html` | Every component in every state, with today's counts. Open it to see what exists. |
| `img/`, `shots/` | Today's screenshots used by the template and gallery; the kit's verification PNGs. |
| `tools/` | The build and verification scripts (`verify.mjs` checks the kit; `check-pages.mjs` checks a page against it, below; `bundle.mjs` makes one self-contained file from a page, embedded pages included). |

## 1. Start a page

```
M=…/scratchpad/mockups
cp $M/kit/template.html $M/<page-id>/index.html     # the three links already read ../kit/...
mkdir $M/<page-id>/img                             # your Before screenshots go here
```

- The page is `$M/<page-id>/index.html`. It links `../kit/kit.css`, `../kit/icons.js` (first) and `../kit/kit.js` (last, before your own script).
- Open it from a file: `file://…/index.html`. Open a topic directly with a hash, and force the harness with query parameters before the hash:
  `index.html?device=phone&theme=dark&lang=hu&motion=reduced&view=both#row-menu`.
  (`device` desktop|phone, `theme` system|light|dark, `lang` en|hu, `motion` normal|reduced, `view` before|after|both.)
- The page will be published as an artifact, so: no external URLs except Google Fonts (the kit needs none), no `alert()`/`confirm()`/`prompt()`, never `100vh` on a root (use `height: 100%`), and at 390px the page must never scroll sideways.
- If a single file is easier to publish: `node $M/kit/tools/bundle.mjs $M/<page-id>/index.html out.html` inlines the CSS, the scripts and the images.
- Page-local CSS goes in a `<style>` block or a file of your own. It uses the kit's tokens (`var(--accent)`, `var(--space-md)`); a literal colour in a component rule is a bug.

## 2. Page structure

```html
<body data-kit-name="Navigation">          <!-- the name in the bar (else the <title>) -->
<main class="kit-main">
	<section data-topic="sidebar-nav" data-title="The sidebar" data-hu-title="Az oldalsáv">
		<p class="kit-intro">One or two lines on what this surface is.</p>

		<h2 class="kit-h2">What changes</h2>
		<ul class="kit-changes">
			<li>Failures pop up as browser alert() boxes. They become a toast with Retry.</li>
		</ul>

		<div class="kit-controls">…switches and segmented controls that belong to THIS topic (outside the frame)…</div>

		<div class="kit-pane" data-view="before">
			<img class="shot" data-only="desktop" src="img/007-home-desktop.png" alt="Today, desktop">
			<img class="shot" data-only="phone" src="img/007-home-phone.png" alt="Today, phone">
		</div>

		<div class="kit-pane" data-view="after">
			<div class="frame-desktop"><div class="app">…</div></div>
			<div class="frame-phone"><div class="app app--col">…</div></div>
		</div>

		<h2 class="kit-h2">Open questions for the owner</h2>
		<p class="kit-note">One real question per line.</p>
	</section>
</main>
```

- **Topics.** One `<section data-topic="id" data-title="Tab name" data-hu-title="…">` per surface. The id is the URL hash and the harness shows one topic at a time (a tab bar appears when there are two or more). Never use `settings`, `sidebar`, `customize`, `upgrade`, `downloads` or `comment-*` as an id (the host reserves them; the harness logs a warning).
- **Panes.** `.kit-pane[data-view="before"]` holds screenshots (`img.shot`, `data-only="desktop|phone"` shows an image for one device only); `.kit-pane[data-view="after"]` holds the live design. The View switch in the bar shows Before, After or both side by side (wide screens only). A topic with no Before pane says so.
- **Frames.** `.frame-desktop` lays its child out at **1440×900 CSS px**, `.frame-phone` at **390×844** inside a rounded device outline (no status bar). Both are scaled with a transform to fit the column, and the wrapper takes the scaled height (no empty band). The Device switch shows one kind and hides the other (it defaults to Phone under 700px of viewport), so build both. The child is normally `<div class="app">` (desktop: a row; phone: `class="app app--col"`), which fills the screen at 100% height.
- **Inside a frame**, `position: fixed` is relative to the frame's screen, not the page: dialogs, sheets, drawers, scrims, toasts and menus put **inside** the frame cover the device and nothing else. Put them at the end of `.app`.
- **A demo that is not a frame.** `.kit-stage` is a contained screen (height `--stage-h`, width `--stage-w`) for fixed layers outside a frame: `<div class="kit-stage" data-device="phone" style="--stage-w:390px; --stage-h:520px">`.
- **Device inside a page.** Everything device-dependent reads `data-device`. The harness sets it on `.kit-main` and on every frame screen. You can force it on any element: `<div data-device="phone">` previews 16px fields and 44px targets in a desktop page (forcing `desktop` inside a phone page is not supported). It sets these tokens: `--hit` (44px on touch), `--control-h` (34px / 44px), `--field-font` (14px / 16px), `--chat-font` (14px / 15px), `--menu-row-h`.
- **Force a theme on one subtree**: `data-theme-scope="dark"` (or `"light"`) on a frame or any element restates every colour token below it.
- **Options inside a topic** (Option A / Option B): a `.seg` with `data-switches="nav"` whose options carry `data-value`, and one element per case with `data-switch="nav"` and `data-case="a"` (the others `hidden`). The harness shows the case that is pressed, with no script:

  ```html
  <div class="kit-controls"><span class="small muted">Option</span>
  	<div class="seg seg--sm" role="group" aria-label="Option" data-switches="nav">
  		<button type="button" class="seg-option" aria-pressed="true" data-value="a">A: Grouped by time</button>
  		<button type="button" class="seg-option" aria-pressed="false" data-value="b">B: Recent and All chats</button>
  	</div></div>
  <p class="kit-note" data-switch="nav" data-case="a">A groups every chat under Today, Yesterday, Earlier.</p>
  <p class="kit-note" data-switch="nav" data-case="b" hidden>B keeps eight recent chats and one "All chats" row.</p>
  ```
- **Draw the 44px touch targets** while you check: `class="show-hit"` on an ancestor outlines every hit area.
- **Event log.** `kitLog("what the click did")` from your script; a "Log" chip appears in the bar after the first entry. The harness logs its own clicks, menus, dialogs, toasts and state changes.

## 3. The harness bar

Every page gets a top bar: the page name, the topic tabs, and five switches. They persist in `localStorage` (when it is available) and can be forced by the URL.

| Switch | Does |
| --- | --- |
| Device: Desktop, Phone | Sets `data-device` on `.kit-main`; shows `.frame-desktop` or `.frame-phone`; default Phone under 700px. |
| Theme: System, Light, Dark | Sets `data-theme` on `<html>` (System removes it). |
| Language: EN, HU | Swaps the text of every `[data-hu]` (original kept in `data-en`); sets `<html lang>`. |
| Motion: Normal, Reduced | Reduced adds `html.reduce-motion`; Normal follows the OS (`prefers-reduced-motion` is always respected). |
| View: Before, After, Side by side | Shows the panes. Side by side only on wide screens. |

The page's own code can read and drive them: `kit.state` (a copy), `kit.set("theme", "dark")`, and the `kit:state` event on `window`. A control inside your mock that really changes the theme (Settings → Appearance) calls `kit.set("theme", …)`.

### Hungarian

`data-hu="Mentés"` on an element swaps its **text** when HU is on, and `data-en` remembers the English. Put it on the element that holds only the text (a `<span>`, `<p>`, `<h2>`, a button without an icon child); if the element has an icon child the first text node is swapped and the icon stays. Attributes: `data-hu-placeholder`, `data-hu-aria-label`, `data-hu-title`, `data-hu-alt`. Tab names: `data-hu-title` on the `<section>`. After you inject markup with script, call `kitLang(element)`. HU is longer than EN: keep labels short and check them at 360px.

## 4. The script API

```js
kitLog("Renamed “Birthday party checklist”");

kitToast({ text: "Couldn't move the chat. Check your connection and try again.",
           hu: "Nem sikerült áthelyezni.", type: "error",          // info (default) | success | error
           action: { label: "Retry", hu: "Újra", onClick: () => retry() },   // or just action: "Retry"
           duration: 8000 });                                       // ms, 0 = stays; default 5000, 8000 with an action

kitOpen("confirm-delete");  kitClose("confirm-delete");            // a .layer (dialog, sheet, drawer) or a .menu / .popover
kitSetState("doc-body", "error");                                  // loading | error | ready on a .state-host
kitLang(el); kitIcons(el);                                         // after injecting markup
icon("trash-2", 16, 1.75);                                         // an SVG string
```

- A toast lands **in the frame (or stage) the person last touched**, else in the page. It is announced (`role=status`, `alert` for errors), pauses on hover or focus, and has a close button.
- Events on the element: `kit:open` and `kit:close` (a layer), `kit:change` (a switch, chip, segmented option or tab; `detail` carries the value), `kit:send` (the composer; `detail.text`). On `window`: `kit:ready` (the bar and frames exist) and `kit:state` (a harness switch changed).
- The harness wraps each frame's child in `.frame-outline > .frame-clip > .frame-screen` when `kit.js` runs, so select your own elements as `.frame-desktop .app`, not `.frame-desktop > .app`.
- No-script triggers (attributes), so most mocks need no JavaScript at all:

| Attribute | On | Does |
| --- | --- | --- |
| `data-menu="id"` | a button | Toggles the `.menu` or `.popover` with that id, placed beside the button. |
| `data-submenu="id"` | a `.menu-item` | Opens that menu to the right of the row. |
| `data-open="id"` / `data-close` | any | Opens a `.layer`; `data-close` closes the layer it is in (and a popover). A menu row with `data-open` closes the menu first. |
| `data-initial-focus` | a button in a layer | The control that gets the focus when the layer opens (Cancel for something that cannot be undone). |
| `data-toast="Text"` | any | Fires a toast. Also `data-toast-hu`, `data-toast-type`, `data-toast-action`, `data-toast-action-hu`. |
| `data-set-state="loading"` `data-target="id"` | any | `kitSetState`. Add `data-then="ready"` and `data-delay="1200"` to move on by itself. |
| `aria-controls="id"` + `aria-expanded` | a button | A disclosure: shows and hides that element. |
| `data-keep-open` | a `.menu-item` | The menu stays open when this row is chosen. |

Switches, chips, segmented options, tabs, composer buttons, the search clear button and checkboxes already behave; they toggle `aria-checked` / `aria-pressed` / `aria-selected` and log. Escape and an outside click close menus; Escape closes the top layer; Tab stays inside an open layer; the focus goes back to what opened it. `<a href="#">` never touches the hash.

## 5. Tokens

Every colour is a token on `:root` (light values); dark redefines them under `prefers-color-scheme: dark` and `:root[data-theme="dark"]`. Components read tokens only.

- **Surfaces**: `--surface-page`, `--surface-elevated`, `--surface-overlay`, `--surface-code`, `--surface-message-user`, `--bg-primary` (the body), `--scrim`.
- **Text and icons**: `--text-primary`, `--text-secondary`, `--text-muted`, `--icon-primary`, `--icon-muted`.
- **Borders**: `--border-default`, `--border-subtle`, `--border-focus`; focus ring `--focus-ring` (`outline: 2px solid var(--focus-ring)`).
- **Accent**: `--accent`, `--accent-hover`, `--accent-text` (accent as small text, 4.5:1), `--accent-fill`, `--on-accent` (text on a filled accent: white in both themes; dark keeps the same clay fill, `--accent-fill`), `--accent-tint`, `--accent-tint-strong`, `--accent-contrast`.
- **Status**: `--danger` (+`-hover`, `-tint`), `--success` (+`-text`, `-tint`), `--warning` (+`-text`, `-tint`), `--caution`, `--info`.
- **Menu**: `--menu-surface`, `--menu-border`, `--menu-shadow`, `--menu-hover`, `--menu-active`, `--menu-icon`.
- **Kit additions** (not in the app today): `--danger-tint`, `--surface-hover`, `--surface-selected`, `--brand-mark`, `--avatar-bg`, `--switch-thumb`, `--shadow-active`, `--shadow-thumb`, `--shadow-pop`, `--composer-bg`, `--composer-shadow`, `--bezel`.
- **Type**: `--font-sans` (Nimbus Sans L), `--font-serif` (Libre Baskerville), `--font-mono`; sizes `--text-2xs` 11.5px, `--text-xs` 12.5px, `--text-sm` 13.4px, `--text-md` 14px, `--text-base` 15.2px, `--text-lg` 18px.
- **Radius** `--radius-sm` 5px, `--radius-md` 6px, `--radius-lg` 8px, `--radius-full`. **Spacing** `--space-xs` 4, `-sm` 8, `-md` 16, `-lg` 24, `-xl` 32, `-2xl` 48. **Shadow** `--shadow-sm|md|lg`. **Motion** `--duration-micro` 100ms, `-standard` 150ms, `-emphasis` 250ms, `-settle` 700ms, `-shimmer` 2000ms; `--ease-out`, `--ease-emphasis`, `--ease-in`. **Layers** `--z-scrim` 50, `--z-drawer` 55, `--z-dialog` 60, `--z-menu` 65 (menus, popovers and phone sheets sit above dialogs, so a menu opened from inside a dialog is never hidden by it), `--z-tooltip` 67, `--z-toast` 70, `--z-notice` 75 (the notice layer, above toasts). **Layout parameters** `--notice-w` 520px (a floating notice) and `--panel-w` 620px (the docked side panel); a page may set either on the element.

**Type rules.** The serif is only for a page's own top title (`.page-title`, `.greeting`); every other text is sans. Chat text is 14px / 1.6 on desktop and 15px on a phone (`.chat-text`). Fields are 14px on desktop and **16px on a phone** (iOS zooms on anything smaller). Section and kind labels are sentence case, never uppercase. Icons are Lucide only (section 10).

## 6. Components

Every snippet below is valid inside a frame or a `.kit-sheet`. The gallery shows each one in every state; `.is-hover` and `.is-focus` force those states for a static picture.

### 6.1 Buttons

`btn-primary` (Soft: solid clay, `--accent-fill`, with white text), `btn-secondary` (a soft grey fill, no outline), `btn-ghost` (no box), `btn-danger` (solid red with white text, for a destructive confirm). Sizes `btn-md` (default, 38px, `--control-h`; 44px on a phone) and `btn-sm` (32px, `--control-h-sm`, for rows; its hit area grows to 44px on touch without growing the row). Icon buttons `btn-icon` (a wash on hover) and `btn-icon-bare` (colour only), 36px (44px on a phone), `btn-sm` makes them 28px. `btn-block` is full width. `.is-on` makes an icon button accent; `.is-danger` keeps it quiet until hover or focus and then red (delete, remove); on touch, which has no hover, it is red all the time. `btn-label` wraps a label that must truncate: put it in a button with a `max-width` and a long name ends in an ellipsis (`<button class="btn-secondary btn-sm"><span class="btn-label">…</span></button>`). Disabled: the `disabled` attribute.

```html
<button type="button" class="btn-primary">Save</button>
<button type="button" class="btn-secondary btn-sm">Cancel</button>
<button type="button" class="btn-danger"><i data-icon="trash-2"></i>Delete</button>
<button type="button" class="btn-primary" aria-busy="true"><i class="spinner" data-icon="loader" data-stroke="2"></i>Saving…</button>
<button type="button" class="btn-icon" aria-label="Settings"><i data-icon="settings" data-size="18" data-stroke="2"></i></button>
<button type="button" class="btn-icon-bare btn-sm" aria-label="Close"><i data-icon="x" data-stroke="2"></i></button>
```

### 6.2 Fields

`field` stacks `field-label`, the control, `field-help` and `field-error`. Putting `is-invalid` on the field swaps the help line for the error line and reddens the border. One border, one radius, one focus ring, 14px (16px on a phone), `min-height` 38px (`--control-h`; 44px on a phone).

```html
<div class="field is-invalid">
	<label class="field-label" for="pw">New password</label>
	<input class="input" id="pw" type="password" aria-invalid="true" aria-describedby="pw-e">
	<p class="field-help">At least 8 characters.</p>
	<p class="field-error" id="pw-e"><i data-icon="circle-alert" data-size="14" data-stroke="2"></i><span>Use at least 8 characters.</span></p>
</div>

<textarea class="textarea" rows="3" aria-label="Instructions"></textarea>
<input class="input input-sm" aria-label="Rename">                      <!-- 32px, for a row -->
<div class="input-wrap"><input class="input" type="password" aria-label="Password"><button type="button" class="btn-icon-bare input-trailing" aria-label="Show password"><i data-icon="eye" data-stroke="2"></i></button></div>

<!-- a select is a wrapper, so its chevron can be a token-coloured glyph -->
<div class="select"><select aria-label="Time zone"><option>Europe/Budapest</option></select></div>

<label class="check"><input type="checkbox" class="checkbox" checked><span>Remember me</span></label>
<label class="check"><input type="radio" class="radio" name="sort" checked><span>Newest</span></label>

<button type="button" class="switch" role="switch" aria-checked="false" aria-label="Send with Enter"></button>     <!-- .switch--sm for dense rows -->

<div class="seg" role="group" aria-label="Appearance">
	<button type="button" class="seg-option" aria-pressed="false">System</button>
	<button type="button" class="seg-option" aria-pressed="true">Light</button>
	<button type="button" class="seg-option" aria-pressed="false">Dark</button>
</div>

<div class="search"><i data-icon="search" data-stroke="1.8"></i><input type="search" placeholder="Search" aria-label="Search"><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div>
```

**A field made of a text control plus buttons** (the composer, a command palette's field): put the box on the container, `field-surface` (soft fill, faint line, 10px corners), and `input--bare` on the text control inside it (no border, background or outline; the page font; a muted placeholder; `input--lg` for a palette). The ring shows only while the text control has focus, so a mouse click on one of the buttons never draws it. `is-drop` is a file dragged over the field. The kit's own `.composer`, `.composer-input` and `.search input` are the same box and the same bare control. **`input--grow`** (with `input--bare`) is the auto-growing text control: no resize handle, it grows with its text up to `--lines` lines (default 8, set it on the control or a parent) and then scrolls; `--grow-pad` is the room above and below one line (a 40px row around one line is `calc((40px - 1.5em) / 2)`). `kit.grow(root)` toggles `is-capped` at the cap (the CSS then moves the bottom padding outside as a margin, so the next line cannot peek through) and sizes the field in a browser without `field-sizing`.

```html
<div class="field-surface"><textarea class="input--bare" rows="1" aria-label="Message"></textarea><button type="button" class="btn-icon-bare" aria-label="Attach"><i data-icon="paperclip"></i></button></div>
<button type="button" class="input select-btn" data-menu="style-menu" aria-haspopup="menu" aria-expanded="false"><span class="btn-label">Warm</span></button>
<div class="input-wrap"><input class="input" aria-label="Name"><span class="input-status is-shown"><i data-icon="check" data-size="14"></i>Saved</span></div>
<p class="field-count">12 / 200</p>
<input class="input input--code" aria-label="Code"> <input type="range" class="range" aria-label="Zoom">
<button type="button" class="btn-icon-bare input-trailing" aria-pressed="false" aria-label="Show password"><i class="icon-on" data-icon="eye"></i><i class="icon-off" data-icon="eye-off"></i></button>
```

`select-btn` is a select that is a button (put it on an `input`; the label is a `btn-label` so it truncates). `input-status` is a quiet "Saved" inside a field's right edge (`is-shown`, `is-error`); the input makes room for it. `field-count` is the count under a field with a limit (`is-over` turns it red). `input--code` is a spaced monospace field, `range` a slider with a 44px hit area on touch. In a button with `aria-pressed`, `icon-on` shows while it is not pressed and `icon-off` while it is. A phone's `seg-option` has a 44px hit area.

**Settings row variants.** `setting--center` centres the row on a switch or a button (56px on a phone). `setting--link` makes the whole row a `<button>`: label and help are blocks, `is-danger` reddens the label, and `setting-end` is a muted value (`setting-end-text`, hidden on a phone) and a chevron. A field or select in `setting-control` is 17.5rem wide; pass `style="--control-w: 200px"` to change it (it never overflows the row). `setting--stack` puts the control under the label on a phone and makes it fill the line, whatever `--control-w` says. `setting-key` is the admin key under a help line (monospace, small).

`check` is the 44px hit area of a checkbox or radio (put the label text inside it). A checkbox in the mixed state: set `input.indeterminate = true`. `.seg--sm` is the compact segmented control; on a phone a `.seg` is full width with 44px options; `.seg--fit` keeps it narrow. `.search` draws its own focus ring and hides the clear button while the field is empty.

**A settings row** (label and one line of meaning on the left, the control on the right; `setting--stack` puts a select or segmented control on its own line on a phone) inside a `card`:

```html
<div class="card">
	<div class="card-head"><div><div class="card-title">Preferences</div><div class="card-desc">Applies to every new conversation.</div></div></div>
	<div class="setting setting--stack"><div class="setting-text"><div class="setting-label">Appearance</div><div class="setting-help">Follows your device unless you pick one.</div></div>
		<div class="setting-control"><div class="seg" role="group" aria-label="Appearance"><button type="button" class="seg-option" aria-pressed="true">System</button><button type="button" class="seg-option" aria-pressed="false">Light</button><button type="button" class="seg-option" aria-pressed="false">Dark</button></div></div></div>
	<div class="setting"><div class="setting-text"><div class="setting-label">Send with Enter</div></div><div class="setting-control"><button type="button" class="switch" role="switch" aria-checked="false" aria-label="Send with Enter"></button></div></div>
</div>
```

### 6.3 Menus and popovers

One surface on the `--menu-*` tokens. `.menu` holds rows; `.popover` is the same surface holding anything. Put the menu **anywhere inside the frame** (it starts `hidden`) and point a button at it with `data-menu="id"`: the harness places it beside the button, flips it up or aligns it right when the frame is short or narrow, and closes it on Escape, an outside click, or a row. Arrow keys move between rows; `menuitemcheckbox` rows toggle and keep the menu open; `menuitemradio` rows pick one and close it.

Rows: `menu-item` with an icon, `menu-text`, optional `menu-hint` (small, muted) and `menu-chevron` or `menu-check` (shown when `aria-checked="true"`). `menu-item--danger` is a red row. `menu-sep` is a separator, `menu-label` a section label (sentence case), `menu-note` a quiet line under a row. `menu--up` and `menu--end` set the preferred side; `menu--wide` is 17.5rem. **`menu--sheet` on a phone opens as a bottom sheet** with a scrim, 44px rows and a grabber; on desktop the same markup is anchored. For a static picture of an open menu use `menu--static`.

```html
<button type="button" class="btn-icon-bare" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical"></i></button>

<div class="menu menu--sheet" id="row-menu" role="menu" aria-label="Chat options" hidden>
	<div class="menu-label">This message</div>
	<button type="button" class="menu-item" role="menuitem"><i data-icon="paperclip" data-size="16" data-stroke="2"></i><span class="menu-text">Attach file</span><span class="menu-hint">max 100 MB</span></button>
	<button type="button" class="menu-item" role="menuitem" data-submenu="move-menu" aria-haspopup="menu"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Move to project</span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i></button>
	<button type="button" class="menu-item" role="menuitemcheckbox" aria-checked="true"><i data-icon="brain" data-size="16" data-stroke="2"></i><span class="menu-text">Thinking</span><span class="switch switch--sm switch--face" aria-hidden="true"></span></button>
	<button type="button" class="menu-item" role="menuitemradio" aria-checked="true"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Q3 Revenue Program</span><i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i></button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="confirm-delete"><i data-icon="trash-2" data-size="16" data-stroke="2"></i><span class="menu-text">Delete</span></button>
</div>

<div class="popover menu--sheet" id="filter-pop" role="dialog" aria-label="Filter" hidden>
	<p class="popover-title">Filter</p>
	<label class="check"><input type="checkbox" class="checkbox" checked><span>Documents</span></label>
	<div class="row end"><button type="button" class="btn-ghost btn-sm" data-close>Clear</button><button type="button" class="btn-primary btn-sm" data-close>Apply</button></div>
</div>
```

**Width and columns.** A menu or popover is as wide as its content (12rem to 20rem). `popover--sm` is 17rem, `popover--md` 20rem, `popover--card` 22.5rem with roomy padding (a meter, a summary), `menu--cols` and `popover--cols` 22rem; or set `style="--popover-w: 30rem"`. It never runs past the frame, and a phone's sheet is always full width. A field in a popover has 12px under it. `popover--flush` has no padding (its head, grid and foot bring theirs). `menu-cols` is a grid of tiles inside a menu or popover: `--cols` columns (default 2), one on a phone. A `menu-tile` is `[menu-tile-lead] menu-tile-label / menu-tile-value [menu-tile-end]`: as a `<button class="menu-item menu-tile">` it is a menu row (end = a chevron); as a `<div class="menu-tile menu-tile--soft">` it is a quiet card holding a control (`menu-tile-mark` is a boxed account icon, end = a switch). A tile with no value centres its label. On a phone a button row is one line (label, then its value at the end); a soft tile keeps its two lines, the name over its details, so a long email is not cut. `popover-head` and `popover-foot` stay in view while the middle scrolls.

```html
<div class="menu menu--sheet menu--cols" id="plus-menu" role="menu" hidden>
	<div class="menu-label">This message</div>
	<div class="menu-cols" role="presentation">
		<button type="button" class="menu-item menu-tile" role="menuitem"><i class="menu-tile-lead" data-icon="paperclip"></i><span class="menu-tile-label">Attach file</span><span class="menu-tile-value">max 100 MB</span></button>
		<button type="button" class="menu-item menu-tile" role="menuitem" aria-haspopup="menu"><i class="menu-tile-lead" data-icon="sparkles"></i><span class="menu-tile-label">Skills</span><span class="menu-tile-value">2 on</span><i class="menu-tile-end" data-icon="chevron-right"></i></button>
	</div>
</div>
<div class="popover menu--sheet popover--flush popover--cols" style="--popover-w: 30rem" id="conn-pop" role="group" aria-label="Use my connections" hidden>
	<div class="popover-head"><div class="grow"><p class="popover-title">Use my connections</p><p class="popover-text">4 of 5 accounts enabled</p></div><button type="button" class="switch" role="switch" aria-checked="true" aria-label="Use my connections"></button></div>
	<div class="menu-cols">
		<div class="menu-tile menu-tile--soft"><span class="menu-tile-mark"><i data-icon="mail" data-size="14"></i></span><span class="menu-tile-label">Gmail</span><span class="menu-tile-value">dora@example.com · read</span><span class="menu-tile-end"><button type="button" class="switch switch--sm" role="switch" aria-checked="true" aria-label="Gmail"></button></span></div>
	</div>
	<div class="popover-foot"><i class="icon--warning" data-icon="triangle-alert" data-size="13"></i><p class="popover-text">Gmail needs attention</p><button type="button" class="btn-secondary btn-sm">Manage</button></div>
</div>
```

**A command tray** is a menu pinned above its container and as wide as it (`menu--tray`, inside a positioned `composer-dock`): rows are `[icon] label token` with the description as a wide `menu-hint` (a phone leaves it out), `menu-token` is the typed word after the label, and `menu-empty` is the line shown when nothing matches.

**Tooltip** (hover or focus on desktop, a tap on touch; Escape dismisses): wrap the trigger and its bubble in `.tooltip`; `tooltip--up|left|right|start|end` choose the side, the harness shifts a bubble that would leave the screen.

```html
<span class="tooltip"><button type="button" class="btn-icon-bare" aria-label="What is Thinking?" aria-describedby="tip-1"><i data-icon="info" data-stroke="2"></i></button><span class="tooltip-bubble" role="tooltip" id="tip-1">Alfy considers for longer before it answers.</span></span>
```

**Keyboard hint**: `<kbd class="kbd">⌘K</kbd>`. It is hidden under `@media (hover: none)` and in a phone frame: no keyboard chips on touch.

### 6.4 Dialogs, sheets, confirms

`.layer` is the fixed overlay (inside a frame it covers the frame); `.layer-stage` centres the panel and grows with it, so **a plain dialog taller than the window scrolls the layer, not the panel** (a `dialog--sheet` scrolls its body instead, below). `.scrim` is the one `--scrim`; clicking it closes the layer. Open with `data-open="id"` or `kitOpen("id")`; the first control (or `data-initial-focus`) gets the focus, Tab stays inside, Escape closes, the focus returns to the opener.

- `dialog` is a centred panel (480px; `dialog--lg` 640px, `dialog--xl` 760px, or `style="--dialog-w: 560px"`). Parts: `dialog-title`, `dialog-desc`, `dialog-body`, then `dialog-actions` (Cancel then the confirm, at the right: **a confirm**) or `dialog-footer` (negative left, positive right, above a hairline: **a form**).
- `dialog--sheet` is a centred panel on desktop and **a bottom sheet on a phone** (16px top corners, a grabber, the body scrolls under the buttons, 44px equal-width buttons). Wrap title, description and body in `dialog-main`. `dialog--full` makes the phone sheet a full-height picker with a 30px lip.
- **A sheet dialog on desktop keeps its buttons in view**: when the window is short its body (`dialog-main`) scrolls under the buttons (the plain dialog still scrolls the layer). `dialog--flush` has no padding (its parts bring their own and it clips them to its corners: a palette, a deck). `dialog-head` is a kicker (`dialog-kicker`) or title on the left and a `dialog-close` icon button on the right (on a phone the sheet's grabber sits centred over it; add `phone-only` to a close button that a phone does not need). `dialog-legend` is a line of key hints (`kbd` and a few words) under a palette, never on a touch screen. `layer-stage--top` puts a dialog `--layer-top` (default 108px) from the top edge. A `dialog-footer` with one button puts it at the right.
- A plain `dialog` (a confirm) stays a centred card on a phone, as today. Use `btn-danger` for something that cannot be undone and give Cancel the `data-initial-focus`.
- `layer-stage--top` puts the panel near the top (a ⌘K palette: `style="--dialog-w: 640px"`).

```html
<div class="layer" id="confirm-delete" hidden>
	<div class="layer-stage">
		<button type="button" class="scrim" aria-label="Close"></button>
		<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cd-t" aria-describedby="cd-d" tabindex="-1">
			<h2 class="dialog-title" id="cd-t">Delete chat</h2>
			<p class="dialog-desc" id="cd-d">Delete “Heti menü és bevásárlólista”? This cannot be undone.</p>
			<div class="dialog-actions">
				<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
				<button type="button" class="btn-danger" data-close data-toast="Chat deleted" data-toast-action="Undo" data-toast-type="success">Delete</button>
			</div>
		</div>
	</div>
</div>

<div class="layer" id="edit-instructions" hidden>
	<div class="layer-stage">
		<button type="button" class="scrim" aria-label="Close"></button>
		<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="ei-t" tabindex="-1">
			<button type="button" class="sheet-grabber" aria-label="Close"></button>
			<div class="dialog-main">
				<h2 class="dialog-title" id="ei-t">Project instructions</h2>
				<p class="dialog-desc">They apply to every chat in the project.</p>
				<div class="dialog-body"><div class="field"><label class="field-label" for="ei-ta">Instructions</label><textarea class="textarea" id="ei-ta" rows="4"></textarea></div></div>
			</div>
			<div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Instructions saved" data-toast-type="success">Save</button></div>
		</div>
	</div>
</div>
```

The **drawer** (the sidebar as a phone layer, section 7.2) is `.layer.layer--drawer` holding a `.sidebar`; it slides in from the left and closes with `data-close`.

### 6.5 Toast, notice, inline error

**Toast** (`ui/Toast.svelte`): fire it with `kitToast` or `data-toast`. Its region is anchored top-right and is never wider than the screen less a 16px gutter each side: today's toast is `w-full max-w-[360px]` on a `right: 16px` box, which sits 16px off-screen on a 360px phone. To draw one statically, use `.toast` (`toast--success`, `toast--error`) with `toast-icon`, `toast-text`, `toast-action`, `toast-close`.

**The toast has one axis.** The icon, the text, the action and the X centre against the whole block, a two-line toast included (nothing is top-aligned; verify checks it to 1px). The action is a 32px soft button; the X is a 16px glyph in a 32px button (`btn-icon-bare btn-sm toast-close`) with a 44px hit area on touch; both carry a -6px block margin, so a one-line toast stays 52px tall. `notice-close` is the same X. **A toast steps down under what sits at the top of the screen**: when one is made, kit.js sets `--app-top-row` on its region to the bottom edge of every visible `.phone-header`, `.notice-layer > .notice`, `.side-panel-head` or `[data-toast-avoid]` element, so it never covers a header or a notice.

**Notice** (the quiet box of `NotSetUpNotice`, and every banner and card that stays until it is dealt with): one family on `.notice`, a **tone** and a **shape**. Tones: none, `notice--accent`, `notice--warning`, `notice--error`, `notice--success` (the plain box is tinted by its tone; a card or band tints only its tile). Parts: `notice-icon`, `notice-body` (`notice-head`, `notice-title`, `notice-text`, `notice-actions`), `notice-action` (one small soft button at the right, in the tone's colour; or a kit `btn-primary btn-sm` in a card), `notice-close`.

| Shape | What it is |
| --- | --- |
| *(plain box)* | in the flow, a tinted rounded box (a notice in a message, a warning in a card) |
| `notice--card` | a raised soft card (14px corners, the pop shadow, no outline); its icon sits in a 32px tone tile: `<span class="notice-icon"><i data-icon="shield-alert"></i></span>` |
| `notice--float` | a card `--notice-w` wide (520px) inside a **`.notice-layer`**; a phone's action drops to its own 44px row |
| `notice--band` | an in-flow tinted band across the top of a column (the signed-out bar); a phone keeps the title and the action and drops `notice-text`. With `notice--full` a phone keeps the text too and puts the action under it: for a band whose longer line is the news itself (the Memory page's sentence, "Memory has stopped learning"). Add `phone-hide` to the `notice-text` when the title alone is enough (accounts that need attention). In the app every band stacks like this, and `notice--short-description` is what drops the text |
| `notice--note` | a feature note: title row with a `pill`, the text, the action under it, the X at the right (36px tile); put it on a `notice--card` |

`.notice-layer` is a click-through strip, absolute at the top of the MAIN column (put it inside `<main>`, so it centres on the column, not on the screen), stacking floating notices above toasts (`--z-notice`). A toast steps down under a notice in it.

```html
<div class="notice" role="status">
	<i class="notice-icon" data-icon="info" data-size="14" data-stroke="2"></i>
	<div class="notice-body"><p class="notice-text">Connecting Plex needs the server's keys. Ask whoever runs this server to set it up.</p></div>
	<a class="notice-action" href="#">Open</a>
</div>
<div class="notice notice--error" role="alert">
	<i class="notice-icon" data-icon="circle-alert" data-size="14" data-stroke="2"></i>
	<div class="notice-body"><p class="notice-text">Alfy didn't answer in time. Try again, or pick a faster model.</p>
		<div class="notice-actions"><button type="button" class="btn-secondary btn-sm">Try again</button><button type="button" class="btn-ghost btn-sm">Edit message</button></div></div>
	<button type="button" class="btn-icon-bare btn-sm notice-close" aria-label="Dismiss"><i data-icon="x" data-size="16" data-stroke="2"></i></button>
</div>
<div class="inline-error" role="alert"><i data-icon="circle-alert" data-size="14" data-stroke="2"></i><span>Couldn't save. Check your connection and try again.</span></div>

<!-- a floating card in the layer, a band, and a feature note -->
<main style="position: relative">
	<div class="notice-layer">
		<div class="notice notice--card notice--float notice--accent" role="status">
			<span class="notice-icon"><i data-icon="refresh-cw" data-size="18" data-stroke="2"></i></span>
			<div class="notice-body"><p class="notice-title">Update available</p><p class="notice-text">Reload to get the newest Alfy.</p></div>
			<button type="button" class="btn-primary btn-sm">Reload</button>
		</div>
	</div>
	<div class="notice notice--band notice--warning" role="status">
		<span class="notice-icon"><i data-icon="shield-alert" data-size="18" data-stroke="2"></i></span>
		<div class="notice-body"><p class="notice-title">You have been signed out</p><p class="notice-text">Sign in again to keep going.</p></div>
		<button type="button" class="btn-secondary btn-sm">Sign in</button>
	</div>
	<div class="notice notice--card notice--note notice--accent" role="status">
		<span class="notice-icon"><i data-icon="sparkles" data-size="18" data-stroke="2"></i></span>
		<div class="notice-body"><div class="notice-head"><p class="notice-title">Read aloud</p><span class="pill pill--accent">New</span></div><p class="notice-text">Press the speaker on any reply to hear it read aloud.</p><div class="notice-actions"><button type="button" class="btn-secondary btn-sm">Try it</button></div></div>
		<button type="button" class="btn-icon-bare btn-sm notice-close" aria-label="Dismiss"><i data-icon="x" data-size="16" data-stroke="2"></i></button>
	</div>
</main>
```

Write errors in plain words: what happened and what to do; never a code. `notice-title` is an optional bold first line.

### 6.6 Chips, pills, badges

`chip` is something you press (a filter) or attach (removable): 32px pill, a label, an optional `chip-count`, a 44px hit area on touch. Selected is `aria-pressed="true"`; the harness toggles it (put a group in `.chips[data-single]` for one-of-many). `pill` is a status word (never pressed): `pill--neutral|accent|success|warning|danger`, with an optional `pill-dot`. `badge` is the kind of a thing, in sentence case.

```html
<div class="chips" role="group" aria-label="Filter">
	<button type="button" class="chip" aria-pressed="true"><i data-icon="layout-grid" data-size="14" data-stroke="2"></i><span class="chip-label">All</span><span class="chip-count">15</span></button>
	<button type="button" class="chip" aria-pressed="false" disabled><span class="chip-label">Pictures</span><span class="chip-count">0</span></button>
</div>
<span class="chip chip--removable"><i data-icon="file-text" data-size="14" data-stroke="2"></i><span class="chip-label">q3-board-summary.md</span><button type="button" class="chip-remove" aria-label="Remove q3-board-summary.md"><i data-icon="x" data-size="13" data-stroke="2"></i></button></span>
<span class="pill pill--success"><span class="pill-dot"></span>Paid</span>
<span class="badge"><i data-icon="file-text" data-size="12" data-stroke="2"></i>Document</span>
```

`chips--scroll` keeps a chip row on one line that scrolls inside itself (it pads itself so a touch chip's 44px hit area is not clipped); add `chips--fade` and the edges fade where more chips are hidden (kit.js sets `--fl` and `--fr`; call `kitChipsFade(root)` after you inject chips). `chips.is-busy` dims the whole row while results load. A chip whose count is 0 takes `is-disabled` (dimmed, still readable). `chip--accent` tints a chip as a kind (a skill); `chip--dashed` is "queued". A chip is 32px tall.

**Count badge**: `count-badge` is a number in an accent pill (a tab's count, what needs attention); `count-badge--tint` is the quiet one (tinted fill, accent text: a filter's count); `count-badge--sm` is the 14px one that sits on a button's corner. `tab-badge` is the same piece under its old name.

```html
<span class="count-badge">3</span> <span class="count-badge count-badge--tint">12</span> <span class="count-badge count-badge--sm">2</span>
```

### 6.7 Spinner, skeleton, progress, empty, couldn't open

```html
<i class="spinner" data-icon="loader" data-size="16" data-stroke="2" role="status" aria-label="Loading"></i>

<span class="skeleton skeleton-line skeleton-line--title" style="--w: 45%"></span>
<span class="skeleton skeleton-line" style="--w: 100%"></span>
<span class="skeleton skeleton-block" style="--h: 90px"></span>
<div class="skeleton-row"><span class="skeleton skeleton-circle" style="--size: 36px"></span><div><span class="skeleton skeleton-line skeleton-line--title" style="--w: 55%"></span><span class="skeleton skeleton-line" style="--w: 80%"></span></div></div>

<div class="progress" role="progressbar" aria-valuenow="35" aria-valuemin="0" aria-valuemax="100" style="--value: 35%"><div class="progress-bar"></div></div>
<div class="progress progress--indeterminate" role="progressbar" aria-label="Working"><div class="progress-bar"></div></div>

<div class="empty">
	<span class="empty-icon"><i data-icon="library" data-size="20" data-stroke="1.75"></i></span>
	<p class="empty-title">Nothing here yet</p>
	<p class="empty-text">Documents Alfy makes in your chats will show up here.</p>
	<div class="empty-actions"><button type="button" class="btn-secondary btn-sm">Upload</button></div>
</div>

<div class="cant-open">
	<p class="cant-open-line">Couldn't open this document.</p>
	<div class="cant-open-actions"><button type="button" class="btn-secondary btn-sm">Try again</button><button type="button" class="btn-ghost btn-sm">Download instead</button></div>
</div>
```

One skeleton recipe: a calm 2s pass, static under reduced motion. Use skeleton rows for loading lists (never a spinner for a list), the spinner for a button or a small wait. `empty--compact` is the in-panel size. "Couldn't open" is the same quiet body for a Document, an App, a Canvas, a file and a picture; "Try again" is the first action.

**One body, three states** (`kitSetState`): a `.state-host` with children `[data-when="loading|error|ready"]`; buttons or the "Try again" use `data-set-state`:

```html
<div class="state-host" id="doc-body" data-state="loading">
	<div data-when="loading"><span class="skeleton skeleton-line" style="--w: 70%"></span><span class="skeleton skeleton-block"></span></div>
	<div data-when="error" hidden><div class="cant-open"><p class="cant-open-line">Couldn't open this file.</p><button type="button" class="btn-secondary btn-sm" data-set-state="loading" data-then="ready" data-target="doc-body">Try again</button></div></div>
	<div data-when="ready" hidden>…the body…</div>
</div>
```

**More states.** `skeleton-row` has a list row's metrics (56px, 10px 12px) so a list that finishes loading does not jump; its first child can be a `skeleton skeleton-lead` (36px square). `progress--sm` is the 4px bar of a card. `cant-open--card` puts "couldn't open" on a card centred over a viewer. `dots` are the three typing dots (`<span class="dots"><span></span><span></span><span></span></span>`; they rest still under reduced motion). `ctx-ring` is the room-used ring: a `composer-face` holding one SVG, a `ring-track` circle and a `ring-arc` circle with `pathLength="100"` and `stroke-dasharray="64 100"` for 64%; `data-level` (low, mid, high) colours the arc, `ring-tip` is its one-line hover tooltip (desktop only; `ring-tip--centre` centres it). `step-dots` are the dots of a short sequence: each `step-dot` a 44px target, the one with `aria-current="true"` a pill.

```html
<button type="button" class="composer-face ctx-ring" data-level="mid" aria-haspopup="dialog" aria-expanded="false" aria-label="64% of this chat's room used">
	<svg class="ring-svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="9"/><circle class="ring-arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="64 100"/></svg>
	<span class="ring-tip" role="tooltip">64% of this chat's room used</span>
</button>
<div class="step-dots" role="group" aria-label="Steps"><button type="button" class="step-dot" aria-label="Step 1" aria-current="true"></button><button type="button" class="step-dot" aria-label="Step 2"></button></div>
```


### 6.8 Lists, sections, tabs, tables, cards

A quiet list row (an icon tile or a thumbnail, a title, one meta line, a trailing menu) after the Knowledge memory redesign; hairlines, a wash on hover. **Nothing may exist only on hover**: `hover-host` on the row and `hover-show` on the ⋯ reveal it on hover or focus in a desktop frame and always on touch and in a phone frame.

```html
<div class="section-head"><span class="section-title">Recent</span><span class="section-count">4</span></div>
<div class="list">
	<div class="list-row hover-host">
		<button type="button" class="list-main">
			<span class="list-lead"><i data-icon="file-text" data-size="18" data-stroke="1.75"></i></span>
			<span class="list-text"><span class="list-title">Q3 board summary</span><span class="list-meta">Document · edited 2 days ago</span></span>
		</button>
		<div class="list-trail"><span class="pill pill--accent">New</span><button type="button" class="btn-icon-bare btn-sm hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="More"><i data-icon="ellipsis" data-stroke="2"></i></button></div>
	</div>
</div>
```

`list-thumb` (an `<img>`) replaces `list-lead` for a picture; a switch can sit in `list-trail` (`switch--sm`); `tile` / `tile--sm|lg|accent` is a standalone icon tile.

**Tabs** (`ui/PageSwitcher`): the harness switches the panel named by `aria-controls` and the arrow keys move between tabs. For a page's own sections (Settings, Administration, Knowledge Base) use the Section index below instead of tabs.

```html
<div class="tabs" role="tablist" aria-label="Knowledge Base">
	<button type="button" class="tab" role="tab" id="t-mem" aria-selected="true" aria-controls="p-mem">Memory</button>
	<button type="button" class="tab" role="tab" id="t-doc" aria-selected="false" aria-controls="p-doc" tabindex="-1">Documents<span class="tab-badge">3</span></button>
</div>
<div class="tab-panel" id="p-mem" role="tabpanel" aria-labelledby="t-mem">…</div>
<div class="tab-panel" id="p-doc" role="tabpanel" aria-labelledby="t-doc" hidden>…</div>
```

**Table**: `table-wrap > table.table` with sentence-case `<th>`, `table-sort` buttons with Lucide arrows, `table-num` for numbers. **Card**: `card`, `card--elevated`, `card--danger`, `card-head`, `card-title`, `card-desc`. **Bulk bar**: `toolbar` (`toolbar--floating`) with a `toolbar-count` and buttons. **Avatar**: `avatar` (`avatar--lg`).

**The list-row family.** One anatomy, `list-row > list-main > list-lead + list-text (list-title, list-meta, list-snip) + list-trail`, and a few modifiers; every list in the app is one of these. `--row-h` on the row sets its height (60px for a file). A title that may wrap to two lines is `list-title clamp`. `list-row--pick` is a row you tick: the row is a `<label>`, a `list-check` cell leads, `is-selected` fills it. `list-main--static` is a read-only row (no wash, no pointer), `is-off` steps a switched-off item back, `list-row--child` is the indented 48px child of the row above, `list-row--compact` a 52px row with square corners (a row inside a card; `--row-h` still overrides). `list-row--option` is an option in a list with a keyboard cursor (a command palette): the row itself is the target, no hairline, `is-active` is the cursor (on touch only a press shows it); an option's lead is a 40px tile whether it holds an icon or a picture, so the text of a mixed list lines up; `list-row--lg` makes it a large result (a 48px icon tile or a 64px picture, which wins when a lead is both, and a bold title). Parts: `list-snip` (a quiet second line; `mark` inside it is the match), `list-time`, `list-lead--thumb` (a lead holding a picture) with `list-dur` (a duration over its corner). `section-head--inset` lines a section head up with rows that have a 12px inset. `list-more` is the "Show more" row at the end of a list (a `btn-ghost btn-sm` and a `list-more-count`; `list-more--start` lines it up with the row text, `--list-more-indent`). `list-tools` is the search and the controls above a list (the search takes the room).

**Toolbars.** `toolbar` is the box; `toolbar-count` sits at the left, the buttons at the right. `toolbar--dock` sticks to the bottom of its scroll box (a bulk-action or save bar). `toolbar--pill` is round on a menu surface (a viewer's zoom chip: `toolbar-value`, `toolbar-sep`), `toolbar--overlay` centres it over a viewer (bottom; add `toolbar--top` for the top) and lets a tap or a drag through to what is under it, except on its buttons (a caption that only labels never blocks the picture), `toolbar--bar` is a flat full-width row under a header (an editor's; a phone scrolls it sideways).

**Inline edit, tabs, tables, tiles.** `inline-edit` renames in place: an `input input-sm` that grows, an accent tick (`btn-icon-bare btn-sm is-on`) and a close; `inline-edit--title` is a page title in the serif (28px, 22px on a phone). `tab-strip` is a row of closable tabs that scrolls inside itself (`tab-strip-item` with `tab-strip-main` and `tab-strip-more`; `aria-current="true"` is the open one). Tables: `table-wrap--framed` (a hairline box, no rule under the last row), `table--fixed` (fixed layout: `<col style="--w: 130px">`), `table--compact` (10px 12px cells), `table-sort` with `aria-sort` marks the sorted column (a 28px target, 44px on touch), `td.is-muted`, `tr.is-selected` (a ticked row: the same fill as a ticked list row). Tiles: `tile--md` (32px), `tile--danger|warning|success|ghost`. `avatar--md` is 36px; `card--flush` has no padding and clips its content to its corners (a list or a table filling the card).

### 6.9 Page furniture

`kit-intro`, `kit-h2`, `kit-h3`, `kit-note`, `kit-changes`, `kit-controls`, `kit-card`, `kit-grid` (`style="--col: 220px"`), `kit-label`, `kit-sheet` (a column that becomes 390px wide in Phone mode), `kit-stage`. **Harness only (not for the app, nothing here is ported):** `kit-figs` > `kit-fig` (`kit-fig--phone` is 390px with a phone's corners; a `figcaption`; a `kit-fig-full` details holds the full picture) is the row of "Before" pictures; `kit-callout` is a quiet block for a finding; `kit-keyboard` (with `kit-keys`, `kit-key`, `kit-suggest`) is a drawn phone keyboard, to see how much screen is left above it; `data-device-only="phone"` on a `<section data-topic>` keeps its phone frames in Desktop mode (a topic that exists only on a phone, such as the phone header). For a "Today" strip beside a unified design (as the gallery does): `compare > compare-what > today` next to `spec-col`. Layout helpers: `stack`, `row`, `cluster` (set `style="--gap: 12px"`), `grow`, `between`, `end`, `center`, `wrap`, `muted`, `secondary`, `small`, `tiny`, `strong`, `tabular`, `truncate`, `sr-only`, `divider`, `link`.

More helpers (every page used to write these itself): `clamp` (a title that wraps to `--lines` lines, default 2, then an ellipsis; put it next to a one-line title: `<span class="list-title clamp">`, or `style="--lines: 3"`), `phone-hide` and `phone-only` (show or hide a piece by device; the harness keys them on `data-device`, the app maps them onto one media query), `self-start` (`align-self: flex-start`), `cols-2` (two equal columns, one on a phone; `--gap`), `icon--accent` and `icon--muted` (an icon's own colour: `<i class="icon--accent" data-icon="message-square-plus">`), and `mark` (the matched part of a search result, the plain element).

**Page head.** `page-head` is a page's top row: the title on the left, its main action on the right (it wraps under the title on a narrow screen), and it owns the space under the title; `page-head-text` is a title with a line of meaning under it. `page-back` is the back row of a sub-page (a ghost button nudged so its chevron lines up with the page edge). `page-shell--index` is the one content column of every page with a section index (Settings, Administration, the Knowledge Base): the index, the gap and `--section-body-w` (880px), so their left edges line up.

**Links.** `link` is accent text with an underline; on a `<button>` it drops the button's chrome and grows a 44px hit area on touch (`<button class="link">See summary</button>`). `link--sm` is 12px, `link--muted` is the quiet text colour with no underline (a "More options" toggle). A link that holds an icon (a chevron, an arrow) lays icon and text out on one line; a text link in running text stays inline. Put a `link-chevron` icon (`chevron-right`) inside a link or button and it turns down when the control has `aria-expanded="true"`. A phone's `page-title` is 24px.

### 6.10 Data: stats, the meter, the chart, the data table

One family each, on the kit's **chart palette**: five series colours (`--chart-1` clay, then a deep slate blue, a teal, a plum, a stone grey) that differ in lightness as well as hue, so a chart reads for a colour-blind person, and each clears 3:1 against the page in light and dark. They are not the status colours: a series is never green, orange or blue for its own sake. `tone-1` to `tone-5` put a series colour on a piece as `--tone`; `ramp-1` to `ramp-7` are the parts of a whole (clay in four strengths, then three greys). A single-series chart uses clay, the period still running solid and earlier ones soft (`is-past`).

- **Stat**: `stat` is a number and what it counts (`stat-num`, `stat-label`, `stat-note`). `stat--tile` is a soft block with no border (never a card inside a card), `stat--headline` is the one big number the view is about, in the accent (`stat-of`, `stat-compare`). `stat-row` lays stats out in as many columns as fit (9.5rem each at least); `style="--cols: 3"` makes it exactly that many at any width (three numbers stay across on a phone). `stat-list` is label and number on one line; `stat-groups` a title, a number and a `stat-list`.
- **Meter and legend**: `meter` is one bar split into parts (`meter-seg`, `style="--w: 38%"`, in a `ramp-N` or `tone-N`); `meter--sm` is the thin one under a headline number. `legend` names the parts (`legend > li` with a `swatch`, a `legend-name` and a `legend-val`); `legend--inline` wraps.
- **Chart**: `chart` holds a `chart-head` (a `block-title`), a `chart-plot` (plain SVG: `chart-gridline`, `chart-baseline`, `chart-tick`, `chart-label`, `chart-value`, `chart-bar tone-N`, `chart-cursor`; give the svg a `<desc>` that says what the chart says), a legend and a `chart-note`; `chart-tip` follows the hovered column. `empty-line` says there is nothing to draw.
- **Data table**: `data-table` wraps a `table-wrap > table.table` and adds flush outer edges, a pinned total row (`tfoot`, `has-total`), `is-dense` (8px cells), cell helpers (`cell-model` with a `model-icon`, `cell-name`, `cell-sub`, `cell-mono`, `cell-muted`, `cell-bar` holding a `progress`) and the `data-table--records` layout: below 36rem of its own width each row becomes a name and a grid of labelled values (`data-label` on each cell). Fixed widths and framing are the table variants (6.8); the sorted column is `aria-sort`. More rows: a `list-more` row under it.
- **Block head and period**: `block-head` and `block-title` head a chart or a table (`block-note` under it); `period-nav` is the period of a whole view: one soft track with earlier, the period (a menu) and later.

```html
<div class="stat-row"><div class="stat stat--tile"><span class="stat-num">1,240</span><span class="stat-label">Messages</span></div></div>
<div class="meter" role="img" aria-label="64% used"><span class="meter-seg ramp-1" style="--w: 30%"></span><span class="meter-seg ramp-2" style="--w: 22%"></span></div>
<ul class="legend"><li class="ramp-1"><span class="swatch"></span><span class="legend-name">You</span><span class="legend-val">19k</span></li></ul>
<figure class="chart"><div class="chart-head"><h3 class="block-title">Messages per week</h3></div><div class="chart-plot"><svg width="560" height="190" viewBox="0 0 560 190" role="img"><desc>Messages per week: 62, 88, 71.</desc><path class="chart-bar tone-1 is-past" d="..."/></svg></div></figure>
```

### 6.11 Edge cases: space, long text, numbers

The rules of SPEC section 4, built into the pieces. The gallery's **Edge cases** topic shows each one live (the sidebar at 240, 300 and 480px, the composer's chip row at 320, 360 and 390px with a 40-character model name and Hungarian-length labels, a section index with long labels and 20 items, a phone header with a long project and chat name, a three-line toast, a table and file chips with long names); `verify.mjs` checks that topic at 320, 360 and 390px for sideways overflow and for touch targets under 44px.

- **The sidebar is resizable** (240 to 480px): `--sidebar-w` on the sidebar or its `.app` (default 300px). The Knowledge Base | Guide pair (`sb-pair`) is a container: while each half is at least about 120px wide it shows icon and label; narrower, the icons go and the labels stay (cut with an ellipsis), never a second row. In the rail both are icon buttons whose names are their labels and tooltips.
- **The composer's chip row** (`composer-toolbar` > `chips composer-toolchips` + the ring) is ONE line at any width. The toolbar's own width decides, not the screen's. When it runs out, Connections (`chip--fold-1`) shows only its icon and count; then Attach (`chip--fold-2`) only its icon; then the model name ends in an ellipsis (the `model-chip` is the only chip that shrinks), and below 20rem only its icon and chevron remain. The + and the ring never hide. A folded label stays in the page for screen readers. `chip--fold-1` also goes on the Incognito chip.
- **Attachments** (`composer-chips`, above the field): wrap on desktop; on a phone at most two rows, then they scroll sideways. A file chip keeps the start of its name and its extension: `<span class="chip-label chip-label--file"><span class="chip-name">q3-board-summary-final</span><span class="chip-ext">.md</span></span>` shows "q3-board-summ….md".
- **Long names** end in an ellipsis wherever a row has one line: sidebar rows (`sb-title`), both phone header lines (`ph-proj`, `ph-t-text`), the profile row, the account menu, the model chip, `cell-name` and `truncate` in a table cell, the section index's labels. A title that wraps by design (a chat title in a list, a tile label) is `clamp` (two lines). The full name is always reachable: the open item, the sheet, or the accessible label.
- **Labels that may wrap** (the text parts: `setting-label`, `notice-text`, `card-desc`, `stat-label` and the rest of the list in 10-base) get `hyphens: auto`, which follows the page's `lang`, and `overflow-wrap: anywhere` as the last resort. A button is never wider than its container: a label too long for it wraps, hyphenated; one that must stay on a line is a `btn-label`.
- **Toasts**: at most three stack; when a fourth arrives the oldest slides out the way a dismissed one does. A two- or three-line toast keeps its icon, action and X on one axis.
- **Counts** (`count-badge`, `sb-count`, `section-index-count`) are exact up to 999, then "999+": `kit.count(n)` formats one, and an element with `data-kit-count="1204"` is filled in at load (`kit.counts(root)` again after you insert some). A count never truncates.
- **Document editing** (6.13): a quote chip clamps to **two lines** (`composer-quote-text`, and `msg-quote` in the sent message; the rest ends in an ellipsis and the whole passage is the text's `title`). The changes bar is one row: its title and Alfy's summary end in an ellipsis (the popover shows the summary whole), the stepper and the two buttons never shrink, and a count reads "999+" past 999 (`<span data-kit-count="1204">` in the title). On a phone the icon, the summary and the count give way, and a Hungarian-length title ("3 rész módosítva") with Hungarian buttons ("Mind vissza", "Kész") still fits one row at 360px (longer ones, such as "Összes visszavonása", wrap the buttons to a second line). A reply peek's text clamps to two lines. A note card wraps a long word (`overflow-wrap: anywhere`), its quote and its time end in an ellipsis, and its two buttons stay 44px on a phone. When long labels do not fit, the changes bar's buttons take a second line at the right. The gallery's Edge cases topic shows each one.

### 6.12 Motion: one feel everywhere

One recipe per kind of piece, from the shared tokens: `--duration-micro` 100ms, `--duration-standard` 150ms, `--duration-emphasis` 250ms, `--duration-settle` 700ms; `--ease-out`, `--ease-emphasis`, `--ease-in`. The kit does all of it: a page never writes a `transition` or an `animation` on a kit class (`check-pages.mjs` counts it as restyling) and never branches on reduced motion. A piece without its recipe is unfinished.

- **Open and close, both ways, closing quicker.** Menus, popovers, notices and bars are CSS transitions on the hidden state (`transition: opacity, transform, display allow-discrete`, with `@starting-style`), so a page that toggles `[hidden]` gets both directions without script; the closed state carries the shorter transition. A layer (dialog, drawer) does the same with `.is-open`.
- **Change in place, eased.** Switches, chips, the ring's arc, the meter's parts, a progress bar, the composer field's height, Send turning into Stop: a transition on the property that changes.
- **Hover and press use `--duration-micro`.** Nothing that matters appears only through motion.
- **Reduced motion** (`prefers-reduced-motion`, or the harness switch): every duration becomes about zero, so the same states appear with no movement. Scrolling to a section is instant. A page never needs its own reduced-motion block.

| Piece | What moves | Opens or arrives | Closes or leaves | Reduced motion |
| --- | --- | --- | --- | --- |
| Menu, popover (row menu, the + menu, Connections, account menu, the Meter card on desktop) | fade and a small scale (.96 to 1) from the anchor; kit.js sets `--origin` | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in`, scale .98 | instant |
| Bottom sheet (a phone's menu or popover, the Meter card on a phone, `dialog--sheet` on a phone, the section index's list) | slides up from the bottom; the scrim fades | `--duration-emphasis`, `--ease-emphasis` (scrim `--duration-standard`) | `--duration-standard`, `--ease-in` (scrim `--duration-standard`) | instant |
| Dialog | fade and scale (.95 to 1) | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Drawer | slides in from the side | `--duration-emphasis`, `--ease-emphasis` | `--duration-standard`, `--ease-in` | instant |
| Side panel (and the page column beside it) | slides in from the right; the column narrows | `--duration-emphasis`, `--ease-emphasis` | `--duration-standard`, `--ease-in` | instant |
| Toast | rises in (fade, 12px); the oldest of four leaves the same way | `--duration-emphasis`, `--ease-emphasis` | `--duration-standard`, `--ease-in` (fade, 12px down) | instant |
| System notice (`notice--card`, `notice--band`) | rises in (fade, 12px) | `--duration-emphasis`, `--ease-emphasis` | `--duration-standard`, `--ease-in` (fade, 8px down) | instant |
| Tooltip | fades | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Save bar (`toolbar--dock`) | rises 8px and fades in | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Switch-mode pane (section index) | the incoming pane fades in; the old one goes at once, so the column never jumps | `--duration-standard`, `--ease-out` | none | instant |
| A row or line that arrives (`arrive`, `kit.enter`, `kit.leave`: "Show more" rows, the Queued next strip) | fades in (`arrive--rise` also lifts 6px) | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` (`kit.leave`) | instant |
| Home's block (`home-column` in `home-stage`) | glides to its new centre when what it holds changes height (kit.js measures the move, sets `--home-dy` and runs `is-gliding`; a stage resize is not eased) | `--duration-emphasis`, `--ease-out` | same | instant |
| Segmented control, tabs, the section index's current item | the soft fill slides from the old option to the new one (kit.js puts the chosen option's box in `--pill-x`, `--pill-y`, `--pill-w`, `--pill-h`; the track draws the fill with `::before`) | `--duration-standard`, `--ease-out` | same | instant |
| Switch, checkbox, radio | the thumb slides, the track changes colour | `--duration-standard`, `--ease-out` | same | instant |
| Chip turning on or off | fill and line change colour | `--duration-micro`, `--ease-out` | same | instant |
| Ring arc, meter parts, progress bar | the arc, a part or the bar grows or shrinks to the new value | `--duration-emphasis`, `--ease-out` for the arc and `--ease-emphasis` for the others | same | instant |
| Composer field | its height eases from line to line (`kit.grow`) | `--duration-standard`, `--ease-out` | same | instant |
| Send turning into Stop and back (`composer-send-icon`) | the two glyphs cross-fade with a small scale | `--duration-standard`, `--ease-out` | same | instant |
| Changes bar, reply peek (`changes-bar`, `composer-peek`) | rises 12px (the peek 8px) and fades in; sinks and fades out | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Selection bubble (`sel-bubble`) | fades in and grows a little from the selection (a phone's docked bar rises 12px) | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Working strip (`work-strip`), locked block (`block-lock`) | the strip fades; the block's shade and its "Alfy is writing..." tag fade (`is-locked`) | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Change mark (`change-mark`) | the wash and the underline fade; with `is-clearing` they fade out before the script takes the mark off (a removed word fades to nothing) | `--duration-standard`, `--ease-out` | same | instant |
| Change popover (`change-pop`) | a popover: it grows from the mark (a bottom sheet on a phone) | as Menu, popover | as Menu, popover | instant |
| Quote chip, note card (`composer-quote`, `note-card`) | `kit.enter`: fades in; `kit.leave`: fades out and drops 4px | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |
| Hover and press (buttons, icon buttons, rows, menu items, list rows, fields, the search pill) | fill, colour, line, a press scale of .985 | `--duration-micro`, `--ease-out` | same | instant |

`verify.mjs` checks every row: a non-zero transition or animation in normal motion, and effectively none under reduced motion.

### 6.13 Document editing: how a change lands, and how you ask for one

**Decided on 2026-12-02: direction A** ("applied, undo any time"; SPEC 2.11). The app ports A's pieces: `sel-mark`, `note-mark`, `sel-bubble`, `composer-quote`, `msg-quote`, `composer-docked`, `composer-peek`, `work-strip`, `block-lock`, `change-mark` (with `is-current` and `is-clearing`), `change-rule`, `change-pop`, `changes-bar`, `note-card` and `note-list`. `change-mark--tracked`, `--suggestion` and `--removed`, and the `--suggest*` tokens, draw B and C, which are not built; they stay here as the record of the choice.

The pieces of the Document editor (the `document/` page): you select a passage and ask Alfy about it in the composer; Alfy changes the Document; you see the change, tap it, and undo it if you want (B would keep it, C would accept it). One phrase everywhere: **"Alfy changed N parts"** (the bar, the chat card and History). Colours are tokens; the suggestion colour is `--suggest` (the info blue, with `--suggest-tint` and `--suggest-tint-strong`), so a suggestion never reads as the clay of a change that is already in. A page arranges these pieces and never restyles them.

**The selection.** `sel-mark` is the selected passage (`is-quoted` once it is in the composer: a dashed line under it). `note-mark` is a passage that carries a note (a button that opens the note; `is-current` for the open one). `sel-bubble` is the bubble over the selection: a `toolbar toolbar--pill` of ghost buttons, "Ask Alfy" and "Note", plus "Read from here" when read aloud is on. Put it in the positioned box that holds the text; the script sets `--sel-x` and `--sel-y` (the centre of its top edge; under the selection when there is no room above). It opens and closes with `[hidden]`. On a phone it is a bar docked at the foot of that box, the buttons sharing its width at 44px (a label that does not fit ends in an ellipsis; with three buttons the icons give way, so the words keep their room).

```html
<p>The idea is that we leave on Friday, <span class="sel-mark">spend two nights near Tihany</span>, and drive back.</p>
<div class="toolbar toolbar--pill sel-bubble" role="toolbar" aria-label="Selected text" hidden style="--sel-x: 250px; --sel-y: 6px">
	<button type="button" class="btn-ghost btn-sm"><i data-icon="sparkles" data-size="16" data-stroke="2"></i><span class="btn-label">Ask Alfy</span></button>
	<button type="button" class="btn-ghost btn-sm"><i data-icon="message-square" data-size="16" data-stroke="2"></i><span class="btn-label">Note</span></button>
</div>
```

**The quote chip** (`composer-quote`) is the passage above the composer's field: the quote icon, the text (**two lines at most**, the rest ends in an ellipsis), and an x that drops it. A script adds it with `kit.enter(el)` and removes it with `kit.leave(el)`. In the sent message the same passage is `msg-quote` inside the user's bubble (two lines too).

```html
<div class="composer-quote"><i data-icon="quote" data-size="14" data-stroke="2"></i><p class="composer-quote-text">“The idea is that we leave on Friday afternoon, spend two nights somewhere near Tihany…”</p><button type="button" class="btn-icon-bare btn-sm composer-quote-remove" aria-label="Remove the quoted passage"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div>
<div class="msg msg--user"><div class="msg-user"><p class="msg-quote">“The idea is that we leave on Friday afternoon…”</p>Shorten this, and fix any typos.</div></div>
```

**The 3.0 composer** (`composer-stack`, direction C of the composer page) is a slim field that holds the words and Send (`composer-line`: the text control and `composer-end`), and the tools as pills under it (`composer-toolbar`, 6.11). It sits in a `composer-dock`; the attachments row (`composer-chips`) and the quote chip go between the dock's top and the field. On a phone, once the text needs a second line, add `is-grown` to the `composer-line`: Send drops under the text, at the right (`kit.growField` says how many lines). A Send that is not inside a `.composer` is the page's: the kit's own Send handler ignores it. This is a new partial; the pages built on the old composer are not switched to it.

```html
<div class="composer-dock">
	<div class="composer-stack">
		<div class="field-surface">
			<div class="composer-line">
				<textarea class="input--bare input--grow" rows="1" placeholder="Type a message..." aria-label="Message"></textarea>
				<div class="composer-end">
					<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled><span class="composer-send-icon is-visible"><i data-icon="send" data-size="18" data-stroke="2"></i></span></button>
				</div>
			</div>
		</div>
		<div class="composer-toolbar">
			<div class="chips composer-toolchips" role="group" aria-label="Composer tools">
				<button type="button" class="chip" aria-haspopup="menu" aria-label="Open composer tools"><i data-icon="plus" data-size="16" data-stroke="2.2"></i></button>
				<button type="button" class="chip chip--fold-2" aria-label="Attach file"><i data-icon="paperclip" data-size="14" data-stroke="2"></i><span class="chip-label">Attach</span></button>
				<button type="button" class="chip model-chip" aria-haspopup="dialog" aria-label="Model: Alfy 1. Change model"><span class="model-icon"><span class="model-icon-fallback">A</span></span><span class="chip-label">Alfy 1</span><i data-icon="chevron-down" data-size="14" data-stroke="2"></i></button>
				<button type="button" class="chip chip--fold-1" aria-haspopup="dialog"><i data-icon="plug" data-size="14" data-stroke="2"></i><span class="chip-label">Connections</span><span class="chip-count">4</span></button>
			</div>
			<button type="button" class="composer-face ctx-ring" data-level="mid" aria-haspopup="dialog" aria-label="64% of this chat's room used">
				<svg class="ring-svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="9"/><circle class="ring-arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="64 100"/></svg>
				<span class="ring-tip" role="tooltip">64% of this chat's room used</span>
			</button>
		</div>
	</div>
</div>
```

**The docked composer** (`composer-docked`) is the same composer at a Document's foot, when the chat is not beside it (a phone, or the panel expanded): one line, "Ask Alfy about {title}…", a + at the left (`composer-line--lead`, `composer-lead`) and Send at the right. Above the field, in this order: the reply peek, then the quote chip. `has-keyboard` (on the `composer-docked` or `composer-stack`) lowers the field's line cap to three while a keyboard is up. The **reply peek** (`composer-peek`) is Alfy's answer in a line or two ("Alfy: Shortened the intro and fixed two typos.") with a way into the chat; `is-error` is a failed Ask ("Alfy couldn't answer.", "Try again"). It rises in and sinks out with `[hidden]`. `kit-keyboard` is a drawn phone keyboard (harness only), to see how much screen is left.

```html
<div class="composer-docked">
	<div class="field-surface">
		<div class="composer-line composer-line--lead">
			<div class="composer-lead"><button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu"><i data-icon="plus" data-size="20" data-stroke="2.2"></i></button></div>
			<textarea class="input--bare input--grow" rows="1" placeholder="Ask Alfy about Balaton trip plan…" aria-label="Message"></textarea>
			<div class="composer-end">
				<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled><span class="composer-send-icon is-visible"><i data-icon="send" data-size="18" data-stroke="2"></i></span></button>
			</div>
		</div>
	</div>
</div>
```

```html
<div class="composer-peek" role="status"><i data-icon="sparkles" data-size="16" data-stroke="2"></i><p class="composer-peek-text"><strong>Alfy:</strong> Shortened the intro and fixed two typos.</p><div class="composer-peek-actions"><button type="button" class="btn-ghost btn-sm">Open chat</button><button type="button" class="btn-icon-bare btn-sm" aria-label="Dismiss"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div></div>
```

**Working.** While Alfy writes, `work-strip` stays at the top of the Document ("Alfy is working on the document": sticky, `[hidden]` to show and hide) and the block about to change is `block-lock`: add `is-locked` and it is shaded, not editable, and its `block-lock-tag` says "Alfy is writing...". Every paragraph can carry `block-lock` all the time; only the class `is-locked` changes, so the shade fades in and out.

```html
<div class="work-strip" role="status"><span class="dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="work-strip-text">Alfy is working on the document</span></div>
<p class="block-lock is-locked">The block Alfy is about to change.<span class="block-lock-tag"><span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>Alfy is writing…</span></p>
```

**Change marks** are the words Alfy changed. `change-mark` is the soft accent wash on new words (applied). `change-mark--tracked` adds an underline (the tracked-change look); `change-mark--suggestion` is the same in the suggestion colour, for text that is not in the Document yet; `change-mark--removed` is the old words, struck (beside the new ones in a tracked change or a suggestion; an applied change shows its old words in the popover). A mark is a button (`role="button"`, `tabindex="0"`, `aria-haspopup="dialog"`): tap it for the popover. `is-current` is the change the bar's stepper is on; `is-clearing` fades a mark out, and the script takes the class off when it ends. `change-rule` is a part Alfy left alone: a dashed rule under the block (tap it for the reason and "Ask again").

```html
<p>Parking in Tihany is <span class="change-mark is-current" tabindex="0" role="button" aria-haspopup="dialog">limited</span>, so we arrive early.</p>
<p><del class="change-mark change-mark--tracked change-mark--removed" tabindex="0" role="button">The idea is that we leave</del> <ins class="change-mark change-mark--tracked" tabindex="0" role="button">We leave</ins> on Friday.</p>
<p>Parking is <del class="change-mark change-mark--suggestion change-mark--removed" tabindex="0" role="button">limitted</del> <ins class="change-mark change-mark--suggestion" tabindex="0" role="button">limited</ins> near the ferry.</p>
<p class="change-rule" tabindex="0" role="button">Both guesthouses have a garden and parking for two cars.</p>
```

**The popover on a change** (`change-pop`) is a popover (6.3: it opens from the mark, and is a bottom sheet on a phone with `menu--sheet`): Alfy's summary **whole** (the bar truncates it), what the words were (`change-pop-before`, struck) and the decision in `change-pop-actions`. The buttons are "Undo this change" (applied), "Undo" and "Keep" (tracked), "Reject" and "Accept" (suggestion); for a part left alone it is `change-pop-note` and "Ask again". Open it with `kit.open(popover, mark)`.

```html
<div class="popover change-pop menu--sheet" id="change-pop" role="dialog" aria-label="Alfy's change" hidden>
	<p class="change-pop-summary"><i data-icon="sparkles" data-size="14" data-stroke="2"></i><span>Shortened the intro and fixed two typos</span></p>
	<p class="change-pop-label">Before</p>
	<p class="change-pop-before">The idea is that we leave on Friday afternoon, spend two nights somewhere near Tihany.</p>
	<div class="change-pop-actions"><button type="button" class="btn-primary">Undo this change</button></div>
</div>
```

**The changes bar** (`changes-bar`) is the quiet bar at the foot of the Document, sticky in the scrolling text. One row: the sparkle, the title ("Alfy changed 3 parts") with Alfy's summary after it (`changes-bar-summary`, one line, ends in an ellipsis), the stepper (`changes-bar-step`: two arrows and "1/3") and the decision in `changes-bar-actions`: "Undo all" and "Done" (A), "Undo all" and "Keep all" (B), "Reject all" and "Accept all" (C; the title is "Alfy suggests 3 changes"). A part Alfy left alone adds a second line inside the same bar (`changes-bar-note`: "Left 1 part alone: you changed it after Alfy read it", "Show"); `changes-bar-note--info` is that line when it is only a fact and not a warning (the info colour on its icon), such as "Kept your version of 2 blocks" on a board (6.14). It rises in and sinks out with `[hidden]`. On a phone it is one row: the title ("3 parts changed"), the two arrows and the two buttons; the icon, the summary and the count give way.

```html
<div class="changes-bar" role="region" aria-label="Alfy's changes">
	<div class="changes-bar-row">
		<i class="changes-bar-icon" data-icon="sparkles" data-size="16" data-stroke="2"></i>
		<p class="changes-bar-text"><strong class="changes-bar-title">Alfy changed <span data-kit-count="3">3</span> parts</strong><span class="changes-bar-summary">Shortened the intro and fixed two typos</span></p>
		<div class="changes-bar-step" role="group" aria-label="Go to a change"><button type="button" class="btn-icon-bare btn-sm" aria-label="Previous change"><i data-icon="arrow-up" data-size="16" data-stroke="2"></i></button><span class="changes-bar-count">1/3</span><button type="button" class="btn-icon-bare btn-sm" aria-label="Next change"><i data-icon="arrow-down" data-size="16" data-stroke="2"></i></button></div>
		<div class="changes-bar-actions"><button type="button" class="btn-secondary btn-sm">Undo all</button><button type="button" class="btn-primary btn-sm">Done</button></div>
	</div>
	<div class="changes-bar-note"><i data-icon="triangle-alert" data-size="14" data-stroke="2"></i><span>Left 1 part alone: you changed it after Alfy read it</span><button type="button" class="btn-ghost btn-sm">Show</button></div>
</div>
```

**Notes** (`note-card`, stacked in a `note-list`) are your own margin notes: no Alfy and no replies. A note is one text: it quotes the passage on one line (`note-card-quote`), holds the words (`note-card-text`), and keeps its time and two icon buttons (`note-card-foot`: always there, nothing appears only on hover). A note that was a thread with Alfy keeps Alfy's old answers, readable, in `note-card-reply`. `note-card-edit` is the card while its text is changed (a `textarea`, Cancel and Save in `note-card-edit-actions`); `is-current` is the note whose passage is open. Desktop puts the list in a margin beside the text; a phone puts it in a sheet (6.4).

```html
<div class="note-list">
	<article class="note-card is-current"><p class="note-card-quote">“Both have a garden and parking for two cars.”</p><p class="note-card-text">Ask Dora if 46,000 includes breakfast.</p><p class="note-card-reply"><strong>Alfy, earlier:</strong> Neither page says anything about breakfast.</p><div class="note-card-foot"><span class="note-card-meta">Anna · yesterday</span><span class="note-card-actions"><button type="button" class="btn-icon-bare btn-sm" aria-label="Edit the note"><i data-icon="pencil" data-size="14" data-stroke="2"></i></button><button type="button" class="btn-icon-bare btn-sm is-danger" aria-label="Delete the note"><i data-icon="trash-2" data-size="14" data-stroke="2"></i></button></span></div></article>
</div>
```

### 6.14 Board review and notes: the Document's flow, drawn on a board

**Decided on 2026-12-02** (the owner: "Yes I would add the board"): a board's comments and its Keep/Undo review move to the Document's flow of 6.13. Alfy is asked through the chat composer (the selection goes in as a quote chip), a change **lands at once** ("applied, undo any time": no Keep), the bar at the foot says "Alfy changed 3 blocks" (the board's noun is **blocks**), and a comment becomes a **note**. The board page (`board/`) shows it; the board's own editing (insert, draw, frames, arrows, its toolbar, zoom, autosave) is drawn only as the stage. The pieces of 6.13 carry over as they are: `sel-bubble` is the pill under the selected blocks ("Ask Alfy", "Note"), `composer-quote` names the selection in the reader's words (a block's own words, else its kind: "Photo", "Chart", "Arrow", "+2 more", "The whole board"; these kind words are for the person only: the sent message quotes just the blocks' own words, and a photo alone or the whole board adds no quote), `composer-docked` and `composer-peek` sit at the board's foot on a phone, `work-strip` says "Alfy is arranging the board", `changes-bar` and `change-pop` are the bar and the popover, `note-card` and `note-list` are the notes. A board has no passage of text to mark, so it gets **twins that mark a box**:

| Piece | What it is | Twin of |
| --- | --- | --- |
| `board-ring` | the soft clay ring on a block Alfy changed (`board-ring--left`: dashed, a block it left alone) | `change-mark`, `change-rule` |
| `board-ghost` | the dashed ghost of a removed block, at its old place, until Done | `change-mark--removed` |
| `board-pin` | a note's pin, on a block's corner or on a spot | `note-mark` |
| `board-work` | the dashed frame round the blocks Alfy's call names while it works | `block-lock` |

**The ring** (`board-ring`) is an outline on the block's own box, so the block keeps its own fill and shadow. It arrives with `is-clearing` and the script takes `is-clearing` off on the next frame (it fades in); it leaves with `is-clearing`, and the script takes the class off when it ends. `is-current` is the block the bar's stepper is on. `board-ring--left` is a block Alfy left alone (dashed, warning colour).

**The ghost** (`board-ghost`) is a removed block: dashed, its old words struck (`board-ghost-text`), at the block's old place. It is a button (tap it for the popover: "Removed", "Undo this change"); `is-current` is the one the stepper is on; `is-clearing` fades it out before the script removes it. It leaves on Done, on your next message in the chat, or when you close the board.

**The pin** (`board-pin`) is the note's mark on the board. Its centre is the point it marks (a block's top-right corner, or a spot): the script gives `left` and `top` and nothing else. It is a small round button with the note icon, not a number (the note is in the list); 22px drawn and a **44px hit area** on every device. `is-current` is the open note, `is-draft` (dashed) is the note being written. Put the pins in a layer above the zoomed board, not inside it, so a pin keeps its size at any zoom.

**The working frame** (`board-work`) is today's dashed frame round the blocks Alfy's call names; the script gives `left`, `top`, `width` and `height`. It lets every tap through and fades with `[hidden]`.

```html
<div style="position: relative">
	<div class="board-ring is-current" style="padding: 12px 16px; border-radius: 8px">Lunch at the harbour</div>
	<div class="board-ring board-ring--left" style="padding: 12px 16px; border-radius: 8px">Boat to Balatonfüred</div>
	<div class="board-ghost" tabindex="0" role="button" aria-haspopup="dialog"><span class="board-ghost-text">Check the weather</span></div>
	<button type="button" class="board-pin is-current" aria-label="Note on Trains at 9" style="left: 196px; top: 8px"><i data-icon="message-square" data-size="12" data-stroke="2"></i></button>
	<div class="board-work" style="left: 8px; top: 8px; width: 220px; height: 80px"></div>
</div>
```

The popover on a block is `change-pop` (6.13) with the board's words: Alfy's summary, what happened in words ("Moved", "Resized", "Words changed", "Added", "Removed", with the old words in `change-pop-before`) and one button, "Undo this change", that puts that block back as it was, as your save, when it is unchanged since (else it says "This block changed since. Use History."). The bar's buttons are "Undo all" and "Done"; a refusal is a line in the bar ("Left 1 block alone: {reason}", "Show"), and a fact such as "Kept your version of 2 blocks" is the same line with `changes-bar-note--info` (6.13). Marks, ghosts and the bar leave on Done, on your next message or when you close the board.

| Piece | What moves | Arrives | Leaves | Reduced motion |
| --- | --- | --- | --- | --- |
| Block ring (`board-ring`) | the outline fades in and out (`is-clearing`); the stepper's `is-current` strengthens it | `--duration-standard`, `--ease-out` | same | instant |
| Ghost (`board-ghost`) | fades in when added, out with `is-clearing`; hover and `is-current` change the line | `--duration-standard`, `--ease-out` | same | instant |
| Pin (`board-pin`) | fades in when added; hover and `is-current` change fill and line | `--duration-standard` (fill: `--duration-micro`) | same | instant |
| Working frame (`board-work`) | fades with `[hidden]` | `--duration-standard`, `--ease-out` | `--duration-micro`, `--ease-in` | instant |

### Section index

One navigation list for a long page or a set of panes. It replaces the big full-width tab switcher on Settings, Administration and the Knowledge Base: same markup, same classes, no page variants. **Do not use `.tabs` for a page's own sections any more.** Two modes, set by `data-mode`:

- `scroll` (Settings): the sections sit one under the other on one page; an item scrolls to its section and the current item follows the scroll.
- `switch` (Administration, Knowledge Base): one pane at a time; an item shows its pane and hides the others.

Desktop: a sticky list on the left (icons, labels, optional counts, optional groups with indented sub-items); the current item has the soft fill. A long index scrolls inside its own sticky column (`--section-index-maxh`: by default the visible height less the sticky offset; the app passes `100dvh` less its header). Narrow (a phone, or a column narrower than 640px; owner's choice, 2026-12-01, there is no other narrow design): a sticky "current section" button (name + chevron) that opens the whole list as a grouped bottom sheet.

```html
<div class="section-layout">                               <!-- the list, then the content: a grid on desktop, one column on a phone -->
	<nav class="section-index" data-section-index data-mode="scroll" aria-label="Settings sections">
		<button type="button" class="section-index-current" aria-haspopup="true" aria-expanded="false"><span class="section-index-current-label">Account</span><i data-icon="chevron-down" data-size="18" data-stroke="2"></i></button>
		<div class="section-index-list">
			<a class="section-index-item" href="#account" aria-current="true"><i data-icon="user" data-size="18" data-stroke="1.9"></i><span class="section-index-label">Account</span></a>
			<a class="section-index-item" href="#preferences"><i data-icon="sliders-horizontal" data-size="18" data-stroke="1.9"></i><span class="section-index-label">Preferences</span></a>
			<div class="section-index-sep" role="separator"></div>
			<a class="section-index-item" href="#admin"><i data-icon="shield-check" data-size="18" data-stroke="1.9"></i><span class="section-index-label">Administration</span><i class="section-index-go" data-icon="chevron-right" data-size="16" data-stroke="2"></i></a>
		</div>
	</nav>
	<div class="section-body">
		<section data-section="account"><h2 class="section-heading">Account</h2><p class="section-lede">Your photo, name and sign-in.</p> … </section>
		<section data-section="preferences"><h2 class="section-heading">Preferences</h2><p class="section-lede">Applies to every new chat.</p> … </section>
	</div>
</div>
```

`switch` mode with a group and a count (Administration, Knowledge Base). A group is a heading that is not a link, then its sub-items (no icon; they line up with the labels of the items that have one). Mark the first pane's item `aria-current="true"` and give the other panes `hidden`:

```html
<nav class="section-index" data-section-index data-mode="switch" aria-label="Administration sections">
	<div class="section-index-list">
		<div class="section-index-group" role="group" aria-labelledby="adm-system">
			<div class="section-index-group-label" id="adm-system">System</div>
			<a class="section-index-item" href="#general" aria-current="true"><span class="section-index-label">General</span></a>
			<a class="section-index-item" href="#models"><span class="section-index-label">Models &amp; providers</span></a>
		</div>
		<a class="section-index-item" href="#users"><i data-icon="users" data-size="18" data-stroke="1.9"></i><span class="section-index-label">Users</span><span class="section-index-count">12</span></a>
	</div>
</nav>
<!-- …then <div class="section-body"> with <section data-section="general">, <section data-section="models" hidden>, <section data-section="users" hidden> -->
```

- **Classes.** `section-layout` (the grid), `section-index` (the `<nav>`), `section-index-list`, `section-index-item` (an `<a>`; 38px, 44px on a phone), `section-index-label`, `section-index-count`, `section-index-mark` (a 16px `triangle-alert` in the warning colour, before the count: something there needs looking at that no number can say; its words go in `title` and in an `sr-only` text the item names in `aria-describedby`), `section-index-group` and `section-index-group-label`, `section-index-sep`, `section-index-go` (a trailing chevron), `section-index-current` and `section-index-current-label` (the phone's button), `section-body` (the content column, 880px wide; `--section-body-w` changes it), `section-heading` and `section-lede` (the title and one line each section starts with). `--section-index-w` sets the list's width (224px). `.is-hover` forces the hover state. An older `section-index--sheet` class on the `<nav>` is ignored: the sheet is the default.
- **Current item.** Exactly one item has `aria-current="true"`; the script moves it. Items are plain links, so with `id="name"` on each section (add it in the app) they work without script. Keep sub-items icon-free, labels short, counts optional. The index holds links only: no buttons, switches or menus.
- **A link that leaves the page** (Settings' "Administration ›"): an item whose name matches no `data-section` is left alone and the browser follows its `href`. Put a `section-index-sep` before it and a `section-index-go` chevron in it. It is the last row of the phone's sheet too, and choosing it closes the sheet.
- **Narrow (a phone, or a squeezed column).** The index collapses by the width of the PAGE COLUMN, not by the device: it measures itself against the container named `main` (the `.main` column, and the harness's frame screens and stages declare it) and collapses below 640px. So a phone collapses, and so does a desktop column that a docked side panel has squeezed to about 520px. The sheet and its scrim are `position: fixed` and a container is their containing block, so they stay inside that column and never cover the panel or the sidebar. The sticky strip holds one 44px soft button with the name of the current section and a chevron. A tap opens a bottom sheet with a grabber, a scrim, 44px rows, the group headings and the counts. The scrim, Escape or choosing an item closes it, and the focus goes back to the button. The button's label follows the current section. **Width:** the content column is `--section-body-w`, 880px by default (one column for Settings, Administration and the Knowledge Base, so their left edges line up; it shrinks on narrower screens), inside a `page-shell page-shell--index`.
- **Scroll mode** scrolls the nearest scrolling ancestor (a frame's `.main-scroll`), smoothly unless motion is reduced, and lands the section under the phone's sticky strip. The current item follows the scroll; at the bottom the last section is current. **Switch mode** hides the other panes and scrolls the page back up only when it was scrolled past the new pane's top.
- **Hash.** An item's `href` is `#name`; `name` is the value of the section's `data-section`. Opening the page at `…#preferences` selects it (and scrolls to it). Choosing an item writes the hash with `history.replaceState` (no history entry, no jump; the app may use `pushState` in switch mode so Back steps between panes) and `hashchange` selects it. Scrolling does not write the hash. In a mockup the harness's topic owns the first part of the hash, so it is `#topic/name`; two frames of one topic (desktop and phone) follow each other.
- **Keyboard.** Tab reaches the items; Up/Down, Home and End move the focus; Enter chooses. The focus ring is inset so a scrolling sheet cannot clip it.
- **Script.** It starts by itself for every `[data-section-index]` at load. After injecting markup call `kitSectionIndex(nav)` (one) or `kitSectionIndex(rootElement)` (all inside); it returns `{ select(name), close(), current, mode, root }`. Each user choice fires `kit:section` on the `<nav>` (`detail`: `section`, `label`, `mode`, `user`) and is logged. The `<button class="section-index-current">` and the scrim are added when the markup leaves them out.
- **Hungarian.** Put `data-hu` on each `section-index-label`; the phone's button copies the current label, so it follows the language by itself.

## 7. App chrome partials

Copy these into frames. They are the app's chrome as the owner reviewed it on the navigation page (sidebar 300px, phone header 60px, composer, bubbles), built from the same classes as the components above. The ids use a prefix (`d-`, `m-`) so a page with several frames keeps ids unique; change them to suit. The `.app` is a row on desktop (`<div class="app">`: sidebar, then `<div class="main">`) and a column on a phone (`<div class="app app--col">`: header, then `<div class="main">`), with the menus, dialogs and the drawer as siblings at the end.

### 7.1 The desktop shell: sidebar

The sidebar, top to bottom: `sidebar-head` (mark, wordmark, `ver-badge`, the collapse button); `sidebar-actions` (New chat as a `btn-secondary btn-block` with an `icon--accent` icon, the `search-pill`, then `sb-pair`: Knowledge Base and Guide as two half-width buttons, `btn-secondary btn-sm` on desktop and a regular `btn-secondary` on a phone); `sidebar-scroll` with the sections Pinned, Projects and Recent; `sidebar-foot` (the `profile-btn` opens the account menu; its `profile-text` stacks `profile-name` and `profile-mail`; then Settings). A section is a `sb-section-head` (caret, a 12px icon, a sentence-case `sb-label`) and a `sb-group`; there are 12px above each head (8px on a phone, none for the first). `sb-row` is 32px (44px on a phone); `is-current` marks the open chat; `hover-host` and `hover-show` reveal the row's controls. A project row is `sb-row--project` (chevron, folder, title, `sb-count`, "new chat" and ⋯) and its chats sit in `sb-kids`. `sb-row--quiet` is a row that reads as an action ("New project" is also `sb-row--add`; "Show more" carries a `sb-hidden-count`), `sb-empty` is the line under a heading with nothing in it, `sb-row--edit` holds an `inline-edit` while a row is renamed, and in select mode `sb-check` leads each `sb-row--sel` and a `sb-selbar` (a `toolbar`) sits above the profile row.

```html
<aside class="sidebar" aria-label="Sidebar">
	<div class="sidebar-head">
		<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
			<path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/>
			<path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/>
			<line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/>
			<line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/>
			<line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/>
			<line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/>
			<line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/>
			<circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/>
		</svg>
		<span class="wordmark">AlfyAI</span>
		<button type="button" class="ver-badge" aria-label="Version 2.3.0">v2.3.0</button>
		<span class="grow"></span>
		<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar"><i data-icon="chevron-left" data-size="18" data-stroke="2"></i></button>
	</div>
	<div class="sidebar-actions">
		<button type="button" class="btn-secondary btn-block"><i class="icon--accent" data-icon="message-square-plus" data-size="18" data-stroke="2"></i><span>New chat</span></button>
		<button type="button" class="search-pill" aria-label="Search"><i data-icon="search" data-size="15" data-stroke="2.1"></i><span>Search</span><kbd class="kbd">⌘K</kbd></button>
		<div class="sb-pair">
			<button type="button" class="btn-secondary btn-sm"><i data-icon="book-open" data-size="16" data-stroke="1.9"></i><span>Knowledge Base</span></button>
			<button type="button" class="btn-secondary btn-sm"><i data-icon="circle-question-mark" data-size="16" data-stroke="1.9"></i><span>Guide</span></button>
		</div>
	</div>
	<div class="sidebar-scroll">
		<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="sb-pinned"><span class="sb-caret"><i data-icon="chevron-down" data-size="14" data-stroke="2.4"></i></span><i data-icon="pin" data-size="12" data-stroke="2.4"></i><span class="sb-label">Pinned</span></button>
		<div class="sb-group" id="sb-pinned">
			<div class="sb-row hover-host">
				<button type="button" class="sb-main"><span class="sb-text"><span class="sb-title">Heti menü és bevásárlólista</span></span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
			<div class="sb-row hover-host is-current">
				<button type="button" class="sb-main"><span class="sb-text"><span class="sb-title">Q3 Revenue Deep-Dive</span><span class="sb-sub">Q3 Revenue Program</span></span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
		</div>
		<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="sb-projects"><span class="sb-caret"><i data-icon="chevron-down" data-size="14" data-stroke="2.4"></i></span><i data-icon="folder" data-size="12" data-stroke="2.4"></i><span class="sb-label">Projects</span></button>
		<div class="sb-group" id="sb-projects">
			<div class="sb-row sb-row--project hover-host">
				<button type="button" class="sb-main"><i data-icon="chevron-right" data-size="14" data-stroke="2.4"></i><i data-icon="folder" data-size="16" data-stroke="1.9"></i><span class="sb-text"><span class="sb-title">Balatoni nyaralás</span></span><span class="sb-count">4</span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="New chat in this project"><i data-icon="message-square-plus" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Project options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
			<!-- ... more rows like the ones above ... -->
			<div class="sb-row sb-row--quiet sb-row--add">
				<button type="button" class="sb-main"><i data-icon="folder-plus" data-size="16" data-stroke="1.9"></i><span class="sb-text"><span class="sb-title">New project</span></span></button>
			</div>
		</div>
		<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="sb-recent"><span class="sb-caret"><i data-icon="chevron-down" data-size="14" data-stroke="2.4"></i></span><i data-icon="clock" data-size="12" data-stroke="2.4"></i><span class="sb-label">Recent</span></button>
		<div class="sb-group" id="sb-recent">
			<div class="sb-row hover-host">
				<button type="button" class="sb-main"><i data-icon="venetian-mask" data-size="14" data-stroke="1.8"></i><span class="sb-text"><span class="sb-title">Surprise gift ideas</span></span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
			<div class="sb-row hover-host">
				<button type="button" class="sb-main"><span class="sb-text"><span class="sb-title">Explain gradient descent simply</span></span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
			<div class="sb-row hover-host">
				<button type="button" class="sb-main"><span class="sb-text"><span class="sb-title">Regex for Hungarian phone numbers</span></span></button>
				<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><i data-icon="ellipsis-vertical" data-size="16" data-stroke="2"></i></button>
			</div>
			<!-- ... more rows like the ones above ... -->
			<div class="sb-row sb-row--quiet">
				<button type="button" class="sb-main"><i data-icon="chevron-down" data-size="14" data-stroke="2.2"></i><span class="sb-text"><span class="sb-title">Show more</span></span><span class="sb-hidden-count">5</span></button>
			</div>
		</div>
	</div>
	<div class="sidebar-foot">
		<button type="button" class="profile-btn" data-menu="account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">
			<span class="avatar">A</span>
			<span class="profile-text"><span class="profile-name">Anna Kovács</span><span class="profile-mail">anna.kovacs@example.com</span></span>
		</button>
		<button type="button" class="btn-icon-bare" aria-label="Settings"><i data-icon="settings" data-size="18" data-stroke="2"></i></button>
	</div>
</aside>
```

The collapsed sidebar is `sidebar sidebar--rail`: a 64px column with the same order as icon buttons, each in a `tooltip--right`, then the avatar as a button (`rail-avatar`).

```html
<nav class="sidebar sidebar--rail" aria-label="Sidebar">
	<div class="rail-head">
		<span class="tooltip tooltip--right">
			<button type="button" class="btn-icon" aria-label="Expand sidebar" aria-describedby="rail-tip-expand"><i data-icon="chevron-right" data-size="18" data-stroke="2"></i></button>
			<span class="tooltip-bubble" role="tooltip" id="rail-tip-expand">Expand sidebar</span>
		</span>
	</div>
	<span class="tooltip tooltip--right">
		<button type="button" class="btn-icon" aria-label="New chat" aria-describedby="rail-tip-new"><i class="icon--accent" data-icon="message-square-plus" data-size="18" data-stroke="2"></i></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-new">New chat</span>
	</span>
	<span class="tooltip tooltip--right">
		<button type="button" class="btn-icon" aria-label="Search" aria-describedby="rail-tip-search"><i data-icon="search" data-size="18" data-stroke="2"></i></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-search">Search</span>
	</span>
	<span class="tooltip tooltip--right">
		<button type="button" class="btn-icon" aria-label="Knowledge Base" aria-describedby="rail-tip-knowledge"><i data-icon="book-open" data-size="18" data-stroke="2"></i></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-knowledge">Knowledge Base</span>
	</span>
	<span class="tooltip tooltip--right">
		<button type="button" class="btn-icon" aria-label="Guide" aria-describedby="rail-tip-guide"><i data-icon="circle-question-mark" data-size="18" data-stroke="2"></i></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-guide">Guide</span>
	</span>
	<span class="grow"></span>
	<span class="tooltip tooltip--right">
		<button type="button" class="btn-icon" aria-label="Settings" aria-describedby="rail-tip-settings"><i data-icon="settings" data-size="18" data-stroke="2"></i></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-settings">Settings</span>
	</span>
	<span class="tooltip tooltip--right">
		<button type="button" class="rail-avatar" data-menu="account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu" aria-describedby="rail-tip-account"><span class="avatar">A</span></button>
		<span class="tooltip-bubble" role="tooltip" id="rail-tip-account">Anna Kovács</span>
	</span>
</nav>
```

### 7.2 The phone header, the drawer and the account menu

The header is 60px high, a grid of 44px, 1fr, 44px: the menu button; in the middle the mark on Home, or in a chat the title as a button (`ph-titlebtn`: the project in small muted type above the title, both centred and cut with an ellipsis, a chevron); on other pages the mark and a `ph-title`; and the incognito button at the right. There is no user button: the drawer's profile row has the account menu. Renaming in place puts a plain `input` in the middle between a cancel and a save button. The drawer is the sidebar above in a full-width `layer--drawer`: build the sidebar with an × as its end button and `data-close` on it; that button takes the focus when the drawer opens.

```html
<header class="phone-header">
	<div class="ph-left"><button type="button" class="btn-icon-bare" data-open="drawer" aria-label="Open the menu"><i data-icon="menu" data-size="24" data-stroke="2"></i></button></div>
	<div class="ph-center">
		<button type="button" class="ph-titlebtn" data-menu="row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options">
			<span class="ph-proj">Q3 Revenue Program</span>
			<span class="ph-t"><span class="ph-t-text">Q3 Revenue Deep-Dive</span><i class="ph-chevron" data-icon="chevron-down" data-size="14" data-stroke="2.2"></i></span>
		</button>
	</div>
	<div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat"><i data-icon="venetian-mask" data-size="20" data-stroke="1.8"></i></button></div>
</header>
```

```html
<div class="layer layer--drawer" id="drawer" hidden>
	<!-- the sidebar from 7.1 goes here, built with end-icon x and data-close on the end button of its header -->
</div>
```

The account menu is the profile row's menu (a sheet on a phone): the email as a label, Settings, and Log out (`menu-item--danger`), which opens a confirm.

```html
<div class="menu menu--sheet menu--up" id="account-menu" role="menu" aria-label="Account menu" hidden>
	<div class="menu-label">anna.kovacs@example.com</div>
	<button type="button" class="menu-item" role="menuitem"><i data-icon="settings" data-size="18" data-stroke="2.1"></i><span class="menu-text">Settings</span></button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="logout-confirm" aria-haspopup="dialog"><i data-icon="log-out" data-size="18" data-stroke="2.1"></i><span class="menu-text">Log out</span></button>
</div>
```

```html
<div class="layer" id="logout-confirm" hidden>
	<div class="layer-stage">
		<button type="button" class="scrim" aria-label="Close"></button>
		<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="logout-confirm-t" aria-describedby="logout-confirm-d" tabindex="-1">
			<h2 class="dialog-title" id="logout-confirm-t">Log out</h2>
			<p class="dialog-desc" id="logout-confirm-d">You will need to sign in again to use Alfy.</p>
			<div class="dialog-actions">
				<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
				<button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button>
			</div>
		</div>
	</div>
</div>
```

### 7.3 The row menu and its delete confirm

The sidebar's ⋮ opens this menu (anchored on desktop, a sheet on a phone); Move to project opens the second menu to the right. (`data-action="rename"` is only a hook for your own script, as in the template.)

```html
<div class="menu menu--sheet" id="row-menu" role="menu" aria-label="Chat options" hidden>
	<button type="button" class="menu-item" role="menuitem"><i data-icon="pin-off" data-size="16" data-stroke="2"></i><span class="menu-text">Unpin from sidebar</span></button>
	<button type="button" class="menu-item" role="menuitem" data-action="rename"><i data-icon="pencil" data-size="16" data-stroke="2"></i><span class="menu-text">Rename</span></button>
	<button type="button" class="menu-item" role="menuitem" data-submenu="move-menu" aria-haspopup="menu"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Move to project</span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i></button>
	<button type="button" class="menu-item" role="menuitem"><i data-icon="square-check" data-size="16" data-stroke="2"></i><span class="menu-text">Select</span></button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="confirm-delete"><i data-icon="trash-2" data-size="16" data-stroke="2"></i><span class="menu-text">Delete</span></button>
</div>
<div class="menu menu--sheet" id="move-menu" role="menu" aria-label="Move to project" hidden>
	<button type="button" class="menu-item" role="menuitemradio" aria-checked="false"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Balatoni nyaralás</span><i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i></button>
	<button type="button" class="menu-item" role="menuitemradio" aria-checked="true"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Q3 Revenue Program</span><i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i></button>
	<button type="button" class="menu-item" role="menuitemradio" aria-checked="false"><i data-icon="folder" data-size="16" data-stroke="2"></i><span class="menu-text">Lakásfelújítás</span><i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i></button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item" role="menuitem"><i data-icon="folder-plus" data-size="16" data-stroke="2"></i><span class="menu-text">New project</span></button>
</div>
```

```html
<div class="layer" id="confirm-delete" hidden>
	<div class="layer-stage">
		<button type="button" class="scrim" aria-label="Close"></button>
		<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-t" aria-describedby="confirm-delete-d" tabindex="-1">
			<h2 class="dialog-title" id="confirm-delete-t">Delete chat</h2>
			<p class="dialog-desc" id="confirm-delete-d">Delete “Heti menü és bevásárlólista”? This cannot be undone.</p>
			<div class="dialog-actions">
				<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
				<button type="button" class="btn-danger" data-close data-toast="Chat deleted" data-toast-action="Undo" data-toast-type="success">Delete</button>
			</div>
		</div>
	</div>
</div>
```

### 7.4 The chat: thread, bubbles, composer

A user message is a right-aligned bubble (`msg-user`, `--surface-message-user`, 80% wide); an assistant message is plain text at full width (`msg-assistant`). A card in a message (a Document's or an App's row: `card card--flush` holding a `list-row`) stretches to the message's width, like the file card. Both kinds of message are 14px / 1.6 on desktop and 15px on a phone. The action row under a message is `msg-actions` of `btn-icon-bare` buttons. The composer's textarea is 14px desktop and **16px on a phone**; its + paperclip plug brain faces are 34px (44px on a phone), `composer-face--on` is the accent, `composer-face--muted` is "not set up", and `composer-count` is the connections badge. Typing enables Send; Enter sends on desktop (a phone's Enter is a new line); `kit:send` carries the text.

```html
<div class="thread">
	<div class="thread-inner">
		<div class="msg">
			<div class="msg-assistant">
				<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve.</p>
				<p>The analytics add-on is attaching to about 40% of new deals, and we propose to keep investing in the mid-market sales motion. The full pack is attached for the meeting.</p>
				<p>Best regards,<br>Anna</p>
			</div>
			<div class="msg-actions">
				<button type="button" class="btn-icon-bare" aria-label="Message details"><i data-icon="info" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Regenerate"><i data-icon="refresh-cw" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Fork this chat"><i data-icon="git-branch" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Save as document"><i data-icon="file-text" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Copy"><i data-icon="copy" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Read aloud"><i data-icon="volume-2" data-size="16" data-stroke="2"></i></button>
			</div>
		</div>
		<div class="msg msg--user">
			<div class="msg-user">Make it two sentences shorter and keep the numbers.</div>
			<div class="msg-actions">
				<span class="msg-time">15:04</span>
				<button type="button" class="btn-icon-bare" aria-label="Edit message"><i data-icon="pencil" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Copy"><i data-icon="copy" data-size="16" data-stroke="2"></i></button>
			</div>
		</div>
		<div class="msg">
			<div class="msg-assistant">
				<p>Done. I removed the line about the attached pack and merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>
			</div>
			<div class="msg-actions">
				<button type="button" class="btn-icon-bare" aria-label="Message details"><i data-icon="info" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Regenerate"><i data-icon="refresh-cw" data-size="16" data-stroke="2"></i></button>
				<button type="button" class="btn-icon-bare" aria-label="Copy"><i data-icon="copy" data-size="16" data-stroke="2"></i></button>
			</div>
		</div>
	</div>
</div>
```

```html
<div class="composer-dock">
	<div class="composer">
		<textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea>
		<div class="composer-bar">
			<div class="composer-tools">
				<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu"><i data-icon="plus" data-size="20" data-stroke="2.2"></i></button>
				<button type="button" class="composer-face" aria-label="Attach file"><i data-icon="paperclip" data-size="18" data-stroke="2.1"></i></button>
				<button type="button" class="composer-face composer-face--muted" aria-label="Connections"><i data-icon="plug" data-size="18" data-stroke="2.1"></i></button>
				<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking"><i data-icon="brain" data-size="18" data-stroke="2.1"></i></button>
			</div>
			<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled><i data-icon="send" data-size="18" data-stroke="2"></i></button>
		</div>
	</div>
</div>
```

The composer's box is the `field-surface` look (see 6.2): the ring shows only while its text has focus. `composer-end` is the right-hand group of the bar (a model chip, then Send; the chip shrinks and truncates first). `composer-dock` is positioned (a command tray, `menu--tray`, sits on its edge); `composer-dock--inline` is the one inside a page's own column (Home, a project page). `composer-chips` holds the attachments above the field (wraps; a phone shows two rows, then scrolls); `composer-face:disabled` is dimmed (the + and the pills are off while a sent message is edited). A file dragged over it: add `is-drop` to the `composer` and a `composer-drop` area (`composer-drop-title`, `composer-drop-note`) replaces the text field.

The 3.0 composer (direction C of the composer page: a slim field and the tools as pills under it) is `composer-stack`, and `composer-docked` is its form at a Document's foot: both are in 6.13, with their partials. The pages built on the composer above are not switched to it.

A message's parts: `msg--tight` closes the gap inside a message (a status line or a notice under a reply), `.msg > .notice` stretches to the message's width, `msg-meta` is the quiet line of a message's details, and `turn` groups the messages that belong together (24px apart, 16px on a phone).

The chat header on desktop is a 40px line, `<div class="main-top"><span>Q3 Revenue Program</span><span>/</span><strong>Q3 Revenue Deep-Dive</strong></div>`, above the thread.

### 7.5 Home: the serif greeting

The Home greeting and a page's own top title are the only serif text: `.greeting` (28px, 22px on a phone, tinted toward the accent) and `.page-title` (28px, `--text-primary`). On Home the block (`.home-column`: the greeting band, the composer and whatever hangs below it) is centred vertically and horizontally in `.home-stage` (24px of padding; 12px a side on a phone, the same as the composer dock, so the composer's pills fit on one row). The stage does the centring with auto margins, so a block taller than the stage starts at the top and the stage scrolls; when what the block holds changes height (a line, the cards or a notice arrives or leaves) it glides to its new centre (kit.js, `--duration-emphasis`; nothing moves under reduced motion). A page needs no code for either:

```html
<div class="home-stage">
	<div class="home-column">
		<div class="home-band"><h1 class="greeting"><span class="greeting-full">Midweek, Anna. What's moving?</span><span class="greeting-plain">Midweek. What's moving?</span></h1></div>
		<div class="composer-dock composer-dock--inline">
			<div class="composer">
				<textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea>
				<div class="composer-bar">
					<div class="composer-tools">
						<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu"><i data-icon="plus" data-size="20" data-stroke="2.2"></i></button>
						<button type="button" class="composer-face" aria-label="Attach file"><i data-icon="paperclip" data-size="18" data-stroke="2.1"></i></button>
						<button type="button" class="composer-face composer-face--muted" aria-label="Connections"><i data-icon="plug" data-size="18" data-stroke="2.1"></i></button>
						<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking"><i data-icon="brain" data-size="18" data-stroke="2.1"></i></button>
					</div>
					<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled><i data-icon="send" data-size="18" data-stroke="2"></i></button>
				</div>
			</div>
		</div>
	</div>
</div>
```

**A page in the main column** (Settings, Knowledge Base, the Guide): `.page-shell` (1440px wide, 24px padding, 16px on a phone; `page-shell--narrow` is 960px; `page-shell--sub` is a sub-page such as Settings > Skills or the full Your activity view: the same outer box as an index page, so its left edge lines up with Settings and Administration at any width, and one column of at most `--section-body-w` inside it) holds the serif `.page-title`, then a `.tabs` bar and the content:

```html
<div class="main main-scroll">
	<div class="page-shell">
		<h1 class="page-title">Knowledge Base</h1>
		<div class="tabs" role="tablist" aria-label="Knowledge Base">…</div>
		…
	</div>
</div>
```

### 7.5a Home's parts: the greeting band, the incognito stage, project cards, the running line

The Home page of 3.0 (the `home` mockup page, SPEC 2.15) is these pieces under the serif greeting, top to bottom: the **greeting band** (`home-band`: the serif greeting, and at its right the week's record), the composer (`composer-stack`, 6.13; its chip row ends with the **Incognito chip**), **what is running**, the **project cards**, and the admin's tool-health **notice**. No list of chats and no "All conversations" link: the sidebar's Recent list is where chats are found. A new account sees the greeting and the composer only (no empty lists). The whole block is centred vertically in the main column (owner, 2 December), so the greeting and the composer move up a little when the running line, the cards or the notice arrive, and the block glides there instead of jumping (7.5).

**The week's record** (`week`): twelve 2px bars on a 3px gap, at most 14px tall and scaled against the tallest week, then the count (`week-count`, "11 messages this week", "1 message this week"). Each bar has a hover `title`; a week with no messages is a 1px tick at 34% (`is-zero`), not a gap, so a quiet week does not read as a missing one. The group is `role="img"` with a label. On a phone the band wraps: the greeting first, the record under it.

```html
<div class="home-band">
	<h1 class="greeting"><span class="greeting-full">Midweek, Anna. What's moving?</span><span class="greeting-plain">Midweek. What's moving?</span></h1>
	<span class="week">
		<span class="week-bars" role="img" aria-label="Messages per week, last 12 weeks">
			<i class="week-bar is-zero" title="Week 38: 0"></i>
			<i class="week-bar" style="--h: 9px" title="Week 49: 6"></i>
			<i class="week-bar" style="--h: 14px" title="Week 50: 11"></i>
		</span>
		<span class="week-count">11 messages this week</span>
	</span>
</div>
```

**The incognito stage** (`stage--incognito`): put it on the stage (Home's `home-stage`, or a chat's main column), never on the page or the sidebar. It swaps the four `--incognito-*` surface tokens in for its subtree (a grey room next to the warm sidebar), and a `field-surface` inside it gets a dashed line. `greeting--incognito` is the one italic line that replaces the greeting and the record (the app picks it from a pool of 21 per language, "Off the record."). Armed, the board below the composer is gone too (no history, no counting). The Incognito chip is `chip chip--fold-1` with the `venetian-mask` icon and `aria-pressed`: quiet while off, the chip's own accent look while on; it is the last chip of the row, after Connections, and folds to its icon like Connections (6.11).

**The project card** (`card card--link project-card`): the folder icon and the name (one line, ends in an ellipsis; the whole name is the `aria-label`), then two lines, each one line that ends in an ellipsis and never wider than the card: "{n} chats · active {when}" and "Instructions · {n} files" (a project with neither has no second line; "items" instead of "files" once a chat made something). `card--link` is any card that is a link (a wash and a line on hover, a press scale, a focus ring). `project-cards` is the row: at most three, three columns on a desktop (`--cols` sets another count), and on a phone one row that scrolls sideways, each card 78% of the screen wide so the next one shows. Hidden when there are no projects; its heading is a `section-head` ("Projects").

```html
<section class="stack" aria-label="Projects">
	<div class="section-head"><span class="section-title">Projects</span></div>
	<div class="project-cards">
		<a class="card card--link project-card" href="#" aria-label="Open Q3 Revenue Program">
			<span class="project-card-name"><i class="icon--accent" data-icon="folder" data-size="16" data-stroke="1.9"></i><span class="project-card-title">Q3 Revenue Program</span></span>
			<span class="project-card-line"><span>1 chat · active 1 hour ago</span></span>
			<span class="project-card-line"><i data-icon="pencil" data-size="12" data-stroke="1.9"></i><span>Instructions</span><span class="project-card-sep" aria-hidden="true">·</span><i data-icon="paperclip" data-size="12" data-stroke="1.9"></i><span>2 files</span></span>
		</a>
	</div>
</section>
```

**The running line** (`running-line`): a job in flight, in one line directly under the composer: the `spinner`, the title (`running-title`, keeps its words), the phase (`running-phase`, cut first), a `progress progress--sm` (84px; 32px on a phone), the elapsed time (`running-time`: "34 s", "4 min"). The whole line opens the chat (a wash on hover, 44px high on a phone). It exists only while a job is running; when none is, nothing takes its place. **The admin's tool-health line** is a `notice notice--band notice--warning` (6.5: the icon tile, the title and one line of text, a `btn-secondary btn-sm` "Open tool health" and a `notice-close`; a phone drops the text), the last line of the page, shown to admins only. A page sets its margin to 0 where the board's gap already places it.

```html
<a class="running-line" href="#" aria-label="Heat pump comparison, Reading sources, 62% done, 4 min">
	<i class="spinner" data-icon="loader" data-size="16" data-stroke="2" aria-hidden="true"></i>
	<span class="running-title">Heat pump comparison</span><span class="running-phase">· Reading sources</span>
	<div class="progress progress--sm" role="progressbar" aria-valuenow="62" aria-valuemin="0" aria-valuemax="100" style="--value: 62%"><div class="progress-bar"></div></div>
	<span class="running-time">4 min</span>
</a>
```

### 7.6 The side panel

`side-panel` is a panel docked at the right edge of the app (a file, a document, a version history). It slides in over the page; `has-panel` on the `.app` makes room for it, so the page column narrows by `--panel-w` (620px; set another on the `.app`). `side-panel--static` puts it in the flow; on a phone it is the whole screen. Parts: `side-panel-head` (a row of controls, then `side-panel-title` and one line of `side-panel-meta`), `side-panel-body` (`side-panel-body--flush` for a viewer). Inside the narrowed column a section index collapses by itself (it measures the column, not the device), and a toast steps down under the panel's head.

```html
<div class="app has-panel" style="--panel-w: 620px">
	<!-- the sidebar, then -->
	<div class="main">...</div>
	<aside class="side-panel is-open" aria-label="File">
		<div class="side-panel-head">...</div>
		<div class="side-panel-body">...</div>
	</aside>
</div>
```

### 7.7 The model selector

`model-chip` is a `chip` (it sits in the composer's chip row: `<button class="chip model-chip">`) showing the model's `model-icon` (the image, or else the first letter in a bordered box; the size comes from `--icon-size`), the name in a `chip-label` (so it truncates, ending in an ellipsis) and a chevron. It opens the model guide: a `dialog dialog--sheet` on desktop (the owner approved it so on the chat page; it scrolls inside with its header fixed), a bottom sheet on a phone, holding a `model-guide` of `model-group`s: a head (`model-group-head`: icon, `model-group-title` with `model-group-name` and `model-group-region` and a `flag`, a `model-group-link` to the privacy policy), then `model-rows` of `model-row`s (`model-row-top` with `model-row-name`, the Use button, `model-row-good` for what it is good at, `model-row-facts`). The menu's own Model row shows the current model as a `model-hint`. Flags are emoji built from the region code and icons are admin uploads: content, not kit. There is no footnote under the guide.

### 7.8 The public frame: sign in, the error page, About, Privacy

One frame for every page a visitor can open without signing in (3.0, 2 December). It is the sibling of the drawn "AlfyAI is updating" page (`notices/maintenance`): **no boxed card** (no border, no shadow), the page ground, one centred column, the gold mark, a serif title, one muted line, then the content. Every public page has the same **top bar** (the mark and wordmark, a link to `/about` while signed out; "English | Magyar" at the right) and the same **foot** (About, Privacy). A page scrolls normally, never in a 100svh box, and pads for the notch and the home bar (`env(safe-area-inset-*)`). The fields, notices, buttons, chat pieces, list rows and the section index inside it are the kit's own pieces; this frame only adds what they lacked. `public-page` is the page; in a frame or a gallery stage it is its own scroller (`.frame-screen .public-page`), in the app the document scrolls and the page is the container the section index measures.

```html
<div class="public-page">
	<header class="public-bar"><div class="public-bar-inner">
		<a class="public-brand" href="#">
			<!-- the logo mark, 20px (7.1) -->
			<span class="wordmark">AlfyAI</span>
		</a>
		<div class="public-bar-end">
			<div class="public-lang" role="group" aria-label="Language"><a class="public-lang-option" href="#" lang="en" hreflang="en" aria-current="true">English</a><a class="public-lang-option" href="#" lang="hu" hreflang="hu">Magyar</a></div>
		</div>
	</div></header>
	<main class="public-main public-main--top">
		<div class="public-column">
			<div class="public-head">
				<svg class="logo-mark public-mark" width="44" height="50" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>
				<h1 class="public-title">Sign in</h1>
				<p class="public-line">Welcome back.</p>
			</div>
			<form class="public-body stack" novalidate>
				<div class="field"><label class="field-label" for="email">Email address</label><input class="input" id="email" type="email" autocomplete="username" placeholder="you@example.com"></div>
				<div class="field"><label class="field-label" for="pw">Password</label><div class="input-wrap"><input class="input" id="pw" type="password" autocomplete="current-password" placeholder="••••••••"><button type="button" class="btn-icon-bare input-trailing" aria-pressed="false" aria-label="Show password"><i class="icon-on" data-icon="eye" data-size="18" data-stroke="2"></i><i class="icon-off" data-icon="eye-off" data-size="18" data-stroke="2"></i></button></div></div>
				<label class="check"><input type="checkbox" class="checkbox"><span>Remember me</span></label>
				<div class="notice notice--error" role="alert"><i class="notice-icon" data-icon="circle-alert" data-size="14" data-stroke="2"></i><div class="notice-body"><p class="notice-text">Wrong email or password.</p></div></div>
				<button type="submit" class="btn-primary btn-block">Sign in</button>
				<p class="public-fine">Forgot your password? Ask your admin.</p>
			</form>
		</div>
	</main>
	<footer class="public-foot"><nav class="public-foot-inner" aria-label="About and privacy"><a class="public-foot-link" href="#">About</a><a class="public-foot-link" href="#">Privacy</a></nav></footer>
</div>
```

- **Page.** `public-page` (a flex column, `min-height: 100svh`, safe-area padding, `--public-gutter` 24px and 16px on a phone). `public-page--wide` (About: the bar, the column and the foot are 68rem) and `public-page--read` (Privacy: as wide as a section index, the gap and the text, so the mark, the title, the text and the foot share one left edge; set `style="--section-index-w: 17rem; --section-body-w: 42rem"` on the page and the column follows). A narrow page keeps the 68rem bar.
- **Top bar.** `public-bar` > `public-bar-inner` > `public-brand` (a 44px link, the `logo-mark` and the kit's `wordmark`) and `public-bar-end`, which holds the language switch and, on About, a Soft `btn-secondary btn-sm` "Sign in". `public-lang` is two plain links, `public-lang-option`, "English" and "Magyar" (36px, 44px on touch, a hairline between them): the current one has `aria-current="true"` and is quiet and not underlined, the other is underlined. In the app they are `?lang=en` and `?lang=hu` links (the sample's `#` hrefs are for the gallery, where a link must not move the harness), the brand is a link to `/about`, the foot's to `/about` and `/privacy`, and the page is English until you choose: the switch saves the choice in a cookie on this device (outside the account) and the server render uses it before sign-in. The page never guesses from the browser's language; only a page with no server, the static fallback and the updating page, follows the browser.
- **Body.** `public-main` (the `<main>`; `public-main--top` hangs a form page's column a fixed distance under the bar, so the title does not jump when a notice appears or the step changes; `public-main--center` puts a short page, the error, a little above the middle) holds `public-column` (26rem; `--wide` and `--read` take the bar's width). `public-head` is the title block: `public-mark` (the gold mark, 44 by 50, on the `logo-mark` svg), `public-title` (the page's own serif title, 34px and 26px on a phone, `--hero` 56px and 36px for About), `public-line` (one muted 16px line, at most 26rem); `public-head--start` puts them at the start (Privacy, a document-like page: no mark above the title, the bar has it). `public-body` is a form's or a section's body (32px under the head), `public-fine` a centred quiet line under a button ("Forgot your password? Ask your admin."), and `public-code` makes the kit's `input--code` a large centred field (the two-step code; it must not set `maxlength`, so a pasted "123 456" can be cut to its digits by script).
- **Foot.** `public-foot` > `public-foot-inner` > `public-foot-link` ("About", "Privacy"; 36px, 44px on touch; underlined; the current page takes `aria-current="page"`).
- **Messages.** Errors on a public page are kit notices (`notice--error`, `notice--warning`) under the fields, never outlined lines. No status number is on screen: it sits in the `<title>` and the server log.
- **The example chat** (About): `public-example` is a quiet panel (no outline, 20px corners) for the kit's chat pieces, with `public-example-cap` ("Example") as the figcaption of a `<figure aria-label="Example conversation, not a real chat">`.
- **The error inside the app**: `empty--page` is the empty state when it is a page's own top title: a 48px icon tile, a serif 28px title (24px on a phone), a 16px line and the actions, in the main column (it fills the column and centres), with the sidebar beside it as it was (the error never opens or closes it) and no composer. A signed-out error is the public page above (mark, serif title, line, `empty-actions`).
- **The gallery's Public frame topic** shows the page on desktop and on a phone, the language switch, the foot, the code field, the example panel and the error state.

## 8. What differs from today's app (on purpose)

- **One of each.** One button set, one field, one menu surface, one dialog, one chip, one notice, one skeleton, one empty state. The kit takes today's best variant of each.
- Menu section labels, list section headers, the sidebar's section labels, kind badges and pills are **sentence case**. The sidebar's section labels are sentence case too (`sb-label`), never uppercase.
- A menu's danger row is red text (today only its hover is red). Menu rows hover with a 14% accent wash (the composer's value; the sidebar's 24% is retired).
- The select's chevron is a masked glyph in `--icon-muted`, so it follows the theme (today's is a hex). Field hover is a neutral border; accent is for focus.
- The switch's off state has a hairline ring so the track reads on `--surface-page`.
- The toast region fits a 360px screen. `btn-sm` keeps its 32px look and gets a 44px hit area on touch.
- Text on a filled accent uses `--on-accent` (white in both themes), never a literal colour.

## 9. Checklist before you report

- Both frames built; Before and After; the topic works with the three switches (Device, Theme, Language) and with Reduced motion.
- No literal colour, no `100vh`, no `alert()`, no external URL; icons through `icon()` / `<i data-icon>` only.
- Every control is 44px on a phone (draw it with `show-hit`); fields 16px; nothing appears only on hover.
- HU labels short enough for 360px; check buttons, tabs, chips and nav rows in a frame at 390px.
- At 390px the page does not scroll sideways; there are no console errors.
- **The kit is the one source of every shared piece.** Run `node kit/tools/check-pages.mjs <page>` from the mockups folder's kit: it must say 0 findings. A page may arrange kit pieces (margins, grid and flex placement, `position` and `z-index`, `display: none`, and the documented parameters `--dialog-w`, `--section-body-w`, `--control-w`, `--popover-w`, `--layer-top`, `--row-h`, `--w`, `--cols`, `--panel-w`, `--notice-w`, `--lines`, `--icon-size` ...) and style pieces of its own under its own class prefix; it never restyles a kit class, never puts `style="..."` on one except for those parameters, never writes a literal colour, `!important` or a reduced-motion block, and never defines a class in a kit family (`sb-`, `list-`, `toolbar-`, ...). If a piece is missing, say so in your report; do not patch the kit. A deliberate exception takes a comment just before the rule: `/* check-pages: ok colour (why) */`.

## 10. Icons

Lucide, from the same package the app uses. `icon(name, size = 16, stroke = 1.75)` returns an SVG string (`stroke="currentColor"`, `aria-hidden="true"`); `<i data-icon="name" data-size="16" data-stroke="1.75"></i>` becomes one on load, and `kitIcons(root)` upgrades markup you inject. Classes, `id`, `style`, `title` and `aria-label` on the `<i>` carry over (an `aria-label` makes it `role="img"`). Match the app: 16 to 18px, stroke 1.75 to 2.1. The gallery's Icons topic shows them all. Names:

`app-window` `archive` `arrow-down` `arrow-left` `arrow-right` `arrow-up` `arrow-up-down` `arrow-up-right` `at-sign` `badge-check` `ban` `bell` `bold` `book-open` `bookmark` `bot` `brain` `calendar` `camera` `chart-column` `check` `check-check` `chevron-down` `chevron-left` `chevron-right` `chevron-up` `chevrons-left` `chevrons-right` `chevrons-up-down` `circle` `circle-alert` `circle-check` `circle-check-big` `circle-dot` `circle-exclamation-point` `circle-help` `circle-pause` `circle-plus` `circle-question-mark` `circle-x` `clock` `cloud-download` `cloud-off` `cloud-upload` `code` `coins` `command` `copy` `copy-check` `corner-down-left` `cpu` `crop` `database` `dollar-sign` `download` `download-cloud` `ellipsis` `ellipsis-vertical` `external-link` `eye` `eye-off` `file` `file-code` `file-down` `file-image` `file-pen` `file-spreadsheet` `file-text` `file-up` `files` `filter` `folder` `folder-input` `folder-open` `folder-plus` `funnel` `gauge` `git-branch` `git-fork` `globe` `grip-vertical` `hard-drive` `hash` `heading-2` `history` `hourglass` `house` `image` `image-plus` `inbox` `info` `italic` `key-round` `keyboard` `languages` `layers` `layout-grid` `layout-list` `letter-b` `library` `lightbulb` `link` `list` `list-checks` `list-filter` `list-ordered` `loader` `lock` `log-in` `log-out` `mail` `maximize-2` `megaphone` `menu` `message-circle` `message-circle-question-mark` `message-square` `message-square-plus` `messages-square` `mic` `minimize-2` `minus` `monitor` `moon` `mouse-pointer` `mouse-pointer-click` `orbit` `panel-left` `panel-left-close` `panel-left-open` `panel-right` `panel-right-close` `panel-right-open` `paperclip` `pause` `pen-line` `pencil` `pin` `pin-off` `play` `plug` `plus` `power` `presentation` `puzzle` `qr-code` `quote` `redo-2` `refresh-ccw` `refresh-cw` `rotate-ccw` `rotate-ccw-clock` `rotate-cw` `save` `scan` `scissors` `scroll-text` `search` `send` `server` `settings` `settings-2` `share` `shield` `shield-alert` `shield-check` `shield-exclamation-point` `signal` `sliders-horizontal` `smartphone` `sparkles` `square` `square-check` `square-pen` `star` `sun` `table` `tag` `terminal` `thumbs-down` `thumbs-up` `trash` `trash-2` `triangle-alert` `triangle-exclamation-point` `type` `undo-2` `unplug` `upload` `user` `user-round` `users` `venetian-mask` `video` `volume-2` `wand-sparkles` `wifi` `wifi-off` `wrench` `x` `x-circle` `zoom-in` `zoom-out`
