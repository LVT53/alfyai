# AlfyAI refresh owner acceptance

Use the review build with a test account, a test admin account, and disposable chats and files. Try the phone checks at 390 px and desktop checks at 1440 px. Use the prepared failure, capacity, and connection fixtures where called out. An unchecked row is still for review. An **Evidence** note asks you to read the recorded local result in `PROGRESS.md`.

## Shared controls

- [ ] **K1 · Buttons and focus.** In light and dark, inspect a primary button, a secondary button, and a Delete confirmation. Look for solid clay, soft grey, and solid red respectively. Tab to see the focus ring and check 44 px phone buttons.
- [ ] **K2 · Fields.** Focus a Settings field and look for the soft fill to change to the page colour. Tab to the password visibility button. On a phone, focus a field and verify the page stays at its current zoom.
- [ ] **K3 · Choice controls.** Open **Settings › Profile › Appearance**. Select a theme and look for the raised option. Turn a switch off and check its track stays visible. On a phone, check that the choice track fills the row and its options are 44 px tall.
- [ ] **K4 · Menus and sheets.** Open a chat’s **⋯**, a project’s **⋯**, and the Knowledge Base bulk **Move** menu. Check the same inset hover treatment. Press Escape and check focus returns. On a phone, look for sheets with 44 px rows.
- [ ] **K5 · Dialogs.** Choose **Delete** on a test chat. Check that the rounded dialog focuses **Cancel** and shows solid red **Delete**. Open a form dialog on a phone and check it opens as a sheet.
- [ ] **K6 · Toasts.** Use a failed rename fixture. Check that **Try again** and the close button are easy to reach and sit level with the toast text.
- [ ] **K7 · Shared pieces.** **Evidence.** Review the conventions check and the recorded comparison of unchanged screens. This slice has no separate user-facing control.
- [ ] **K8 · Section index.** Open **Knowledge Base** and check **Memory** and **Documents** with counts. With a file open or at phone width, open the current-section button. In **Guide**, use **Show me** for each section and check its control lights up.

## App shell, Home, and projects

- [ ] **X1 · App confirmations.** Try **Edit** or **Regenerate** in a branched test chat, run `/clear`, then use a failed rename fixture. Look for a plain-language dialog, **Undo**, and **Try again** in the app.
- [ ] **X2 · System notices.** In the update fixture, check **Update available** above the chat and press **Refresh**. Check **Updating** stays in the chat column and Send remains clear. In the signed-out fixture, check the yellow bar is the only notice.
- [ ] **S1 · Sidebar.** Check **New chat**, **Search**, then **Knowledge Base** and **Guide** side by side. With more than seven chats, expand **Show more** and check the remaining count. Open the profile menu for **Settings** and **Log out**. Collapse the sidebar and check the rail order.
- [ ] **S2 · Phone header.** Open a chat on a phone. Check the menu button, centred two-line title, and Incognito control. Tap the title and check the chat menu opens as a sheet.
- [ ] **S3 · Projects.** Open a test project. Check the single column, two soft actions, composer, and chats ordered newest first without date labels. Delete the project and check its chats move to **Recent** and the toast offers **Undo**.
- [ ] **S22 · Home.** Check the greeting, weekly bars, composer, and project cards. Start a test task and check the running line under the composer. The chat list is in the sidebar’s **Recent** section. Turn **Incognito** on and check the accent chip and dashed field. On a phone, swipe across the cards and check the text fits.

## Settings and Administration

- [ ] **S4 · Settings navigation.** Open **Settings** and choose a section. Check the page scrolls there and the selection follows manual scrolling. On a phone, open the current-section button. On an admin account, check the last entry is **Administration**.
- [ ] **S5 · Account.** Change the name on a test account and Tab away. Look for **Saved** and check other fields keep their values. Open **Change password** on a phone, then walk through the three **Two-step sign-in** steps on the test account.
- [ ] **S6 · Skills.** Open **Settings › Assistant › Skills**. Delete a disposable skill, confirm, then use **Undo** within eight seconds and check the skill returns.
- [ ] **S7 · Your activity.** Open **Settings › Your activity › See details**. Check the headline number, four tiles, one chart, and one table. Pick November 2026 and go back. Check the summary still says **November 2026**.
- [ ] **S8 · Administration.** Open **Administration** from the bottom of Settings. Check **‹ Settings**, the left index, and a quiet **General** page. Edit a value and check the save bar appears.
- [ ] **S9 · Users and Campaigns.** In **Administration › Users**, check the people list and the **Admins** filter. Remove a disposable user and use **Undo** within eight seconds. Open **Campaigns** and inspect a campaign’s action menu.
- [ ] **S10 · Analytics.** Open each **Administration › Analytics** pane. Check the headline, tiles, one clay-and-slate chart, and one table. On a phone, check the page has no sideways overflow.

## Knowledge Base, files, Search, and welcome

- [ ] **S11 · Documents toolbar.** Open **Knowledge Base › Documents** and check search, **Filter**, and **Upload**. On a phone, check the first file starts before 43% of the screen height.
- [ ] **S12 · Document rows and selection.** Check the time groups in **Documents**. Press **Select** and check the rows gain checkboxes and the action bar floats at the foot. On desktop, switch to **Table** and click a column heading to sort.
- [ ] **S18 · File cards.** Ask for three files. Check one card contains three rows with type icons, **Open**, and **Download**. Use a failed-file fixture and check the card explains the failure and offers **Try again**.
- [ ] **S19 · File panel and viewer.** Open a generated file with earlier versions. Check **Back**, one **⋯**, and the History clock. Use **Compare with now** and **Restore**, check the success toast and **Open current version**, and verify the earlier results are still listed. An upload has a single version. Open a PDF for the floating zoom chip, then a broken file for **Try again** and **Download instead**.
- [ ] **S20 · Search.** Press **⌘K** or **Ctrl+K**, enter a word, and check the large top result and the who, when, and where on each row. On a phone, check Search fills the sheet.
- [ ] **S21 · Welcome and pictures.** Open the welcome deck and check it starts on setup. Use Left and Right to move through it. Open a chat picture and a release-deck picture full size, then zoom and drag each.

## Composer and chat

- [ ] **S13 · Model guide.** Click the model chip. Check provider flags and links and model descriptions, speed, and cost. Press **Use** and check the guide closes and the chip shows the chosen model.
- [ ] **S14 · Room used.** Open the room ring. Check the split meter, legend, and cost. In the 92% fixture, open **Almost full › Start a new chat** and check the new composer contains a summary and the old thread has no capacity notice.
- [ ] **S15 · Composer field.** Type until the slim field grows. Check the chip row has a light focus treatment. Send and check **Stop** appears inside the field while the reply streams.
- [ ] **S16 · Composer menus and queue.** Open **+** and check the two-column menu and that **Thinking** starts on. Open **Connections** and then type `/` to inspect command rows. While a reply streams, type a follow-up and check the send arrow and **Queued next**.
- [ ] **S17 · Errors and drop area.** In the timeout fixture, check the inline error offers **Try again** and **Edit message**. Drag a file over the chat, check the composer highlights the drop area, and drop it to add a chip.

## Documents

- [ ] **D1 · Ask Alfy.** In the source chat, open a Document, select a sentence, and press **Ask Alfy**. Send **Shorten this** and check the quote, reply, and edit. On a phone, check the composer stays under the Document and the reply peek appears above it.
- [ ] **D2 · Notes.** Select text and press **Note**. Save it, check **Edit** and **Delete**, then delete and use **Undo**. On a phone, open the Notes sheet. With a legacy comment fixture, check the earlier Alfy reply remains under the note.
- [ ] **D3 · Changes land.** Ask Alfy to shorten a paragraph. Check marked words, the part count and summary, then tap a mark for **Before** and **Undo this change**. Reload before **Done** and check the marks return. Verify **Done** and sending another message each clear the marks. **Evidence.** Review the held-save, locked-part, and card-width checks.
- [ ] **D4 · Document History.** After two Alfy changes and your own edit to a different part, open **History › Undo this change** on the older moment. Check your edit survives. Try Undo on a part you changed afterward and check it directs you to **Restore**.
- [ ] **D5 · Document fixes.** Change a Document in another tab, then type here. Press **Reload** in the conflict banner and check the current text loads and the toast confirms your text was copied. Delete a second Document tab and check the confirmation says its text joins the first.

## Boards

- [ ] **B1 · Ask Alfy.** Select a photo on a board and press **Ask Alfy**. Check **Photo** appears above the composer. Send **Make it smaller** and confirm the selected photo changes.
- [ ] **B2 · Changes land.** Ask Alfy to tidy the Saturday board fixture. Check four marked blocks and the ghost for the removed one. Open a mark for **Undo this change**. Move a changed block yourself, then press **Undo all** and check the others revert and the message says one was left alone.
- [ ] **B3 · Board notes.** Select a block and press **Note**. Save and check the corner pin and the note’s **Edit** and **Delete** actions. Open a legacy comment and check the earlier reply appears under **Alfy, earlier:**.
- [ ] **B4 · Board History.** After two Alfy board changes, open **History**. Check **Alfy changed N blocks** with its detail line. Use **Undo this change** on the older moment while its blocks are untouched.
- [ ] **B5 · Keep your undo steps.** Move a note, then let Alfy change two other blocks. Press the toolbar’s **Undo**. Check your move reverts and the two Alfy changes stay.

## Public pages

- [ ] **P1 · Public language.** On **Sign in**, choose **Magyar** and reload. Check Hungarian persists. In a fresh browser session, check English is the default.
- [ ] **P2 · Sign in.** Sign out and open a test chat’s address. Enter a wrong password and check **Wrong email or password.** appears under the fields. Sign in correctly and check you return to that chat.
- [ ] **P3 · Errors.** Open a missing app address with the sidebar closed. Check the error page and the closed sidebar. Open the sidebar, repeat, and check it stays open.
- [ ] **P4 · About and Privacy.** Open `/privacy` and click sections in the index. On a phone, open the current-section button. Open `/about?lang=hu` for Hungarian. Check the existing published Privacy wording and date in the new layout. Revised wording is a separate approval.

## Privacy and connections

- [ ] **H1 · Less sent to cloud models.** Ask a cloud model **What is my email?** on the test account. Check it cannot give the address. In **Administration**, select a cloud model for the title helper and check the refusal states why.
- [ ] **H2 · Providers that keep no data.** With seeded test Memory, ask **What do you remember about me?** on an unmarked cloud test provider. Check the answer uses no Memory and the guide explains why. Mark that test provider **Keeps no data** and repeat to check Memory is available.
- [ ] **H3 · Private processing default.** On a new account, open **Settings › Connections** and check **Keep connected data on AlfyAI's own model** is on. On an existing account saved off, reload and check it stays off. Ask a connected-calendar question with a cloud model selected. **Evidence.** Check the recorded trace for routing through AlfyAI’s own model.
- [ ] **H4 · Disconnect.** Disconnect a test Google connection. Check the revocation toast and verify AlfyAI disappears from Google’s **Third-party access**. **Evidence.** The recorded local Google verification uses a stub.
- [ ] **H5 · OwnTracks.** Connect as a test member with no OwnTracks user assignment. Check **OwnTracks** lists no devices and tells the member to ask the admin. After a test assignment and reconnect, check only the assigned devices are shown.
- [ ] **H6 · Deletion and export.** Delete a disposable chat, then look for its title in **Administration › Analytics** and check it is gone. Request the full export in **Settings › Data & privacy** and verify your test pictures are inside. This deletion check applies to new explicit removals.

## Release evidence

- [ ] **Z1 · Guardrails.** **Evidence.** Check the rules and conventions-test output. Verify the test’s sample local `.btn-primary { padding: 3px }` is rejected.
- [ ] **Z2 · Final sweep.** **Evidence.** Review the release-gate result, the smaller baseline and reasons for remaining entries, and the desktop and phone difference list in both languages and themes. Walk the owner checks above before approving acceptance.
