/**
 * The project surface: the project page (Workspaces Slice D), and the entries
 * Slice E (the Files modal, the Info rows) and Slice G (the home cards) append
 * to this same file.
 *
 * Its own namespace rather than more `sidebar.` keys, because these strings
 * render on a page that has nothing to do with the sidebar — and because the
 * whole surface is then one audited prefix (`projects.`), so a line that
 * landed in EN and not in HU cannot slip through.
 */
const projectsDict = {
	en: {
		"projects.filesLabel": "{count} files",
		"projects.filesLabelOne": "1 file",
		"projects.name": "Project name",
		"projects.deleteAction": "Delete project",
		"projects.filesLinked": "Files added to the project",
		"projects.filesUnlinked": "File removed from the project",
		"projects.deleteTitle": "Delete this project?",
		"projects.deleteMoves": "Its {count} chats move to Recent.",
		"projects.deleteMovesOne": "Its chat moves to Recent.",
		"projects.deleteAlso": "Also delete its {count} chats",
		"projects.deleteAlsoOne": "Also delete its chat",
		"projects.deleted": "Project deleted",
		"projects.deletedDescription": "“{name}” was deleted",
		"projects.deleteAlsoDone": "Its chats were deleted too.",
		"projects.deleteChatsFailed":
			"Some chats could not be deleted. The project was kept.",
		"projects.showAll": "Show all ({count})",
		"projects.showFewer": "Show fewer",
		"projects.chats": "Chats",
		"projects.chatsLabel": "Chats in this project",
		"projects.searchChats": "Search in this project",
		"projects.searchResults": "{count} of {total} chats",
		"projects.noMatches": "No chats match your search.",
		"projects.noChats": "This project has no chats yet.",
		"projects.clearSearch": "Clear search",
		"projects.options": "Project options",
		"projects.instructionsSet": "Set",
		"projects.instructionsUnset": "Not set",
		"projects.instructionsSaved": "Instructions saved",
		"projects.renamed": "Project renamed",
		// The composer's box, which names the project it will start a chat in.
		"projects.startChatPlaceholder": "Start a chat in {name}…",
		// The greeting band's quiet record, on the same baseline as the home
		// page's weekly bars.
		"projects.stats": "{count} chats · active {relative}",
		"projects.statsOne": "1 chat · active {relative}",
		"projects.instructionsLabel": "Instructions",
		// The sidebar's hover button, which opens the project rather than
		// making a chat in it.
		"projects.openA11y": "Open {name}",
		// A project page whose project was deleted while it was open.
		"projects.missing": "This project no longer exists.",
		// ── The Files modal (§M5) ──────────────────────────────────────────
		// The dialog's heading, paired with the project's own token. The line
		// under it is the one sentence that says what a project file IS: the
		// project knows it exists; it is read when a chat needs it.
		"projects.filesTitle": "Files",
		"projects.filesDescription":
			"Every chat in this project knows its files exist and reads them when they're needed. What its chats made is listed here too.",
		"projects.filesSearch": "Search files in this project",
		// The Add from library picker's box. It filters the user's library, not
		// the project, so it has its own key instead of borrowing the one above.
		"projects.filesLibrarySearch": "Search your library",
		"projects.filesAddFromLibrary": "Add from library",
		"projects.filesUpload": "Upload",
		"projects.filesColumnName": "Name",
		"projects.filesColumnType": "Type",
		"projects.filesColumnSize": "Size",
		"projects.filesColumnAdded": "Added",
		"projects.filesPreviewA11y": "Preview {name}",
		// Unlink, never delete — and the label says both ends of it.
		"projects.filesUnlinkA11y": "Remove {name} from this project",
		"projects.filesFooter":
			"{count} files · removing one here keeps it in your library",
		"projects.filesFooterOne":
			"1 file · removing it here keeps it in your library",
		"projects.filesEmpty": "No files yet.",
		// The other reason the list can be empty. Sibling of
		// `linkedSources.picker.noMatches`, and deliberately not the search
		// field's own label, which the empty slot used to print.
		"projects.filesNoMatch": "No files match your search.",
		"projects.filesDone": "Done",
		"projects.filesAlreadyAdded": "Already added",
		"projects.filesAddCount": "Add {count} documents",
		"projects.filesAddCountOne": "Add 1 document",
		"projects.filesUnlinkFailed":
			"Could not remove the file from this project.",
		"projects.filesLinkFailed": "Could not add the files to this project.",
		"projects.filesUploadFailed": "Could not upload the file.",
		"projects.filesLoadFailed": "Could not load your library.",
		// The Files modal's own first read, distinct from `filesLoadFailed`
		// above (the Add from library picker's read of the whole library): a
		// read that never succeeds must say so rather than leaving the loading
		// line on screen forever, and the retry button re-runs the page's own
		// refresh — the same one every mutation in this dialog already ends with.
		"projects.filesReadFailed": "Could not load this project's files.",
		"projects.filesRetry": "Retry",
		// The packet section's tail. A count, never a truncated name (Slice E,
		// review focus 3): a clipped file name in the prompt reads as a real one.
		"projects.filesMore": "+{count} more",
		// The Info popover's two project rows (§M8): what the project carried in,
		// and how much of it the reply actually read.
		"projects.infoProjectFiles": "Project files",
		"projects.infoProjectFilesValue": "{count} read · see Sources ↓",
		"projects.infoProjectFilesValueOne": "1 read · see Sources ↓",
		// The library's token on a document a project knows about.
		"projects.linkedInLibrary": "In {count} projects",
		"projects.linkedInLibraryOne": "In 1 project",
	},
	hu: {
		"projects.filesLabel": "{count} fájl",
		"projects.filesLabelOne": "1 fájl",
		"projects.name": "Projekt neve",
		"projects.deleteAction": "Projekt törlése",
		"projects.filesLinked": "Fájlok hozzáadva a projekthez",
		"projects.filesUnlinked": "Fájl eltávolítva a projektből",
		"projects.deleteTitle": "Törlöd a projektet?",
		"projects.deleteMoves":
			"A projekt {count} beszélgetése a Legutóbbiak közé kerül.",
		"projects.deleteMovesOne":
			"A projekt beszélgetése a Legutóbbiak közé kerül.",
		"projects.deleteAlso": "A {count} beszélgetést is törlöm",
		"projects.deleteAlsoOne": "A beszélgetést is törlöm",
		"projects.deleted": "Projekt törölve",
		"projects.deletedDescription": "A(z) „{name}” projekt törölve",
		"projects.deleteAlsoDone": "A projekt beszélgetéseit is töröltük.",
		"projects.deleteChatsFailed":
			"Néhány beszélgetést nem sikerült törölni. A projekt megmaradt.",
		"projects.showAll": "Összes megjelenítése ({count})",
		"projects.showFewer": "Kevesebb megjelenítése",
		"projects.chats": "Beszélgetések",
		"projects.chatsLabel": "A projekt beszélgetései",
		"projects.searchChats": "Keresés a projektben",
		"projects.searchResults": "{count} találat {total} beszélgetésből",
		"projects.noMatches": "Nincs a keresésnek megfelelő beszélgetés.",
		"projects.noChats": "Ebben a projektben még nincsenek beszélgetések.",
		"projects.clearSearch": "Keresés törlése",
		"projects.options": "Projektbeállítások",
		"projects.instructionsSet": "Beállítva",
		"projects.instructionsUnset": "Nincs beállítva",
		"projects.instructionsSaved": "Utasítások mentve",
		"projects.renamed": "Projekt átnevezve",
		"projects.startChatPlaceholder": "Kezdj beszélgetést itt: {name}…",
		"projects.stats": "{count} beszélgetés · aktív: {relative}",
		"projects.statsOne": "1 beszélgetés · aktív: {relative}",
		"projects.instructionsLabel": "Utasítások",
		"projects.openA11y": "{name} megnyitása",
		"projects.missing": "Ez a projekt már nem létezik.",
		"projects.filesTitle": "Fájlok",
		"projects.filesDescription":
			"A projekt minden beszélgetése tud a fájlokról, és akkor olvassa el őket, amikor szükség van rájuk. Itt látszik az is, amit a beszélgetései készítettek.",
		"projects.filesSearch": "Keresés a projekt fájljai között",
		"projects.filesLibrarySearch": "Keresés a könyvtárban",
		"projects.filesAddFromLibrary": "Hozzáadás a könyvtárból",
		"projects.filesUpload": "Feltöltés",
		"projects.filesColumnName": "Név",
		"projects.filesColumnType": "Típus",
		"projects.filesColumnSize": "Méret",
		"projects.filesColumnAdded": "Hozzáadva",
		"projects.filesPreviewA11y": "{name} előnézete",
		"projects.filesUnlinkA11y": "{name} eltávolítása a projektből",
		"projects.filesFooter":
			"{count} fájl · az eltávolítás nem törli a könyvtárból",
		"projects.filesFooterOne":
			"1 fájl · az eltávolítás nem törli a könyvtárból",
		"projects.filesEmpty": "Még nincs fájl.",
		"projects.filesNoMatch": "Nincs a keresésnek megfelelő fájl.",
		"projects.filesDone": "Kész",
		"projects.filesAlreadyAdded": "Már hozzáadva",
		"projects.filesAddCount": "{count} dokumentum hozzáadása",
		"projects.filesAddCountOne": "1 dokumentum hozzáadása",
		"projects.filesUnlinkFailed":
			"Nem sikerült eltávolítani a fájlt a projektből.",
		"projects.filesLinkFailed":
			"Nem sikerült hozzáadni a fájlokat a projekthez.",
		"projects.filesUploadFailed": "Nem sikerült feltölteni a fájlt.",
		"projects.filesLoadFailed": "Nem sikerült betölteni a könyvtárat.",
		"projects.filesReadFailed": "Nem sikerült betölteni a projekt fájljait.",
		"projects.filesRetry": "Újra",
		"projects.filesMore": "+{count} további",
		"projects.infoProjectFiles": "Projektfájlok",
		"projects.infoProjectFilesValue": "{count} elolvasva · lásd a forrásokat ↓",
		"projects.infoProjectFilesValueOne": "1 elolvasva · lásd a forrásokat ↓",
		"projects.linkedInLibrary": "{count} projektben",
		"projects.linkedInLibraryOne": "1 projektben",
	},
} as const;

export default projectsDict;
