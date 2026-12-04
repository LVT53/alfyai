// Knowledge-related i18n strings

const knowledgeDict = {
	en: {
		"memoryReview.approvals": "Kept suggestions",
		"memoryReview.afterSwitch":
			"Approved memories become available in chat after the Memory switch.",
		"memoryReview.keepQueued": "Waiting to be added to Memory.",
		"memoryReview.keepFailed": "Could not add this memory.",
		"memoryReview.keepPrepared": "Ready for the Memory switch.",
		"memoryReview.keepReady": "Added to Memory.",
		"memoryReview.retryKeep": "Retry adding memory",
		"memoryReview.title": "Review earlier chats",
		"memoryReview.intro":
			"Alfy can look through eligible earlier chats for possible memories. Suggestions enter Memory only after you choose to keep them.",
		"memoryReview.start": "Start reviewing",
		"memoryReview.hide": "Close review",
		"memoryReview.working": "Preparing suggestions from earlier chats…",
		"memoryReview.pendingHelp":
			"Keep adds this as a current memory. The source date shows when you originally said it.",
		"memoryReview.held":
			"Review is paused. Suggestions already available can still be opened.",
		"memoryReview.complete": "Review complete",
		"memoryReview.empty": "There are no suggestions waiting for a decision.",
		"memoryReview.keep": "Keep",
		"memoryReview.edit": "Edit and keep",
		"memoryReview.saveEdit": "Keep edited memory",
		"memoryReview.discard": "Discard",
		"memoryReview.source": "Open original message",
		"memoryReview.error":
			"The review change could not be confirmed. Try again to check the same decision.",
		"memoryReview.loadError": "Could not load the review.",
		"memoryReview.retry": "Try again",
		"memoryReview.kept":
			"Choice saved. Alfy will add the memory after it is processed.",
		"memoryReview.discarded": "Suggestion discarded.",
		"memoryReview.off": "Turn on Memory to review suggestions.",
		"memoryReview.stale":
			"This suggestion is no longer available. Refresh the review to see the latest suggestions.",
		"memoryReview.unknownProject": "Project",
		"memoryNew.sourceUnavailable":
			"This message is no longer available. You can still read the rest of the conversation.",
		"memoryNew.statusUnknown":
			"Your change may still be processing. Check its status before making another change.",
		"memoryNew.checkStatus": "Check status",
		"memoryNew.identityChanged":
			"This memory has been reorganized. Your draft is still here. Return to the list to choose the memory you want to edit.",

		"memoryNew.title": "What Alfy remembers",
		"memoryNew.intro":
			"Useful details from your conversations, easy to update.",
		"memoryNew.personal": "Personal",
		"memoryNew.space": "Memory space",
		"memoryNew.personalHelp":
			"Available in all your chats, including projects.",
		"memoryNew.projectHelp":
			"Only used in this project. Personal memory is also available here.",
		"memoryNew.add": "Add memory",
		"memoryNew.search": "Search memories",
		"memoryNew.remembered": "Remembered",
		"memoryNew.empty": "Nothing remembered here yet",
		"memoryNew.emptyHelp":
			"Details you share in your chats can appear here automatically.",
		"memoryNew.noResults": "No matching memories",
		"memoryNew.clearSearch": "Clear search",
		"memoryNew.more": "Show more",
		"memoryNew.back": "Back to memories",
		"memoryNew.edit": "Edit",
		"memoryNew.remove": "Remove",
		"memoryNew.cancel": "Cancel",
		"memoryNew.save": "Save changes",
		"memoryNew.statement": "Memory",
		"memoryNew.editTitle": "Edit memory",
		"memoryNew.editHelp":
			"Change the wording or delete details you don’t want remembered.",
		"memoryNew.addHelp":
			"Write something you would like Alfy to remember in this space.",
		"memoryNew.savedVersion": "View saved version",
		"memoryNew.conversation": "Conversation",
		"memoryNew.youWrote": "You wrote",
		"memoryNew.addedByYou": "Added by you",
		"memoryNew.editedByYou": "You’ve edited this memory since.",
		"memoryNew.unavailable": "This memory is no longer available.",
		"memoryNew.evidenceUnavailable": "This source is no longer available.",
		"memoryNew.versions": "Previous versions",
		"memoryNew.versionsHelp": "Earlier wording of this memory",
		"memoryNew.noLongerUsed": "No longer used",
		"memoryNew.removeTitle": "Remove memory?",
		"memoryNew.removeHelp":
			"Alfy will stop remembering this. Your conversations will stay.",
		"memoryNew.removeAgain":
			"Telling Alfy again later may create a new memory.",
		"memoryNew.conversationsStay": "Your conversations will stay.",
		"memoryNew.loading": "Loading memories…",
		"memoryNew.off": "Memory is off",
		"memoryNew.offHelp": "You can change this in Profile settings.",
		"memoryNew.updating": "Updating memories…",
		"memoryNew.updatingHelp": "Your saved memories are still available.",
		"memoryNew.saving": "Saving changes…",
		"memoryNew.removing": "Removing memory…",
		"memoryNew.saved": "Memory saved",
		"memoryNew.removed": "Memory removed",
		"memoryNew.loadFailed": "Couldn’t load memories. Please try again.",
		"memoryNew.saveFailed":
			"Couldn’t save this change. Your draft and saved memory are unchanged.",
		"memoryNew.removeFailed":
			"Couldn’t remove this memory. Alfy may still use it.",
		"memoryNew.excluded":
			"This memory is no longer used. Cleanup is still pending.",
		"memoryNew.stale":
			"This memory has changed. Review the saved version before trying again.",
		"memoryNew.reviewLatest": "Review latest version",
		"memoryNew.continueEditing": "Continue editing",
		"memoryNew.pending": "Your change is still being checked.",
		"memoryNew.backgroundFailed":
			"Memories couldn’t be updated. Your last saved memories are still available.",
		"memoryNew.preparing": "Your new memory is being prepared",
		"memoryNew.preparingHelp":
			"Your earlier memories haven’t been imported yet.",
		"memoryNew.legacy": "This account still uses the earlier memory",
		"memoryNew.legacyHelp":
			"The new memory page opens after this account is moved to the new memory.",
		"memoryNew.keptOut": "This account is kept out of the new memory",
		"memoryNew.keptOutHelp":
			"It uses the earlier memory. The new memory page is read-only for this account.",
		"memoryNew.unknownDate": "Date unavailable",
		"memoryNew.project": "Project",
		"memoryNew.sourceCount": "{count} sources",

		// The subject index (Memory part 3, layout C).
		"memorySubjects.subject.about_you": "About you",
		"memorySubjects.subject.home_family": "Home and family",
		"memorySubjects.subject.work_study": "Work and study",
		"memorySubjects.subject.health": "Health",
		"memorySubjects.subject.projects": "Projects",
		"memorySubjects.subject.interests": "Interests",
		"memorySubjects.subject.other": "Other",
		"memorySubjects.subject.goals_decisions": "Goals and decisions",
		"memorySubjects.subject.people": "People",
		"memorySubjects.subject.facts_figures": "Facts and figures",
		"memorySubjects.subject.plans_status": "Plans and status",
		"memorySubjects.subjects": "Subjects",
		"memorySubjects.add": "Add",
		"memorySubjects.search": "Search Memory",
		"memorySubjects.back": "Memory",
		"memorySubjects.backLabel": "Back to Memory",
		"memorySubjects.entryCount":
			"{count} {count, plural, one {entry} other {entries}}",
		"memorySubjects.active": "active",
		"memorySubjects.quiet":
			"quiet {weeks} {weeks, plural, one {week} other {weeks}}",
		"memorySubjects.earlier": "Earlier",
		"memorySubjects.earlierIn": "Earlier in {subject}",
		"memorySubjects.earlierState": "Earlier: {text} · as of {when}",
		"memorySubjects.earlierStateUndated": "Earlier: {text}",
		"memorySubjects.lastMentioned": "Last mentioned {when}",
		"memorySubjects.today": "today",
		"memorySubjects.yesterday": "yesterday",
		"memorySubjects.daysAgo":
			"{count} {count, plural, one {day} other {days}} ago",
		"memorySubjects.nothingCurrent": "Nothing current here.",
		"memorySubjects.overviewPersonal": "Overview of you",
		"memorySubjects.overviewProject": "Overview of this project",
		"memorySubjects.overviewHint": "Written when you open it",
		"memorySubjects.writing": "Writing your overview…",
		"memorySubjects.writingFrom":
			"From your {count} current {count, plural, one {entry} other {entries}}.",
		"memorySubjects.writtenNow":
			"Written just now from your {count} current {count, plural, one {entry} other {entries}}. It is written again whenever your Memory changes, and it is never sent to chats.",
		"memorySubjects.writtenNowRecent":
			"Written just now from your {count} most recent entries of {total}. It is written again whenever your Memory changes, and it is never sent to chats.",
		"memorySubjects.writtenEarlier":
			"Written from your {count} current {count, plural, one {entry} other {entries}} ({when}). It is written again whenever your Memory changes, and it is never sent to chats.",
		"memorySubjects.writtenEarlierRecent":
			"Written from your {count} most recent entries of {total} ({when}). It is written again whenever your Memory changes, and it is never sent to chats.",
		"memorySubjects.rewrite": "Rewrite",
		"memorySubjects.done": "Done",
		"memorySubjects.tryAgain": "Try again",
		"memorySubjects.overviewFailed":
			"Couldn’t write your overview. Please try again.",
		"memorySubjects.overviewChanged":
			"Your Memory changed while the overview was being written. Please try again.",

		"filePreview.close": "Close file preview",
		"filePreview.download": "Download {filename}",
		"fileHistory.compareSummary":
			"Changed {changed} · Added {added} · Removed {removed}",
		"fileHistory.count":
			"{count} {count, plural, one {version} other {versions}}",
		"fileHistory.loading": "Loading file history…",
		"fileHistory.loadingComparison": "Loading comparison…",
		"fileHistory.compare": "Compare with now",
		"fileHistory.restore": "Restore",
		"fileHistory.restoreThis": "Restore this version",
		"fileHistory.restored":
			"Restored version {from} as version {n}. Nothing was lost.",
		"fileHistory.restoredFrom": "Restored from version {n}",
		"fileHistory.openCurrent": "Open current version",
		"fileHistory.restoreExplanation":
			"Restoring makes this the current version and keeps all earlier versions.",
		"fileHistory.loadFailed": "Couldn’t load file history.",
		"fileHistory.restoreFailed": "Couldn’t restore this version. Try again.",
		"fileHistory.conflict":
			"The current version changed. Pick a version to restore.",
		"filePreview.couldntOpen": "Couldn't open this file.",
		"filePreview.downloadInstead": "Download instead",
		"filePreview.fitWidth": "Fit to width",
		"filePreview.options": "File options",
		"filePreview.renameFile": "Rename file",
		"filePreview.displayName": "Display name",
		"filePreview.renameFailed": "Couldn't rename the file.",
		"filePreview.addToProject": "Add to project",
		"filePreview.loadingProjects": "Loading projects…",
		"filePreview.noProjects": "No projects yet",
		"filePreview.projectsFailed": "Couldn't load projects.",
		"filePreview.projectLinked": "File added to the project.",
		"filePreview.projectLinkFailed": "Couldn't add the file to the project.",
		"filePreview.loading": "Loading preview...",
		"filePreview.pageInfo": "Page {current} of {total}",
		"filePreview.pdfPagesRegion": "PDF pages",
		"filePreview.resetZoom": "Reset zoom",
		"filePreview.retry": "Try again",
		"filePreview.title": "File Preview",
		"filePreview.zoomIn": "Zoom in",
		"filePreview.zoomOut": "Zoom out",
		"knowledge.actions": "Actions",
		"knowledge.aiVersionLoading": "Loading AI-facing version...",
		"knowledge.aiVersionLoadFailed": "Failed to load AI-facing version",
		"knowledge.aiVersionNoContent": "No AI-facing content available",
		"knowledge.browseManage":
			"Browse and manage your uploaded and generated documents",

		"knowledge.confirmAction": "Confirm Action",
		"knowledge.date": "Date",
		"knowledge.deleteConfirm": "Delete document?",
		"knowledge.deleteDocument": "Delete Document",
		"knowledge.deleteDocumentQuestion":
			"Remove “{name}” from the Knowledge Base?",
		"knowledge.deleteDocumentQuestionUnnamed":
			"Remove this document from the Knowledge Base?",
		"knowledge.deleteDocuments": "Delete Documents",
		"knowledge.deleteDocumentsQuestion":
			"Delete {count} selected {count, plural, one {document} other {documents}}? This cannot be undone.",
		"knowledge.deleteSelected": "Delete Selected",
		"knowledge.description":
			"Persistent documents and a live memory view of what the system currently knows about you.",
		"knowledge.documentType": "Document type",
		"knowledge.documents": "Documents",
		// Filter labels describe the categories, while row labels describe one item.
		"knowledge.documents.filter.document": "Documents",
		"knowledge.documents.filter.canvas": "Canvases",
		"knowledge.documents.filter.app": "Apps",
		"knowledge.documents.filter.slides": "Slides",
		"knowledge.documents.filter.image": "Pictures",
		"knowledge.documents.filter.video": "Videos",
		// Ruling 60: "Uploaded" became "Files" — the bucket is unchanged
		// (uploads, produced files, Skill Notes), only the label reads better
		// as the parent of the file-type options.
		"knowledge.documents.filter.uploaded": "Files",
		"knowledge.documents.filter.optionA11y":
			"Filter: {label}, {count} {count, plural, one {item} other {items}}",
		// Ruling 60: the Documents tab's file-type filters, live only under
		// Files. Seven families over the shared file-type registry's category
		// fold (`getFileFamilyForCategory`) — "Word" covers docx/doc/odt, and
		// everything the five named families and Text & Markdown do not claim
		// (code, archives, media) reads as Other.
		"knowledge.documents.fileFamily.groupLabel": "File type",
		// Clears the selected file family.
		"knowledge.documents.fileFamily.all": "All files",
		"knowledge.documents.fileFamily.pdf": "PDF",
		"knowledge.documents.fileFamily.word": "Word",
		"knowledge.documents.fileFamily.spreadsheet": "Spreadsheets",
		"knowledge.documents.fileFamily.presentation": "Presentations",
		"knowledge.documents.fileFamily.image": "Images",
		"knowledge.documents.fileFamily.textMarkdown": "Text & Markdown",
		"knowledge.documents.fileFamily.other": "Other",
		"knowledge.dropFileTooLarge":
			"Some files are larger than {limit} and were skipped.",
		"knowledge.dropFiles": "Drop files here to upload (max {max}MB per file)",
		// Phase 5 P5-C: the batch fallback, used only when a drop was refused
		// for MORE than one reason — a single reason is named with the matching
		// `knowledge.uploadRejected*` message instead, which is the one the
		// server would have sent. Both say what to do next.
		"knowledge.dropNoValidFiles":
			"Those files aren't a supported type. Save them as PDF, DOCX or plain text and upload those.",
		// The document-extraction ledger, rendered in the Knowledge list's
		// Status column. One key per status and one per error code in
		// EXTRACTION_ERROR_CODES, so a row can never fall back to printing a
		// raw enum member at a user. `knowledge.extraction` is an audited
		// prefix (see i18n.test-helpers.ts) — a key added on one side only
		// fails the parity test rather than shipping.
		"knowledge.extraction.actionFailed":
			"That action could not be completed. Try again.",
		"knowledge.extraction.attempt": "Attempt {current} of {max}",
		"knowledge.extraction.busy": "Working...",
		"knowledge.extraction.cancel": "Cancel",
		"knowledge.extraction.cancelLabel": "Cancel processing {name}",
		"knowledge.extraction.error.auth_failed":
			"The document reader rejected the configured credentials. Ask an administrator to check the API key.",
		"knowledge.extraction.error.backend_misconfigured":
			"The configured document reader is not a MinerU 4 server. Ask an administrator to check the address, then retry.",
		"knowledge.extraction.error.canceled": "Processing was canceled.",
		"knowledge.extraction.error.document_unreadable":
			"This file appears to be damaged or password-protected, so it could not be read. Re-export or re-save it (removing any password) and upload that copy.",
		"knowledge.extraction.error.empty_result":
			"No readable text was found in this file.",
		// An image the reader found no text in: a fact about the picture, not a
		// failed read (see documents-table.ts's isImageWithNoText).
		"knowledge.extraction.error.imageNoText": "This image has no text in it.",
		// The number is the decoder's limit (`HEIF_MAX_PIXELS`); a test holds it to that.
		"knowledge.extraction.error.image_too_large":
			"This photo is larger than 100 megapixels, so it could not be read. Save a smaller copy and upload that.",
		"knowledge.extraction.error.internal":
			"Something went wrong while reading this document.",
		"knowledge.extraction.error.job_failed":
			"The document reader could not finish this file.",
		"knowledge.extraction.error.legacy_unknown":
			"This document was added before processing was tracked, so its readable text is unknown. Retry to read it now.",
		"knowledge.extraction.error.max_attempts":
			"Reading this document failed after several attempts.",
		"knowledge.extraction.error.protocol":
			"The document reader sent an unexpected response.",
		"knowledge.extraction.error.rate_limited":
			"The document reader is busy. This will be retried shortly.",
		"knowledge.extraction.error.stale_worker":
			"Processing was interrupted and will be retried.",
		"knowledge.extraction.error.tier_unavailable":
			"This extraction tier is not enabled. Ask an administrator to turn it on.",
		"knowledge.extraction.error.timeout":
			"Reading this document took too long and timed out.",
		"knowledge.extraction.error.too_large":
			"This file is too large to read. Upload a smaller version.",
		"knowledge.extraction.error.unavailable":
			"The document reader is unavailable. Try again in a moment.",
		"knowledge.extraction.error.unsupported_type":
			"The document reader cannot read this file type. Convert it to PDF and upload that.",
		"knowledge.extraction.inProgressTooltip":
			"This document is still being processed and cannot be opened yet.",
		"knowledge.extraction.status.waitingForBackend":
			"The document service is not reachable right now. We'll keep trying.",
		"knowledge.extraction.reextract.action": "Re-extract",
		"knowledge.extraction.reextract.current": "Current",
		"knowledge.extraction.reextract.empty":
			"No extraction quality is available right now.",
		"knowledge.extraction.reextract.error.reextract_limit":
			"Too many re-extractions are already running. Wait for one to finish, then try again.",
		"knowledge.extraction.reextract.error.tier_not_higher":
			"This document was already read at that quality or better. Pick a higher one.",
		"knowledge.extraction.reextract.failed":
			"Could not start re-extraction. Please try again.",
		"knowledge.extraction.reextract.label":
			"Re-extract {name} at a different quality",
		"knowledge.extraction.reextract.loading": "Loading qualities...",
		"knowledge.extraction.reextract.menuLabel": "Extraction quality",
		"knowledge.extraction.reextract.queued":
			"{name}: re-extraction queued at {tier}.",
		"knowledge.extraction.reextract.tier.advanced": "Advanced (most thorough)",
		"knowledge.extraction.reextract.tier.basic": "Basic (balanced)",
		"knowledge.extraction.reextract.tier.flash": "Flash (fastest)",
		"knowledge.extraction.reextract.tier.standard": "Standard (detailed)",
		"knowledge.extraction.retry": "Retry",
		"knowledge.extraction.retryLabel": "Retry processing {name}",
		"knowledge.extraction.status.canceled": "Canceled",
		"knowledge.extraction.status.downloading": "Retrieving text",
		"knowledge.extraction.status.failed": "Failed",
		"knowledge.extraction.status.indexing": "Indexing",
		"knowledge.extraction.status.noText": "No text",
		"knowledge.extraction.status.parsing": "Extracting text",
		"knowledge.extraction.status.queued": "Queued",
		"knowledge.extraction.status.succeeded": "Ready",
		"knowledge.extraction.status.uploading": "Uploading",
		"knowledge.failedLoadMemory": "Failed to load memory profile.",
		"knowledge.failedRefreshOverview":
			"Failed to refresh the live memory overview.",
		"knowledge.failedRemoveArtifact": "Failed to remove the item.",
		"knowledge.failedUpdateKnowledgeBase":
			"Failed to update the Knowledge Base.",
		"knowledge.failedUpdateMemory": "Failed to update memory profile.",
		"knowledge.fileSize": "File size",
		"knowledge.generated": "Generated",
		"knowledge.hideAiVersion": "Hide AI version",
		"knowledge.historical": "Historical",
		"knowledge.library": "Library",
		"knowledge.memory": "Memory",
		"knowledge.name": "Name",
		"knowledge.noDocuments": "No documents",
		"knowledge.noDocumentsAvailable": "No documents available",
		"knowledge.noDocumentsMatch": "No matching documents",
		"knowledge.noDocumentsMatchHint":
			"Try a different search or remove a filter.",
		"knowledge.original": "Original",
		// The two landmark labels on the Documents table. Screen-reader only,
		// which is exactly why they were still English: nothing on screen
		// said so.
		"knowledge.bulkActionsLabel": "Bulk actions",
		"knowledge.searchDocuments": "Search documents",
		"knowledge.filter": "Filter",
		"knowledge.filterKind": "Kind",
		"knowledge.filterActive": "{count} on",
		"knowledge.filterDone": "Done",
		"knowledge.clearSearch": "Clear search",
		"knowledge.clearFilters": "Clear filters",
		"knowledge.removeFilter": "Remove filter: {filter}",
		"knowledge.projectOnly": "Only items in a project",
		"knowledge.inAProject": "In a project",
		"knowledge.showMore": "Show more",
		"knowledge.earlierResults": "Earlier results",
		"knowledge.showMoreRemaining": "{count} left",
		"knowledge.sort.date.desc": "Newest",
		"knowledge.sort.date.asc": "Oldest",
		"knowledge.sort.name.asc": "Name (A–Z)",
		"knowledge.sort.name.desc": "Name (Z–A)",
		"knowledge.sort.type.asc": "Type (A–Z)",
		"knowledge.sort.type.desc": "Type (Z–A)",
		"knowledge.sort.size.asc": "Smallest",
		"knowledge.sort.size.desc": "Largest",
		"knowledge.loadDocumentsFailed": "Couldn't update the documents.",
		"knowledge.downloadDocumentFailed": "Couldn't start the download.",
		"knowledge.deleteDocumentsFailed":
			"Couldn't delete these documents: {names}.",
		"knowledge.searchPlaceholder": "Search files",
		"sectionIndex.knowledge": "Knowledge Base sections",
		"sectionIndex.sheetTitle": "Sections",
		"knowledge.selectAll": "Select all documents on this page",
		"knowledge.selectAllCounted": "Select all ({count})",
		"knowledge.selectDocument": "Select {name}",
		"knowledge.select": "Select",
		"knowledge.selectedCount": "{count} selected",
		"knowledge.tableView": "Table",
		"knowledge.list": "List",
		"knowledge.rowMenu": "More for {name}",
		"knowledge.doneSelecting": "Done selecting",
		"knowledge.thisWeek": "This week",
		"knowledge.earlierThisMonth": "Earlier this month",
		"knowledge.open": "Open",
		"knowledge.download": "Download",
		"knowledge.menuBack": "Back",
		"knowledge.picture": "Picture",
		"knowledge.size": "Size",
		"knowledge.sortBy": "Sort",
		"knowledge.skillNote": "Skill Note",
		"knowledge.title": "Knowledge Base",
		"knowledge.type": "Type",
		"knowledge.upload": "Upload",
		// The six upload refusals the server can answer with. It sends an
		// English `error` plus an `errorKey` from this family; the client
		// renders the key when it knows it. Keys, not codes, because one
		// machine code (`upload_unsupported_type`) covers five reasons
		// (`uploadRejectedConvertImage` joined the family in the phase5-6
		// follow-up, for AVIF, which MinerU 4.0.4 permanently refuses).
		// Phase 5 P5-C, reject-copy audit: every refusal now ends with the next
		// thing to try. These two were the only ones that named a problem and
		// stopped there; `uploadRejectedArchive`, `uploadRejectedMedia`,
		// `uploadRejectedFormatNotEnabled` and `uploadDirectTextTooLarge`
		// already did and are untouched.
		// The size and interruption refusals. The upload endpoints mint these
		// three `errorKey`s and no dictionary ever defined them, so every one
		// of them fell through to the server's English sentence on all three
		// upload surfaces — the two composers and the Library banner.
		"knowledge.uploadAborted":
			"The upload of {name} was cut off before it finished. Try again; if it keeps happening, the server may be closing large uploads early.",
		"knowledge.uploadBodyTooLarge":
			"{name} is too large to send in one request — the limit is {limit}. Upload a smaller file, or ask an administrator to raise the limit.",
		"knowledge.uploadContentMismatch":
			"{name} doesn't look like a real {ext} file — its contents don't match its extension. Open it, save it again in the right format, and upload that.",
		"knowledge.uploadDirectTextTooLarge":
			"{name} is too big to read as plain text — the limit is {limit}. Split it, or save it as a PDF or DOCX and upload that.",
		// The two failures the CLIENT composes, with no server body to carry an
		// `errorKey`: a transport abort and a gateway status. Both were English
		// sentences built in `client/api/knowledge.ts`, and the gateway one was
		// operator prose about reverse proxy limits and the Node server shown
		// to an end user. The operator detail belongs in the server log, so the
		// sentence a user reads says what happened and what to do.
		"knowledge.uploadGatewayFailed":
			"The server did not finish receiving {name} ({size}) — it answered {status}. Nothing was processed. Try again; if it keeps happening, an administrator should check the upload size and timeout limits.",
		"knowledge.uploadInterrupted":
			"The upload of {name} was interrupted before it finished. Try again; if it keeps happening, an administrator should check whether large uploads are being closed early.",
		// The Library's own upload banner, which summarises a batch. It was
		// built in the page with template literals and an inline `s` plural.
		"knowledge.uploadFailedFallback": "Upload failed",
		"knowledge.uploadFailuresAll":
			"Failed to upload {count} file{count, plural, one {} other {s}}: {details}",
		"knowledge.uploadFailuresSome":
			"{count} file{count, plural, one {} other {s}} failed to upload: {details}",
		"knowledge.uploadFailuresMore": "{count} more failed.",
		"knowledge.uploadFileTooLarge":
			"{name} is larger than the upload limit of {limit}. Upload a smaller file, or ask an administrator to raise the limit.",
		"knowledge.uploadLimitTooltip":
			"Upload files — up to {limit} each. Generated reports and skill notes arrive here on their own.",
		"knowledge.uploadOrGenerateHint":
			"Upload or generate documents to see them here",
		"knowledge.uploadRejectedArchive":
			"Archives can't be opened on upload. Unpack it and upload the files inside.",
		"knowledge.uploadRejectedConvertImage":
			"{ext} images can't be read yet. Save it as PNG or JPG and upload that.",
		"knowledge.uploadRejectedFormatNotEnabled":
			"{ext} files aren't supported yet. Save it as PDF or DOCX and upload that.",
		"knowledge.uploadRejectedMedia":
			"Audio and video files can't be read yet. Upload a document or an image instead.",
		"knowledge.uploadUnsupportedType":
			"We can't read {name} — that file type isn't supported. Save it as PDF, DOCX or plain text and upload that.",
		"knowledge.uploaded": "Uploaded",
		"knowledge.uploading": "Uploading...",
		"knowledge.whatAiSees": "What Alfy read from it",
		"knowledge.whatAiSeesDescription":
			"AlfyAI reads this normalized text instead of the raw file — shown so you can verify the model understood your document correctly.",
		"memory.acrossChats": "Across chats",
		"memory.action": "Action",
		"memory.activeConstraint": "active constraint",
		"memory.actor": "Actor",
		"memory.checkpoint": "Checkpoint",
		"memory.class": "Class",
		"memory.closeMemoryManager": "Close memory manager",
		"memory.continuity": "Continuity",
		"memory.conversation": "Conversation",
		"memory.conversationMemory": "Conversation memory",
		"memory.currentProjectContext": "current project context item",
		"memory.description":
			"View and manage your stored memories, persona data, and focus continuity",
		"memory.disabledNotice":
			"Memory Profile is disabled in this deployment, so the persona memory overview is not available.",
		"memory.failedLoad": "Memory Profile failed to load.",
		"memory.focusContinuity": "Focus continuity",
		"memory.focusDescription":
			"Focus continuity combines per-chat task checkpoints with across-chat continuity groups in one background system.",
		"memory.focusModalDescription": `Inspect both per-chat task continuity and across-chat continuity groups without treating long-horizon work as a separate project UI.`,
		"memory.forget": "Forget",
		"memory.forgetAll": "Forget all",
		"memory.forgetAllConfirm":
			"Forget all persona memory items? This clears the live memory profile about you.",
		"memory.forgetAllPersonaConfirm":
			"Forget all persona memory items? This clears the live memory profile about you.",
		"memory.forgetFocusConfirm":
			"Forget this across-chat continuity group? Conversation history will stay intact.",
		"memory.forgetFocusItemConfirm":
			"Forget this across-chat continuity group? Conversation history will stay intact.",
		"memory.forgetPersonaConfirm": "Forget this persona memory item?",
		"memory.forgetPersonaItemConfirm": "Forget this persona memory item?",
		"memory.forgetSelected": "Forget selected ({count})",
		"memory.forgetTaskConfirm":
			"Forget this task continuity? The conversation can still continue, but its long-horizon checkpoints will be cleared.",
		"memory.forgetTaskItemConfirm":
			"Forget this task continuity? The conversation can still continue, but its long-horizon checkpoints will be cleared.",
		"memory.lastLiveOverview": "Last live overview",
		"memory.lastOverviewAttempt": "Last overview attempt",
		"memory.lastSeen": "Last seen",
		"memory.linkedChats": "Linked chats",
		"memory.linkedTask": "linked task",
		"memory.loading": "Loading memory profile…",
		"memory.locked": "Locked",
		"memory.manageFocus": "Manage focus continuity",
		"memory.managePersona": "Manage durable profile memories",
		"memory.managePersonaMemory": "Manage persona memory",
		"memory.manageStoredPersona": "Manage stored persona memories",
		"memory.memory": "Memory",
		"memory.noAcrossChatContinuity":
			"No across-chat continuity groups have been captured yet.",
		"memory.noCheckpointSummary": "No checkpoint summary stored yet.",
		"memory.noContinuitySummary": "No continuity summary stored yet.",
		"memory.noFocusContinuity": "No focus continuity has been captured yet.",
		"memory.noPersonaMemory": "No stored persona memory yet.",
		"memory.noStoredPersona": "No stored persona memory items yet.",
		"memory.noTaskContinuity":
			"No task-state continuity has been checkpointed yet.",
		"memory.notEnoughDurableMemory":
			"Memory Profile is enabled, but there is not enough durable persona memory yet to render a useful overview.",
		"memory.objective": "Objective",
		"memory.overview": "Memory Overview",
		"memory.personaDescription":
			"Review and forget stored persona memories in a compact table instead of scanning long card stacks.",
		"memory.personaFallbackNotice":
			"Showing a local durable-memory fallback while the live overview is unavailable.",
		"memory.personaMemory": "Persona memory",
		"memory.personaMemoryUnavailable":
			"Persona memory controls are unavailable right now.",
		"memory.personaModalDescription":
			"Review memory items in a compact table and forget individual entries without scrolling through long cards.",
		"memory.refreshOverview": "Refresh overview",
		"memory.refreshingOverview": "Refreshing…",
		"memory.salience": "Salience",
		"memory.salienceScore": "Salience {score}",
		"memory.selectAllAcrossChat": "Select all across-chat continuity items",
		"memory.selectAllPersona": "Select all persona memories",
		"memory.selectAllTask": "Select all task continuity items",
		"memory.showRaw": "Show raw memories ({count})",
		"memory.showRawMemories": "Show raw memories ({count})",
		"memory.source": "Source",
		"memory.state": "State",
		"memory.status": "Status",
		"memory.summary": "Summary",
		"memory.tasks": "Tasks",
		"memory.temporarilyUnavailable": `Durable persona memory exists, but the overview is temporarily unavailable right now. The stored profile still contains {count} durable signal{count, plural, one {} other {s}}.`,
		"memory.title": "Memory",
		"memory.tryAgain": "Try again",
		"memory.updated": "Updated",
		"memoryProfile.accept": "Accept",
		"memoryProfile.aboutYou": "About You",
		"memoryProfile.aboutYouEmpty": "No active memories about you yet.",
		"memoryProfile.autoExpiresInDays": `auto-expires in {count} day{count, plural, one {} other {s}}`,
		"memoryProfile.cancel": "Cancel",
		"memoryProfile.cancelEditing": "Cancel editing",
		"memoryProfile.cancelReviewEdit": "Cancel review edit",
		"memoryProfile.cancelSummaryEdit": "Cancel summary edit",
		"memoryProfile.close": "Close",
		"memoryProfile.closeMemoryItem": "Close memory item",
		"memoryProfile.closeNeedsReview": "Close needs review",
		"memoryProfile.constraints": "Constraints & Boundaries",
		"memoryProfile.confidenceInferred": "Inferred from conversation",
		"memoryProfile.confidenceStated": "Stated by you",
		"memoryProfile.constraintsEmpty":
			"No constraints or boundaries remembered yet.",
		"memoryProfile.conversationScope": "Conversation",
		"memoryProfile.delete": "Delete",
		"memoryProfile.deleteMemoryItem": "Delete memory item",
		"memoryProfile.deletePermanently": "Delete permanently",
		"memoryProfile.deletePermanentlyDescription":
			"Erases this memory completely. AlfyAI won't remember it at all, even if you ask.",
		"memoryProfile.documentScope": "Document",
		"memoryProfile.doNotRemember": "Do not remember",
		"memoryProfile.doNotRememberMemoryItem": "Do not remember memory item",
		"memoryProfile.doNotRememberReviewItem": "Do not remember review item",
		"memoryProfile.edit": "Edit",
		"memoryProfile.editMemoryItem": "Edit memory item",
		// A memory the projection will not let you rewrite opens read-only,
		// so its row says View rather than Edit.
		"memoryProfile.view": "View",
		"memoryProfile.viewMemoryItem": "View memory item",
		"memoryProfile.editReviewItem": "Edit review item",
		"memoryProfile.editSummary": "Edit summary",
		"memoryProfile.emptyHint":
			"AlfyAI builds these from your chats. Manage what it remembers in your",
		"memoryProfile.emptyHintLink": "memory settings",
		"memoryProfile.expiresOn": "expires {date}",
		"memoryProfile.failedLoad": "Failed to load memory profile.",
		"memoryProfile.forget": "Forget",
		"memoryProfile.forgetDescription":
			"Stops AlfyAI from bringing this up on its own, but keeps the record. You can still find it later if you change your mind.",
		"memoryProfile.globalScope": "Global",
		"memoryProfile.goals": "Goals & Ongoing Work",
		"memoryProfile.goalsEmpty":
			"No active goals or ongoing work remembered yet.",
		"memoryProfile.itemTitle": "Memory item",
		"memoryProfile.more": "+{count} more",
		"memoryProfile.moreSources": "+{count} sources",
		"memoryProfile.needsReview": "Needs Review",
		"memoryProfile.preferences": "Preferences",
		"memoryProfile.preferencesEmpty": "No preferences remembered yet.",
		"memoryProfile.processingNotice": "Updating your memory…",
		"memoryProfile.processingNoticeCount":
			"Updating your memory… {count} updates in progress",
		"memoryProfile.processingReasonDeferredIntake":
			"Reviewing new details from your recent conversations",
		"memoryProfile.processingReasonPossibleConflict":
			"Resolving a possible conflict",
		"memoryProfile.processingReasonPossibleDuplicate":
			"Merging a possible duplicate",
		"memoryProfile.processingReasonReviewGeneration":
			"Preparing your memory review",
		"memoryProfile.processingReasonProjectionReconciliation":
			"Refreshing your memory summary",
		"memoryProfile.processingReasonProfileActionReconciliation":
			"Applying a recent change",
		"memoryProfile.processingReasonFallback": "Tidying up your memory",
		"memoryProfile.processingReasonCount": "{count} items",
		"memoryProfile.processingReasonProjectHint": "for this project",
		"memoryProfile.projectScope": "Project",
		"memoryProfile.removeFraming":
			"AlfyAI will stop using this in two different ways — pick the one that fits:",
		"memoryProfile.removeThisMemory": "Remove this memory",
		"memoryProfile.removeTitle": "Remove this memory?",
		"memoryProfile.retire": "Retire",
		"memoryProfile.reviewItemGone":
			"That review item was already resolved, so the list has been refreshed.",
		"memoryProfile.retireDescription":
			"Marks this memory as no longer current. It stops shaping answers but stays in the activity log.",
		"memoryProfile.save": "Save",
		"memoryProfile.saveMemoryItem": "Save memory item",
		"memoryProfile.saveReviewItem": "Save review item",
		"memoryProfile.saveSummary": "Save summary",
		"memoryProfile.scope": "Scope",
		"memoryProfile.showMoreSources": "Show {count} more sources",
		"memoryProfile.source": "Source",
		"memoryProfile.statement": "Statement",
		"memoryProfile.summaryEmpty":
			"Nothing here yet. As we talk, a short portrait of you takes shape here — and you can read and edit it anytime.",
		"memoryProfile.summaryInfoLabel": "About this summary",
		"memoryProfile.summaryInfoTooltip":
			"This summary is what AlfyAI actually reads to personalize its replies. The cards below show the raw facts it's built from.",
		"memoryProfile.summaryPending":
			"Your portrait will appear the next time your memories are tidied up — overnight, or right after a clean-up.",
		"memoryProfile.summaryTitle": "What I remember about you",
		"memoryProfile.summaryUpdated": "Updated {time}",
		"memoryProfile.timelineEmpty": "No memory maintenance has run yet.",
		"memoryProfile.timelineFailed": "Failed",
		"memoryProfile.timelineHint":
			"Every overnight tidy-up is logged here — nothing changes without a trace.",
		"memoryProfile.timelineMergedInto": "Merged into: “{statement}”",
		"memoryProfile.timelineSupersededBy": "Superseded by: “{statement}”",
		"memoryProfile.timelineTitle": "While you were away",
		"memoryProfile.undo": "Undo",
		"memoryProfile.undoAction": "Undo this change",
		"memoryProfile.why": "Why",
		// ── everyday-screens redesign ─────────────────────────────────────
		"knowledge.noNormalisedVersion":
			"No AI-facing version exists for this file",
		"knowledge.status": "Status",
		"knowledge.statusCurrent": "Current",
		"knowledge.version": "Version",
		"memoryProfile.aboutBody":
			"AlfyAI builds this portrait from your chats and reads it before every reply. Nothing here is shared with anyone else, and you can edit or remove any line above.",
		"memoryProfile.aboutTitle": "What this is for",
		"memoryProfile.activeChip": "{count} active",
		"memoryProfile.categoryCount": "{total} remembered · showing {shown}",
		"memoryProfile.categoryFilteredCount": "{matching} of {total} match",
		"memoryProfile.categoryNoMatch":
			"Nothing in this category matches the filter.",
		"memoryProfile.clearFilter": "Clear filter",
		"memoryProfile.clearMemory": "Clear memory and knowledge…",
		"memoryProfile.collapse": "Collapse",
		"memoryProfile.collapseCategory": "Collapse {name}",
		"memoryProfile.expand": "Expand",
		"memoryProfile.expandCategory": "Expand {name}",
		"memoryProfile.eyebrow": "Memory profile",
		"memoryProfile.filterAll": "All",
		"memoryProfile.filterByCategory": "Filter memories by category",
		"memoryProfile.filterChipLabel": "{name} — {count} remembered",
		"memoryProfile.filterHint":
			"Typing filters every category at once and keeps the counts honest — a heading reads “3 of 23 match” while a filter is on.",
		"memoryProfile.filterLabel": "Filter memories",
		"memoryProfile.filterNoMatches": "No memory matches “{query}”.",
		"memoryProfile.filterPlaceholder": "Filter memories by their words",
		"memoryProfile.legendExpiry": "An expiry chip",
		"memoryProfile.legendExpiryBody":
			"It retires itself on that date unless something refers to it again.",
		"memoryProfile.legendInferred": "Hollow — AlfyAI worked it out",
		"memoryProfile.legendInferredBody":
			"Inferred from how you write or what you do. These are the ones worth checking.",
		"memoryProfile.legendScope": "A scope chip",
		"memoryProfile.legendScopeBody":
			"The memory only applies inside that project or conversation.",
		"memoryProfile.legendStated": "Filled — you said it",
		"memoryProfile.legendStatedBody":
			"Taken from something you typed, with the date.",
		"memoryProfile.legendTitle": "Reading a row",
		"memoryProfile.memorySettings": "Memory settings",
		"memoryProfile.moreNewestFirst": "{count} more, newest first",
		"memoryProfile.offAction": "Turn it on in Settings",
		"memoryProfile.offBody":
			"Alfy isn't learning from your chats and isn't using what's below. Your memories are kept.",
		"memoryProfile.offTitle": "Memory is off",
		"memoryProfile.remove": "Remove",
		"memoryProfile.showAll": "Show all {total}",
		"memoryProfile.showFewer": "Show fewer",
		"memoryProfile.showRemaining": "Show the remaining {count}",
		"memoryProfile.sourceInferred": "Worked out by AlfyAI · updated {date}",
		"memoryProfile.sourceStated": "Stated on {date}",
		"memoryProfile.sourceUpdated": "Updated {date}",
		"memoryProfile.summaryBuiltFrom":
			"This is the text AlfyAI actually reads. The {count} facts below are what it is built from.",
		"memoryProfile.timelineOpenHint":
			"Open a night to see every action it took, each with its own Undo.",
		// ── end everyday-screens redesign ─────────────────────────────────
	},
	hu: {
		"memoryReview.approvals": "Megtartott javaslatok",
		"memoryReview.afterSwitch":
			"A jóváhagyott emlékek a Memória átállítása után lesznek elérhetők a beszélgetésekben.",
		"memoryReview.keepQueued": "Arra vár, hogy a Memóriába kerüljön.",
		"memoryReview.keepFailed": "Ezt az emléket nem sikerült hozzáadni.",
		"memoryReview.keepPrepared": "Készen áll a Memória átállítására.",
		"memoryReview.keepReady": "Hozzáadva a Memóriához.",
		"memoryReview.retryKeep": "Emlék hozzáadásának újrapróbálása",
		"memoryReview.title": "Korábbi beszélgetések áttekintése",
		"memoryReview.intro":
			"Alfy a felhasználható korábbi beszélgetésekből emlékeket javasolhat. Csak azok a javaslatok kerülnek a Memóriába, amelyeket megtartasz.",
		"memoryReview.start": "Áttekintés indítása",
		"memoryReview.hide": "Áttekintés bezárása",
		"memoryReview.working": "Javaslatok előkészítése korábbi beszélgetésekből…",
		"memoryReview.pendingHelp":
			"A megtartott javaslat aktuális emlékként kerül a Memóriába. A forrás dátuma az eredeti üzenet idejét mutatja.",
		"memoryReview.held":
			"Az áttekintés szünetel. A már elérhető javaslatokat továbbra is megnyithatod.",
		"memoryReview.complete": "Az áttekintés befejeződött",
		"memoryReview.empty": "Nincs döntésre váró javaslat.",
		"memoryReview.keep": "Megtartás",
		"memoryReview.edit": "Szerkesztés és megtartás",
		"memoryReview.saveEdit": "Szerkesztett emlék megtartása",
		"memoryReview.discard": "Elvetés",
		"memoryReview.source": "Eredeti üzenet megnyitása",
		"memoryReview.error":
			"A módosítás megerősítése nem sikerült. Próbáld újra ugyanezt a döntést.",
		"memoryReview.loadError": "Az áttekintés betöltése nem sikerült.",
		"memoryReview.retry": "Újrapróbálás",
		"memoryReview.kept":
			"A döntés mentve. Az emlék a feldolgozás után kerül a Memóriába.",
		"memoryReview.discarded": "Javaslat elvetve.",
		"memoryReview.off": "Kapcsold be a Memóriát a javaslatok áttekintéséhez.",
		"memoryReview.stale":
			"Ez a javaslat már nem elérhető. Frissítsd az áttekintést az aktuális javaslatok megjelenítéséhez.",
		"memoryReview.unknownProject": "Projekt",
		"memoryNew.sourceUnavailable":
			"Ez az üzenet már nem érhető el. A beszélgetés többi részét továbbra is olvashatod.",
		"memoryNew.statusUnknown":
			"Lehet, hogy a módosításod feldolgozása még folyamatban van. Új módosítás előtt ellenőrizd az állapotát.",
		"memoryNew.checkStatus": "Állapot ellenőrzése",
		"memoryNew.identityChanged":
			"Ez az emlék átrendeződött. A piszkozatod még itt van. Térj vissza a listához, és válaszd ki a szerkesztendő emléket.",

		"memoryNew.title": "Amire Alfy emlékszik",
		"memoryNew.intro":
			"Hasznos részletek a beszélgetéseidből, egyszerűen szerkeszthetően.",
		"memoryNew.personal": "Személyes",
		"memoryNew.space": "Memória helye",
		"memoryNew.personalHelp":
			"Minden beszélgetésedben elérhető, a projektekben is.",
		"memoryNew.projectHelp":
			"Csak ebben a projektben használja. A személyes memória itt is elérhető.",
		"memoryNew.add": "Memória hozzáadása",
		"memoryNew.search": "Keresés az emlékek között",
		"memoryNew.remembered": "Megjegyezve",
		"memoryNew.empty": "Itt még nincs megjegyzett információ",
		"memoryNew.emptyHelp":
			"A beszélgetéseidben megosztott részletek automatikusan megjelenhetnek itt.",
		"memoryNew.noResults": "Nincs találat",
		"memoryNew.clearSearch": "Keresés törlése",
		"memoryNew.more": "Továbbiak",
		"memoryNew.back": "Vissza az emlékekhez",
		"memoryNew.edit": "Szerkesztés",
		"memoryNew.remove": "Eltávolítás",
		"memoryNew.cancel": "Mégse",
		"memoryNew.save": "Módosítások mentése",
		"memoryNew.statement": "Memória",
		"memoryNew.editTitle": "Memória szerkesztése",
		"memoryNew.editHelp":
			"Módosítsd a szöveget, vagy töröld azokat a részleteket, amelyeket ne jegyezzen meg.",
		"memoryNew.addHelp":
			"Írd le, mit szeretnél, hogy Alfy megjegyezzen ezen a helyen.",
		"memoryNew.savedVersion": "Mentett változat megtekintése",
		"memoryNew.conversation": "Beszélgetés",
		"memoryNew.youWrote": "Ezt írtad",
		"memoryNew.addedByYou": "Általad hozzáadva",
		"memoryNew.editedByYou": "Az emléket azóta szerkesztetted.",
		"memoryNew.unavailable": "Ez az emlék már nem érhető el.",
		"memoryNew.evidenceUnavailable": "Ez a forrás már nem érhető el.",
		"memoryNew.versions": "Korábbi változatok",
		"memoryNew.versionsHelp": "Az emlék korábbi megfogalmazása",
		"memoryNew.noLongerUsed": "Már nem használja",
		"memoryNew.removeTitle": "Eltávolítod az emléket?",
		"memoryNew.removeHelp":
			"Alfy nem fog erre emlékezni. A beszélgetéseid megmaradnak.",
		"memoryNew.removeAgain":
			"Ha később újra elmondod Alfynak, új emlék keletkezhet.",
		"memoryNew.conversationsStay": "A beszélgetéseid megmaradnak.",
		"memoryNew.loading": "Emlékek betöltése…",
		"memoryNew.off": "A memória ki van kapcsolva",
		"memoryNew.offHelp": "Ezt a Profil beállításainál módosíthatod.",
		"memoryNew.updating": "Emlékek frissítése…",
		"memoryNew.updatingHelp": "A mentett emlékeid továbbra is elérhetők.",
		"memoryNew.saving": "Módosítások mentése…",
		"memoryNew.removing": "Emlék eltávolítása…",
		"memoryNew.saved": "Emlék mentve",
		"memoryNew.removed": "Emlék eltávolítva",
		"memoryNew.loadFailed":
			"Nem sikerült betölteni az emlékeket. Próbáld újra.",
		"memoryNew.saveFailed":
			"Nem sikerült menteni a módosítást. A piszkozatod és a mentett emlék változatlan.",
		"memoryNew.removeFailed":
			"Nem sikerült eltávolítani az emléket. Alfy még használhatja.",
		"memoryNew.excluded":
			"Ezt az emléket már nem használja. A végleges törlés még folyamatban van.",
		"memoryNew.stale":
			"Ez az emlék megváltozott. Az újrapróbálás előtt nézd meg a mentett változatot.",
		"memoryNew.reviewLatest": "Legújabb változat megtekintése",
		"memoryNew.continueEditing": "Szerkesztés folytatása",
		"memoryNew.pending": "A módosításod ellenőrzése még folyamatban van.",
		"memoryNew.backgroundFailed":
			"Nem sikerült frissíteni az emlékeket. A legutóbbi mentett emlékek továbbra is elérhetők.",
		"memoryNew.preparing": "Az új memória előkészítés alatt áll",
		"memoryNew.preparingHelp": "A korábbi emlékeid még nincsenek importálva.",
		"memoryNew.legacy": "Ez a fiók még a korábbi memóriát használja",
		"memoryNew.legacyHelp":
			"Az új memóriaoldal akkor nyílik meg, miután ezt a fiókot átmozgatják.",
		"memoryNew.keptOut": "Ez a fiók ki van zárva az új memóriából",
		"memoryNew.keptOutHelp":
			"A korábbi memóriát használja. Az új memóriaoldal ezen a fiókon csak olvasható.",
		"memoryNew.unknownDate": "A dátum nem érhető el",
		"memoryNew.project": "Projekt",
		"memoryNew.sourceCount": "{count} forrás",

		// A témák szerinti nézet (Memória 3. rész, C elrendezés).
		"memorySubjects.subject.about_you": "Rólad",
		"memorySubjects.subject.home_family": "Otthon és család",
		"memorySubjects.subject.work_study": "Munka és tanulás",
		"memorySubjects.subject.health": "Egészség",
		"memorySubjects.subject.projects": "Projektek",
		"memorySubjects.subject.interests": "Érdeklődés",
		"memorySubjects.subject.other": "Egyéb",
		"memorySubjects.subject.goals_decisions": "Célok és döntések",
		"memorySubjects.subject.people": "Emberek",
		"memorySubjects.subject.facts_figures": "Tények és számok",
		"memorySubjects.subject.plans_status": "Tervek és állapot",
		"memorySubjects.subjects": "Témák",
		"memorySubjects.add": "Hozzáadás",
		"memorySubjects.search": "Keresés a Memóriában",
		"memorySubjects.back": "Memória",
		"memorySubjects.backLabel": "Vissza a Memória oldalra",
		"memorySubjects.entryCount": "{count} bejegyzés",
		"memorySubjects.active": "aktív",
		"memorySubjects.quiet": "{weeks} hete csendes",
		"memorySubjects.earlier": "Korábbiak",
		"memorySubjects.earlierIn": "Korábbiak: {subject}",
		"memorySubjects.earlierState": "Korábban: {text} · {when} idején",
		"memorySubjects.earlierStateUndated": "Korábban: {text}",
		"memorySubjects.lastMentioned": "Utoljára említve: {when}",
		"memorySubjects.today": "ma",
		"memorySubjects.yesterday": "tegnap",
		"memorySubjects.daysAgo": "{count} napja",
		"memorySubjects.nothingCurrent": "Itt most nincs aktuális bejegyzés.",
		"memorySubjects.overviewPersonal": "Áttekintés rólad",
		"memorySubjects.overviewProject": "A projekt áttekintése",
		"memorySubjects.overviewHint": "Megnyitáskor készül",
		"memorySubjects.writing": "Készül az áttekintésed…",
		"memorySubjects.writingFrom": "{count} aktuális bejegyzésedből.",
		"memorySubjects.writtenNow":
			"Most készült {count} aktuális bejegyzésedből. Ha változik a Memóriád, újra elkészül, és sosem kerül a beszélgetésekbe.",
		"memorySubjects.writtenNowRecent":
			"Most készült, {total} bejegyzésedből a legutóbbi {count} alapján. Ha változik a Memóriád, újra elkészül, és sosem kerül a beszélgetésekbe.",
		"memorySubjects.writtenEarlier":
			"{count} aktuális bejegyzésedből készült ({when}). Ha változik a Memóriád, újra elkészül, és sosem kerül a beszélgetésekbe.",
		"memorySubjects.writtenEarlierRecent":
			"{total} bejegyzésedből a legutóbbi {count} alapján készült ({when}). Ha változik a Memóriád, újra elkészül, és sosem kerül a beszélgetésekbe.",
		"memorySubjects.rewrite": "Újraírás",
		"memorySubjects.done": "Kész",
		"memorySubjects.tryAgain": "Újrapróbálom",
		"memorySubjects.overviewFailed":
			"Nem sikerült megírni az áttekintést. Próbáld újra.",
		"memorySubjects.overviewChanged":
			"Írás közben változott a Memóriád. Próbáld újra.",

		"filePreview.close": "Fájlelőnézet bezárása",
		"filePreview.download": "{filename} letöltése",
		"fileHistory.compareSummary":
			"Módosult {changed} · Hozzáadva {added} · Eltávolítva {removed}",
		"fileHistory.count": "{count} változat",
		"fileHistory.loading": "A fájl előzményeinek betöltése…",
		"fileHistory.loadingComparison": "Az összehasonlítás betöltése…",
		"fileHistory.compare": "Összehasonlítás a mostanival",
		"fileHistory.restore": "Visszaállítás",
		"fileHistory.restoreThis": "Változat visszaállítása",
		"fileHistory.restored":
			"A(z) {from}. változat visszaállítva {n}. változatként. Minden korábbi változat megmaradt.",
		"fileHistory.restoredFrom": "Visszaállítva a(z) {n}. változatból",
		"fileHistory.openCurrent": "A jelenlegi változat megnyitása",
		"fileHistory.restoreExplanation":
			"A visszaállítással ez lesz a jelenlegi változat, és minden korábbi változat megmarad.",
		"fileHistory.loadFailed": "Nem sikerült betölteni a fájl előzményeit.",
		"fileHistory.restoreFailed":
			"Nem sikerült visszaállítani ezt a változatot. Próbáld újra.",
		"fileHistory.conflict":
			"A jelenlegi változat megváltozott. Válassz egy visszaállítandó változatot.",
		"filePreview.couldntOpen": "Nem sikerült megnyitni a fájlt.",
		"filePreview.downloadInstead": "Inkább letöltöm",
		"filePreview.fitWidth": "Szélességhez igazítás",
		"filePreview.options": "Fájlbeállítások",
		"filePreview.renameFile": "Fájl átnevezése",
		"filePreview.displayName": "Megjelenített név",
		"filePreview.renameFailed": "Nem sikerült átnevezni a fájlt.",
		"filePreview.addToProject": "Hozzáadás projekthez",
		"filePreview.loadingProjects": "Projektek betöltése…",
		"filePreview.noProjects": "Még nincsenek projektek",
		"filePreview.projectsFailed": "Nem sikerült betölteni a projekteket.",
		"filePreview.projectLinked": "A fájl hozzáadva a projekthez.",
		"filePreview.projectLinkFailed":
			"Nem sikerült hozzáadni a fájlt a projekthez.",
		"filePreview.loading": "Előnézet betöltése...",
		"filePreview.pageInfo": "{current}. oldal / {total}",
		"filePreview.pdfPagesRegion": "PDF-oldalak",
		"filePreview.resetZoom": "Nagyítás visszaállítása",
		"filePreview.retry": "Újrapróbálom",
		"filePreview.title": "Fájlelőnézet",
		"filePreview.zoomIn": "Nagyítás",
		"filePreview.zoomOut": "Kicsinyítés",
		"knowledge.actions": "Műveletek",
		"knowledge.aiVersionLoading": "AI-nak szánt verzió betöltése...",
		"knowledge.aiVersionLoadFailed":
			"Nem sikerült betölteni az AI-nak szánt verziót",
		"knowledge.aiVersionNoContent": "Nincs elérhető AI-nak szánt tartalom",
		"knowledge.browseManage":
			"Böngészd és kezeld a feltöltött és generált dokumentumaidat",

		"knowledge.confirmAction": "Művelet megerősítése",
		"knowledge.date": "Dátum",
		"knowledge.deleteConfirm": "Biztosan törlöd a dokumentumot?",
		"knowledge.deleteDocument": "Dokumentum törlése",
		"knowledge.deleteDocumentQuestion":
			"Eltávolítod a(z) „{name}” dokumentumot a Tudásbázisból?",
		"knowledge.deleteDocumentQuestionUnnamed":
			"Eltávolítod ezt a dokumentumot a Tudásbázisból?",
		"knowledge.deleteDocuments": "Dokumentumok törlése",
		"knowledge.deleteDocumentsQuestion":
			"Törlöd a kijelölt {count} dokumentumot? Ez nem vonható vissza.",
		"knowledge.deleteSelected": "Kijelöltek törlése",
		"knowledge.description":
			"Tartós dokumentumok és egy élő memórianézet arról, amit a rendszer jelenleg tud rólad.",
		"knowledge.documentType": "Dokumentum típus",
		"knowledge.documents": "Dokumentumok",
		"knowledge.documents.filter.document": "Dokumentumok",
		"knowledge.documents.filter.canvas": "Táblák",
		"knowledge.documents.filter.app": "Alkalmazások",
		"knowledge.documents.filter.slides": "Diasorok",
		"knowledge.documents.filter.image": "Képek",
		"knowledge.documents.filter.video": "Videók",
		"knowledge.documents.filter.uploaded": "Fájlok",
		"knowledge.documents.filter.optionA11y": "Szűrő: {label}, {count} elem",
		"knowledge.documents.fileFamily.groupLabel": "Fájltípus",
		"knowledge.documents.fileFamily.all": "Minden fájl",
		"knowledge.documents.fileFamily.pdf": "PDF",
		"knowledge.documents.fileFamily.word": "Word",
		"knowledge.documents.fileFamily.spreadsheet": "Táblázatok",
		"knowledge.documents.fileFamily.presentation": "Prezentációk",
		"knowledge.documents.fileFamily.image": "Képek",
		"knowledge.documents.fileFamily.textMarkdown": "Szöveg és Markdown",
		"knowledge.documents.fileFamily.other": "Egyéb",
		"knowledge.dropFileTooLarge":
			"Néhány fájl nagyobb, mint {limit}, és ki lett hagyva.",
		"knowledge.dropFiles":
			"Húzd ide a fájlokat feltöltéshez (max. {max} MB/fájl)",
		"knowledge.dropNoValidFiles":
			"Ezek a fájlok nem támogatott típusúak. Mentsd el őket PDF-, DOCX- vagy egyszerű szöveges formátumban, és azokat töltsd fel.",
		"knowledge.extraction.actionFailed":
			"A műveletet nem sikerült végrehajtani. Próbáld újra.",
		"knowledge.extraction.attempt": "{max} próbálkozásból a(z) {current}.",
		"knowledge.extraction.busy": "Folyamatban...",
		"knowledge.extraction.cancel": "Megszakítás",
		"knowledge.extraction.cancelLabel":
			"A(z) {name} feldolgozásának megszakítása",
		"knowledge.extraction.error.auth_failed":
			"A dokumentumolvasó elutasította a beállított hitelesítő adatokat. Kérd meg az adminisztrátort, hogy ellenőrizze az API-kulcsot.",
		"knowledge.extraction.error.backend_misconfigured":
			"A beállított dokumentumolvasó nem MinerU 4 kiszolgáló. Kérd meg az adminisztrátort, hogy ellenőrizze a címet, majd próbáld újra.",
		"knowledge.extraction.error.canceled": "A feldolgozás meg lett szakítva.",
		"knowledge.extraction.error.document_unreadable":
			"Ez a fájl sérültnek vagy jelszóval védettnek tűnik, ezért nem sikerült beolvasni. Mentsd vagy exportáld újra (jelszó nélkül), és azt a példányt töltsd fel.",
		"knowledge.extraction.error.empty_result":
			"Ebben a fájlban nem található olvasható szöveg.",
		"knowledge.extraction.error.imageNoText": "Ezen a képen nincs szöveg.",
		"knowledge.extraction.error.image_too_large":
			"Ez a fotó nagyobb 100 megapixelnél, ezért nem sikerült beolvasni. Ments el belőle egy kisebb példányt, és azt töltsd fel.",
		"knowledge.extraction.error.internal":
			"Hiba történt a dokumentum feldolgozása közben.",
		"knowledge.extraction.error.job_failed":
			"A dokumentumolvasó nem tudta feldolgozni ezt a fájlt.",
		"knowledge.extraction.error.legacy_unknown":
			"Ez a dokumentum még a feldolgozás követése előtt került be, ezért az olvasható szövege ismeretlen. Az Újra gombbal most beolvasható.",
		"knowledge.extraction.error.max_attempts":
			"A dokumentum beolvasása több próbálkozás után sem sikerült.",
		"knowledge.extraction.error.protocol":
			"A dokumentumolvasó váratlan választ küldött.",
		"knowledge.extraction.error.rate_limited":
			"A dokumentumolvasó túlterhelt. Hamarosan újrapróbáljuk.",
		"knowledge.extraction.error.stale_worker":
			"A feldolgozás félbeszakadt, hamarosan újraindul.",
		"knowledge.extraction.error.tier_unavailable":
			"Ez a kinyerési szint nincs engedélyezve. Kérd meg az adminisztrátort, hogy kapcsolja be.",
		"knowledge.extraction.error.timeout":
			"A dokumentum beolvasása túllépte az időkorlátot.",
		"knowledge.extraction.error.too_large":
			"Ez a fájl túl nagy a beolvasáshoz. Tölts fel egy kisebb változatot.",
		"knowledge.extraction.error.unavailable":
			"A dokumentumolvasó nem érhető el. Próbáld újra kicsit később.",
		"knowledge.extraction.error.unsupported_type":
			"A dokumentumolvasó nem tudja beolvasni ezt a fájltípust. Alakítsd át PDF-fé, és azt töltsd fel.",
		"knowledge.extraction.inProgressTooltip":
			"Ez a dokumentum még feldolgozás alatt áll, ezért még nem nyitható meg.",
		"knowledge.extraction.status.waitingForBackend":
			"A dokumentumszolgáltatás jelenleg nem érhető el. Tovább próbálkozunk.",
		"knowledge.extraction.reextract.action": "Újrafeldolgozás",
		"knowledge.extraction.reextract.current": "Jelenlegi",
		"knowledge.extraction.reextract.empty":
			"Jelenleg nincs elérhető feldolgozási minőség.",
		"knowledge.extraction.reextract.error.reextract_limit":
			"Túl sok újrafeldolgozás fut egyszerre. Várd meg, amíg az egyik befejeződik, majd próbáld újra.",
		"knowledge.extraction.reextract.error.tier_not_higher":
			"Ezt a dokumentumot már ilyen vagy jobb minőségben feldolgoztuk. Válassz magasabbat.",
		"knowledge.extraction.reextract.failed":
			"Az újrafeldolgozás nem indítható el. Próbáld meg újra.",
		"knowledge.extraction.reextract.label":
			"A(z) {name} újrafeldolgozása más minőségben",
		"knowledge.extraction.reextract.loading": "Minőségek betöltése...",
		"knowledge.extraction.reextract.menuLabel": "Feldolgozási minőség",
		"knowledge.extraction.reextract.queued":
			"{name}: újrafeldolgozás sorba állítva ({tier}).",
		"knowledge.extraction.reextract.tier.advanced": "Haladó (legalaposabb)",
		"knowledge.extraction.reextract.tier.basic": "Alap (kiegyensúlyozott)",
		"knowledge.extraction.reextract.tier.flash": "Flash (leggyorsabb)",
		"knowledge.extraction.reextract.tier.standard": "Normál (részletes)",
		"knowledge.extraction.retry": "Újra",
		"knowledge.extraction.retryLabel": "A(z) {name} feldolgozása újra",
		"knowledge.extraction.status.canceled": "Megszakítva",
		"knowledge.extraction.status.downloading": "Szöveg letöltése",
		"knowledge.extraction.status.failed": "Sikertelen",
		"knowledge.extraction.status.indexing": "Indexelés",
		"knowledge.extraction.status.noText": "Nincs szöveg",
		"knowledge.extraction.status.parsing": "Szövegkinyerés",
		"knowledge.extraction.status.queued": "Sorban áll",
		"knowledge.extraction.status.succeeded": "Kész",
		"knowledge.extraction.status.uploading": "Feltöltés",
		"knowledge.failedLoadMemory": "Nem sikerült betölteni a memóriaprofilt.",
		"knowledge.failedRefreshOverview":
			"Nem sikerült frissíteni az élő memóriaáttekintést.",
		"knowledge.failedRemoveArtifact": "Nem sikerült eltávolítani az elemet.",
		"knowledge.failedUpdateKnowledgeBase":
			"Nem sikerült frissíteni a tudásbázist.",
		"knowledge.failedUpdateMemory": "Nem sikerült frissíteni a memóriaprofilt.",
		"knowledge.fileSize": "Fájlméret",
		"knowledge.generated": "Generált",
		"knowledge.hideAiVersion": "AI verzió elrejtése",
		"knowledge.historical": "Korábbi",
		"knowledge.library": "Könyvtár",
		"knowledge.memory": "Memória",
		"knowledge.name": "Név",
		"knowledge.noDocuments": "Nincsenek dokumentumok",
		"knowledge.noDocumentsAvailable": "Nincsenek elérhető dokumentumok",
		"knowledge.noDocumentsMatch": "Nincs találat",
		"knowledge.noDocumentsMatchHint":
			"Keress másra, vagy távolíts el egy szűrőt.",
		"knowledge.original": "Eredeti",
		"knowledge.bulkActionsLabel": "Tömeges műveletek",
		"knowledge.searchDocuments": "Dokumentumok keresése",
		"knowledge.filter": "Szűrő",
		"knowledge.filterKind": "Típus",
		"knowledge.filterActive": "{count} aktív",
		"knowledge.filterDone": "Kész",
		"knowledge.clearSearch": "Keresés törlése",
		"knowledge.clearFilters": "Szűrők törlése",
		"knowledge.removeFilter": "Szűrő eltávolítása: {filter}",
		"knowledge.projectOnly": "Csak projektek elemei",
		"knowledge.inAProject": "Projektben",
		"knowledge.showMore": "Továbbiak",
		"knowledge.earlierResults": "Korábbi találatok",
		"knowledge.showMoreRemaining": "Még {count}",
		"knowledge.sort.date.desc": "Legújabb elöl",
		"knowledge.sort.date.asc": "Legrégebbi elöl",
		"knowledge.sort.name.asc": "Név (A–Z)",
		"knowledge.sort.name.desc": "Név (Z–A)",
		"knowledge.sort.type.asc": "Típus (A–Z)",
		"knowledge.sort.type.desc": "Típus (Z–A)",
		"knowledge.sort.size.asc": "Legkisebb elöl",
		"knowledge.sort.size.desc": "Legnagyobb elöl",
		"knowledge.loadDocumentsFailed": "A dokumentumok frissítése nem sikerült.",
		"knowledge.downloadDocumentFailed": "A letöltés nem indult el.",
		"knowledge.deleteDocumentsFailed":
			"A következő dokumentumok törlése nem sikerült: {names}.",
		"knowledge.searchPlaceholder": "Fájlkeresés",
		"sectionIndex.knowledge": "Tudásbázis szakaszai",
		"sectionIndex.sheetTitle": "Szakaszok",
		"knowledge.selectAll": "Minden dokumentum kijelölése ezen az oldalon",
		"knowledge.selectAllCounted": "Összes kijelölése ({count})",
		"knowledge.selectDocument": "{name} kijelölése",
		"knowledge.select": "Kijelölés",
		"knowledge.selectedCount": "{count} kijelölve",
		"knowledge.tableView": "Táblázat",
		"knowledge.list": "Lista",
		"knowledge.rowMenu": "További műveletek ehhez: {name}",
		"knowledge.doneSelecting": "Kijelölés befejezése",
		"knowledge.thisWeek": "Ezen a héten",
		"knowledge.earlierThisMonth": "A hónap korábbi részében",
		"knowledge.open": "Megnyitás",
		"knowledge.download": "Letöltés",
		"knowledge.menuBack": "Vissza",
		"knowledge.picture": "Kép",
		"knowledge.size": "Méret",
		"knowledge.sortBy": "Rendezés",
		"knowledge.skillNote": "Készségjegyzet",
		"knowledge.title": "Tudásbázis",
		"knowledge.type": "Típus",
		"knowledge.upload": "Feltöltés",
		"knowledge.uploadAborted":
			"A(z) {name} feltöltése félbeszakadt, mielőtt befejeződött volna. Próbáld újra; ha ismétlődik, elképzelhető, hogy a szerver idő előtt lezárja a nagy feltöltéseket.",
		"knowledge.uploadBodyTooLarge":
			"A(z) {name} túl nagy ahhoz, hogy egyetlen kérésben elküldjük — a korlát {limit}. Tölts fel kisebb fájlt, vagy kérd meg az adminisztrátort, hogy emelje meg a korlátot.",
		"knowledge.uploadContentMismatch":
			"A(z) {name} nem valódi {ext} fájlnak tűnik — a tartalma nem illik a kiterjesztéséhez. Nyisd meg, mentsd el újra a megfelelő formátumban, és azt töltsd fel.",
		"knowledge.uploadDirectTextTooLarge":
			"A(z) {name} túl nagy ahhoz, hogy egyszerű szövegként olvassuk be — a korlát {limit}. Bontsd szét, vagy mentsd PDF- vagy DOCX-formátumban, és azt töltsd fel.",
		"knowledge.uploadGatewayFailed":
			"A szerver nem kapta meg teljesen a(z) {name} fájlt ({size}) — {status} hibakóddal válaszolt. Semmi nem dolgozódott fel. Próbáld újra; ha ismétlődik, az adminisztrátor ellenőrizze a feltöltési méret- és időkorlátokat.",
		"knowledge.uploadInterrupted":
			"A(z) {name} feltöltése félbeszakadt, mielőtt befejeződött volna. Próbáld újra; ha ismétlődik, az adminisztrátor ellenőrizze, hogy nem zárulnak-e le idő előtt a nagy feltöltések.",
		// Magyarul a számnév után egyes szám áll, így a `{count, plural, ...}`
		// szerkezet itt elmarad.
		"knowledge.uploadFailedFallback": "A feltöltés nem sikerült",
		"knowledge.uploadFailuresAll":
			"Mind a(z) {count} fájl feltöltése sikertelen: {details}",
		"knowledge.uploadFailuresSome":
			"{count} fájl feltöltése sikertelen: {details}",
		"knowledge.uploadFailuresMore": "További {count} fájl hibára futott.",
		"knowledge.uploadFileTooLarge":
			"A(z) {name} meghaladja a feltöltési korlátot, ami {limit}. Tölts fel kisebb fájlt, vagy kérd meg az adminisztrátort, hogy emelje meg a korlátot.",
		"knowledge.uploadLimitTooltip":
			"Fájlok feltöltése — egyenként legfeljebb {limit}. A létrehozott jelentések és készségjegyzetek maguktól kerülnek ide.",
		"knowledge.uploadOrGenerateHint":
			"Tölts fel vagy generálj dokumentumokat, hogy itt lásd őket",
		"knowledge.uploadRejectedArchive":
			"Az archívumokat feltöltéskor nem tudjuk kibontani. Csomagold ki, és töltsd fel a benne lévő fájlokat.",
		"knowledge.uploadRejectedConvertImage":
			"A(z) {ext} képeket még nem tudjuk olvasni. Mentsd el PNG- vagy JPG-formátumban, és azt töltsd fel.",
		"knowledge.uploadRejectedFormatNotEnabled":
			"A(z) {ext} fájlokat még nem támogatjuk. Mentsd el PDF- vagy DOCX-formátumban, és azt töltsd fel.",
		"knowledge.uploadRejectedMedia":
			"Hang- és videofájlokat még nem tudunk olvasni. Tölts fel helyette dokumentumot vagy képet.",
		"knowledge.uploadUnsupportedType":
			"A(z) {name} fájlt nem tudjuk olvasni — ez a fájltípus nem támogatott. Mentsd el PDF-, DOCX- vagy egyszerű szöveges formátumban, és azt töltsd fel.",
		"knowledge.uploaded": "Feltöltött",
		"knowledge.uploading": "Feltöltés...",
		"knowledge.whatAiSees": "Amit Alfy kiolvasott belőle",
		"knowledge.whatAiSeesDescription":
			"Az AlfyAI ezt a normalizált szöveget olvassa a nyers fájl helyett — azért jelenik meg, hogy ellenőrizhesd, a modell helyesen értette-e a dokumentumodat.",
		"memory.acrossChats": "Beszélgetések között",
		"memory.action": "Művelet",
		"memory.activeConstraint": "aktív korlát",
		"memory.actor": "Szereplő",
		"memory.checkpoint": "Ellenőrzőpont",
		"memory.class": "Osztály",
		"memory.closeMemoryManager": "Memóriakezelő bezárása",
		"memory.continuity": "Folytonosság",
		"memory.conversation": "Beszélgetés",
		"memory.conversationMemory": "Beszélgetési emlék",
		"memory.currentProjectContext": "aktuális projektkontextus-elem",
		"memory.description":
			"Nézd meg és kezeld a tárolt emlékeidet, személyiségadataidat és fókuszfolytonosságodat",
		"memory.disabledNotice":
			"A Memóriaprofil le van tiltva ebben a telepítésben, ezért a személyiségmemória áttekintése nem elérhető.",
		"memory.failedLoad": "A memóriaprofil betöltése sikertelen.",
		"memory.focusContinuity": "Fókuszfolytonosság",
		"memory.focusDescription": `A fókuszfolytonosság egy háttérrendszerben egyesíti a beszélgetésenkénti feladat-ellenőrzőpontokat és a beszélgetések közötti folytonossági csoportokat.`,
		"memory.focusModalDescription": `Vizsgáld meg a beszélgetésenkénti feladatfolytonosságot és a beszélgetések közötti folytonossági csoportokat anélkül, hogy a hosszú távú munkát külön projektkezelőnek tekintenéd.`,
		"memory.forget": "Törlés",
		"memory.forgetAll": "Összes törlése",
		"memory.forgetAllConfirm":
			"Törlöd az összes személyiségemléket? Ez kiüríti rólad az élő memóriaprofilt.",
		"memory.forgetAllPersonaConfirm":
			"Törlöd az összes személyiségemléket? Ez kiüríti rólad az élő memóriaprofilt.",
		"memory.forgetFocusConfirm":
			"Törlöd ezt a beszélgetések közötti folytonosságot? A beszélgetéstörténet érintetlen marad.",
		"memory.forgetFocusItemConfirm":
			"Törlöd ezt a beszélgetések közötti folytonosságot? A beszélgetéstörténet érintetlen marad.",
		"memory.forgetPersonaConfirm": "Törlöd ezt a személyiségemléket?",
		"memory.forgetPersonaItemConfirm": "Törlöd ezt a személyiségemléket?",
		"memory.forgetSelected": "Kijelöltek törlése ({count})",
		"memory.forgetTaskConfirm":
			"Törlöd ezt a feladatfolytonosságot? A beszélgetés folytatódhat, de a hosszú távú ellenőrzőpontok törlődnek.",
		"memory.forgetTaskItemConfirm":
			"Törlöd ezt a feladatfolytonosságot? A beszélgetés folytatódhat, de a hosszú távú ellenőrzőpontok törlődnek.",
		"memory.lastLiveOverview": "Utolsó élő áttekintés",
		"memory.lastOverviewAttempt": "Utolsó áttekintési kísérlet",
		"memory.lastSeen": "Utoljára látott",
		"memory.linkedChats": "Kapcsolt beszélgetések",
		"memory.linkedTask": "kapcsolt feladat",
		"memory.loading": "Memóriaprofil betöltése…",
		"memory.locked": "Zárolt",
		"memory.manageFocus": "Fókuszfolytonosság kezelése",
		"memory.managePersona": "Tartós profil-emlékek kezelése",
		"memory.managePersonaMemory": "Személyiségmemória kezelése",
		"memory.manageStoredPersona": "Tárolt személyiségemlékek kezelése",
		"memory.memory": "Emlék",
		"memory.noAcrossChatContinuity":
			"Még nincs rögzített beszélgetések közötti folytonosság.",
		"memory.noCheckpointSummary":
			"Még nincs tárolt ellenőrzőpont-összefoglaló.",
		"memory.noContinuitySummary":
			"Még nincs tárolt folytonossági összefoglaló.",
		"memory.noFocusContinuity": "Még nincs rögzített fókuszfolytonosság.",
		"memory.noPersonaMemory": "Még nincsenek tárolt személyiségemlékek.",
		"memory.noStoredPersona": "Még nincsenek tárolt személyiségemlékek.",
		"memory.noTaskContinuity": "Még nincs ellenőrzött feladatfolytonosság.",
		"memory.notEnoughDurableMemory":
			"A Memóriaprofil engedélyezve van, de még nincs elég tartós személyiségmemória egy hasznos áttekintéshez.",
		"memory.objective": "Célkitűzés",
		"memory.overview": "Memóriaáttekintés",
		"memory.personaDescription":
			"Tekintsd át és töröld a tárolt személyiségemlékeket egy kompakt táblázatban, hosszú kártyalisták böngészése nélkül.",
		"memory.personaFallbackNotice":
			"Helyi tartós memória látható tartalékként, amíg az élő áttekintés nem elérhető.",
		"memory.personaMemory": "Személyiségmemória",
		"memory.personaMemoryUnavailable":
			"A személyiségemlékek kezelése jelenleg nem érhető el.",
		"memory.personaModalDescription":
			"Tekintsd át az emlékelemeket egy kompakt táblázatban, és töröld az egyes bejegyzéseket hosszú kártyák görgetése nélkül.",
		"memory.refreshOverview": "Áttekintés frissítése",
		"memory.refreshingOverview": "Frissítés…",
		"memory.salience": "Fontosság",
		"memory.salienceScore": "Fontosság {score}",
		"memory.selectAllAcrossChat":
			"A beszélgetések közötti összes folytonossági elem kijelölése",
		"memory.selectAllPersona": "Minden személyiség-emlék kijelölése",
		"memory.selectAllTask": "Minden feladat-folytonossági elem kijelölése",
		"memory.showRaw": "Nyers emlékek megjelenítése ({count})",
		"memory.showRawMemories": "Nyers emlékek megjelenítése ({count})",
		"memory.source": "Forrás",
		"memory.state": "Állapot",
		"memory.status": "Állapot",
		"memory.summary": "Összefoglaló",
		"memory.tasks": "Feladatok",
		"memory.temporarilyUnavailable": `Van tartós személyiségmemória, de az áttekintés jelenleg nem elérhető. A tárolt profil továbbra is {count} tartós jelet tartalmaz.`,
		"memory.title": "Memória",
		"memory.tryAgain": "Próbáld újra",
		"memory.updated": "Frissítve",
		"memoryProfile.accept": "Elfogadás",
		"memoryProfile.aboutYou": "Rólad",
		"memoryProfile.aboutYouEmpty": "Még nincs aktív emlék rólad.",
		"memoryProfile.autoExpiresInDays": "automatikusan lejár {count} nap múlva",
		"memoryProfile.cancel": "Mégse",
		"memoryProfile.cancelEditing": "Szerkesztés megszakítása",
		"memoryProfile.cancelReviewEdit":
			"Felülvizsgálati szerkesztés megszakítása",
		"memoryProfile.cancelSummaryEdit":
			"Összefoglaló szerkesztésének megszakítása",
		"memoryProfile.close": "Bezárás",
		"memoryProfile.closeMemoryItem": "Memóriaelem bezárása",
		"memoryProfile.closeNeedsReview": "Felülvizsgálat bezárása",
		"memoryProfile.confidenceInferred": "Beszélgetésből következtetve",
		"memoryProfile.confidenceStated": "Tőled származik",
		"memoryProfile.constraints": "Korlátok és határok",
		"memoryProfile.constraintsEmpty":
			"Még nincsenek megjegyzett korlátok vagy határok.",
		"memoryProfile.conversationScope": "Beszélgetés",
		"memoryProfile.delete": "Törlés",
		"memoryProfile.deleteMemoryItem": "Memóriaelem törlése",
		"memoryProfile.deletePermanently": "Végleges törlés",
		"memoryProfile.deletePermanentlyDescription":
			"Véglegesen törli ezt az emléket. Az AlfyAI egyáltalán nem fog emlékezni rá, még ha rákérdezel is.",
		"memoryProfile.documentScope": "Dokumentum",
		"memoryProfile.doNotRemember": "Ne jegyezze meg",
		"memoryProfile.doNotRememberMemoryItem":
			"Ne jegyezze meg ezt a memóriaelemet",
		"memoryProfile.doNotRememberReviewItem":
			"Ne jegyezze meg ezt a felülvizsgálati elemet",
		"memoryProfile.edit": "Szerkesztés",
		"memoryProfile.editMemoryItem": "Memóriaelem szerkesztése",
		"memoryProfile.view": "Megtekintés",
		"memoryProfile.viewMemoryItem": "Memóriaelem megtekintése",
		"memoryProfile.editReviewItem": "Felülvizsgálati elem szerkesztése",
		"memoryProfile.editSummary": "Összefoglaló szerkesztése",
		"memoryProfile.emptyHint":
			"Az AlfyAI a beszélgetéseidből építi ezeket. Azt, hogy mire emlékezzen, itt kezelheted:",
		"memoryProfile.emptyHintLink": "memóriabeállítások",
		"memoryProfile.expiresOn": "lejár: {date}",
		"memoryProfile.failedLoad": "Nem sikerült betölteni a memóriaprofilt.",
		"memoryProfile.forget": "Felejtse el",
		"memoryProfile.forgetDescription":
			"Az AlfyAI nem hozza fel ezt többé magától, de megőrzi a bejegyzést. Később még megtalálhatod, ha meggondolod magad.",
		"memoryProfile.globalScope": "Globális",
		"memoryProfile.goals": "Célok és folyamatban lévő munka",
		"memoryProfile.goalsEmpty":
			"Még nincsenek aktív célok vagy folyamatban lévő munkák megjegyezve.",
		"memoryProfile.itemTitle": "Memóriaelem",
		"memoryProfile.more": "+{count} további",
		"memoryProfile.moreSources": "+{count} forrás",
		"memoryProfile.needsReview": "Felülvizsgálatra vár",
		"memoryProfile.preferences": "Preferenciák",
		"memoryProfile.preferencesEmpty": "Még nincsenek megjegyzett preferenciák.",
		"memoryProfile.processingNotice": "A memóriád frissítése…",
		"memoryProfile.processingNoticeCount":
			"A memóriád frissítése… {count} frissítés folyamatban",
		"memoryProfile.processingReasonDeferredIntake":
			"Új részletek áttekintése a legutóbbi beszélgetésekből",
		"memoryProfile.processingReasonPossibleConflict":
			"Egy lehetséges ellentmondás feloldása",
		"memoryProfile.processingReasonPossibleDuplicate":
			"Egy lehetséges duplikátum összevonása",
		"memoryProfile.processingReasonReviewGeneration":
			"A memória-áttekintésed előkészítése",
		"memoryProfile.processingReasonProjectionReconciliation":
			"A memória-összefoglalód frissítése",
		"memoryProfile.processingReasonProfileActionReconciliation":
			"Egy nemrég végrehajtott módosítás alkalmazása",
		"memoryProfile.processingReasonFallback": "A memóriád rendbetétele",
		"memoryProfile.processingReasonCount": "{count} elem",
		"memoryProfile.processingReasonProjectHint": "ehhez a projekthez",
		"memoryProfile.projectScope": "Projekt",
		"memoryProfile.removeFraming":
			"Az AlfyAI kétféleképpen hagyhatja abba a használatát — válaszd a megfelelőt:",
		"memoryProfile.removeThisMemory": "Emlék eltávolítása",
		"memoryProfile.removeTitle": "Eltávolítod ezt az emléket?",
		"memoryProfile.retire": "Archiválás",
		"memoryProfile.reviewItemGone":
			"Ezt a felülvizsgálati elemet már lezártuk, ezért frissítettük a listát.",
		"memoryProfile.retireDescription":
			"Már nem aktuálisként jelöli meg ezt az emléket. Nem alakítja többé a válaszokat, de megmarad a tevékenységnaplóban.",
		"memoryProfile.save": "Mentés",
		"memoryProfile.saveMemoryItem": "Memóriaelem mentése",
		"memoryProfile.saveReviewItem": "Felülvizsgálati elem mentése",
		"memoryProfile.saveSummary": "Összefoglaló mentése",
		"memoryProfile.scope": "Hatókör",
		"memoryProfile.showMoreSources": "{count} további forrás megjelenítése",
		"memoryProfile.source": "Forrás",
		"memoryProfile.statement": "Állítás",
		"memoryProfile.summaryEmpty":
			"Még nincs itt semmi. Ahogy beszélgetünk, itt áll össze rólad egy rövid kép — bármikor elolvashatod és szerkesztheted.",
		"memoryProfile.summaryInfoLabel": "Erről az összefoglalóról",
		"memoryProfile.summaryInfoTooltip":
			"Ezt az összefoglalót olvassa az AlfyAI, hogy személyre szabja a válaszait. Az alábbi kártyák mutatják a nyers tényeket, amelyekből felépült.",
		"memoryProfile.summaryPending":
			"A portréd a memóriáid legközelebbi rendberakásakor jelenik meg — éjszaka, vagy közvetlenül egy takarítás után.",
		"memoryProfile.summaryTitle": "Amit rólad megjegyeztem",
		"memoryProfile.summaryUpdated": "Frissítve: {time}",
		"memoryProfile.timelineEmpty": "Még nem futott memória-karbantartás.",
		"memoryProfile.timelineFailed": "Sikertelen",
		"memoryProfile.timelineHint":
			"Minden éjszakai rendrakás ide kerül — semmi sem változik nyomtalanul.",
		"memoryProfile.timelineMergedInto": "Összevonva ebbe: „{statement}”",
		"memoryProfile.timelineSupersededBy": "Felváltotta: „{statement}”",
		"memoryProfile.timelineTitle": "Amíg távol voltál",
		"memoryProfile.undo": "Visszavonás",
		"memoryProfile.undoAction": "Változtatás visszavonása",
		"memoryProfile.why": "Miért",
		// ── everyday-screens redesign ─────────────────────────────────────
		"knowledge.noNormalisedVersion":
			"Ehhez a fájlhoz nincs AI által olvasott változat",
		"knowledge.status": "Állapot",
		"knowledge.statusCurrent": "Aktuális",
		"knowledge.version": "Verzió",
		"memoryProfile.aboutBody":
			"Az AlfyAI a beszélgetéseidből építi ezt a képet, és minden válasz előtt elolvassa. Semmi sem kerül ki innen máshoz, és a fenti sorok bármelyikét szerkesztheted vagy törölheted.",
		"memoryProfile.aboutTitle": "Mire való ez",
		"memoryProfile.activeChip": "{count} aktív",
		"memoryProfile.categoryCount": "{total} megjegyzett · látható {shown}",
		"memoryProfile.categoryFilteredCount": "{total} közül {matching} egyezik",
		"memoryProfile.categoryNoMatch":
			"Ebben a kategóriában semmi sem felel meg a szűrőnek.",
		"memoryProfile.clearFilter": "Szűrő törlése",
		"memoryProfile.clearMemory": "Memória és tudás törlése…",
		"memoryProfile.collapse": "Összecsukás",
		"memoryProfile.collapseCategory": "{name} összecsukása",
		"memoryProfile.expand": "Kibontás",
		"memoryProfile.expandCategory": "{name} kibontása",
		"memoryProfile.eyebrow": "Memóriaprofil",
		"memoryProfile.filterAll": "Mind",
		"memoryProfile.filterByCategory": "Memóriák szűrése kategória szerint",
		"memoryProfile.filterChipLabel": "{name} — {count} megjegyzett",
		"memoryProfile.filterHint":
			"A gépelés egyszerre szűri az összes kategóriát, és őszintén tartja a számokat — szűrés közben a fejléc így szól: „3 a 23-ból egyezik”.",
		"memoryProfile.filterLabel": "Memóriák szűrése",
		"memoryProfile.filterNoMatches": "Semmi sem egyezik ezzel: „{query}”.",
		"memoryProfile.filterPlaceholder": "Szűrés a memóriák szavai szerint",
		"memoryProfile.legendExpiry": "Lejárati címke",
		"memoryProfile.legendExpiryBody":
			"Az adott napon magától visszavonul, hacsak valami újra nem hivatkozik rá.",
		"memoryProfile.legendInferred": "Üres — az AlfyAI következtette ki",
		"memoryProfile.legendInferredBody":
			"Abból következik, ahogy írsz vagy amit teszel. Ezeket érdemes ellenőrizni.",
		"memoryProfile.legendScope": "Hatókör-címke",
		"memoryProfile.legendScopeBody":
			"A memória csak az adott projekten vagy beszélgetésen belül érvényes.",
		"memoryProfile.legendStated": "Tömör — te mondtad",
		"memoryProfile.legendStatedBody":
			"Abból származik, amit begépeltél, a dátummal együtt.",
		"memoryProfile.legendTitle": "Egy sor olvasása",
		"memoryProfile.memorySettings": "Memóriabeállítások",
		"memoryProfile.moreNewestFirst": "még {count}, a legújabbak elöl",
		"memoryProfile.offAction": "Bekapcsolás a beállításokban",
		"memoryProfile.offBody":
			"Az Alfy nem tanul a beszélgetéseidből, és nem használja az alább láthatókat. Az emlékeid megmaradnak.",
		"memoryProfile.offTitle": "A memória ki van kapcsolva",
		"memoryProfile.remove": "Törlés",
		"memoryProfile.showAll": "Mind a(z) {total} megjelenítése",
		"memoryProfile.showFewer": "Kevesebb megjelenítése",
		"memoryProfile.showRemaining": "A maradék {count} megjelenítése",
		"memoryProfile.sourceInferred":
			"Az AlfyAI következtette ki · frissítve: {date}",
		"memoryProfile.sourceStated": "Elmondtad ekkor: {date}",
		"memoryProfile.sourceUpdated": "Frissítve: {date}",
		"memoryProfile.summaryBuiltFrom":
			"Ezt a szöveget olvassa valójában az AlfyAI. Az alábbi {count} tényből épül fel.",
		"memoryProfile.timelineOpenHint":
			"Nyiss meg egy éjszakát, hogy lásd minden lépését — mindegyik saját Visszavonással.",
		// ── end everyday-screens redesign ─────────────────────────────────
	},
} as const;

export default knowledgeDict;
