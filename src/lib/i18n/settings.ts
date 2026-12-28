// Settings-related i18n strings

const settingsDict = {
	en: {
		"memoryCleanup.pending":
			"Memory is no longer used. Deletion from the memory service is still pending.",
		"memoryCleanup.failed":
			"Memory is no longer used, but deletion needs another attempt.",
		"memoryCleanup.loadFailed": "Couldn’t check memory deletion.",
		"memoryCleanup.complete": "Memory deletion is complete.",
		"memoryCleanup.retry": "Retry deletion",

		"admin.activeSessions": "Active sessions",
		"admin.addModel": "Add Model",
		"admin.priceWindow.title": "Time-slot pricing (optional)",
		"admin.priceWindow.help":
			"Optional UTC peak/off-peak windows that override the flat rates above while active. Leave a rate blank to inherit the flat rate. Times are UTC. Saved separately from the model.",
		"admin.priceWindow.loading": "Loading…",
		"admin.priceWindow.label": "Label",
		"admin.priceWindow.example": "off-peak",
		"admin.priceWindow.remove": "Remove",
		"admin.priceWindow.removeWindow": "Remove time-slot window {number}",
		"admin.priceWindow.days": "Days (UTC)",
		"admin.priceWindow.day": "Window {number} {day}",
		"admin.priceWindow.start": "Start (UTC)",
		"admin.priceWindow.end": "End (UTC)",
		"admin.priceWindow.input": "Input override ($/1M)",
		"admin.priceWindow.cached": "Cached input override ($/1M)",
		"admin.priceWindow.miss": "Cache miss override ($/1M)",
		"admin.priceWindow.output": "Output override ($/1M)",
		"admin.priceWindow.inherit": "inherit",
		"admin.priceWindow.add": "Add time-slot window",
		"admin.priceWindow.save": "Save time-slot pricing",
		"admin.priceWindow.saving": "Saving…",
		"admin.priceWindow.saved": "Saved.",
		"admin.priceWindow.labelRequired": "Each time-slot window needs a label.",
		"admin.priceWindow.loadError": "Failed to load price windows",
		"admin.priceWindow.saveError": "Failed to save price windows",
		"admin.priceWindow.sun": "Su",
		"admin.priceWindow.mon": "Mo",
		"admin.priceWindow.tue": "Tu",
		"admin.priceWindow.wed": "We",
		"admin.priceWindow.thu": "Th",
		"admin.priceWindow.fri": "Fr",
		"admin.priceWindow.sat": "Sa",
		"admin.addModelAlias": "Add alias",
		"admin.addProvider": "Add Provider",
		"admin.admin": "Admin",
		"admin.admins": "Admins",
		"admin.apiKey": "API Key",
		"admin.apiKeyPlaceholder": "sk-...",
		"admin.appVersion": "Application version",
		"admin.appVersionOverride": "App version override",
		"admin.appVersionOverrideDescription": `Enter the version people should see in AlfyAI. Leave it empty to show the installed version.`,
		"admin.atlas": "Atlas",
		"admin.atlasAuditModel": "Atlas Audit Model",
		"admin.atlasAuditModelDescription":
			"Reviews the assembled Atlas against accepted sources and produces Claim Basis data for Basis Markers.",
		"admin.atlasDescription":
			"Long-running Atlas research turns, source search, quality gates, and completion worker settings.",
		"admin.atlasGlobalActiveLimit": "Global Active Atlas Limit",
		"admin.atlasLimitsDescription":
			"Global active limit caps concurrent Atlas jobs across the server.",
		"admin.atlasParallelDependency":
			"Atlas also requires a Parallel API Key in Web Research. Without Parallel, the chat composer shows Atlas as unavailable.",
		"admin.atlasSynthesisModel": "Atlas Synthesis Model",
		"admin.atlasSynthesisModelDescription":
			"Writes the staged Atlas findings, outline, and report body.",
		"admin.atlasWebPushDescription":
			"Browser push is optional. When VAPID keys are configured, Atlas can notify users after a report finishes while they are away from the app.",
		"admin.atlasWorkerDescription":
			"Controls whether Atlas jobs can be started and processed by the background worker.",
		"admin.atlasWorkerEnabled": "Enable Atlas Worker",
		"admin.basePromptDescription":
			"Base prompt for that language. Leave empty to rely on few-shot examples only.",
		"admin.baseUrl": "Base URL",
		"admin.baseUrlPlaceholder": "e.g. https://api.openai.com/v1",
		"admin.campaigns.actionLabelEn": "English action label",
		"admin.campaigns.actionLabelHu": "Hungarian action label",
		"admin.campaigns.actionUrl": "Action URL",
		"admin.campaigns.addSetupSlide": "Add setup slide",
		"admin.campaigns.addStandardSlide": "Add standard slide",
		"admin.campaigns.addSummarySlide": "Add summary slide",
		"admin.campaigns.altEn": "English image alt text",
		"admin.campaigns.altHu": "Hungarian image alt text",
		"admin.campaigns.analytics": "Views / actions",
		"admin.campaigns.analyticsAutoShown": "{count} shown",
		"admin.campaigns.analyticsCompleted": "{count} finished",
		"admin.campaigns.archive": "Archive",
		"admin.campaigns.archiveConfirm": "Archive this campaign?",
		"admin.campaigns.assetAttached": "Attached: {id}",
		"admin.campaigns.assetMissing": "No crop attached.",
		"admin.campaigns.bodyEn": "English body",
		"admin.campaigns.bodyHu": "Hungarian body",
		"admin.campaigns.create": "Create campaign",
		"admin.campaigns.createName": "New campaign",
		"admin.campaigns.createNamePlaceholder": "Campaign name",
		"admin.campaigns.createdAt": "Created",
		"admin.campaigns.cropTitle": "Crop campaign screenshot",
		"admin.campaigns.dateMissing": "Not set",
		"admin.campaigns.deleteDraft": "Delete draft",
		"admin.campaigns.deleteDraftConfirm":
			"Delete this draft campaign? This cannot be undone.",
		"admin.campaigns.description": `Author first-run and release campaign modals with localized copy, screenshots, publishing checks, and exact user-facing previews.`,
		"admin.campaigns.desktopAsset": "Desktop screenshot",
		"admin.campaigns.duplicate": "Duplicate",
		"admin.campaigns.editorLabel": "Campaign editor",
		"admin.campaigns.empty": "No campaigns yet.",
		"admin.campaigns.errors.archive": "Failed to archive campaign.",
		"admin.campaigns.errors.assetUpload":
			"Failed to upload campaign screenshot.",
		"admin.campaigns.errors.create": "Failed to create campaign.",
		"admin.campaigns.errors.delete": "Failed to delete campaign draft.",
		"admin.campaigns.errors.detail": "Failed to load campaign.",
		"admin.campaigns.errors.duplicate": "Failed to duplicate campaign.",
		"admin.campaigns.errors.load": "Failed to load campaigns.",
		"admin.campaigns.errors.publish": "Failed to publish campaign.",
		"admin.campaigns.errors.save": "Failed to save campaign.",
		"admin.campaigns.errors.seed": "Failed to seed first-run campaign.",
		"admin.campaigns.errors.seedArtifactTours":
			"Failed to seed the tour drafts.",
		"admin.campaigns.history": "History",
		"admin.campaigns.listLabel": "Campaign list",
		"admin.campaigns.loading": "Loading campaigns…",
		"admin.campaigns.loadingDetail": "Loading campaign…",
		"admin.campaigns.messages.artifactToursExist":
			"The tour drafts already exist.",
		"admin.campaigns.messages.artifactToursSeeded":
			"Created {created} tour draft{created, plural, one {} other {s}}.",
		"admin.campaigns.messages.archived": "Campaign archived.",
		"admin.campaigns.messages.created": "Campaign created.",
		"admin.campaigns.messages.deleted": "Campaign draft deleted.",
		"admin.campaigns.messages.duplicated": "Campaign duplicated.",
		"admin.campaigns.messages.published": "Campaign published.",
		"admin.campaigns.messages.saved": "Campaign draft saved.",
		"admin.campaigns.messages.seedExists": "First-run campaign already exists.",
		"admin.campaigns.messages.seeded": "First-run campaign seeded.",
		"admin.campaigns.mobileAsset": "Mobile screenshot",
		"admin.campaigns.moveDownA11y": "Move {title} down",
		"admin.campaigns.moveUpA11y": "Move {title} up",
		"admin.campaigns.name": "Name",
		"admin.campaigns.noSlides": "Add at least one slide before publishing.",
		"admin.campaigns.noValidationErrors": "No backend validation errors.",
		"admin.campaigns.preview": "Preview",
		"admin.campaigns.previewLabel": "Campaign preview and history",
		"admin.campaigns.previewLanguage": "Preview language",
		"admin.campaigns.previewNote":
			"Admin preview only. No analytics or user state is written.",
		"admin.campaigns.publish": "Publish",
		"admin.campaigns.publishChecklist": "Publish checklist",
		"admin.campaigns.publishedAt": "Published",
		"admin.campaigns.releaseVersion": "Release",
		"admin.campaigns.saveDraft": "Save draft",
		"admin.campaigns.seedArtifactTours": "Seed tour drafts",
		"admin.campaigns.seedFirstRun": "Seed first-run",
		"admin.campaigns.seedFirstRunHelp":
			"Creates the standard first-run onboarding campaign as a draft you can edit.",
		"admin.campaigns.selectCampaign": "Select a campaign to edit.",
		"admin.campaigns.slideCount":
			"{count} slide{count, plural, one {} other {s}}",
		"admin.campaigns.slideEditorLabel": "Slide {number} editor",
		"admin.campaigns.slideKind": "Slide kind",
		"admin.campaigns.slideKind.setup": "Setup",
		"admin.campaigns.slideKind.standard": "Standard",
		"admin.campaigns.slideKind.summary": "Summary",
		"admin.campaigns.slideNumber": "Slide {number}",
		"admin.campaigns.slides": "Slides",
		"admin.campaigns.status.archived": "Archived",
		"admin.campaigns.status.draft": "Draft",
		"admin.campaigns.status.published": "Published",
		"admin.campaigns.title": "Campaigns",
		"admin.campaigns.titleEn": "English title",
		"admin.campaigns.titleHu": "Hungarian title",
		"admin.campaigns.tour.emptyStateTag": "Empty state",
		"admin.campaigns.tour.stepCount":
			"{count} step{count, plural, one {} other {s}} + empty-state line",
		"admin.campaigns.tour.stepNumber": "Step {number}",
		"admin.campaigns.tour.summaryHint":
			"The title is the line an empty Document, App or Canvas shows; an Image is never empty. Nothing else on this slide is shown.",
		"admin.campaigns.tour.summarySlide": "Empty-state line",
		"admin.campaigns.type": "Type",
		"admin.campaigns.type.feature": "Feature",
		"admin.campaigns.type.featureNote": "Feature note",
		"admin.campaigns.type.firstRun": "First-run",
		"admin.campaigns.type.release": "Release",
		"admin.campaigns.type.standard": "Standard",
		"admin.campaigns.type.tour": "Tour",
		"admin.campaigns.updatedAt": "Updated",
		"admin.campaigns.uploadDesktop": "Upload desktop crop",
		"admin.campaigns.uploadMobile": "Upload mobile crop",
		"admin.campaigns.uploadingAsset": "Uploading screenshot…",
		"admin.campaigns.validation.actionDestinationInvalid":
			"Action destination must be an allowlisted internal route.",
		"admin.campaigns.validation.actionLabelsRequired":
			"Action labels are required in English and Hungarian when an action is configured.",
		"admin.campaigns.validation.dataDisclosureRequired":
			"First-run onboarding requires at least one data-disclosure standard slide.",
		"admin.campaigns.validation.desktopAssetRequired":
			"Desktop crop asset is required.",
		"admin.campaigns.validation.imageAltRequired":
			"Localized EN/HU alt text is required when an image is uploaded.",
		"admin.campaigns.validation.localizedContentRequired":
			"Localized EN/HU title and body are required.",
		"admin.campaigns.validation.mobileAssetRequired":
			"Mobile crop asset is required.",
		"admin.campaigns.validation.nameRequired": "Campaign name is required.",
		"admin.campaigns.validation.noteActionInvalid":
			"A feature note's action must point to an app page, not an internal action.",
		"admin.campaigns.validation.noteShapeInvalid":
			"A feature note needs exactly one standard slide with the feature purpose and no screenshot.",
		"admin.campaigns.validation.releaseVersionRequired":
			"Release/update campaigns require a linked app version.",
		"admin.campaigns.validation.semanticRoleInvalid":
			"Slide semantic role is invalid.",
		"admin.campaigns.validation.setupControlsPlacementInvalid":
			"Setup controls are only allowed on first-run setup slides.",
		"admin.campaigns.validation.setupControlsUnsupported":
			"Setup controls include an unsupported preference control.",
		"admin.campaigns.validation.setupSlideRequired":
			"First-run onboarding requires exactly one setup slide.",
		"admin.campaigns.validation.slideLayoutInvalid":
			"Slide layout must be setup, standard or summary.",
		"admin.campaigns.validation.slideRequired":
			"At least one slide is required.",
		"admin.campaigns.validation.sortOrderInvalid":
			"Slide order must use unique positive integers.",
		"admin.campaigns.validation.tourKindInvalid":
			"A tour must belong to a Document, App, Canvas or Image, or no one will ever see it.",
		"admin.campaigns.validation.tourShapeInvalid":
			"A tour needs exactly one summary slide first, followed by exactly three standard slides.",
		"admin.campaigns.validation.typeInvalid":
			"Campaign type must be first-run onboarding, release update or first-open tour.",
		"admin.campaigns.versionShort": "v{version}",
		"admin.capability.chat": "Chat",
		"admin.capability.fileMessageParts": "Files",
		"admin.capability.imageMessageParts": "Images",
		"admin.capability.modelsEndpoint": "Models API",
		"admin.capability.reasoningControls": "Reasoning",
		"admin.capability.streaming": "Streaming",
		"admin.capability.structuredOutput": "Structured output",
		"admin.capability.tools": "Tools",
		"admin.capability.usageReporting": "Usage",
		"admin.capabilityState.detected": "Detected",
		"admin.capabilityState.manualOverride": "Manual override",
		"admin.capabilityState.manualOverrideSupported":
			"Manual override: supported",
		"admin.capabilityState.manualOverrideUnsupported":
			"Manual override: not supported",
		"admin.capabilityState.notDetected": "Not detected",
		"admin.capabilityState.unknown": "Unknown",
		"admin.checkConnection": "Check Connection",
		"admin.checking": "Checking…",
		"admin.codeAppendixDescription":
			"Optional extra lines appended only when the conversation looks code-related.",
		"admin.compactionUiThreshold": "Compaction UI Threshold (tokens)",
		"admin.completionTokens": "Completion tokens",
		"admin.composerCommandRegistry": "Composer Command Registry",
		"admin.composerCommandRegistryDescription":
			"Let people choose commands and use skills when writing a message.",
		"admin.composerCommandRegistryEnabled": "Chat commands and skills",
		"admin.connected": "Connected",
		"admin.contextLimits": "Context Limits",
		"admin.contextLimitsDescription": "Leave empty to use global defaults.",
		"admin.contextLimitsDescriptionBuiltIn":
			"Leave empty to use global defaults.",
		"admin.contextLimitsDescriptionProvider":
			"Max Model Context is required for third-party providers.",
		"admin.contextSummarizer": "Context Summarizer",
		"admin.contextSummarizerModel": "Context Summarizer Model",
		"admin.contextSummarizerUrl": "Context Summarizer URL",
		"admin.conversations": "Conversations",
		"admin.users.filterEveryone": "Everyone",
		"admin.users.filterAdmins": "Admins",
		"admin.users.filterLabel": "Show people",
		"admin.users.removed": "Person removed",
		"admin.users.cantRemoveSelf": "You can’t remove yourself.",
		"admin.users.cantRemoveLastAdmin": "There must be at least one admin.",
		"admin.users.removePerson": "Remove person",
		"admin.users.removeTitle": "Remove {name}?",
		"admin.users.removeMessage":
			"This removes their account and saved data. You have 8 seconds to undo it while you stay here.",
		"admin.users.twoStepBadgeOn": "Two-step on",
		"admin.users.twoStepBadgeOff": "Two-step off",
		"admin.users.searchEmptyHint":
			"Try another name or email, or show everyone.",
		"admin.users.emptyHint": "Add a person to get started.",
		"admin.users.personAdded": "Added {email}.",
		"admin.users.accessLost": "You no longer have administrator access.",
		"admin.users.errors.remove":
			"Couldn’t remove the person. Refresh the list and try again.",
		"admin.createUser": "Add person",
		"admin.createUserDescription":
			"Create a new local account and optionally grant it admin access immediately.",
		"admin.createUserTitle": "Add a person",
		"admin.creating": "Creating…",
		"admin.defaultNewUserModel": "Default model for new users",
		"admin.defaultNewUserModelDescription": `Choose the initial preferred model assigned to newly created users. Enabled providers are listed first; built-in models remain available.`,
		"admin.deleteAccount": "Delete Account",
		"admin.deleteAccountDescription": `This permanently deletes your account, chats, Knowledge Base, memories, generated files, profile preferences, and avatar. This cannot be undone.`,
		"admin.deletePermanently": "Delete permanently",
		"admin.deleteProviderConfirm": 'Delete provider "{name}"?',
		"admin.deleting": "Deleting…",
		"admin.demoteToUser": "Demote to User",
		"admin.disabled": "Disabled",
		"admin.disconnected": "Disconnected",
		"admin.discoverModels": "Discover models",
		"admin.displayName": "Display Name",
		"admin.displayNamePlaceholder": "e.g. Model 1",
		"admin.doNotSend": "Do not send",
		"admin.editModel": "Edit Model",
		"admin.editProvider": "Edit Provider",
		"admin.email": "Email",
		"admin.emailPlaceholder": "user@example.com",
		"admin.enabled": "Enabled",
		"admin.enterPasswordConfirm": "Enter your password to confirm:",
		"admin.failedDeleteProvider": "Failed to delete provider.",
		"admin.failedLoadProviders": "Failed to load providers.",
		"admin.failedSave": "Failed to save.",
		"admin.failedValidateProvider": "Failed to validate provider.",
		"admin.favoriteModel": "Favorite model",
		"admin.fillRequiredBuiltIn":
			"Fill in display name, base URL, and model name.",
		"admin.fillRequiredFields": "Fill in all required provider fields.",
		"admin.fillRequiredProviderContext":
			"Set Max Model Context for this provider.",
		"admin.fillRequiredRateLimitFallback":
			"Fill in all enabled rate-limit fallback fields.",
		"admin.hide": "Hide",
		"admin.high": "High",
		"admin.invalidRateLimitFallbackTimeout":
			"Fallback timeout must be a whole number of at least 1000 ms.",
		"admin.joined": "Joined",
		"admin.lastActive": "Last active",
		"admin.loadingModels": "Loading models...",
		"admin.loadingUsers": "Loading users…",
		"admin.local": "Local",
		"admin.low": "Low",
		"admin.max": "Max",
		"admin.maxFileUploadDescription":
			"Maximum file upload size in bytes (default 104857600 = 100MB).",
		"admin.maxFileUploadSize": "Max File Upload Size (bytes)",
		"admin.maxMessageLength": "Max Message Length (characters)",
		"admin.maxMessageLengthDescription": `Global fallback used before a model-specific cap is known. Leave empty to use the lowest enabled model's max message length.`,
		"admin.maxMessageLengthLabel": "Max Message Length (chars)",
		"admin.maxModelContext": "Max Model Context (tokens)",
		"admin.maxModelContextLabel": "Max Model Context (tokens)",
		"admin.autoCalculatedFromMaxContext":
			"Auto-calculated from Max Model Context",
		"admin.maxModelContextRequired":
			"Required for third-party providers. This is the total input plus output context window.",
		"admin.maxTokens": "Max Tokens",
		"admin.maxTokensDescription": `Passed to the selected model as \`max_tokens\`. Leave empty to use the provider default.`,
		"admin.maxTokensPlaceholder": "Use provider default",
		"admin.medium": "Medium",
		"admin.memory": "Memory",
		"admin.memoryConsolidationModel": "Memory consolidation model",
		"admin.memoryConsolidationModelDescription": `Runs the nightly clean-up and writes the "What I remember about you" summary.`,
		"admin.hindsightCurationModel": "Memory editing model",
		"admin.hindsightCurationModelDescription":
			"Memory edits and removals use the server’s Hindsight gateway binding when configured. Choose a local gateway model here to override it. Automatic memory extraction is configured in Hindsight.",
		"admin.memoryJudgeModel": "Memory judge model",
		"admin.memoryJudgeModelDescription":
			"Runs the judge that decides what to remember from each conversation. Defaults to your primary chat model.",
		"admin.minimal": "Minimal",
		"admin.messages": "Messages",
		"admin.mineruApiDescription":
			"MinerU API server endpoint. See docs/uploads.md for how to run the service.",
		"admin.mineruApiKey": "MinerU API key",
		"admin.mineruApiKeyDescription":
			"Sent as a bearer token. Leave empty for an anonymous local server; a key is only needed for a shared or hosted MinerU.",
		"admin.mineruApiUrl": "MinerU API URL",
		"admin.mineruBundleMaxBytes": "Parse bundle size cap",
		"admin.mineruBundleMaxBytesDescription":
			"Disk budget for one document's saved parse bundle. Text and structure are always kept; figures are dropped once the budget is reached.",
		"admin.mineruBundleUserQuotaBytes": "Parse bundle storage per user",
		"admin.mineruBundleUserQuotaBytesDescription":
			"Total disk one account's parse bundles may occupy. A bundle is derived data — the document text lives in the database and Re-extract rebuilds one — so when the budget is exceeded the oldest bundles lose their figures first, then whole bundles go. 0 means no limit.",
		"admin.mineruCapabilitiesTtlMs": "Capability cache",
		"admin.mineruCapabilitiesTtlMsDescription":
			"How long MinerU's version, tiers and output formats are reused before being re-read. 0 re-reads on every extraction.",
		"admin.mineruDefaultTier": "Default quality tier",
		"admin.mineruDefaultTierDescription":
			"Automatic uses the best tier the server offers (Standard, then Basic, then Flash) for PDFs and images; Office files and web pages are always read at Flash. Naming a tier the server does not offer fails the extraction instead of quietly downgrading it.",
		"admin.mineruJobTimeoutMs": "Job timeout",
		"admin.mineruJobTimeoutMsDescription":
			"How long one document may take from upload to result before it is given up on and the remote job is cancelled. Raise it for very large documents.",
		"admin.mineruOcrMode": "Text extraction mode",
		"admin.mineruOcrModeDescription":
			"Automatic lets MinerU decide per file. Text-only skips OCR; OCR forces it even on a document that already has a text layer.",
		"admin.mineruPollMaxMs": "Slowest status check",
		"admin.mineruPollMaxMsDescription":
			"The interval the backoff stops growing at while waiting for a long parse.",
		"admin.mineruPollMinMs": "Fastest status check",
		"admin.mineruPollMinMsDescription":
			"How soon after submitting a document its status is checked the first time.",
		"admin.mineruRequestTimeoutMs": "Request timeout",
		"admin.mineruRequestTimeoutMsDescription":
			"Timeout for a single quick call such as a status check. Not the file transfers.",
		"admin.mineruStructureChunking": "Structure-aware chunking",
		"admin.mineruStructureChunkingDescription":
			"Cuts long documents on block boundaries so a table is never split, and records which pages each chunk covers. Off falls back to plain character chunking.",
		"admin.mineruTransferTimeoutMs": "Transfer timeout",
		"admin.mineruTransferTimeoutMsDescription":
			"Timeout for sending a file to MinerU or downloading its result. Raise it on a slow link.",
		"admin.model1": "Model 1",
		"admin.model1ApiKey": "Model 1 API Key",
		"admin.model1BaseUrl": "Model 1 Base URL",
		"admin.model1CompactionThreshold": "Model 1 Compaction Threshold",
		"admin.model1DisplayName": "Model 1 Display Name",
		"admin.model1IconAssetId": "Model 1 Icon Asset ID",
		"admin.model1MaxMessageLength": "Model 1 Max Message Length",
		"admin.model1MaxModelContext": "Model 1 Max Context",
		"admin.model1Name": "Model 1 Name",
		"admin.model1SystemPrompt": "Model 1 System Prompt",
		"admin.model1TargetContext": "Model 1 Target Context",
		"admin.model2": "Model 2",
		"admin.model2ApiKey": "Model 2 API Key",
		"admin.model2BaseUrl": "Model 2 Base URL",
		"admin.model2CompactionThreshold": "Model 2 Compaction Threshold",
		"admin.model2DisplayName": "Model 2 Display Name",
		"admin.model2Enabled": "Enable Model 2",
		"admin.model2IconAssetId": "Model 2 Icon Asset ID",
		"admin.model2MaxMessageLength": "Model 2 Max Message Length",
		"admin.model2MaxModelContext": "Model 2 Max Context",
		"admin.model2Name": "Model 2 Name",
		"admin.model2SystemPrompt": "Model 2 System Prompt",
		"admin.model2TargetContext": "Model 2 Target Context",
		"admin.model2Visibility": "Model 2 Visibility",
		"admin.model2VisibilityDescription":
			"Hide model 2 from the app and force fallbacks to model 1",
		"admin.modelCapabilities": "Capabilities",
		"admin.modelAliasCanonicalCollision":
			"Alias cannot match the canonical model name.",
		"admin.modelAliasInputA11y": "Alias {number}",
		"admin.modelAliasPlaceholder": "e.g. accounts/fireworks/models/qwen3p7-max",
		"admin.modelAliases": "Model aliases",
		"admin.modelAliasesDescription":
			"Alternative provider model IDs for gateways such as Fireworks AI.",
		"admin.modelIcon": "Model Icon",
		"admin.modelIconCropTitle": "Crop model icon",
		"admin.modelIconProviderMissing":
			"Could not find the provider for this icon upload. Close the form and try again.",
		"admin.modelIconReadFailed": "Could not read the selected image.",
		"admin.modelIconSelected": "Selected: {name}",
		"admin.modelIconSquareRequired": "Model icon must use a 1:1 image ratio.",
		"admin.modelIconUpdated": "Model icon updated.",
		"admin.modelIconUploadFailed": "Failed to upload model icon.",
		"admin.modelIconUploading": "Uploading...",
		"admin.modelName": "Model Name",
		"admin.modelNamePlaceholderBuiltIn": "e.g. model-1",
		"admin.modelNamePlaceholderProvider":
			"e.g. accounts/fireworks/models/llama-v3-70b",
		"admin.modelFallbackLabel": "Model-specific fallback",
		"admin.modelFallbackNone": "No model-specific fallback",
		"admin.modelFallbackNoCompatibleOptions":
			"No compatible model-specific fallback is available for this model.",
		"admin.modelFallbackProviderWarning":
			"Some models have no compatible fallback",
		"admin.modelFallbackModelWarning": "No compatible fallback",
		"admin.modelFallbackReasonDisabledTarget": "Model is disabled.",
		"admin.modelFallbackReasonCapabilitySource":
			"Source model needs {capability}.",
		"admin.modelFallbackReasonCapabilityFallback":
			"Fallback model needs {capability}.",
		"admin.modelFallbackReasonUnknownSourceCapability":
			"Source model capability {capability} is unknown.",
		"admin.modelFallbackReasonGeneric": "Incompatible",
		"admin.modelTimeoutFailoverDescription": `Used when the selected provider model has no compatible model-specific fallback. Retryable model failures can retry once with this global fallback model.`,
		"admin.modelTimeoutFailoverEnabled": "Enable global model fallback",
		"admin.modelTimeoutFailoverTargetModel": "Global fallback model",
		"admin.modelTimeoutFailoverTimeoutMs": "Fallback timeout (ms)",
		"admin.manageModels": "Manage models",
		"admin.models": "Models",
		"admin.modelGuide": "Model guide",
		"admin.modelGuideBadge": "Guide badge",
		"admin.modelGuideDescription":
			"Short user-facing guidance only. These fields do not affect routing, fallback, prompts, or costs.",
		"admin.modelGuideNoCost": "Show as no cost",
		"admin.modelGuideNoCostDescription":
			"Use for local or bundled models where the guide should not show unknown cost.",
		"admin.modelEstimatedSpeed": "Estimated speed",
		"admin.modelEstimatedSpeedDescription":
			"Optional tokens/sec estimate used only to infer the guide speed badge.",
		"admin.modelEstimatedSpeedPlaceholder": "e.g. 150",
		"admin.modelGuideNoteEn": "English guide note",
		"admin.modelGuideNoteHu": "Hungarian guide note",
		"admin.modelGuideNotePlaceholder": "Best for long document work.",
		"admin.modelCanSeeImages": "Can see images",
		"admin.modelCanSeeImagesDescription":
			"Alfy sends this model the images people attach. Tick it only if the model reads images, and for a cloud model only if images may leave the server.",
		"admin.nameId": "Name (ID)",
		"admin.nameIdDescription": "Immutable identifier used in model selection.",
		"admin.nameIdPlaceholder": "e.g. fireworks-ai",
		"admin.noModelsYet": "No models yet.",
		"admin.noProvidersYet": "No providers yet.",
		"admin.noUsersMatch": "No users match the current filters.",
		"admin.none": "None",
		"admin.pricing": "Pricing",
		"admin.pricingMicroDollars": "Micro-dollars per 1M tokens",
		"admin.pricingPer1m": "USD per 1M tokens",
		"admin.advancedCachePricing": "Advanced cache pricing",
		"admin.advancedCachePricingDescription":
			"Use this only for providers that bill cache writes or cache misses at a different rate. Leave it empty to use the regular input price.",
		"admin.cacheWriteMissPrice": "Cache write / miss",
		"admin.cacheWriteMissPlaceholder": "Use input price",
		"admin.inputPrice": "Input",
		"admin.cachedInputPrice": "Cached Input",
		"admin.cacheHitPrice": "Cache Hit",
		"admin.cacheMissPrice": "Cache Miss",
		"admin.outputPrice": "Output",
		"admin.openAiCompatible": "OpenAI-compatible",
		"admin.optionalDisplayName": "Optional display name",
		"admin.parallelApiKey": "Parallel API Key",
		"admin.parallelApiKeyDescription":
			"Enables web search, page extraction and image search through Parallel.",
		"admin.parallelFreeMonthlyUsd": "Parallel free monthly allowance",
		"admin.parallelFreeMonthlyUsdDescription":
			"Parallel calls cost nothing to users until the whole server's usage passes this amount in a calendar month. After that they count as normal. Set to 0 to always count them.",
		"admin.password": "Password",
		"admin.passwordPlaceholder": "At least {count} characters",
		"admin.profileTabNote": `Use the Profile tab for your own account changes. Admin role, session revocation, and deletion are disabled here for the current user.`,
		"admin.promoteToAdmin": "Promote to Admin",
		"admin.providerAdded": "Provider added.",
		"admin.providerDefault": "Provider default",
		"admin.providerDeleted": "Provider deleted.",
		"admin.providerUpdated": "Provider updated.",
		"admin.providerValid": '"{name}" is valid.',
		"models.keepsNoData": "Keeps no data",
		"models.keepsNoDataHelp":
			"Its terms say it neither trains on nor keeps what it receives.",
		"admin.providerPrivacyPolicy": "Privacy policy URL",
		"admin.providerPrivacyPolicyDescription":
			"Optional link shown from the model guide, not in the compact selector.",
		"admin.providerPrivacyPolicyPlaceholder":
			"https://provider.example/privacy",
		"admin.providerProcessingRegion": "Processing region",
		"admin.providerProcessingRegionDescription":
			"Optional two-letter country code used as a compact privacy cue.",
		"admin.providerProcessingRegionPlaceholder": "CN",
		"admin.providers": "Providers",
		"admin.rateLimitFallback": "Rate-limit Fallback",
		"admin.rateLimitFallbackApiKey": "Fallback API Key",
		"admin.rateLimitFallbackBaseUrl": "Fallback Base URL",
		"admin.rateLimitFallbackDescription":
			"Retry provider rate-limit responses through a separate OpenAI-compatible endpoint.",
		"admin.rateLimitFallbackEnabled": "Enable rate-limit fallback",
		"admin.rateLimitFallbackModelName": "Fallback Model Name",
		"admin.rateLimitFallbackProvider": "Fallback Provider",
		"admin.rateLimitFallbackProviderDesc":
			"Select an existing provider to use as fallback when rate-limited.",
		"admin.rateLimitFallbackTimeoutMs": "Fallback Timeout (ms)",
		"admin.selectModel": "Select a model...",
		"admin.selectProvider": "Select a provider...",
		"admin.rateSizeLimits": "Rate & Size Limits",
		"admin.reasoningEffort": "Reasoning Effort",
		"admin.reasoningTokens": "Reasoning tokens",
		"admin.refresh": "Refresh",
		"admin.removeModelAliasA11y": "Remove alias {number}",
		"admin.requestTimeoutDescription": `HTTP request and stream timeout in milliseconds (default 300000 = 5 minutes). Increase for multi-round search workloads.`,
		"admin.requestTimeoutMs": "Request Timeout (ms)",
		"admin.resetAccount": "Reset Account",
		"admin.resetAccountButton": "Reset account",
		"admin.resetAccountDescription": `This wipes your chats, Knowledge Base, memories, and generated files, but keeps your login credentials, profile preferences, avatar, and historical analytics. You will need to sign in again after the reset finishes.`,
		"admin.resetting": "Resetting…",
		"admin.revokeSessions": "Revoke Sessions",
		"admin.role": "Role",
		"admin.saveChanges": "Save Changes",
		"admin.saveConfiguration": "Save Configuration",
		"admin.searchByNameOrEmail": "Search by name or email",
		"admin.secretConfigured": "Secret is already configured",
		"admin.show": "Show",
		"admin.summarizerModelDescription":
			"Model name served by the endpoint above.",
		"admin.summarizerUrlDescription":
			"OpenAI-compatible endpoint. Uses the same vLLM server as the title generator. Leave empty to disable.",
		"admin.systemPrompt": "System Prompt",
		"admin.systemPromptDescription": `Set the system prompt used for all models. You can paste a full system prompt or use a reference key like \`alfyai-nemotron\`. Leave empty to use per-model defaults.`,
		"admin.systemPromptLabel": "System Prompt",
		"admin.systemSkills.createTitle": "Create Skill",
		"admin.systemSkills.created": "Skill created.",
		"admin.systemSkills.description":
			"Manage admin-defined skills. Users can see enabled, published summaries, but only admins can edit instructions.",
		"admin.systemSkills.descriptionPlaceholder": "Short purpose shown to users",
		"admin.systemSkills.displayNamePlaceholder": "Review partner",
		"admin.systemSkills.editTitle": "Edit Skill",
		"admin.systemSkills.empty": "No Skills yet.",
		"admin.systemSkills.errors.load": "Failed to load Skills.",
		"admin.systemSkills.errors.save": "Failed to save Skill.",
		"admin.systemSkills.instructionsPlaceholder":
			"Admin-only instructions for this Skill",
		"admin.systemSkills.loading": "Loading Skills...",
		"admin.systemSkills.new": "New Skill",
		"admin.systemSkills.publish": "Publish",
		"admin.systemSkills.publishA11y": "Publish {name}",
		"admin.systemSkills.published": "Published",
		"admin.systemSkills.save": "Save Skill",
		"admin.systemSkills.status.draft": "Draft",
		"admin.systemSkills.status.published": "Published",
		"admin.systemSkills.title": "Skills",
		"admin.systemSkills.updated": "Skill updated.",
		"admin.targetConstructedContext": "Target Constructed Context (tokens)",
		"admin.thinkingType": "thinking.type",
		"admin.thirdPartyDescription":
			"Third-party models use the same OpenAI-compatible chat runtime and connected tools as built-in models.",
		"admin.titleGenCodeAppendixEn": "Title Generator Code Appendix (English)",
		"admin.titleGenCodeAppendixHu": "Title Generator Code Appendix (Hungarian)",
		"admin.titleGenModel": "Title Generator Model",
		"admin.titleGenPromptEn": "Title Generator Prompt (English)",
		"admin.titleGenPromptHu": "Title Generator Prompt (Hungarian)",
		"admin.titleGenUrl": "Title Generator URL",
		"admin.titleGenerator": "Title Generator",
		"admin.totalTokens": "Total tokens",
		"admin.unchanged": "(unchanged)",
		"admin.uploadModelIcon": "Upload icon",
		"admin.uploadModelIconDescription": "Leave empty to keep the current icon.",
		"admin.user": "User",
		"admin.users": "Users",
		"admin.usersDescription":
			"Create accounts, manage admin access, revoke sessions, and remove users when needed.",
		"admin.validationFailed": "Validation failed: {error}",
		"admin.routingRegions.title": "Routing coverage",
		"admin.routingRegions.description":
			"Map regions available to the map_route tool. Regions are downloaded from Geofabrik and built into their own OpenRouteService container the first time a route needs them; idle regions are stopped and restart on demand.",
		"admin.routingRegions.notConfigured":
			"Routing is not configured (set ORS_BASE_URL or ROUTING_ON_DEMAND_ENABLED).",
		"admin.routingRegions.refresh": "Refresh",
		"admin.routingRegions.request": "Prepare region",
		"admin.routingRegions.requested": "Region queued for download and build.",
		"admin.routingRegions.unknownId": "Unknown Geofabrik region id.",
		"admin.routingRegions.idPlaceholder":
			"Geofabrik id, e.g. austria or bayern",
		"admin.routingRegions.catalogue": "Region catalogue",
		"admin.routingRegions.colRegion": "Region",
		"admin.routingRegions.colStatus": "Status",
		"admin.routingRegions.colGeocoder": "Geocoder",
		"admin.routingRegions.colTransit": "Timetables",
		"admin.routingRegions.refreshTransit": "Refresh timetable",
		"admin.routingRegions.retryFeed": "Retry feed",
		"admin.routingRegions.feedCount": "{ready}/{total} feeds",
		"admin.routingRegions.transitQueued":
			"Timetable rebuild queued; the region restarts once its new public-transport graph is built.",
		"admin.routingRegions.colResident": "Resident",
		"admin.routingRegions.viaSource": "via {source}",
		"admin.routingRegions.retryAt": "retry {time} (attempt {attempts})",
		"admin.routingRegions.attempts": "{attempts} attempts",
		"admin.routingRegions.colSize": "Extract",
		"admin.routingRegions.colEndpoint": "Endpoint",
		"admin.routingRegions.colLastUsed": "Last used",
		"admin.routingRegions.legacy": "fixed instance",
		"admin.routingRegions.retry": "Retry",
		"admin.routingRegions.remove": "Remove",
		"admin.routingRegions.confirmRemove":
			"Remove this region? Its container and downloaded data will be deleted.",
		"admin.routingRegions.empty": "No regions yet.",
		"admin.effectiveConfig.columns.key": "Key",
		"admin.effectiveConfig.columns.override": "Admin override",
		"admin.effectiveConfig.columns.source": "Source",
		"admin.effectiveConfig.columns.value": "Effective value",
		"admin.effectiveConfig.description":
			"Where each running value comes from: an admin override saved here, the server environment, or the built-in default. Secrets are masked.",
		"admin.effectiveConfig.empty": "No configuration keys match the filter.",
		"admin.effectiveConfig.errors.load":
			"Failed to load effective configuration.",
		"admin.effectiveConfig.filter": "Filter keys or values",
		"admin.effectiveConfig.filterA11y": "Filter configuration keys",
		"admin.effectiveConfig.generatedAt": "Generated {time}",
		"admin.effectiveConfig.loading": "Loading effective configuration…",
		"admin.effectiveConfig.models.enabled": "providers row enabled",
		"admin.effectiveConfig.models.disabled": "providers row disabled",
		"admin.effectiveConfig.models.missing": "no providers row",
		"admin.effectiveConfig.models.resolvedFrom.admin_config_env":
			"resolved from admin config / env",
		"admin.effectiveConfig.models.resolvedFrom.providers_table":
			"resolved from the providers table",
		"admin.effectiveConfig.models.resolvedFrom.unresolved": "could not resolve",
		"admin.effectiveConfig.models.resolvesTo": "resolves to {model}",
		"admin.effectiveConfig.models.shadowed": "Shadowed admin overrides: {keys}",
		"admin.effectiveConfig.models.title": "Built-in model resolution",
		"admin.effectiveConfig.notSet": "not set",
		"admin.effectiveConfig.refresh": "Reload",
		"admin.effectiveConfig.source.admin_config": "admin override",
		"admin.effectiveConfig.source.default": "default",
		"admin.effectiveConfig.source.env": "environment",
		"admin.effectiveConfig.title": "Effective configuration",
		"admin.toolHealth.columns.backend": "Backend",
		"admin.toolHealth.columns.checked": "Last checked",
		"admin.toolHealth.columns.detail": "Detail",
		"admin.toolHealth.columns.latency": "Latency",
		"admin.toolHealth.columns.status": "Status",
		"admin.toolHealth.columns.tool": "Tool",
		"admin.toolHealth.description":
			"Reachability of the services behind each chat tool. Probes run with a 5 second timeout and are cached for a few minutes.",
		"admin.toolHealth.empty": "No tools registered.",
		"admin.toolHealth.errors.load": "Failed to load tool health.",
		"admin.toolHealth.lastChecked": "Last checked {time}",
		"admin.toolHealth.loading": "Checking tool health…",
		"admin.toolHealth.refresh": "Refresh",
		"admin.toolHealth.refreshing": "Checking…",
		"admin.toolHealth.status.degraded": "Degraded",
		"admin.toolHealth.perPerson": "Per-person connection",
		"admin.toolHealth.routePlanning": "Route planning",
		"admin.toolHealth.calculation": "Calculations",
		"admin.toolHealth.connectedCount": "Connected accounts: {count}",
		"admin.toolHealth.noCount": "Connection count unavailable",
		"admin.toolHealth.notChecked": "Not checked",
		"admin.toolHealth.refused":
			"The service refused the connection. Check its address and try again.",
		"analytics.sortBy": "Sort by",
		"analytics.sortAscending": "Ascending",
		"analytics.sortDescending": "Descending",
		"admin.toolHealth.status.healthy": "Healthy",
		"admin.toolHealth.status.unconfigured": "Not configured",
		"admin.toolHealth.title": "Tool health",
		"admin.webResearch": "Web Research",
		"admin.webResearchDescription":
			"Parallel powers web search, page extraction and image search.",
		"admin.webPushVapidPrivateKey": "Web Push VAPID Private Key",
		"admin.webPushVapidPublicKey": "Web Push VAPID Public Key",
		"admin.webPushVapidSubject": "Web Push VAPID Subject",
		"admin.working": "Working…",
		"admin.xHigh": "X-High",
		"admin.yourPassword": "Your password",
		"analytics.allTime": "All time",
		"analytics.period.thisMonth": "This month",
		"analytics.period.allTime": "All time",
		"analytics.period.label": "Period",
		"analytics.week": "Week",
		"analytics.month": "Month",
		"analytics.year": "Year",
		"analytics.estimatedCost": "Estimated cost",
		"analytics.estimatedCostForPeriod": "Estimated cost · {period}",
		"analytics.whereItGoes": "Where the estimate goes",
		"analytics.emptyThisMonth": "No messages this month yet",
		"analytics.emptyTimeline": "Nothing to chart for this period yet",
		"analytics.timelineDescription":
			"Token use over time. Use the arrow keys to explore each column.",
		"analytics.loadActivityError": "Could not load your activity. Try again.",
		"analytics.detailsHelp": "Models, trends and your full history.",
		"analytics.free": "Free",
		"analytics.avgResponseTime": "Avg response time",
		"analytics.avgTime": "Avg Time",
		"analytics.chartConversations": "Conversations",
		"analytics.chartMessages": "Messages",
		"analytics.chats": "Chats",
		"analytics.comparisonVsMonth": "{direction} {percent}% vs {month}",
		"analytics.conversations": "Conversations",
		"analytics.cost": "Cost",
		"admin.analytics.costByModel": "Cost by model",
		"admin.analytics.firstTokenBySize": "First token by prompt size",
		"admin.analytics.messagesByPerson": "Messages and conversations by person",
		"admin.analytics.estimatedCostPeriod": "Estimated cost · {period}",
		"admin.analytics.noCostData": "No model costs in this period.",
		"admin.analytics.chartKeyboard": "Use the arrow keys to explore the chart.",
		"analytics.favoriteModel": "Favorite model",
		"analytics.loadingAnalytics": "Loading analytics...",
		"analytics.messagesSent": "Messages sent",
		"analytics.model": "Model",
		"analytics.modelUsage": "Model usage",
		"analytics.msgs": "Msgs",
		"analytics.nextMonth": "Next month",
		"analytics.nextPerUserMonth": "Next per-user month",
		"analytics.noData": "No analytics data yet.",
		"analytics.output": "Output",
		"analytics.perUserBreakdown": "Per-User Breakdown",
		"analytics.previousMonth": "Previous month",
		"analytics.previousPerUserMonth": "Previous per-user month",
		"analytics.prompt": "Prompt",
		"analytics.reasoning": "Reasoning",
		"analytics.reasoningTokens": "Reasoning tokens",
		"analytics.retry": "Retry",
		"analytics.tokensUsed": "Tokens used",
		"analytics.totalConversations": "Total conversations",
		"analytics.totalMessages": "Total messages",
		"analytics.totalTokens": "Total tokens",
		"analytics.totalUsers": "Total users",
		"analytics.user": "User",
		"analytics.userActivity": "User Activity",
		"analytics.usageByModel": "Usage by model",
		"analytics.excludedUsers": "Excluded Users",
		"analytics.excludedUsersDescription":
			"Excluded users are hidden from the System Overview and Per-User Breakdown sections. Your personal analytics are not affected.",
		"analytics.saving": "Saving\u2026",
		"analytics.saved": "Saved",
		"analytics.saveFailed": "Save failed",
		"analytics.overview": "Overview",
		"analytics.byUser": "By user",
		"analytics.parallelApi": "Parallel API",
		"analytics.provider": "Provider",
		"analytics.calls": "Calls",
		"analytics.messages": "Messages",
		"analytics.turbo": "Turbo",
		"analytics.extract": "Extract",
		"analytics.total": "Total",
		"analytics.webCalls": "Web calls",
		"analytics.turboSearches": "Turbo searches",
		"analytics.extractFetches": "Extract fetches",
		"analytics.parallelCost": "Parallel cost",
		"analytics.totalCalls": "Total calls",
		"analytics.imageSearches": "Image searches",
		"analytics.parallelUsage": "Usage by tool",
		"analytics.pictureTitle": "Chat pictures · {month}",
		"analytics.pictureScope":
			"Chat counts cover saved, non-incognito chats for included accounts. The shared budget includes Parallel usage from every account.",
		"analytics.picturePartial":
			"Search and preview tracking began on {date}. Billing covers the whole month.",
		"analytics.pictureHistorical":
			"This month predates picture tracking. Only recorded billing is available.",
		"analytics.pictureFrequency": "Chat turns with a picture search",
		"analytics.pictureRatio": "{searched} of {turns}",
		"analytics.pictureAttempts": "Search attempts",
		"analytics.pictureExtra": "Additional searches in the same turn",
		"analytics.pictureEmpty": "Searches with no results",
		"analytics.pictureFailed": "Failed searches",
		"analytics.pictureCandidates": "Image results returned",
		"analytics.pictureOutcomes": "Pictures in replies",
		"analytics.pictureShown": "Included in replies",
		"analytics.pictureLoaded": "Loaded in a browser",
		"analytics.pictureLoadFailed": "Failed to load",
		"analytics.pictureUnknown": "No load report",
		"analytics.pictureOutcomeNote":
			"Each searched picture counts once per reply. Reopening a chat can confirm a load.",
		"analytics.pictureSpend": "Shared Parallel budget",
		"analytics.pictureGroup": "Usage",
		"analytics.pictureList": "List price",
		"analytics.pictureCovered": "Covered by credit",
		"analytics.pictureBilled": "Charged",
		"analytics.pictureAll": "Picture searches for included accounts",
		"analytics.pictureExtras": "Additional searches",
		"analytics.pictureAllParallel": "All Parallel tools",
		"analytics.pictureRemaining":
			"{remaining} of the {allowance} monthly credit remains.",
		"analytics.pictureExtraMetered":
			"{all} picture searches counted toward list-price usage, including {extra} recorded additional searches.",
		"analytics.parallelAllowanceOf": "of {allowance} free allowance used",
		"analytics.parallelAllowanceResets":
			"Resets 1 {month} · users are charged {charged}",
		"analytics.parallelCountedAsCost": "Counted as cost",
		"analytics.parallelAtListPrice": "Usage at list price",
		"analytics.parallelFreeUsage": "Free usage",
		"analytics.parallelCountedCost": "Counted cost",
		"analytics.parallelMonthlyBreakdownCalls": "Calls",
		"analytics.monthlyBreakdown": "Monthly breakdown",
		"analytics.monthlyCost": "Monthly cost",
		"analytics.filterModels": "Filter models\u2026",
		"analytics.filterUsers": "Filter users\u2026",
		"analytics.allUsers": "All users",
		"analytics.allProviders": "All providers",
		"analytics.allModels": "All models",
		"analytics.showRetired": "Show retired",
		"analytics.modelCalls": "Model calls",
		"analytics.firstTokenMedian": "First token median",
		"analytics.firstTokenP50": "First token p50",
		"analytics.firstTokenP90": "First token p90",
		"analytics.generationP50": "Generation p50",
		"analytics.modelsActiveConfigured": "Models active / configured",
		"analytics.status": "Status",
		"analytics.statusActive": "Active",
		"analytics.statusDisabled": "Disabled",
		"analytics.statusRemoved": "Removed",
		"analytics.retiredGroupLabel":
			"Retired \u00b7 no longer offered by any provider",
		"analytics.toolsAndLatency": "Tools & latency",
		"analytics.tools": "Tools",
		"analytics.tool": "Tool",
		"analytics.failedPercent": "Failed %",
		"analytics.cachedPercent": "Served from cache %",
		"analytics.durationP50": "Duration p50",
		"analytics.commandsSkillsActions": "Commands, skills and actions",
		"analytics.name": "Name",
		"analytics.kind": "Kind",
		"analytics.uses": "Uses",
		"analytics.kindCommand": "Command",
		"analytics.kindSkill": "Skill",
		"analytics.kindClick": "Click",
		"analytics.kindRegenerate": "Regenerate",
		"analytics.kindEditResend": "Edit & resend",
		"analytics.latencyByPromptSize": "Latency by prompt size",
		"analytics.promptBucket": "Prompt size",
		"analytics.turns": "Turns",
		"analytics.reasoningTokensMedian": "Reasoning tokens median",
		"analytics.showingOfTotal": "Showing {shown} of {total}",
		"analytics.viewAllCount": "View all {total} \u2192",
		"analytics.showFewer": "Show fewer",
		"campaignCrop.backdropClose": "Close campaign screenshot cropper",
		"campaignCrop.cropAreaLabel": "Campaign screenshot crop area",
		"campaignCrop.desktopMetadata": "16:10 desktop crop",
		"campaignCrop.mobileMetadata": "9:16 mobile crop",
		"campaignCrop.modelIconMetadata": "1:1 model icon crop",
		"campaignCrop.prepareError": "Unable to prepare campaign screenshot crop.",
		"campaignCrop.previewLabel": "Crop preview",
		"campaignCrop.reset": "Reset",
		"campaignCrop.save": "Save crop",
		"campaignCrop.saveError": "Failed to save campaign screenshot crop.",
		"campaignCrop.title": "Crop campaign screenshot",
		"campaignCrop.zoom": "Zoom",
		"campaignModal.announcement": "Announcement",
		"campaignModal.back": "Back",
		"campaignModal.empty": "No campaign slides to preview.",
		"campaignModal.finish": "Finish",
		"campaignModal.label": "Campaign announcement",
		"campaignModal.next": "Next",
		"campaignModal.preview": "Preview",
		"campaignModal.previewLabel": "Campaign announcement preview",
		"campaignModal.previous": "Previous",
		"campaignModal.progressLabel": "Campaign progress",
		"campaignModal.progressSlide": "Slide {current} of {total}",
		"campaignModal.setup.label": "Setup preferences",
		"campaignModal.setup.styleHelp": "How Alfy sounds by default",
		"campaignModal.setup.appearanceHelp":
			"Follows your device unless you pick one",
		"campaignModal.setup.languageHelp": "The words in the app",
		"campaignModal.setup.language": "Language",
		"campaignModal.enlarge": "Enlarge picture",
		"campaignModal.untitled": "Untitled campaign",
		// The landing feature-note strip's chrome. The note's own words are
		// admin-authored content; these are the reusable frame around them.
		"featureNote.announcement": "New feature: {title}",
		"featureNote.dismiss": "Dismiss",
		"featureNote.new": "New",
		"featureNote.region": "New feature",
		settings_admin: "Admin",
		settings_appearance: "Appearance",
		settings_autoDetect: "Auto-detect",
		settings_avatar: "Avatar",
		// ADR-0043 slice 18a — Profile grouped sections, icon buttons, jargon clearing.
		settings_conversationStyle: "Conversation style",
		settings_conversationStyleNote: "How AlfyAI responds by default.",
		settings_interfaceLanguage: "Interface language",
		settings_interfaceLanguageNote:
			"The language used for menus and buttons. Title language can be set separately below.",
		settings_sectionAccount: "Account",
		settings_sectionAssistant: "Assistant",
		settings_sectionDataPrivacy: "Data & privacy",
		// Task 14: sticky in-page nav landmark label (jumps between the groups).
		settings_sectionPreferences: "Preferences",
		// ADR-0043 slice 18c: 5th Profile section (personal analytics merged in).
		settings_sectionYourActivity: "Your activity",
		// ADR-0043 slice 18b: Skills summary card + full-screen manager.
		settings_skillsManagerSummaryLabel: "Skills",
		settings_skillsManagerTitle: "Skills",
		settings_campaignsTab: "Campaigns",
		settings_confirmNewPassword: "Confirm new password",
		settings_createUserBtn: "Create User",
		settings_createUserDescription:
			"Create a new local account and optionally grant it admin access immediately.",
		settings_createUserTitle: "Create User",
		settings_creating: "Creating…",
		settings_currentPassword: "Current password",
		settings_archiveDescription:
			"Confirm your password to prepare a transient ZIP archive for your signed-in account.",
		settings_archiveDownloaded: "Your data archive download has started.",
		settings_clearMemoryAndKnowledge: "Clear memory and knowledge",
		settings_clearMemoryDescription:
			"Stops using your memories immediately and deletes them, along with uploaded and generated documents. If the memory service is unavailable, deletion finishes when it reconnects. Your personal instructions, chats and account stay.",
		settings_clearMemorySuccess:
			"Memory and knowledge have been cleared. Your chats are still available.",
		settings_clearWorkspaceData: "Clear workspace data",
		settings_clearWorkspaceDescription:
			"This clears chats, Knowledge Base content, app-controlled memory, generated files, and workspace continuity while keeping your login, profile settings, avatar, and historical analytics. You will be signed out after it finishes.",
		settings_clearing: "Clearing...",
		settings_dangerZone: "Danger Zone",
		settings_dark: "Dark",
		settings_defaultModel: "Default model",
		settings_deleteAccount: "Delete Account",
		settings_deleteAccountDescription: `This permanently deletes your account, chats, Knowledge Base, memories, generated files, profile preferences, and avatar. This cannot be undone.`,
		settings_deleteAccountTitle: "Delete Account",
		settings_deletePermanently: "Delete permanently",
		settings_deleting: "Deleting…",
		settings_displayName: "Display Name",
		settings_done: "Done",
		settings_emailAddress: "Email Address",
		settings_emailExample: "example@example.com",
		settings_english: "English",
		settings_enterPasswordConfirm: "Enter your password to confirm:",
		settings_hidePassword: "Hide password",
		settings_hungarian: "Hungarian",
		settings_lastAdminCannotDelete:
			"The last admin account can't be deleted. Add or promote another admin first.",
		settings_light: "Light",
		settings_memory: "Memory",
		settings_memoryHelp:
			"When on, AlfyAI learns and remembers facts about you across chats to personalize replies. Turn off to pause all learning — your existing memories are kept but nothing new is added.",
		settings_newPassword: "New password",
		settings_optionalDisplayName: "Optional display name",
		settings_passwordChanged: "Password changed.",
		settings_passwordLabel: "Password",
		settings_passwordMismatch: "New passwords do not match.",
		settings_passwordTooShort: "Password must be at least {count} characters.",
		settings_preferences: "Preferences",
		settings_privacyPolicy: "Privacy policy",
		settings_privacyControls: "Privacy and Data Controls",
		settings_privacyControlsDescription:
			"Download your account archive or clear data from this workspace. Each action requires your password before anything changes.",
		settings_deleteAccountPrivacy: "Delete account",
		settings_deleteAccountPrivacyDescription:
			"This permanently deletes your account and personal workspace data after stopping user-owned running work. Only anonymous aggregate usage and cost totals may remain. You will be signed out after it finishes.",
		settings_downloadBeforeDestructive:
			"You can download your data before continuing. The destructive action is still available whether or not you download an archive.",
		settings_downloadMyData: "Download my data",
		settings_downloadingData: "Preparing download...",
		settings_profileInformation: "Profile Information",
		settings_removePhoto: "Remove photo",
		settings_removing: "Removing...",
		settings_resetAccount: "Reset Account",
		settings_resetAccountDescription: `This wipes your chats, Knowledge Base, memories, and generated files, but keeps your login credentials, profile preferences, avatar, and historical analytics. You will need to sign in again after the reset finishes.`,
		settings_resetAccountTitle: "Reset Account",
		settings_resetDescription: `Resetting wipes your chats, Knowledge Base, memories, and generated files, but keeps your login, profile settings, and avatar. Deletion permanently removes your account too.`,
		settings_resetMemory: "Reset Memory",
		settings_resetMemoryMessage: `Forget everything in the Knowledge Base? This removes persona memory, task continuity, across-chat continuity, documents, results, workflows, and stored evidence traces, but keeps the chat conversations themselves.`,
		settings_resetting: "Resetting...",
		settings_role: "Role",
		settings_save: "Save",
		settings_saving: "Saving...",
		settings_showPassword: "Show password",
		settings_system: "System",
		settings_systemTab: "System",
		"admin.analytics": "Analytics",
		"admin.unsaved": "Unsaved changes",
		"admin.discard": "Discard",
		"admin.saveFailed": "Couldn't save. Your changes are still here.",
		settings_theme: "Theme",
		settings_titleLanguage: "Title language",
		settings_user: "User",
		settings_userEmailPlaceholder: "user@example.com",
		settings_usersTab: "Users",
		settings_yourName: "Your name",
		settings_yourPasswordPlaceholder: "Your password",
		// --- BEGIN admin Users & Campaigns redesign keys ---
		"admin.users.accountSummary":
			"{total} accounts · {admins} admins · {never} never signed in",
		"admin.users.actions": "Actions",
		"admin.users.adminGrantsNote":
			"An admin can read every conversation's metadata, change models for everyone and delete accounts.",
		"admin.users.twoStepSignIn": "Two-step sign-in",
		"admin.users.owntracksUser": "OwnTracks user",
		"admin.users.owntracksUserHelp":
			"Enter the recorder username. Clear this field to remove the assignment.",
		"admin.users.owntracksUserInvalid": "Enter a valid recorder username.",
		"admin.users.messages.owntracksUserSaved": "OwnTracks user saved.",
		"admin.users.pictureFilter": "Explicit picture filter",
		"admin.users.pictureFilterOn": "On",
		"admin.users.pictureFilterExempt": "Exempt",
		"admin.users.pictureFilterExemptAction": "Exempt",
		"admin.users.pictureFilterRestoreAction": "Filter again",
		"admin.users.twoStepOnSince": "On since {date} · {count} backup codes left",
		"admin.users.twoStepOffDetail": "Off",
		"admin.users.twoStepResetAction": "Reset two-step sign-in",
		"admin.users.twoStepResetTitle": "Reset {name}'s two-step sign-in?",
		"admin.users.twoStepResetMessage":
			"This turns it off, deletes their backup codes and signs them out everywhere. They can sign in with their password, then turn it on again.",
		"admin.users.twoStepYourCode": "Your code",
		"admin.users.twoStepReset": "Reset",
		"admin.users.twoStepResetDone": "Two-step sign-in reset.",
		"admin.users.twoStepResetFailed": "Failed to reset two-step sign-in.",
		"admin.users.twoStepSelfReset":
			"Use your own account settings to change your own two-step sign-in.",
		"admin.users.twoStepPasswordRequired": "Your password is required.",
		"admin.users.twoStepCodeRequired": "Your code is required.",
		"admin.users.createUserDescription":
			"They can change their name, password and model afterwards. There is no invite email — hand them the password yourself.",
		"admin.users.generatePassword": "Generate",
		"admin.users.errors.action": "User action failed.",
		"admin.users.errors.create": "Failed to create user.",
		"admin.users.errors.load": "Failed to load users.",
		"admin.users.lastActive.days": "{count} d ago",
		"admin.users.lastActive.hours": "{count} h ago",
		"admin.users.lastActive.minutes": "{count} min ago",
		"admin.users.lastActive.never": "Never",
		"admin.users.lastActive.now": "Just now",
		"admin.users.lastActive.yesterday": "Yesterday",
		"admin.users.nextPage": "Next",
		"admin.users.pageOf": "{page} / {pageCount}",
		"admin.users.passwordLongEnough": "{count} characters — long enough",
		"admin.users.passwordTooShort": "At least {count} characters",
		"admin.users.previousPage": "Previous",
		"admin.users.messages.demoted": "Admin access removed.",
		"admin.users.messages.promoted": "Admin access granted.",
		"admin.users.messages.sessionsRevoked": "Active sessions revoked.",
		"admin.users.messages.pictureFilterExempted":
			"The explicit picture filter is off for this person.",
		"admin.users.messages.pictureFilterRestored":
			"The explicit picture filter is on again for this person.",
		"admin.users.promoteMessage":
			"An admin can change the models and system prompt for every user, read account-level analytics for everyone, create and delete accounts, and promote other admins. You can demote {name} again at any time.",
		"admin.users.promoteTitle": "Make {name} an admin?",
		"admin.users.you": "you",
		"admin.campaigns.actionDestination": "Action destination",
		"admin.campaigns.actionLabel": "Action label",
		"admin.campaigns.actionLabelPlaceholder": "Try a report",
		"admin.campaigns.addSlide": "Add slide",
		"admin.campaigns.analyticsCompletedLabel": "Completed",
		"admin.campaigns.analyticsReplayed": "Replayed",
		"admin.campaigns.analyticsShown": "Shown",
		"admin.campaigns.analyticsSkipped": "Skipped",
		"admin.campaigns.archivedOn": "archived {date}",
		"admin.campaigns.archivedReadOnly":
			"Archived campaigns can't change. Duplicate as draft to edit.",
		"admin.campaigns.assetAdd": "Add",
		"admin.campaigns.assetAttachedShort": "Attached screenshot",
		"admin.campaigns.assetRecrop": "Re-crop",
		"admin.campaigns.assetRecropUnavailable":
			"The original upload for this crop is no longer available. Replace the screenshot to crop it again.",
		"admin.campaigns.assetRemove": "Remove",
		"admin.campaigns.assetReplace": "Replace",
		"admin.campaigns.campaignMenuLabel": "Campaign",
		"admin.campaigns.campaignMenuTrigger": "Campaign actions",
		"admin.campaigns.checklist.allPass": "{passed} of {total} checks pass ·",
		"admin.campaigns.checklist.fail.actionDestination": "Action destination",
		"admin.campaigns.checklist.fail.actionLabel": "Action label in {language}",
		"admin.campaigns.checklist.fail.alt": "{language} alt text",
		"admin.campaigns.checklist.fail.dataDisclosure": "A data-disclosure slide",
		"admin.campaigns.checklist.fail.layout": "Slide layout",
		"admin.campaigns.checklist.fail.localizedBody": "{language} body",
		"admin.campaigns.checklist.fail.localizedTitle": "{language} title",
		"admin.campaigns.checklist.fail.localizedTitleAndBody":
			"{language} title and body",
		"admin.campaigns.checklist.fail.name": "Campaign name",
		"admin.campaigns.checklist.fail.noteShape":
			"One standard feature slide, no screenshot",
		"admin.campaigns.checklist.fail.order": "Slide order",
		"admin.campaigns.checklist.fail.purpose": "Slide purpose",
		"admin.campaigns.checklist.fail.releaseVersion": "Release version",
		"admin.campaigns.checklist.fail.setupControls": "Setup controls",
		"admin.campaigns.checklist.fail.setupSlide": "Exactly one setup slide",
		"admin.campaigns.checklist.fail.slides": "At least one slide",
		"admin.campaigns.checklist.fail.tourKind":
			"Tour kind: Document, App, Canvas or Image",
		"admin.campaigns.checklist.fail.tourShape":
			"One summary slide, then three standard slides",
		"admin.campaigns.checklist.fail.type": "Campaign type",
		"admin.campaigns.checklist.failing":
			"{count} check{count, plural, one {} other {s}} failing",
		"admin.campaigns.checklist.inSlideMenu": "in the slide ⋯ menu",
		"admin.campaigns.checklist.passing": "{count} pass",
		"admin.campaigns.checklist.readyToPublish": "Ready to publish",
		"admin.campaigns.checklist.rule.actionDestination":
			"Action destinations are allowed ones",
		"admin.campaigns.checklist.rule.actionLabel":
			"Action labels in both languages",
		"admin.campaigns.checklist.rule.alt": "Alt text for every image",
		"admin.campaigns.checklist.rule.dataDisclosure": "A data-disclosure slide",
		"admin.campaigns.checklist.rule.layout": "Every slide has a layout",
		"admin.campaigns.checklist.rule.localized":
			"Title and body in both languages",
		"admin.campaigns.checklist.rule.name": "Campaign name",
		"admin.campaigns.checklist.rule.noteShape":
			"One standard feature slide, no screenshot",
		"admin.campaigns.checklist.rule.order": "Slides are in a valid order",
		"admin.campaigns.checklist.rule.purpose": "Every slide has a purpose",
		"admin.campaigns.checklist.rule.releaseVersion": "Release version",
		"admin.campaigns.checklist.rule.setupControls":
			"Setup controls are placed correctly",
		"admin.campaigns.checklist.rule.setupSlide": "Exactly one setup slide",
		"admin.campaigns.checklist.rule.slides": "At least one slide",
		"admin.campaigns.checklist.rule.tourKind":
			"Tour belongs to a Document, App, Canvas or Image",
		"admin.campaigns.checklist.rule.tourShape":
			"One summary slide, then three standard slides",
		"admin.campaigns.checklist.rule.type": "Campaign type",
		"admin.campaigns.checklist.slideHasIssues": "This slide has failing checks",
		"admin.campaigns.cropMetadata":
			"Slide {number} · {ratio} · saved as WebP {size}",
		"admin.campaigns.destination.admin": "Administration",
		"admin.campaigns.destination.chat": "New chat",
		"admin.campaigns.destination.chatgptImport": "Import from ChatGPT",
		"admin.campaigns.destination.home": "Home",
		"admin.campaigns.destination.knowledge": "Knowledge",
		"admin.campaigns.destination.none": "No action button",
		"admin.campaigns.destination.notAllowed": "not an allowed destination",
		"admin.campaigns.destination.profile": "Profile",
		"admin.campaigns.destination.settings": "Settings",
		"admin.campaigns.duplicateAsDraft": "Duplicate as draft",
		"admin.campaigns.editCampaignDescription":
			"Rename this campaign. Its slides stay as they are.",
		"admin.campaigns.editDetailsTitle": "Campaign details",
		"admin.campaigns.fieldError.actionLabel": "{language} label is empty.",
		"admin.campaigns.fieldError.alt": "{language} alt text is empty.",
		"admin.campaigns.fieldError.body": "{language} body is empty.",
		"admin.campaigns.fieldError.title": "{language} title is empty.",
		"admin.campaigns.finishedAllSlides": "Finished all {count} slides",
		"admin.campaigns.howItPerformed": "How it performed",
		"admin.campaigns.language.en": "English",
		"admin.campaigns.language.hu": "Magyar",
		"admin.campaigns.liveSince": "live since {date}",
		"admin.campaigns.menu.copyEnToHu": "Copy English to Magyar",
		"admin.campaigns.menu.deleteSlide": "Delete slide",
		"admin.campaigns.menu.layout": "Layout — {value}",
		"admin.campaigns.menu.moveDown": "Move down",
		"admin.campaigns.menu.moveUp": "Move up",
		"admin.campaigns.menu.purpose": "Purpose — {value}",
		"admin.campaigns.menu.setupControls": "Setup controls — {count}",
		"admin.campaigns.menu.setupControlsNone": "Setup controls — none",
		"admin.campaigns.mobileFallsBack": "Uses the desktop crop",
		"admin.campaigns.mobileFallsBackHelp":
			"Without its own 9:16 crop, phones show the desktop screenshot letterboxed.",
		"admin.campaigns.note.actionHelp":
			"An optional link at the end of the note.",
		"admin.campaigns.note.bodyHint":
			"Briefly say what the feature does. Aim for 200 characters on a phone.",
		"admin.campaigns.note.count":
			"{count} note{count, plural, one {} other {s}}",
		"admin.campaigns.note.editorTitle": "Note",
		"admin.campaigns.note.menuLabel": "Note actions",
		"admin.campaigns.note.menuTrigger": "Note actions",
		"admin.campaigns.note.tag": "Note",
		"admin.campaigns.newCampaign": "New campaign",
		"admin.campaigns.newCampaignDescription":
			"Name it and pick what it is for. A campaign takes slides; a feature note is one card on the landing page.",
		"admin.campaigns.previewDesktop": "Desktop preview",
		"admin.campaigns.previewDevice": "Preview size",
		"admin.campaigns.previewMobile": "Phone preview",
		"admin.campaigns.publishedReadOnly":
			"Published slides can't change. Duplicate as draft to edit.",
		"admin.campaigns.purpose.dataDisclosure": "Data disclosure",
		"admin.campaigns.purpose.feature": "Feature",
		"admin.campaigns.saveDetails": "Save details",
		"admin.campaigns.serverIssues": "The server rejected this campaign:",
		"admin.campaigns.setupControl.aiStyle": "AI style",
		"admin.campaigns.setupControl.modelDefault": "Default model",
		"admin.campaigns.setupControl.theme": "Theme",
		"admin.campaigns.setupControl.uiLanguage": "Interface language",
		"admin.campaigns.setupControls": "Setup controls",
		"admin.campaigns.setupControlsHelp":
			"Controls shown on this slide so people can set them up straight away.",
		"admin.campaigns.setupControlsStray":
			"This slide is no longer a first-run setup slide, so these controls block publishing — clear them.",
		"admin.campaigns.setupControlsUnavailable":
			"Setup controls only work on the setup slide of a first-run campaign.",
		"admin.campaigns.slideAction": "Action",
		"admin.campaigns.slideActionHelp":
			"An optional button on the slide. Destinations are restricted to pages inside the app, and the label is required in both languages once a destination is set.",
		"admin.campaigns.slideAlt": "Alt text",
		"admin.campaigns.slideAltHelp":
			"Describes the screenshot for screen readers. Required in both languages once an image is attached.",
		"admin.campaigns.slideBody": "Body",
		"admin.campaigns.slideLayout": "Layout",
		"admin.campaigns.slideLayoutHelp":
			"A setup slide carries the first-run setup controls; a standard slide is content only.",
		"admin.campaigns.slideMenuLabel": "Slide",
		"admin.campaigns.slideMenuTrigger": "Slide {number} actions",
		"admin.campaigns.slideOptionsDescription":
			"Layout, purpose and setup controls are validated when the campaign is published.",
		"admin.campaigns.slideOptionsTitle": "Slide {number} options",
		"admin.campaigns.slidePurpose": "Purpose",
		"admin.campaigns.slidePurposeHelp":
			"A first-run campaign needs at least one data-disclosure slide, which is what tells people what the app stores.",
		"admin.campaigns.slideTitle": "Title",
		"admin.campaigns.typeHelp":
			"A first-run campaign greets new accounts once; a release update announces a version to everyone; a feature note is one landing-page line about a smaller feature.",
		"admin.campaigns.untitledCampaign": "Untitled campaign v{version}",
		"admin.campaigns.updatedOn": "updated {date}",
		// --- END admin Users & Campaigns redesign keys ---
		// ---------------------------------------------------------------
		// Admin System screen redesign. Appended as one block so the three
		// redesign branches do not collide in the middle of the file.
		// ---------------------------------------------------------------
		"admin.system.nav.readOnly": "Read-only",
		"admin.system.pages.general": "General",
		"admin.system.pages.models": "Models & providers",
		"admin.system.pages.aiTasks": "AI tasks",
		"admin.system.pages.integrations": "Integrations & keys",
		"admin.system.pages.limits": "Limits",
		"admin.system.pages.skills": "Skills",
		"admin.system.pages.advanced": "Advanced",
		"admin.system.pages.memory": "Memory",
		"admin.system.pages.diagnostics": "Diagnostics",
		"admin.system.search.placeholder": "Search system settings",
		"admin.system.search.a11y": "Search system settings",
		"admin.system.search.empty": "Nothing matches “{query}”.",
		"admin.system.search.results": "{count} settings match",
		"admin.system.search.goTo": "Go to {page}",
		"admin.system.appliesImmediately": "Applies immediately",
		"admin.system.unsaved": "Unsaved",
		"admin.system.unsavedRow": "{label} has unsaved changes",
		"admin.system.defaultLabel": "Default",
		"admin.system.valueLabel": "Value",
		"admin.system.settingLabel": "Setting",
		"admin.system.takesEffect": "Takes effect",
		"admin.system.effect.live": "live",
		"admin.system.effect.nextRun": "next run",
		"admin.system.effect.restart": "restart",
		"admin.system.effect.liveHint":
			"Read fresh on the next call — saving is enough.",
		"admin.system.effect.nextRunHint":
			"Applied when the scheduler computes its next run.",
		"admin.system.effect.restartHint": "Read at start-up — needs a restart.",
		"admin.system.effect.unwired": "no effect yet",
		"admin.system.effect.unwiredHint":
			"Nothing reads this value, so the field is read-only until something does.",
		// Shown IN the row, under the disabled control. The chip in the last
		// column is easy to miss; this is the sentence that stops an admin
		// typing a number and believing it landed.
		"admin.system.effect.unwiredNote":
			"Not connected yet — changing this has no effect.",
		"admin.system.resetToDefault": "Reset to default",
		"admin.system.resetToDefaultA11y": "Reset {label} to its default",
		"admin.system.emptyValue": "not set",
		"admin.system.invalid.number": "Whole number required.",
		"admin.system.invalid.min": "Must be at least {limit}.",
		"admin.system.invalid.max": "Must be at most {limit}.",
		"admin.system.invalid.option": "Pick one of the listed values.",
		"admin.system.invalid.url": "Must be a full http:// or https:// address.",
		"admin.system.invalid.localModel":
			"Choose an AlfyAI model for background processing.",
		"admin.system.invalidCount": "{count} value cannot be saved",
		"admin.system.invalidCountPlural": "{count} values cannot be saved",
		"admin.discoverNone": "No models discovered.",
		"admin.discoverFound": "Found {count} models. Creating…",
		"admin.discoverCreated": "Created {count} models.",
		"admin.discoverFailed": "Could not discover models from this provider.",
		"admin.reorderFailed": "Could not change the failover order.",
		"admin.providerTestOk": "Connection works.",
		"admin.providerTestFailed": "Connection failed.",
		"admin.system.unit.ms": "ms",
		"admin.system.unit.s": "s",
		"admin.system.unit.min": "min",
		"admin.system.unit.days": "days",
		"admin.system.unit.months": "months",
		"admin.system.unit.mb": "MB",
		"admin.system.unit.chars": "chars",
		"admin.system.unit.tokens": "tok",
		"admin.system.unit.words": "words",
		"admin.system.leave.titleOne": "Leave 1 unsaved change?",
		"admin.system.leave.titleMany": "Leave {count} unsaved changes?",
		"admin.system.leave.description":
			"They are listed so you can decide, rather than being described as “changes”.",
		"admin.system.leave.keepEditing": "Keep editing",
		"admin.system.leave.discardAndLeave": "Discard and leave",
		"admin.system.leave.saveAndLeave": "Save and leave",
		"admin.system.secret.set": "Set",
		"admin.system.secret.notSet": "Not set",
		"admin.system.secret.replace": "Replace",
		"admin.system.secret.add": "Add key",
		"admin.system.secret.cancel": "Keep current",
		"admin.system.secret.lastChanged": "last changed {date}",
		"admin.system.secret.writeOnly":
			"Write-only — it is never sent back to the browser.",
		"admin.system.secret.newValue": "New value for {label}",
		"admin.system.general.title": "General",
		"admin.system.general.description":
			"Choose which chat features are available and which version number people see.",
		"admin.system.providers.title": "Providers",
		"admin.system.providers.description":
			"Order is failover order — move a provider to change it. Every model select on this screen is built from the providers that are switched on here.",
		"admin.system.providers.enabledOnly": "Enabled only",
		"admin.system.providers.add": "Add provider",
		"admin.system.providers.modelCount": "{count} models",
		"admin.system.providers.modelCountOne": "1 model",
		"admin.system.providers.modelsOn": "Models on {provider}",
		"admin.system.providers.menu": "More actions for {provider}",
		"admin.system.providers.discover": "Discover models from /models",
		"admin.system.providers.manage": "Manage models & pricing",
		"admin.system.providers.edit": "Edit provider",
		"admin.system.providers.test": "Test connection",
		"admin.system.providers.delete": "Delete provider…",
		"admin.system.providers.moveUp": "Move {provider} up",
		"admin.system.providers.moveDown": "Move {provider} down",
		"admin.system.providers.toggleA11y": "Enable {provider}",
		"admin.system.providers.expandA11y": "Show models on {provider}",
		"admin.system.providers.priceWindows": "Price windows · {count}",
		"admin.system.priceWindows": "Price windows",
		"admin.system.modelFree": "free",
		"admin.system.providers.hidden": "Hidden",
		"admin.system.providers.default": "Default",
		"admin.system.providers.perMillion": "{input} / {output} per 1M in/out",
		"admin.system.providers.emptyFiltered": "No provider is switched on.",
		"admin.system.failover.title": "Timeout failover",
		"admin.system.failover.description":
			"A rule about all models, so it is its own card.",
		"admin.system.failover.summary":
			"If a model has not started answering within {seconds} s, the request is retried once on {model}. The user sees one answer, never an error.",
		"admin.system.failover.summaryOff":
			"Switched off: a slow model is not retried anywhere else.",
		"admin.system.failover.enabled": "Retry slow requests on another model",
		"admin.system.failover.timeout": "Give up after",
		"admin.system.failover.timeoutMeaning":
			"Measured to the first token, not to completion.",
		"admin.system.failover.target": "Retry on",
		"admin.system.failover.targetMeaning":
			"Pick something cheap and always-on.",
		"admin.system.newAccounts.title": "New accounts",
		"admin.system.newAccounts.description":
			"What a person gets before they change anything.",
		"admin.system.newAccounts.meaning":
			"Existing accounts keep the model they chose.",
		"admin.system.atlas.title": "Atlas research reports",
		"admin.system.atlas.description": "Five stages, five model choices.",
		"admin.system.atlas.workerEnabled": "Worker enabled",
		"admin.system.atlas.tabs.models": "Models per task",
		"admin.system.atlas.tabs.worker": "Worker & limits",
		"admin.system.atlas.tabs.depth": "Research depth",
		"admin.system.atlas.taskColumn": "Task",
		"admin.system.atlas.modelColumn": "Model",
		"admin.system.atlas.inherit": "Inherit — {model}",
		"admin.system.atlas.inheritNote":
			"A task left on Inherit follows the Atlas synthesis or audit model it belongs to. Those two are on the Worker & limits tab.",
		"admin.system.atlas.tasks.ask.label": "Ask",
		"admin.system.atlas.tasks.ask.meaning":
			"Turns the request into a research brief and asks the clarifying question.",
		"admin.system.atlas.tasks.researcher.label": "Researcher",
		"admin.system.atlas.tasks.researcher.meaning":
			"Runs each research question against the web and reads the pages.",
		"admin.system.atlas.tasks.outline.label": "Outline",
		"admin.system.atlas.tasks.outline.meaning":
			"Decides the sections the report will have, and their order.",
		"admin.system.atlas.tasks.writer.label": "Writer",
		"admin.system.atlas.tasks.writer.meaning":
			"Writes each section from the evidence index, sentence by sentence.",
		"admin.system.atlas.tasks.critic.label": "Critic",
		"admin.system.atlas.tasks.critic.meaning":
			"Reviews coverage and asks for the rounds that are still missing.",
		"admin.system.memory.title": "Memory",
		"admin.system.memory.description":
			"Decides what is worth remembering, and merges duplicates overnight.",
		"admin.system.titles.title": "Conversation titles",
		"admin.system.titles.description": "Names a chat after the first exchange.",
		"admin.system.titles.promptSection": "Prompt",
		"admin.system.titles.langEn": "English",
		"admin.system.titles.langHu": "Magyar",
		"admin.system.titles.complete": "complete",
		"admin.system.titles.incomplete": "empty",
		"admin.system.titles.basePrompt": "System prompt",
		"admin.system.titles.appendix": "Code appendix",
		"admin.system.summarizer.title": "Context summarizer",
		"admin.system.summarizer.description":
			"Compresses long conversations when the window fills.",
		"admin.system.systemPrompt.title": "System prompt",
		"admin.system.systemPrompt.description":
			"Prepended to every normal chat. Atlas and the tasks above use their own prompts.",
		"admin.system.charCount": "{count} / {max} characters",
		"admin.system.integrations.title": "Integrations & keys",
		"admin.system.integrations.description":
			"Every secret in the product, in one place and one idiom.",
		"admin.system.integrations.webResearch": "Web research",
		"admin.system.integrations.documentExtraction": "Document extraction",
		"admin.system.integrations.pictures": "Pictures",
		"admin.system.integrations.video": "Video",
		"admin.system.integrations.videoHelp":
			"An LTX server makes a short clip from a still picture. Without its address Alfy cannot make videos at all.",
		"admin.system.integrations.webPush": "Web push notifications",
		"admin.mineruStatus.title": "MinerU status",
		"admin.mineruStatus.description":
			"What the configured MinerU server reports about itself.",
		"admin.mineruStatus.recheck": "Re-check",
		"admin.mineruStatus.checking": "Checking…",
		"admin.mineruStatus.loading": "Reading MinerU's capabilities…",
		"admin.mineruStatus.reachable": "Reachable",
		"admin.mineruStatus.unreachable": "Unreachable",
		"admin.mineruStatus.unknown": "Not checked yet",
		"admin.mineruStatus.cached": "cached",
		"admin.mineruStatus.checked": "Checked {time}",
		"admin.mineruStatus.endpoint": "Endpoint",
		"admin.mineruStatus.version": "Version",
		"admin.mineruStatus.tiers": "Quality tiers",
		"admin.mineruStatus.outputFormats": "Output formats",
		"admin.mineruStatus.accessLevel": "Access level",
		"admin.mineruStatus.maxFileSize": "Largest file",
		"admin.mineruStatus.maxPages": "Most pages per file",
		"admin.mineruStatus.none": "—",
		"admin.mineruStatus.errors.load": "Failed to read MinerU's status",
		"admin.system.limits.title": "Limits",
		"admin.system.limits.description":
			"Hard ceilings. Every one of them is felt by a user as a refusal, so each says what the refusal looks like.",
		"admin.system.skills.title": "Skills",
		"admin.system.skills.description":
			"Editing a skill opens the dialog instead of growing a form inside the list, so the list never moves under you.",
		"admin.system.skills.new": "New skill",
		"admin.system.skills.editTitle": "Edit skill",
		"admin.system.skills.createTitle": "New skill",
		"admin.system.skills.dialogHint":
			"Changes here are saved with this dialog, not with the page's Save bar.",
		"admin.system.skills.menu": "More actions for {name}",
		"admin.system.skills.unpublish": "Unpublish",
		"admin.system.skills.policyNote":
			"Choose how long the skill stays active, when it asks questions, and how it uses notes and sources.",
		"admin.system.skills.durationPolicy": "Duration policy",
		"admin.system.skills.questionPolicy": "Question policy",
		"admin.system.skills.notesPolicy": "Notes policy",
		"admin.system.skills.sourceScope": "Source scope",
		"admin.system.skills.duration.next_message": "Next message only",
		"admin.system.skills.duration.session": "Whole session",
		"admin.system.skills.question.none": "Never ask",
		"admin.system.skills.question.ask_when_needed": "Ask when needed",
		"admin.system.skills.notes.none": "Keep no notes",
		"admin.system.skills.notes.create_private_notes": "Keep working notes",
		"admin.system.skills.scope.selected_sources_only": "Selected sources only",
		"admin.system.skills.scope.all_sources": "All sources",
		"admin.system.skills.scope.web_and_files": "Web and files",
		"admin.system.skills.activationHint": "One per line.",
		"admin.system.advanced.title": "Advanced",
		"admin.system.advanced.restartFree": "Restart-free",
		"admin.system.advanced.description":
			"{count} settings that used to exist only in the environment file. Every one of them is read fresh on the next call, so saving here is enough — no restart, no deploy.",
		// Appended only when the page is actually showing an inert row, so the
		// headline count never silently includes settings that cannot be
		// changed. The count shrinks as keys get wired up and passes through 1
		// on its way to none, so the verb agrees with it rather than saying
		// "1 more are listed". The branch bodies hold no placeholder of their
		// own — $lib/i18n's plural matcher does not recurse.
		"admin.system.advanced.unwiredCount":
			"{count} more {count, plural, one {setting is} other {settings are}} listed but not connected to anything yet, and shown read-only.",
		"admin.system.advanced.search": "Filter advanced settings",
		"admin.system.advanced.effectiveConfig": "Effective config",
		"admin.system.advanced.keyCount": "{count} keys",
		"admin.system.advanced.collapse": "Collapse {group}",
		"admin.system.advanced.expand": "Expand {group}",
		"admin.system.advanced.groups.limits": "Resource limits",
		"admin.system.advanced.groups.atlas": "Atlas internals",
		"admin.system.advanced.groups.embeddings": "Embeddings & reranker",
		"admin.system.advanced.groups.memory": "Memory & working set",
		"admin.system.advanced.groups.routing": "Routing tuning",
		"admin.system.advanced.groups.models": "Built-in model tuning",
		"admin.system.advanced.groups.integrations": "Integrations",
		"admin.system.advanced.groups.debug": "Debug & stream limits",
		"admin.system.advanced.sandboxTitle": "Sandbox — compiled in",
		"admin.system.advanced.sandboxNote":
			"Not settable anywhere. Whichever limit is tighter bites first — which is why the numbers on the left can look ignored.",
		"admin.system.advanced.teiWarning":
			"Changing the embedder model does not re-embed anything. Stored vectors stay in the old model's space and stop matching new ones until they are rebuilt.",
		"admin.system.advanced.contextRule":
			"Change the context window and the other three re-derive — warn at 80%, fill to 90%, message length from that. Set one yourself and it stays. But if the fill point or the warning is not below the window, the whole set silently reverts to the environment values, with no error.",
		"admin.system.advanced.routingReference":
			"Shown for reference, set in the environment:",
		"admin.system.advanced.owntracksWarning":
			"Not URL-checked — the server will fetch whatever you put here.",
		"admin.system.advanced.model1": "Model 1",
		"admin.system.advanced.model2": "Model 2",
		"admin.system.advanced.envOnlyTitle": "Environment only",
		"admin.system.advanced.envOnlyNote":
			"These stay in the environment file on purpose: they choose what container runs, where it binds, which container gets a command, or they are the key that encrypts every stored provider secret. A restart is required for any of them.",
		"admin.system.diagnostics.title": "Diagnostics",
		"admin.system.diagnostics.description":
			"Read-only. Nothing on this page is a setting — it is what the system currently is.",
		"admin.system.diagnostics.rerun": "Re-run checks",
		"admin.system.diagnostics.checked": "Checked {time}",
		"admin.system.diagnostics.tabs.toolHealth": "Tool health",
		"admin.system.diagnostics.tabs.effectiveConfig": "Effective configuration",
		"admin.system.diagnostics.tabs.routing": "Routing coverage",
		"admin.system.diagnostics.degradedOne": "1 degraded.",
		"admin.system.diagnostics.degradedMany": "{count} degraded.",
		"admin.system.diagnostics.degradedDetail":
			"Every one of them is visible from the chat as a slower or missing result.",
		"admin.system.diagnostics.generated": "Generated {time} · {count} keys",
		"admin.system.diagnostics.filter.overridden": "Overridden only · {count}",
		"admin.system.diagnostics.filter.env": "Set by env · {count}",
		"admin.system.diagnostics.filter.hidden":
			"Never surfaced in the UI · {count}",
		"admin.system.diagnostics.filter.all": "All keys",
		"admin.system.diagnostics.overridesEnv": "overrides env {value}",
		"admin.system.diagnostics.noOverride": "no admin override",
		"admin.system.diagnostics.builtInNote":
			"Built-in model resolution: each built-in key with what it resolves to, where from, and a warning when an admin value shadows a working env value.",
		"admin.system.diagnostics.routingNote":
			"Refreshes every 60 s · open feed lists stay open",
		"admin.system.diagnostics.refreshNow": "Refresh now",
		"admin.system.dialog.savedHere":
			"Changes here are saved with this dialog, not with the page's Save bar.",
		"admin.system.dialog.providerIdFixed":
			"Fixed after creation — config keys point at it.",
		"admin.system.dialog.availability": "Availability",
		"admin.system.dialog.enabledForEveryone": "Enabled for everyone",
		"admin.system.dialog.icon": "Icon",
		"admin.system.dialog.iconReplace": "Replace",
		"admin.system.dialog.iconRecrop": "Re-crop",
		"admin.system.dialog.iconRemove": "Remove",
		"admin.system.dialog.lastTest": "Last test {time}",
		"admin.system.dialog.saveProvider": "Save provider",
		"admin.system.dialog.freeText":
			"Or type a model name that is not in the list",
		"admin.system.dialog.useFreeText": "Use free text instead",
		"admin.system.dialog.usePicker": "Pick from the list instead",
		"admin.system.dialog.fallbackWait": "Wait before falling back",
		"admin.system.dialog.fallbackDescription":
			"Used when this provider answers 429. Separate from the global timeout failover.",
		"admin.system.deleteProvider.title": "Delete {name}?",
		"admin.system.deleteProvider.message":
			"Its models and pricing go with it. Any model select still pointing at it falls back to the default model.",
		"admin.system.deleteModel.title": "Delete {name}?",
		"admin.system.deleteModel.message":
			"The model and its price windows are removed from this provider.",
		"admin.system.removeRegion.title": "Remove {name}?",
		"admin.system.removeRegion.message":
			"The downloaded extract and the built graph are deleted. Requesting the region again re-downloads and rebuilds it.",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUTS.label": "Files per run",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUTS.meaning":
			"How many files one request may produce.",
		"admin.system.keys.FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES.label":
			"Source data cap",
		"admin.system.keys.FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES.meaning":
			"Largest payload a run may read from the conversation.",
		"admin.system.keys.FILE_PRODUCTION_MAX_PROJECTION_BYTES.label":
			"Derived data cap",
		"admin.system.keys.FILE_PRODUCTION_MAX_PROJECTION_BYTES.meaning":
			"Largest projection built from that payload.",
		"admin.system.keys.FILE_PRODUCTION_MAX_PDF_PAGES.label": "Pages per PDF",
		"admin.system.keys.FILE_PRODUCTION_MAX_PDF_PAGES.meaning":
			"Hard stop for a generated document.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_ROWS.label": "Rows per table",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_ROWS.meaning":
			"Rows in one generated spreadsheet or table.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_COLUMNS.label":
			"Columns per table",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_COLUMNS.meaning":
			"Columns in that table.",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_DATA_POINTS.label":
			"Points per chart",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_DATA_POINTS.meaning":
			"Data points across all series.",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_SERIES.label":
			"Series per chart",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_SERIES.meaning":
			"Lines or bar groups in one chart.",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_COUNT.label":
			"Images per document",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_COUNT.meaning":
			"Pictures embeddable in one file.",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_BYTES.label": "Image size",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_BYTES.meaning":
			"Per-picture ceiling.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES.label":
			"All images",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES.meaning":
			"Combined picture bytes in one run.",
		"admin.system.keys.FILE_PRODUCTION_SANDBOX_TIMEOUT_MS.label":
			"Generation timeout",
		"admin.system.keys.FILE_PRODUCTION_SANDBOX_TIMEOUT_MS.meaning":
			"Wall clock for the code that builds the file.",
		"admin.system.keys.FILE_PRODUCTION_RENDERER_TIMEOUT_MS.label":
			"Render timeout",
		"admin.system.keys.FILE_PRODUCTION_RENDERER_TIMEOUT_MS.meaning":
			"Wall clock for turning it into a document.",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES.label":
			"Output file size",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES.meaning":
			"Ceiling for one produced file.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES.label":
			"All outputs",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES.meaning":
			"Combined bytes one run may write to disk.",
		"admin.system.keys.FILE_PRODUCTION_STALE_ATTEMPT_MS.label":
			"Abandoned file production timeout",
		"admin.system.keys.FILE_PRODUCTION_STALE_ATTEMPT_MS.meaning":
			"Silence after which a stuck file is offered again.",
		"admin.system.keys.FILE_PRODUCTION_WORKER_ENABLED.label":
			"File production worker",
		"admin.system.keys.FILE_PRODUCTION_WORKER_ENABLED.meaning":
			"Off queues new files and says so; nothing is lost.",
		"admin.system.keys.DOCUMENT_EXTRACTION_WORKER_ENABLED.label":
			"Document extraction worker",
		"admin.system.keys.DOCUMENT_EXTRACTION_WORKER_ENABLED.meaning":
			"Off pauses every queued document; nothing is lost.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_CONCURRENCY.label":
			"Documents at once",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_CONCURRENCY.meaning":
			"Documents being read across everyone at the same time.",
		"admin.system.keys.DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY.label":
			"Documents at once · per person",
		"admin.system.keys.DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY.meaning":
			"Stops one person's batch filling every slot.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_ATTEMPTS.label":
			"Extraction attempts",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_ATTEMPTS.meaning":
			"Automatic tries before a document is called failed.",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_BASE_MS.label":
			"First retry wait",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_BASE_MS.meaning":
			"Pause before the second try; it triples after that.",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_MAX_MS.label":
			"Longest retry wait",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_MAX_MS.meaning":
			"Ceiling the growing retry pause stops at.",
		"admin.system.keys.DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS.label":
			"Document service outage patience",
		"admin.system.keys.DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS.meaning":
			"How long a document keeps waiting while the reader is unreachable.",
		"admin.system.keys.DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS.label":
			"Abandoned attempt timeout",
		"admin.system.keys.DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS.meaning":
			"Silence after which a document is handed to another worker.",
		"admin.system.keys.DOCUMENT_EXTRACTION_HEARTBEAT_MS.label":
			"Extraction heartbeat",
		"admin.system.keys.DOCUMENT_EXTRACTION_HEARTBEAT_MS.meaning":
			"How often a working extraction says it is still alive.",
		"admin.system.keys.DOCUMENT_EXTRACTION_INLINE_BUDGET_MS.label":
			"Upload wait for plain text",
		"admin.system.keys.DOCUMENT_EXTRACTION_INLINE_BUDGET_MS.meaning":
			"How long an upload waits for a text file to finish.",
		"admin.system.keys.DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS.label":
			"Send wait for attachments",
		"admin.system.keys.DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS.meaning":
			"How long Send waits for an attachment that is nearly ready.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES.label":
			"Plain-text upload limit",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES.meaning":
			"Largest text file read straight in without a parser.",
		"admin.system.keys.ATLAS_STALE_MONTHS.label":
			"Call a statistic stale after",
		"admin.system.keys.ATLAS_STALE_MONTHS.meaning":
			"Older figures are moved into Limitations.",
		"admin.system.keys.TEI_EMBEDDER_URL.label": "Embedder endpoint",
		"admin.system.keys.TEI_EMBEDDER_URL.meaning":
			"Where text is turned into vectors. Empty switches semantic search off.",
		"admin.system.keys.TEI_EMBEDDER_MODEL.label": "Embedder model",
		"admin.system.keys.TEI_EMBEDDER_MODEL.meaning":
			"The served model name at that endpoint.",
		"admin.system.keys.TEI_EMBEDDER_BATCH_SIZE.label": "Texts per embed call",
		"admin.system.keys.TEI_EMBEDDER_BATCH_SIZE.meaning":
			"Must not exceed the server's own batch limit.",
		"admin.system.keys.TEI_EMBEDDER_DIMENSIONS.label": "Embedding size",
		"admin.system.keys.TEI_EMBEDDER_DIMENSIONS.meaning":
			"Cuts every vector to this many values. 0 keeps the model's own size.",
		"admin.system.keys.TEI_RERANKER_URL.label": "Reranker endpoint",
		"admin.system.keys.TEI_RERANKER_URL.meaning":
			"Re-scores search hits. Empty switches reranking off.",
		"admin.system.keys.TEI_RERANKER_MODEL.label": "Reranker model",
		"admin.system.keys.TEI_RERANKER_MODEL.meaning":
			"The served model name there.",
		"admin.system.keys.TEI_RERANKER_MAX_TEXTS.label": "Candidates per rerank",
		"admin.system.keys.TEI_RERANKER_MAX_TEXTS.meaning":
			"Hits sent for re-scoring at once.",
		"admin.system.keys.TEI_TIMEOUT_MS.label": "Embedding timeout",
		"admin.system.keys.TEI_TIMEOUT_MS.meaning":
			"Wall clock for one embedder or reranker call.",
		"admin.system.keys.HINDSIGHT_URL.label": "Hindsight service address",
		"admin.system.keys.HINDSIGHT_URL.meaning":
			"Private address of the Hindsight service. The deployment configuration must allow this address.",
		"admin.system.keys.HINDSIGHT_WORKER_ENABLED.label":
			"Hindsight background processing",
		"admin.system.keys.HINDSIGHT_WORKER_ENABLED.meaning":
			"Runs queued Hindsight Memory jobs when the deployment's restore hold is off.",
		"admin.system.keys.HINDSIGHT_CONCURRENCY.label": "Parallel Hindsight jobs",
		"admin.system.keys.HINDSIGHT_CONCURRENCY.meaning":
			"Maximum number of Hindsight Memory jobs the app runs at once. The service limits model calls separately.",
		"admin.system.keys.MEMORY_JUDGE_DRY_RUN.label": "Judge dry run",
		"admin.system.keys.MEMORY_JUDGE_DRY_RUN.meaning":
			"The judge decides and logs, but writes nothing to the profile.",
		"admin.system.keys.MEMORY_JUDGE_IDLE_MINUTES.label": "Wait before judging",
		"admin.system.keys.MEMORY_JUDGE_IDLE_MINUTES.meaning":
			"Quiet minutes after a conversation before memories are extracted.",
		"admin.system.keys.MEMORY_CONSOLIDATION_INTERVAL_MINUTES.label":
			"Consolidation sweep",
		"admin.system.keys.MEMORY_CONSOLIDATION_INTERVAL_MINUTES.meaning":
			"How often stored memories are merged and tidied.",
		"admin.system.keys.MEMORY_RECALL_CORE_PERCENT.label":
			"Basics share of recall (%)",
		"admin.system.keys.MEMORY_RECALL_CORE_PERCENT.meaning":
			"Percent of each chat's memory space kept for the person's basics.",
		"admin.system.keys.MEMORY_RECALL_PROJECT_PERCENT.label":
			"Project share of recall (%)",
		"admin.system.keys.MEMORY_RECALL_PROJECT_PERCENT.meaning":
			"In a project chat, percent of the memory space kept for that project's own memories.",
		"admin.system.keys.MEMORY_RETAIN_WAIT_MINUTES.label":
			"Wait for Memory to save a chat",
		"admin.system.keys.MEMORY_RETAIN_WAIT_MINUTES.meaning":
			"Minutes a Memory job waits for the memory service to finish reading a chat, or saving a Memory edit, before it gives up. Waiting uses none of the job's tries.",
		"admin.system.keys.MEMORY_CONSOLIDATION_WAIT_MINUTES.label":
			"Wait for Memory to sort its entries",
		"admin.system.keys.MEMORY_CONSOLIDATION_WAIT_MINUTES.meaning":
			"Minutes a Memory job waits for the memory service to merge new facts into entries, and to finish its work before a check, before it gives up. Waiting uses none of the job's tries.",
		"admin.system.keys.MEMORY_TEMPORARY_EARLIER_DAYS.label":
			"Temporary memories fade after",
		"admin.system.keys.MEMORY_TEMPORARY_EARLIER_DAYS.meaning":
			"Days after a temporary memory was last mentioned, or after its event if that is later, before it counts as earlier and is no longer brought up on its own.",
		"admin.system.keys.MEMORY_ONGOING_QUIET_DAYS.label":
			"Ongoing memories go quiet after",
		"admin.system.keys.MEMORY_ONGOING_QUIET_DAYS.meaning":
			"Days without anything new about an ongoing activity before it is marked quiet.",
		"admin.system.keys.MEMORY_ONGOING_EARLIER_DAYS.label":
			"Ongoing memories fade after",
		"admin.system.keys.MEMORY_ONGOING_EARLIER_DAYS.meaning":
			"Days without anything new about an ongoing activity before it counts as earlier and is no longer brought up on its own.",
		"admin.system.keys.MEMORY_EARLIER_RERANK_MIN.label":
			"Earlier memory: score that brings it back",
		"admin.system.keys.MEMORY_EARLIER_RERANK_MIN.meaning":
			"How well the reranker must match an earlier memory to the person's message, from 0 to 1, for it to be brought up. Lower brings back more.",
		"admin.system.keys.MEMORY_EARLIER_RERANK_WORD_MIN.label":
			"Earlier memory: score when words match",
		"admin.system.keys.MEMORY_EARLIER_RERANK_WORD_MIN.meaning":
			"A lower score, from 0 to 1, that is enough when the message also shares a significant word with the earlier memory. Never read above the score before it.",
		"admin.system.keys.MEMORY_MAINTENANCE_INTERVAL_MINUTES.label":
			"Maintenance sweep",
		"admin.system.keys.MEMORY_MAINTENANCE_INTERVAL_MINUTES.meaning":
			"Per-user upkeep, such as embedding backfill. 0 switches it off.",
		"admin.system.keys.WORKING_SET_DOCUMENT_TOKEN_BUDGET.label":
			"Tokens per document",
		"admin.system.keys.WORKING_SET_DOCUMENT_TOKEN_BUDGET.meaning":
			"How much of one attached document reaches the prompt.",
		"admin.system.keys.WORKING_SET_PROMPT_TOKEN_BUDGET.label":
			"Tokens for the whole working set",
		"admin.system.keys.WORKING_SET_PROMPT_TOKEN_BUDGET.meaning":
			"Raising this crowds out conversation history.",
		"admin.system.keys.SMALL_FILE_THRESHOLD_CHARS.label": "Inline a file below",
		"admin.system.keys.SMALL_FILE_THRESHOLD_CHARS.meaning":
			"Shorter files go in whole instead of being chunked.",
		"admin.system.keys.ORS_COVERAGE_LABEL.label": "Coverage label",
		"admin.system.keys.ORS_COVERAGE_LABEL.meaning":
			"Region name the model is told about, so it can say why a route is missing.",
		"admin.system.keys.ROUTING_REGION_IDLE_MINUTES.label":
			"Stop idle regions after",
		"admin.system.keys.ROUTING_REGION_IDLE_MINUTES.meaning":
			"An unused region container is stopped.",
		"admin.system.keys.ROUTING_GTFS_REFRESH_DAYS.label": "Timetable refresh",
		"admin.system.keys.ROUTING_GTFS_REFRESH_DAYS.meaning":
			"Age at which a transit feed is downloaded again, overnight.",
		"admin.system.keys.ROUTING_GTFS_MAX_MB.label": "Timetable download cap",
		"admin.system.keys.ROUTING_GTFS_MAX_MB.meaning":
			"Ceiling for one feed download.",
		"admin.system.keys.ROUTING_REGION_MAX_PBF_MB.label": "Map extract cap",
		"admin.system.keys.ROUTING_REGION_MAX_PBF_MB.meaning":
			"Ceiling for one region download.",
		"admin.system.keys.ROUTING_GTFS_FEED_EXCLUDE.label": "Excluded timetables",
		"admin.system.keys.ROUTING_GTFS_FEED_EXCLUDE.meaning":
			"Feeds to leave out — this is where a licence problem is fixed.",
		"admin.system.keys.MODEL_1_MAX_TOKENS.label": "Max output tokens",
		"admin.system.keys.MODEL_1_MAX_TOKENS.meaning":
			"Output ceiling sent to the provider. Empty uses the provider default.",
		"admin.system.keys.MODEL_1_REASONING_EFFORT.label": "Reasoning effort",
		"admin.system.keys.MODEL_1_REASONING_EFFORT.meaning":
			"Provider option for how hard the model thinks.",
		"admin.system.keys.MODEL_1_THINKING_TYPE.label": "Thinking",
		"admin.system.keys.MODEL_1_THINKING_TYPE.meaning":
			"The thinking.type provider option, for Anthropic-shaped APIs.",
		"admin.system.keys.MODEL_1_MAX_MODEL_CONTEXT.label": "Context window",
		"admin.system.keys.MODEL_1_MAX_MODEL_CONTEXT.meaning":
			"The model's own context window, in tokens.",
		"admin.system.keys.MODEL_1_COMPACTION_UI_THRESHOLD.label":
			"Warn the user at",
		"admin.system.keys.MODEL_1_COMPACTION_UI_THRESHOLD.meaning":
			"Where the UI says the context is filling up.",
		"admin.system.keys.MODEL_1_TARGET_CONSTRUCTED_CONTEXT.label":
			"Fill the prompt to",
		"admin.system.keys.MODEL_1_TARGET_CONSTRUCTED_CONTEXT.meaning":
			"Prompt-assembly target before the output reserve.",
		"admin.system.keys.MODEL_1_MAX_MESSAGE_LENGTH.label": "Longest message",
		"admin.system.keys.MODEL_1_MAX_MESSAGE_LENGTH.meaning":
			"Longest user message this model accepts.",
		"admin.system.keys.MODEL_2_MAX_TOKENS.label": "Max output tokens",
		"admin.system.keys.MODEL_2_MAX_TOKENS.meaning":
			"Output ceiling sent to the provider. Empty uses the provider default.",
		"admin.system.keys.MODEL_2_REASONING_EFFORT.label": "Reasoning effort",
		"admin.system.keys.MODEL_2_REASONING_EFFORT.meaning":
			"Provider option for how hard the model thinks.",
		"admin.system.keys.MODEL_2_THINKING_TYPE.label": "Thinking",
		"admin.system.keys.MODEL_2_THINKING_TYPE.meaning":
			"The thinking.type provider option, for Anthropic-shaped APIs.",
		"admin.system.keys.MODEL_2_MAX_MODEL_CONTEXT.label": "Context window",
		"admin.system.keys.MODEL_2_MAX_MODEL_CONTEXT.meaning":
			"The model's own context window, in tokens.",
		"admin.system.keys.MODEL_2_COMPACTION_UI_THRESHOLD.label":
			"Warn the user at",
		"admin.system.keys.MODEL_2_COMPACTION_UI_THRESHOLD.meaning":
			"Where the UI says the context is filling up.",
		"admin.system.keys.MODEL_2_TARGET_CONSTRUCTED_CONTEXT.label":
			"Fill the prompt to",
		"admin.system.keys.MODEL_2_TARGET_CONSTRUCTED_CONTEXT.meaning":
			"Prompt-assembly target before the output reserve.",
		"admin.system.keys.MODEL_2_MAX_MESSAGE_LENGTH.label": "Longest message",
		"admin.system.keys.MODEL_2_MAX_MESSAGE_LENGTH.meaning":
			"Longest user message this model accepts.",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_ID.label": "Google app id",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_ID.meaning":
			"Identifies this server to Google when someone connects Calendar or Contacts.",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_SECRET.label": "Google app secret",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_SECRET.meaning":
			"Empty means the Google connector reports “not configured”.",
		"admin.system.keys.ONEDRIVE_CLIENT_ID.label": "Microsoft app id",
		"admin.system.keys.ONEDRIVE_CLIENT_ID.meaning":
			"Used for the selected OneDrive and Outlook services.",
		"admin.system.keys.ONEDRIVE_CLIENT_SECRET.label": "Microsoft app secret",
		"admin.system.keys.ONEDRIVE_CLIENT_SECRET.meaning":
			"Empty means the Microsoft connector reports “not configured”.",
		"admin.system.keys.OWNTRACKS_RECORDER_URL.label": "OwnTracks recorder",
		"admin.system.keys.OWNTRACKS_RECORDER_URL.meaning":
			"Location history source.",
		"admin.system.keys.OWNTRACKS_RECORDER_USER.label": "OwnTracks user",
		"admin.system.keys.OWNTRACKS_RECORDER_USER.meaning":
			"Basic-auth user for the recorder.",
		"admin.system.keys.OWNTRACKS_RECORDER_PASS.label": "OwnTracks password",
		"admin.system.keys.OWNTRACKS_RECORDER_PASS.meaning":
			"Basic-auth password for the recorder.",
		"admin.system.keys.NATIVE_HISTORY_ENABLED.label":
			"Send history as messages",
		"admin.system.keys.NATIVE_HISTORY_ENABLED.meaning":
			"Off falls back to one flattened text block. This flag is the rollback.",
		"admin.system.keys.TITLE_GEN_URL.label": "Title model endpoint",
		"admin.system.keys.TITLE_GEN_URL.meaning":
			"Where conversation titles are generated.",
		"admin.system.keys.CONTEXT_SUMMARIZER_URL.label": "Summarizer endpoint",
		"admin.system.keys.CONTEXT_SUMMARIZER_URL.meaning":
			"Where long context is compacted. Falls back to the title endpoint.",
		"admin.system.keys.PARALLEL_FREE_MONTHLY_USD.label":
			"Parallel free monthly allowance",
		"admin.system.keys.PARALLEL_FREE_MONTHLY_USD.meaning":
			"Parallel calls are free to users until the whole server passes this amount in a calendar month.",
		"admin.system.keys.MINERU_API_URL.label": "MinerU endpoint",
		"admin.system.keys.MINERU_API_URL.meaning":
			"Where uploaded documents are parsed. Must be reachable from this server.",
		"admin.system.keys.COMFYUI_URL.label": "Picture server",
		"admin.system.keys.COMFYUI_URL.meaning":
			"The ComfyUI server that makes pictures. Leave empty to turn picture making off.",
		"admin.system.keys.IMAGE_MODEL.label": "Picture model",
		"admin.system.keys.IMAGE_MODEL.meaning":
			"Which picture model new pictures use. H3 makes pictures at 12 MP but changes a picture at a 2048 px short edge, and has no transparent option; Qwen keeps 1 MP, 4 MP print and transparent. Pictures already queued keep the model they started with.",
		"admin.system.keys.COMFYUI_H3_URL.label": "H3 picture server",
		"admin.system.keys.COMFYUI_H3_URL.meaning":
			"The separate ComfyUI server for the H3 picture model. Used only when the picture model is H3; leave it empty and H3 pictures are off.",
		"admin.system.keys.COMFYUI_LTX_URL.label": "Video server",
		"admin.system.keys.COMFYUI_LTX_URL.meaning":
			"The ComfyUI server that runs LTX and makes short videos. Leave it empty to turn video making off.",
		"admin.system.keys.TTS_ENABLED.label": "Read aloud",
		"admin.system.keys.TTS_ENABLED.meaning":
			"Puts a speaker on every finished reply that reads it aloud through the speech service.",
		"admin.system.keys.TTS_URL.label": "Speech service",
		"admin.system.keys.TTS_URL.meaning":
			"Where the read-aloud speech service listens on this machine (http://127.0.0.1:1920). Read aloud stays off while it is empty.",
		"admin.system.keys.LTX_CAPTION_URL.label": "Caption endpoint",
		"admin.system.keys.LTX_CAPTION_URL.meaning":
			"An OpenAI-compatible chat server that rewrites the motion idea into the caption style LTX reads. Leave it empty and the motion idea is used as it is.",
		"admin.system.keys.LTX_CAPTION_MODEL.label": "Caption model",
		"admin.system.keys.LTX_CAPTION_MODEL.meaning":
			"The model the caption endpoint is asked for. Both this and the endpoint are needed for the rewrite.",
		"admin.system.keys.IMAGE_REFERENCE_CAP.label": "Source pictures per image",
		"admin.system.keys.IMAGE_REFERENCE_CAP.meaning":
			"How many pictures Alfy may use to make or change one image, from 1 to 10. Each extra picture costs the picture server about 2 GiB. A message itself may hold more.",
		"admin.system.keys.IMAGE_EXPLICIT_FILTER_ENABLED.label":
			"Explicit picture filter",
		"admin.system.keys.IMAGE_EXPLICIT_FILTER_ENABLED.meaning":
			"Alfy declines explicit picture requests, and every finished picture is checked on this server before anyone sees it; a picture that looks explicit is not shown or kept. On for everyone unless turned off here. You can also exempt one person in Users.",
		"admin.system.keys.MINERU_API_KEY.label": "MinerU API key",
		"admin.system.keys.MINERU_API_KEY.meaning":
			"Empty means anonymous access, which a local MinerU allows.",
		"admin.system.keys.MINERU_DEFAULT_TIER.label": "Default quality tier",
		"admin.system.keys.MINERU_DEFAULT_TIER.meaning":
			"Automatic picks the best tier the server offers. A tier it does not offer fails the extraction.",
		"admin.system.keys.MINERU_OCR_MODE.label": "Text extraction mode",
		"admin.system.keys.MINERU_OCR_MODE.meaning":
			"Automatic decides per file; the other two force text-only or OCR.",
		"admin.system.keys.MINERU_JOB_TIMEOUT_MS.label": "Job timeout",
		"admin.system.keys.MINERU_JOB_TIMEOUT_MS.meaning":
			"Whole-document deadline, from upload to result.",
		"admin.system.keys.MINERU_POLL_MIN_MS.label": "Fastest status check",
		"admin.system.keys.MINERU_POLL_MIN_MS.meaning":
			"First wait before asking whether a parse has finished.",
		"admin.system.keys.MINERU_POLL_MAX_MS.label": "Slowest status check",
		"admin.system.keys.MINERU_POLL_MAX_MS.meaning":
			"Where the growing wait between status checks stops.",
		"admin.system.keys.MINERU_REQUEST_TIMEOUT_MS.label": "Request timeout",
		"admin.system.keys.MINERU_REQUEST_TIMEOUT_MS.meaning":
			"Timeout for one quick call, not for a file transfer.",
		"admin.system.keys.MINERU_TRANSFER_TIMEOUT_MS.label": "Transfer timeout",
		"admin.system.keys.MINERU_TRANSFER_TIMEOUT_MS.meaning":
			"Timeout for sending a document or downloading its result.",
		"admin.system.keys.MINERU_CAPABILITIES_TTL_MS.label": "Capability cache",
		"admin.system.keys.MINERU_CAPABILITIES_TTL_MS.meaning":
			"How long MinerU's version and tier list are reused. 0 re-reads every time.",
		"admin.system.keys.MINERU_BUNDLE_USER_QUOTA_BYTES.label":
			"Parse bundle storage per user",
		"admin.system.keys.MINERU_BUNDLE_USER_QUOTA_BYTES.meaning":
			"Total disk one account's parse bundles may occupy. Bundles are derived data — the document text lives in the database and Re-extract rebuilds one — so when the budget is exceeded the oldest bundles' figures are dropped first, then whole bundles. 0 means no limit.",
		"admin.system.keys.MINERU_BUNDLE_MAX_BYTES.label": "Parse bundle size cap",
		"admin.system.keys.MINERU_BUNDLE_MAX_BYTES.meaning":
			"Disk budget per document. Figures are dropped once it is reached; text never is.",
		"admin.system.keys.MINERU_STRUCTURE_CHUNKING_ENABLED.label":
			"Structure-aware chunking",
		"admin.system.keys.MINERU_STRUCTURE_CHUNKING_ENABLED.meaning":
			"Cuts documents on block boundaries so a table is never split. Off is the rollback.",
		"admin.system.keys.CONTEXT_DIAGNOSTICS_DEBUG.label": "Context diagnostics",
		"admin.system.keys.CONTEXT_DIAGNOSTICS_DEBUG.meaning":
			"Extra logging about how each prompt was assembled.",
		"admin.system.keys.ATTACHMENT_TRACE_DEBUG.label": "Attachment tracing",
		"admin.system.keys.ATTACHMENT_TRACE_DEBUG.meaning":
			"Logs how an upload becomes a ready attachment.",
		"admin.system.keys.NORMAL_CHAT_DEBUG_OUTBOUND.label":
			"Outbound shape logging",
		"admin.system.keys.NORMAL_CHAT_DEBUG_OUTBOUND.meaning":
			"Logs roles, part types and token estimates — never message content.",
		"admin.system.keys.CONCURRENT_STREAM_LIMIT.label": "Concurrent answers",
		"admin.system.keys.CONCURRENT_STREAM_LIMIT.meaning":
			"Chat answers streaming at once across the whole server.",
		"admin.system.keys.PER_USER_STREAM_LIMIT.label":
			"Concurrent answers per person",
		"admin.system.keys.PER_USER_STREAM_LIMIT.meaning":
			"Chat answers one account may stream at once.",
		"admin.system.keys.ATLAS_V3_CRITIC_ROUNDS.label": "Critic rounds",
		"admin.system.keys.ATLAS_V3_CRITIC_ROUNDS.meaning":
			"How many times the critic may send the report back for more work.",
		"admin.system.keys.ATLAS_V3_RESEARCHER_CONCURRENCY.label":
			"Researchers at once",
		"admin.system.keys.ATLAS_V3_RESEARCHER_CONCURRENCY.meaning":
			"Research questions worked on in parallel.",
		"admin.system.keys.ATLAS_V3_SEARCHES_PER_STEP.label": "Searches per step",
		"admin.system.keys.ATLAS_V3_SEARCHES_PER_STEP.meaning":
			"Web searches one research step may run.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW.label":
			"Pages read · overview",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW.meaning":
			"Pages opened per question in an overview report.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH.label":
			"Pages read · in depth",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH.meaning":
			"Pages opened per question in an in-depth report.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE.label":
			"Pages read · exhaustive",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE.meaning":
			"Pages opened per question in an exhaustive report.",
		"admin.system.keys.ATLAS_V3_LANGUAGE_STANDARD_HU.label":
			"Hungarian language standard",
		"admin.system.keys.ATLAS_V3_LANGUAGE_STANDARD_HU.meaning":
			"Applies the Hungarian style rules to a Hungarian report.",
		// ── everyday-screens redesign ─────────────────────────────────────
		"analytics.activeUsers": "Active users",
		"analytics.chartScaleLabel": "Scale",
		"analytics.tokenUsagePerMonth": "Token usage per month",
		"analytics.tokenUsagePerWeek": "Token usage per week",
		"analytics.tokenUsagePerYear": "Token usage per year",
		"analytics.costByProvider": "Estimated cost by provider",
		"analytics.currentPeriodSolid":
			"The last column is the period you are in — drawn solid so a part-period is never mistaken for a fall.",
		"analytics.estimatedCostThisMonth": "Estimated cost this month",
		"analytics.estimatedCostAllTime": "Estimated cost, all time",
		"analytics.llmCost": "LLM",
		"analytics.noChartData": "Nothing to chart for this period yet.",
		"analytics.parallelCostLabel": "Parallel",
		// The split bar names at most three providers; everything past third
		// place folds into one segment, so the legend still adds up to the hero
		// number above it.
		"analytics.otherProviders": "Other providers",
		"analytics.splitBarLabel": "How the estimate breaks down",
		"analytics.timelineGranularity": "Chart period",
		"analytics.usageByModelPeriod": "Usage by model · {period}",
		"analytics.systemAnalyticsDescription":
			"Every account on this server. Admin only.",
		// ── end everyday-screens redesign ─────────────────────────────────

		// ── PROFILE REDESIGN + CONSISTENCY PASS ─────────────────────────
		// Everyday-redesign boards Main / ProfileMobile / Consistency. New
		// strings for this wave live in this delimited block at the end of
		// the dictionary; the HU half carries the same keys in the same
		// order at the end of `hu` below.
		"settings.sectionNavLabel": "Settings sections",
		"settings.accountLede": "Your profile and sign-in details.",
		"settings.connectionsLede": "Manage the accounts you let Alfy use.",
		"profileTab.learnFromChats": "Learn from our chats",
		"profileTab.seeRemembers": "See what Alfy remembers",

		"account.email": "Email",
		"account.change": "Change",
		"account.photo": "Photo",
		"account.photoHelp": "Shown next to your name.",
		"account.changePhoto": "Change photo",
		"account.photoRemoveFailed": "Could not remove your photo. Try again.",
		"account.nameHelp": "How Alfy greets you.",
		"account.saved": "Saved",
		"account.changeEmail": "Change email",
		"account.saveEmail": "Save email",
		"account.emailHelp": "Use the new address the next time you sign in.",
		"account.password": "Password",
		"account.changePassword": "Change password",
		"account.twoStepOff": "Off",
		"account.twoStepOn": "On",
		"account.twoStepBack": "Back",
		"profileTab.newPasswordPlaceholder": "At least {count} characters",
		"profileTab.passwordNeedsCurrent":
			"Enter your current password to change it.",
		"profileTab.passwordNeedsNew": "Enter a new password to change it.",
		"profileTab.emailNeedsPassword":
			"Enter your current password to change your email.",
		"profileTab.currentPasswordWrong": "Current password is incorrect.",
		"profileTab.currentPasswordTooManyAttempts":
			"Too many wrong passwords. Please wait a moment and try again.",
		"profileTab.signedOutOtherDevices":
			"You were signed out on your other devices.",

		// Account security — two-step sign-in (the Account card's row and its
		// dialogs). Spec §3.4's copy is verbatim; the rest follows its voice.
		"profileTab.twoStepTitle": "Two-step sign-in",
		"profileTab.twoStepOffHelp":
			"Ask for a code from your phone when you sign in.",
		"profileTab.twoStepOnHelp":
			"Since {date} · {count} of {total} backup codes left.",
		"profileTab.twoStepFewLeft":
			"Only {count} backup codes left. Make new ones.",
		"profileTab.twoStepTurnOn": "Turn on",
		"profileTab.twoStepTurnOff": "Turn off",
		"profileTab.twoStepNewCodes": "New backup codes",
		"profileTab.twoStepStepOf": "Step {step} of 3",
		"profileTab.twoStepSetupTitle": "Scan this code",
		"profileTab.twoStepSetupLine":
			"Open your authenticator app (Google Authenticator, Apple Passwords, 1Password) and scan it.",
		"profileTab.twoStepCantScan": "Can't scan? Enter this key:",
		"profileTab.twoStepCopy": "Copy",
		"profileTab.twoStepCopied": "Copied",
		"profileTab.twoStepNext": "Next",
		"profileTab.twoStepEnterCodeTitle": "Enter the code from your app",
		"profileTab.twoStepEnterCodeLine":
			"Type the 6-digit code your app shows for AlfyAI. Nothing is turned on until it works.",
		"profileTab.twoStepVerify": "Verify",
		"profileTab.twoStepSaveCodesTitle": "Save your backup codes",
		"profileTab.twoStepSaveCodesLine":
			"If you lose your phone, each code gets you in once. Keep them somewhere safe.",
		"profileTab.twoStepSavedAck": "I've saved them somewhere safe",
		"profileTab.twoStepDone": "Done",
		"profileTab.twoStepDownload": "Download",
		"profileTab.twoStepDisableTitle": "Turn off two-step sign-in?",
		"profileTab.twoStepDisableMessage":
			"Enter a current code or a backup code.",
		"profileTab.twoStepNewCodesTitle": "Make new backup codes?",
		"profileTab.twoStepNewCodesMessage":
			"Enter a current code or a backup code. The old codes stop working.",
		"profileTab.twoStepCodeOrBackup": "Code or backup code",
		"profileTab.twoStepWrongCode": "That code didn't work.",
		"profileTab.twoStepTooManyAttempts":
			"Too many wrong codes. Please wait a moment and try again.",
		"profileTab.twoStepUnavailable":
			"Two-step sign-in is unavailable. Contact your admin.",
		"profileTab.twoStepNotOn": "Two-step sign-in is not on.",
		"profileTab.twoStepNoSetup": "Start the setup again.",
		"profileTab.twoStepAlreadyOn":
			"Two-step sign-in is already on. Turn it off first.",
		"profileTab.twoStepCodeRequired": "Enter a code or a backup code.",
		"profileTab.twoStepAuthenticatorCodeRequired":
			"Enter the code from your authenticator app.",
		"profileTab.twoStepOneCodeOnly": "Send a code or a backup code, not both.",
		"profileTab.twoStepSetupFailed": "Could not start the setup.",

		// Your Activity — summary card + full view.
		"profileTab.activityDesc": "Your own usage — nobody else's.",
		"profileTab.activityOpen": "See details",
		"profileTab.messages": "Messages",
		"profileTab.conversations": "Conversations",
		"profileTab.activityEmpty": "Nothing recorded yet.",

		// Preferences.
		"profileTab.preferencesDesc": "Applies to every new conversation.",
		"profileTab.defaultModelHelp":
			"Which model answers when you have not picked one for the conversation.",
		// The plural form stays un-nested: the mini-ICU formatter in i18n/index.ts
		// matches a branch with [^{}]*, so a {count} inside a branch never
		// substitutes.
		"profileTab.otherModelsAvailable":
			"{count} other model{count, plural, one {} other {s}} available",
		"profileTab.appearanceHelp": "Follows your device unless you pick one.",
		// Language names in their own language: someone hunting for Hungarian
		// in an English UI is looking for the word "Magyar". Deliberately the
		// same string in both dictionaries.
		"profileTab.langEnglish": "English",
		"profileTab.langHungarian": "Magyar",
		"profileTab.titleLanguageHelp":
			"The language new conversation titles are written in.",
		// The zone the model is told as the person's clock. The options are IANA
		// names ("Europe/Budapest"), the same in both dictionaries; only the row's
		// own words and the two headings of the list are translated. The device's
		// zone sits alone under the first, so the closed select never has to fit
		// a marker beside the name.
		"profileTab.timeZone": "Time zone",
		"profileTab.timeZoneHelp": "Lets AlfyAI know your local date and time.",
		"profileTab.timeZoneThisDevice": "This device",
		"profileTab.timeZoneOthers": "Other zones",
		// Send with Enter: the person's own switch for the message box's keys.
		// Off, Enter writes a new line and Ctrl/Cmd+Enter sends. A touch-only
		// screen has no Shift+Enter, so Enter stays a new line there either way.
		"profileTab.sendWithEnter": "Send with Enter",
		"profileTab.sendWithEnterHelp":
			"Enter sends your message and Shift+Enter starts a new line. On a touch screen, Enter still starts a new line.",
		"profileTab.sendWithEnterOn": "On",
		"profileTab.sendWithEnterOff": "Off",

		// Assistant behaviour.
		"profileTab.assistantDesc": "What AlfyAI is allowed to learn and follow.",
		// Personal instructions: the first row of the card, and the only place
		// the text itself is ever shown (the row prints a truncated preview and
		// the dialog holds the whole thing).
		"profileTab.personalInstructions": "Personal instructions",
		"profileTab.personalInstructionsHelp":
			"Followed in every chat. Project instructions take priority inside a project.",
		"profileTab.personalInstructionsAdd": "Add instructions",
		"profileTab.personalInstructionsEdit": "Edit",
		"profileTab.personalInstructionsEmpty": "Not set",
		"profileTab.memoryOn": "On",
		"profileTab.memoryOff": "Off",
		// Pictures and videos: the person's own switch for whether Alfy makes
		// pictures and videos in their chats. Off, it makes none; what was made
		// stays, and sending photos is not affected.
		"profileTab.picturesAndVideos": "Pictures and videos",
		"profileTab.picturesAndVideosHelp":
			"Alfy makes pictures and short videos when you ask. Off, it makes none; the ones you have stay.",
		"profileTab.picturesAndVideosOn": "On",
		"profileTab.picturesAndVideosOff": "Off",
		"profileTab.skillsHelp":
			"Short instructions AlfyAI follows for a kind of task. Opens the full manager.",
		"profileTab.skillsSummary": "Your skills · {count} on",

		// Data & privacy.
		"profileTab.dataPrivacyDesc":
			"Read the policy, bring data in, take it out.",
		"profileTab.privacyPolicyHelp":
			"What is stored, for how long, and who can see it.",
		"profileTab.readThePolicy": "Read the policy",
		"profileTab.importHelp":
			"Bring your old conversations across and continue where you left off.",
		"profileTab.downloadHelp":
			"A ZIP of your chats, documents, memories, files, pictures, videos and connected account list.",
		"profileTab.prepareArchive": "Prepare archive",
		// The row is named for what it does; the button names the next step.
		"profileTab.importChooseZip": "Choose a ZIP file…",

		// Can’t be undone.
		"profileTab.dangerTitle": "Can’t be undone",
		"profileTab.dangerDesc":
			"Each one asks for your password before anything changes.",
		"profileTab.clearMemoryHelp":
			"Removes remembered context, documents and evidence traces. Your chats stay and you stay signed in.",
		"profileTab.clearWorkspaceHelp":
			"Removes chats, documents, memory and generated files. Keeps your login, profile and avatar, then signs you out.",
		"profileTab.deleteAccountHelp":
			"Permanently deletes your account and personal workspace data. Only anonymous usage totals remain.",
		"profileTab.clearAction": "Clear…",
		"profileTab.deleteAction": "Delete…",

		// Profile photo editor — every string was hard-coded English before.
		"avatarEditor.title": "Upload profile photo",
		"avatarEditor.dropZone": "Drop an image here, or click to select",
		"avatarEditor.dropZoneLabel": "Upload photo drop zone",
		"avatarEditor.formats":
			"JPEG, PNG, WebP, GIF, HEIC, AVIF, BMP, TIFF · max 20 MB",
		"avatarEditor.rotateLeft": "Rotate left 90°",
		"avatarEditor.rotateRight": "Rotate right 90°",
		"avatarEditor.rotation": "Rotation",
		"avatarEditor.zoom": "Zoom",
		"avatarEditor.zoomIn": "Zoom in",
		"avatarEditor.zoomOut": "Zoom out",
		"avatarEditor.preview": "Preview",
		"avatarEditor.cropKeyboard":
			"Photo crop. Use the arrow keys to move the photo.",
		"avatarEditor.chooseDifferent": "Choose a different image",
		"avatarEditor.cancel": "Cancel",
		"avatarEditor.upload": "Upload",
		"avatarEditor.errorNotImage": "Please select an image file.",
		"avatarEditor.errorTooLarge": "File is too large. Maximum size is 20 MB.",
		"avatarEditor.errorProcess": "Failed to process image.",
		"avatarEditor.errorUpload": "Failed to upload image.",
		// ── END PROFILE REDESIGN + CONSISTENCY PASS ─────────────────────
		// ── MEMORY HEALTH (Administration → Memory) ─────────────────────
		"admin.memoryHealth.description":
			"What Alfy learns about people from their chats, and whether that is working.",
		"admin.memoryHealth.loading": "Loading everybody's Memory…",
		"admin.memoryHealth.loadFailed": "Memory's state could not be loaded.",
		"admin.memoryHealth.stale": "This is not up to date",
		"admin.memoryHealth.staleText":
			"The last check did not work. You see the state from {time}.",
		"admin.memoryHealth.headline.workerOff":
			"Memory is not learning: it is switched off",
		"admin.memoryHealth.headline.workerOffText":
			"The setting “{setting}” is off. New messages wait, and so do deletions. They go on once it is switched on again.",
		"admin.memoryHealth.headline.workerOffAction": "Open the setting",
		"admin.memoryHealth.headline.restoreHold":
			"Memory is not learning: a restored backup is being checked",
		"admin.memoryHealth.headline.restoreHoldText":
			"Nothing is learned or deleted until the check on the server is finished.",
		"admin.memoryHealth.headline.draining":
			"Memory is not learning for a few minutes: the app is about to restart",
		"admin.memoryHealth.headline.drainingText":
			"It goes on by itself after the restart.",
		"admin.memoryHealth.headline.unreachable":
			"Memory is not learning: Hindsight cannot be reached",
		"admin.memoryHealth.headline.unreachableText":
			"Hindsight is the service that keeps people's memories. Check that it is running. New messages wait until then.",
		"admin.memoryHealth.headline.wrongVersion":
			"Memory may not work: Hindsight has the wrong version",
		"admin.memoryHealth.headline.wrongVersionText":
			"The app needs a different version of Hindsight from the one that is running. Update the older of the two.",
		"admin.memoryHealth.headline.wrongSetup":
			"Memory may not work: Hindsight is not set up correctly",
		"admin.memoryHealth.headline.wrongSetupText":
			"Something answers, but it does not accept the app. Check Hindsight's address and keys on the server.",
		"admin.memoryHealth.headline.notConfigured":
			"Memory is not learning: Hindsight is not set up",
		"admin.memoryHealth.headline.notConfiguredText":
			"The app has no address or no keys for Hindsight. They are set on the server.",
		"admin.memoryHealth.headline.attention":
			"{count} {count, plural, one {account needs} other {accounts need}} attention",
		"admin.memoryHealth.headline.attentionText":
			"Open an account below to see what is wrong and what you can do.",
		"admin.memoryHealth.headline.deletedAccounts":
			"{count} {count, plural, one {deletion has} other {deletions have}} not finished",
		"admin.memoryHealth.headline.nobody": "Nobody uses Hindsight yet",
		"admin.memoryHealth.headline.nobodyText":
			"There is nothing to watch here until the first account does.",
		"admin.memoryHealth.headline.paused":
			"{count} {count, plural, one {account is} other {accounts are}} paused",
		"admin.memoryHealth.headline.pausedText":
			"Alfy learns nothing new there until you open {count, plural, one {the account} other {each account}} below and press Resume.",
		"admin.memoryHealth.headline.notOnHindsight":
			"{count} {count, plural, one {account does} other {accounts do}} not use Hindsight",
		"admin.memoryHealth.headline.notOnHindsightText":
			"Nothing is learned there, although Memory is on. The other accounts need nothing from you.",
		"admin.memoryHealth.headline.leftOut":
			"{count} {count, plural, one {message was} other {messages were}} left out",
		"admin.memoryHealth.headline.leftOutText":
			"They are spread over several accounts, so the cause is probably bigger than a single message. Open the accounts below that say so, and press Try again.",
		"admin.memoryHealth.headline.working": "Memory is working",
		"admin.memoryHealth.headline.workingText":
			"Some messages are waiting to be learned. That is normal.",
		"admin.memoryHealth.headline.deletingText":
			"Some deletions are still under way. That is normal.",
		"admin.memoryHealth.headline.leftoversText":
			"Some things could not be learned yet, but nothing needs your help.",
		"admin.memoryHealth.headline.repairingText":
			"Something did not work, and the app is putting it right by itself. There is nothing for you to do.",
		"admin.memoryHealth.headline.unknown": "Hindsight's state is not known yet",
		"admin.memoryHealth.headline.unknownText":
			"No account needs attention, but Hindsight has not answered a check yet.",
		"admin.memoryHealth.headline.fine": "Everybody's Memory is all right",
		"admin.memoryHealth.headline.fineText":
			"Nothing is waiting and nothing has failed.",
		"admin.memoryHealth.deletedAccounts.failed":
			"Some memories of accounts that no longer exist may still be in Hindsight: {count} {count, plural, one {deletion has} other {deletions have}} not finished.",
		"admin.memoryHealth.deletedAccounts.waiting":
			"Memories of accounts that no longer exist are still being deleted: {count} left.",
		"admin.memoryHealth.hindsight.title": "Hindsight",
		"admin.memoryHealth.hindsight.description":
			"The service that keeps people's memories.",
		"admin.memoryHealth.hindsight.checkFailed": "Could not be checked",
		"admin.memoryHealth.hindsight.ok": "Working",
		"admin.memoryHealth.hindsight.unreachable": "Cannot be reached",
		"admin.memoryHealth.hindsight.wrongVersion": "Wrong version",
		"admin.memoryHealth.hindsight.wrongSetup": "Not set up correctly",
		"admin.memoryHealth.hindsight.notConfigured": "Not set up",
		"admin.memoryHealth.hindsight.notChecked":
			"Not checked: no account uses it yet",
		"admin.memoryHealth.stat.attention": "Need attention",
		"admin.memoryHealth.stat.waiting": "Waiting",
		"admin.memoryHealth.stat.failed": "Failed",
		"admin.memoryHealth.stat.oldestWaiting": "Longest wait",
		"admin.memoryHealth.stat.setAside": "and {count} left out",
		"admin.memoryHealth.stat.repairing": "and {count} being repaired",
		"admin.memoryHealth.stat.none": "None",
		"admin.memoryHealth.age.now": "Under 1 min",
		"admin.memoryHealth.age.minutes": "{count} min",
		"admin.memoryHealth.age.hours": "{count} h",
		"admin.memoryHealth.age.days":
			"{count} {count, plural, one {day} other {days}}",
		"admin.memoryHealth.lasting.now": "just now",
		"admin.memoryHealth.lasting.minutes": "for {count} min",
		"admin.memoryHealth.lasting.hours": "for {count} h",
		"admin.memoryHealth.lasting.days":
			"for {count} {count, plural, one {day} other {days}}",
		"admin.memoryHealth.ago.now": "just now",
		"admin.memoryHealth.ago.minutes": "{count} min ago",
		"admin.memoryHealth.ago.hours": "{count} h ago",
		"admin.memoryHealth.ago.days":
			"{count} {count, plural, one {day} other {days}} ago",
		"admin.memoryHealth.accounts.title": "Accounts",
		"admin.memoryHealth.accounts.attention": "Need attention",
		"admin.memoryHealth.accounts.others": "Everyone else",
		"admin.memoryHealth.accounts.empty": "There are no accounts yet",
		"admin.memoryHealth.accounts.showAll": "Show all {count}",
		"admin.memoryHealth.accounts.lastLearned": "Last learned: {when}",
		"admin.memoryHealth.accounts.neverLearned": "Nothing learned yet",
		"admin.memoryHealth.state.needsLook": "Needs a look",
		"admin.memoryHealth.state.workerMissing": "Learning has stopped",
		"admin.memoryHealth.state.stuck": "Stuck",
		"admin.memoryHealth.state.failed": "Something failed",
		"admin.memoryHealth.state.setAside": "A message was left out",
		"admin.memoryHealth.state.repairing": "Being repaired",
		"admin.memoryHealth.state.paused": "Paused",
		"admin.memoryHealth.state.learning": "Learning now",
		"admin.memoryHealth.state.waiting": "Waiting",
		"admin.memoryHealth.state.off": "Memory is off",
		"admin.memoryHealth.state.erasing": "Being deleted",
		"admin.memoryHealth.state.notOnHindsight": "Not on Hindsight",
		"admin.memoryHealth.state.healthy": "Up to date",
		"admin.memoryHealth.explain.needsLook": "This does not put itself right.",
		"admin.memoryHealth.explain.workerMissing":
			"The part of the app that learns has not looked at this account for a while. If this does not change within a few minutes, restart the app.",
		"admin.memoryHealth.explain.stuck":
			"Something takes much longer than it should.",
		"admin.memoryHealth.explain.failed":
			"Something could not be learned, changed or deleted. The list below says what.",
		"admin.memoryHealth.explain.setAside":
			"A message could not be learned, so it was left out and the others went on. Nothing waits behind it.",
		"admin.memoryHealth.explain.repairing":
			"Something did not work. The app tries it again by itself, and leaves a message out if it keeps failing, so the others can go on. There is nothing for you to do.",
		"admin.memoryHealth.explain.paused":
			"An administrator paused this account. New messages and repairs wait until you resume it. What Alfy already remembers stays in use.",
		"admin.memoryHealth.explain.learning":
			"Alfy is learning from this person's messages right now.",
		"admin.memoryHealth.explain.waiting":
			"Messages are waiting their turn. The accounts take turns.",
		"admin.memoryHealth.explain.off":
			"This person switched Memory off, so nothing is learned. Deletions still go through. Only they can switch it on again.",
		"admin.memoryHealth.explain.erasing":
			"This person's Memory is being deleted.",
		"admin.memoryHealth.explain.notOnHindsight":
			"This account does not use Hindsight, so nothing is learned there.",
		"admin.memoryHealth.explain.healthy":
			"Nothing is waiting and nothing has failed.",
		"admin.memoryHealth.reason.blockedForGood":
			"Something in this person's Memory did not end properly in Hindsight, often a memory they added, and newer messages may be waiting behind it. The app leaves it alone, because clearing it away could delete the person's own words.",
		"admin.memoryHealth.reason.bankClosed":
			"A change or a deletion touched more of this person's Memory than the app can redo safely, so it closed that part. Alfy neither uses it nor adds to it. Nothing on this page can open it again.",
		"admin.memoryHealth.reason.moveUnfinished":
			"This account's move to Hindsight was begun and never finished, so Alfy learns nothing new about this person. It does not go on by itself, and nothing on this page can finish it.",
		"admin.memoryHealth.reason.hindsightAway":
			"Hindsight has finished nothing for hours, so this person's messages are not learned. Usually Hindsight or its model is not working, and sometimes it is one message it cannot take. The app keeps trying and leaves nothing out for good because of it. Check Hindsight and its model first.",
		"admin.memoryHealth.reason.repeatedSetAsides":
			"Three messages were left out within a day, so the app stopped repairing by itself. The cause is probably bigger than a single message.",
		"admin.memoryHealth.reason.deletionFailed":
			"Something this person deleted may still be in Hindsight, because the deletion did not finish.",
		"admin.memoryHealth.reason.messageLeftOut":
			"A message this person still has in a chat is missing from what Alfy remembers. The app tried to learn it again three times, without success. This is probably a fault in the app, so somebody should look into it.",
		"admin.memoryHealth.reason.runningTooLong":
			"Alfy has been working on the same thing for far too long.",
		"admin.memoryHealth.reason.waitingTooLong":
			"There is work to do, but nothing has been finished for hours.",
		"admin.memoryHealth.reason.deletionWaiting":
			"Something this person deleted has been waiting for hours to be taken out of Hindsight.",
		"admin.memoryHealth.reason.editWaiting":
			"A change this person made to a memory has not been finished for hours. The app keeps trying. Usually Hindsight or its model is not working, so check those first.",
		"admin.memoryHealth.reason.editHeld":
			"A change this person made to a memory has not been finished for hours, because Hindsight still has something the app told it to delete. The app keeps trying. Check Hindsight first.",
		"admin.memoryHealth.reason.pausedTooLong":
			"This account is paused, and something has been waiting because of that for more than a day. Press Resume if the pause is no longer needed.",
		"admin.memoryHealth.reason.manySetAside":
			"Several of this person's messages could not be learned, so they were left out. Try them again. If they are left out once more, the cause is probably bigger than a single message.",
		"admin.memoryHealth.reason.blocked":
			"One message could not be finished, and the newer ones wait behind it. Nothing new is learned until that is solved.",
		"admin.memoryHealth.account.since": "Since",
		"admin.memoryHealth.account.lastLearned": "Last learned",
		"admin.memoryHealth.account.oldestWaiting": "Waiting since",
		"admin.memoryHealth.account.worker": "Last looked at",
		"admin.memoryHealth.account.workerNever": "Not yet",
		"admin.memoryHealth.account.pausedSince": "Paused since",
		"admin.memoryHealth.account.repairing": "Puts itself right",
		"admin.memoryHealth.account.gone": "This account no longer exists.",
		"admin.memoryHealth.problems.title": "Problems",
		"admin.memoryHealth.problems.loading": "Loading the problems…",
		"admin.memoryHealth.problems.loadFailed":
			"The problems could not be loaded.",
		"admin.memoryHealth.problems.partial":
			"Counted from the oldest {shown} of {total}.",
		"admin.memoryHealth.problems.retryAlone":
			"Trying again will not solve this on its own.",
		"admin.memoryHealth.problems.waitsBehind":
			"It goes on once that is solved.",
		"admin.memoryHealth.problems.nextTry":
			"The app tries again by itself: {time}",
		"admin.memoryHealth.problem.unreachable":
			"Hindsight or the local model could not be reached",
		"admin.memoryHealth.problem.tooSlow": "Hindsight did not finish in time",
		"admin.memoryHealth.problem.interrupted": "The work was interrupted",
		"admin.memoryHealth.problem.notLearned": "This could not be learned",
		"admin.memoryHealth.problem.blocked":
			"Waiting behind something else that failed",
		"admin.memoryHealth.problem.editRefused": "The change was refused",
		"admin.memoryHealth.problem.editUnfinished": "The change was not finished",
		"admin.memoryHealth.problem.deletionUnfinished":
			"The deletion was not finished",
		"admin.memoryHealth.problem.withdrawn": "The person changed or withdrew it",
		"admin.memoryHealth.problem.setup": "Something is not set up correctly",
		"admin.memoryHealth.problem.unknown": "Unknown problem",
		"admin.memoryHealth.problem.earlierTry": "An earlier try did not work",
		"admin.memoryHealth.kind.chat":
			"{count} {count, plural, one {message} other {messages}}",
		"admin.memoryHealth.kind.note":
			"{count} added {count, plural, one {memory} other {memories}}",
		"admin.memoryHealth.kind.edit":
			"{count} {count, plural, one {change} other {changes}}",
		"admin.memoryHealth.kind.removal":
			"{count} removed {count, plural, one {memory} other {memories}}",
		"admin.memoryHealth.kind.cleanup":
			"{count} {count, plural, one {deletion} other {deletions}}",
		"admin.memoryHealth.kind.repair":
			"{count} {count, plural, one {repair} other {repairs}}",
		"admin.memoryHealth.kind.bankSetup": "Preparing the Memory",
		"admin.memoryHealth.status.failed": "failed",
		"admin.memoryHealth.status.setAside": "left out",
		"admin.memoryHealth.status.retrying": "being tried again",
		"admin.memoryHealth.status.runningTooLong": "taking too long",
		"admin.memoryHealth.status.unfinished": "not done yet",
		"admin.memoryHealth.waitsFor.otherWork":
			"Waiting for something else in the same Memory to finish",
		"admin.memoryHealth.waitsFor.repair":
			"Waiting for a repair of the same Memory to finish",
		"admin.memoryHealth.waitsFor.hindsight":
			"Waiting for Hindsight to finish it",
		"admin.memoryHealth.waitsFor.answer":
			"Waiting for Hindsight or the local model to answer again",
		"admin.memoryHealth.waitsFor.resume": "Waiting for the pause to be ended",
		"admin.memoryHealth.waitsFor.turn": "Waiting for its turn",
		"admin.memoryHealth.waitsFor.nextTry": "Waiting for its next try",
		"admin.memoryHealth.waitsFor.running": "Being worked on right now",
		"admin.memoryHealth.details.title": "Technical details",
		"admin.memoryHealth.details.more": "and {count} more",
		"admin.memoryHealth.details.worker": "Worker",
		"admin.memoryHealth.details.release": "Release",
		"admin.memoryHealth.actions.none":
			"No button on this page can solve this yet.",
		"admin.memoryHealth.actions.noneNow":
			"There is no button for this right now. Look again once what is waiting has been done.",
		"admin.memoryHealth.action.retry": "Try again",
		"admin.memoryHealth.action.retryText":
			"Tries {count} failed {count, plural, one {item} other {items}} again.",
		"admin.memoryHealth.action.retryDone":
			"{count} {count, plural, one {item} other {items}} will be tried again. This can take a while.",
		"admin.memoryHealth.action.retryNothing":
			"There was nothing left to try again.",
		"admin.memoryHealth.action.retryWaits":
			"Nothing new could start, because something of this account is still under way.",
		"admin.memoryHealth.action.retryFollows":
			"{count} more {count, plural, one {follows by itself after that} other {follow by themselves, one after the other}}.",
		"admin.memoryHealth.action.retryAgain":
			"To try {count} more as well, press Try again once more when the others are done.",
		"admin.memoryHealth.action.repair": "Repair…",
		"admin.memoryHealth.action.repairText":
			"Leaves out {count} {count, plural, one {message} other {messages}} that failed, so the others can go on.",
		"admin.memoryHealth.action.repairTitle": "Repair {name}'s Memory?",
		"admin.memoryHealth.action.repairChange":
			"What Hindsight kept from {count} failed {count, plural, one {message} other {messages}} is taken out again. The messages waiting behind can then go on.",
		"admin.memoryHealth.action.repairKeep":
			"The chats themselves stay as they are, and so does what Alfy learned from other messages. You can try the messages left out again later.",
		"admin.memoryHealth.action.repairConfirm": "Repair",
		"admin.memoryHealth.action.repairDone":
			"The repair of {count} {count, plural, one {message} other {messages}} has been asked for. It runs by itself.",
		"admin.memoryHealth.action.repairNothing":
			"There was nothing left to repair.",
		"admin.memoryHealth.action.clear": "Clear…",
		"admin.memoryHealth.action.clearText":
			"Removes {count} waiting {count, plural, one {message} other {messages}} deleted in the meantime.",
		"admin.memoryHealth.action.clearTitle":
			"Clear what is left of deleted messages?",
		"admin.memoryHealth.action.clearChange":
			"{count} deleted {count, plural, one {message} other {messages}} will no longer wait to be learned. Nothing of this ever reached Hindsight.",
		"admin.memoryHealth.action.clearKeep":
			"Existing chats, memories and deletions under way are not touched.",
		"admin.memoryHealth.action.clearConfirm": "Clear",
		"admin.memoryHealth.action.clearDone":
			"{count} {count, plural, one {message was} other {messages were}} cleared away.",
		"admin.memoryHealth.action.clearNothing":
			"There was nothing left to clear.",
		"admin.memoryHealth.action.pause": "Pause…",
		"admin.memoryHealth.action.pauseText":
			"Stops learning for this account until you resume it.",
		"admin.memoryHealth.action.pauseTitle": "Pause {name}'s Memory?",
		"admin.memoryHealth.action.pauseChange":
			"Alfy stops learning from this person's messages until you resume. New messages wait. What is already running finishes.",
		"admin.memoryHealth.action.pauseKeep":
			"The person's own Memory switch does not change, and Alfy still uses what it already remembers. Deletions still start, but one may have to wait behind a change that is on hold or a message already sent to Hindsight.",
		"admin.memoryHealth.action.pauseConfirm": "Pause",
		"admin.memoryHealth.action.pauseDone":
			"Paused. Nothing new is learned until you resume.",
		"admin.memoryHealth.action.pauseNothing": "It was already paused.",
		"admin.memoryHealth.action.resume": "Resume",
		"admin.memoryHealth.action.resumeText":
			"Learning goes on with what has been waiting.",
		"admin.memoryHealth.action.resumeDone":
			"Resumed. The waiting messages take their turn.",
		"admin.memoryHealth.action.resumeNothing": "It was not paused any more.",
		"admin.memoryHealth.action.failed":
			"That did not work. Look at the state below, then try again.",
		// ── END MEMORY HEALTH ───────────────────────────────────────────
	},
	hu: {
		"memoryCleanup.pending":
			"A memóriát már nem használja. A memóriaszolgáltatásból való törlés még folyamatban van.",
		"memoryCleanup.failed":
			"A memóriát már nem használja, de a törlést újra kell próbálni.",
		"memoryCleanup.loadFailed": "Nem sikerült ellenőrizni a memória törlését.",
		"memoryCleanup.complete": "A memória törlése befejeződött.",
		"memoryCleanup.retry": "Törlés újrapróbálása",

		"admin.activeSessions": "Aktív munkamenetek",
		"admin.addModel": "Modell hozzáadása",
		"admin.priceWindow.title": "Idősávos árazás (választható)",
		"admin.priceWindow.help":
			"Az idősávokban külön díjakat állíthatsz be. Az üresen hagyott mezőkre az alapdíj vonatkozik. Az időpontok UTC szerint értendők. Az idősávokat a modelltől külön mentheted.",
		"admin.priceWindow.loading": "Betöltés…",
		"admin.priceWindow.label": "Név",
		"admin.priceWindow.example": "csúcsidőn kívül",
		"admin.priceWindow.remove": "Eltávolítás",
		"admin.priceWindow.removeWindow": "A(z) {number}. idősáv eltávolítása",
		"admin.priceWindow.days": "Napok (UTC)",
		"admin.priceWindow.day": "{number}. idősáv, {day}",
		"admin.priceWindow.start": "Kezdés (UTC)",
		"admin.priceWindow.end": "Befejezés (UTC)",
		"admin.priceWindow.input": "Bemeneti díj ($/1M)",
		"admin.priceWindow.cached": "Gyorsítótárazott bemenet díja ($/1M)",
		"admin.priceWindow.miss": "Gyorsítótár-találat nélküli díj ($/1M)",
		"admin.priceWindow.output": "Kimeneti díj ($/1M)",
		"admin.priceWindow.inherit": "alapdíj",
		"admin.priceWindow.add": "Idősáv hozzáadása",
		"admin.priceWindow.save": "Idősávos árak mentése",
		"admin.priceWindow.saving": "Mentés…",
		"admin.priceWindow.saved": "Mentve.",
		"admin.priceWindow.labelRequired": "Adj nevet minden idősávnak.",
		"admin.priceWindow.loadError": "Az idősávokat nem sikerült betölteni.",
		"admin.priceWindow.saveError": "Az idősávokat nem sikerült menteni.",
		"admin.priceWindow.sun": "V",
		"admin.priceWindow.mon": "H",
		"admin.priceWindow.tue": "K",
		"admin.priceWindow.wed": "Sze",
		"admin.priceWindow.thu": "Cs",
		"admin.priceWindow.fri": "P",
		"admin.priceWindow.sat": "Szo",
		"admin.addModelAlias": "Másik név hozzáadása",
		"admin.addProvider": "Szolgáltató hozzáadása",
		"admin.admin": "Adminisztrátor",
		"admin.admins": "Adminisztrátorok",
		"admin.apiKey": "API-kulcs",
		"admin.apiKeyPlaceholder": "sk-...",
		"admin.appVersion": "Alkalmazásverzió",
		"admin.appVersionOverride": "Appverzió felülírása",
		"admin.appVersionOverrideDescription": `Add meg, milyen verziószám jelenjen meg az AlfyAI-ban. Ha üresen hagyod, a telepített verzió száma látszik.`,
		"admin.atlas": "Atlas",
		"admin.atlasAuditModel": "Atlas ellenőrző modell",
		"admin.atlasAuditModelDescription":
			"Ellenőrzi az összeállított Atlast az elfogadott források alapján, és állításalapú alátámasztási adatokat készít az alátámasztási jelölőkhöz.",
		"admin.atlasDescription":
			"Hosszú futású Atlas kutatási körök, forráskeresés, minőségi kapuk és befejező worker beállításai.",
		"admin.atlasGlobalActiveLimit": "Globális aktív Atlas korlát",
		"admin.atlasLimitsDescription":
			"A globális aktív korlát a szerveren egyszerre futó Atlas feladatokat szabályozza.",
		"admin.atlasParallelDependency":
			"Az Atlashoz a Webes kutatás Parallel API-kulcsa is szükséges. Parallel nélkül a chat beviteli eszköztára az Atlast nem elérhetőként mutatja.",
		"admin.atlasSynthesisModel": "Atlas szintézis modell",
		"admin.atlasSynthesisModelDescription":
			"Megírja a szakaszolt Atlas eredményeket, vázlatot és jelentéstörzset.",
		"admin.atlasWebPushDescription":
			"A böngésző push opcionális. Beállított VAPID kulcsokkal az Atlas értesítheti a felhasználót, amikor egy jelentés elkészül, miközben nincs az alkalmazásban.",
		"admin.atlasWorkerDescription":
			"Azt szabályozza, hogy indíthatók-e Atlas feladatok, és feldolgozza-e őket a háttérworker.",
		"admin.atlasWorkerEnabled": "Atlas worker engedélyezése",
		"admin.basePromptDescription":
			"Alapprompt az adott nyelvhez. Hagyd üresen, ha csak a few-shot példákra szeretnél támaszkodni.",
		"admin.baseUrl": "Alap-URL",
		"admin.baseUrlPlaceholder": "pl. https://api.openai.com/v1",
		"admin.campaigns.actionLabelEn": "Angol műveletcímke",
		"admin.campaigns.actionLabelHu": "Magyar műveletcímke",
		"admin.campaigns.actionUrl": "Művelet URL",
		"admin.campaigns.addSetupSlide": "Beállítási dia hozzáadása",
		"admin.campaigns.addStandardSlide": "Általános dia hozzáadása",
		"admin.campaigns.addSummarySlide": "Összegző dia hozzáadása",
		"admin.campaigns.altEn": "Angol képhelyettesítő szöveg",
		"admin.campaigns.altHu": "Magyar képhelyettesítő szöveg",
		"admin.campaigns.analytics": "Megtekintés / művelet",
		"admin.campaigns.analyticsAutoShown": "{count} megjelenítés",
		"admin.campaigns.analyticsCompleted": "{count} befejezés",
		"admin.campaigns.archive": "Archiválás",
		"admin.campaigns.archiveConfirm": "Archiválod ezt a kampányt?",
		"admin.campaigns.assetAttached": "Csatolva: {id}",
		"admin.campaigns.assetMissing": "Nincs csatolt kivágás.",
		"admin.campaigns.bodyEn": "Angol törzsszöveg",
		"admin.campaigns.bodyHu": "Magyar törzsszöveg",
		"admin.campaigns.create": "Kampány létrehozása",
		"admin.campaigns.createName": "Új kampány",
		"admin.campaigns.createNamePlaceholder": "Kampány neve",
		"admin.campaigns.createdAt": "Létrehozva",
		"admin.campaigns.cropTitle": "Kampány képernyőkép kivágása",
		"admin.campaigns.dateMissing": "Nincs beállítva",
		"admin.campaigns.deleteDraft": "Piszkozat törlése",
		"admin.campaigns.deleteDraftConfirm":
			"Törlöd ezt a kampánypiszkozatot? Ez nem vonható vissza.",
		"admin.campaigns.description": `Első indítási és kiadási kampánymodálok szerkesztése lokalizált szöveggel, képernyőképekkel, publikálási ellenőrzéssel és pontos felhasználói előnézettel.`,
		"admin.campaigns.desktopAsset": "Asztali képernyőkép",
		"admin.campaigns.duplicate": "Duplikálás",
		"admin.campaigns.editorLabel": "Kampányszerkesztő",
		"admin.campaigns.empty": "Még nincsenek kampányok.",
		"admin.campaigns.errors.archive": "A kampány archiválása sikertelen.",
		"admin.campaigns.errors.assetUpload":
			"A kampány képernyőkép feltöltése sikertelen.",
		"admin.campaigns.errors.create": "A kampány létrehozása sikertelen.",
		"admin.campaigns.errors.delete": "A kampánypiszkozat törlése sikertelen.",
		"admin.campaigns.errors.detail": "A kampány betöltése sikertelen.",
		"admin.campaigns.errors.duplicate": "A kampány duplikálása sikertelen.",
		"admin.campaigns.errors.load": "A kampányok betöltése sikertelen.",
		"admin.campaigns.errors.publish": "A kampány publikálása sikertelen.",
		"admin.campaigns.errors.save": "A kampány mentése sikertelen.",
		"admin.campaigns.errors.seed":
			"Az első indítási kampány létrehozása sikertelen.",
		"admin.campaigns.errors.seedArtifactTours":
			"A bemutató-piszkozatok létrehozása sikertelen.",
		"admin.campaigns.history": "Előzmények",
		"admin.campaigns.listLabel": "Kampánylista",
		"admin.campaigns.loading": "Kampányok betöltése…",
		"admin.campaigns.loadingDetail": "Kampány betöltése…",
		"admin.campaigns.messages.artifactToursExist":
			"A bemutató-piszkozatok már léteznek.",
		"admin.campaigns.messages.artifactToursSeeded":
			"{created} bemutató-piszkozat létrejött.",
		"admin.campaigns.messages.archived": "Kampány archiválva.",
		"admin.campaigns.messages.created": "Kampány létrehozva.",
		"admin.campaigns.messages.deleted": "Kampánypiszkozat törölve.",
		"admin.campaigns.messages.duplicated": "Kampány duplikálva.",
		"admin.campaigns.messages.published": "Kampány publikálva.",
		"admin.campaigns.messages.saved": "Kampánypiszkozat mentve.",
		"admin.campaigns.messages.seedExists":
			"Az első indítási kampány már létezik.",
		"admin.campaigns.messages.seeded": "Első indítási kampány létrehozva.",
		"admin.campaigns.mobileAsset": "Mobil képernyőkép",
		"admin.campaigns.moveDownA11y": "{title} mozgatása le",
		"admin.campaigns.moveUpA11y": "{title} mozgatása fel",
		"admin.campaigns.name": "Név",
		"admin.campaigns.noSlides": "Publikálás előtt adj hozzá legalább egy diát.",
		"admin.campaigns.noValidationErrors": "Nincs backend validációs hiba.",
		"admin.campaigns.preview": "Előnézet",
		"admin.campaigns.previewLabel": "Kampányelőnézet és előzmények",
		"admin.campaigns.previewLanguage": "Előnézet nyelve",
		"admin.campaigns.previewNote":
			"Csak admin előnézet. Nem ír analitikát vagy felhasználói állapotot.",
		"admin.campaigns.publish": "Publikálás",
		"admin.campaigns.publishChecklist": "Publikálási ellenőrzés",
		"admin.campaigns.publishedAt": "Publikálva",
		"admin.campaigns.releaseVersion": "Kiadás",
		"admin.campaigns.saveDraft": "Piszkozat mentése",
		"admin.campaigns.seedArtifactTours": "Bemutató-piszkozatok létrehozása",
		"admin.campaigns.seedFirstRun": "Első indítás magkampány",
		"admin.campaigns.seedFirstRunHelp":
			"Létrehozza a szokásos első indítási kampányt szerkeszthető piszkozatként.",
		"admin.campaigns.selectCampaign": "Válassz kampányt a szerkesztéshez.",
		"admin.campaigns.slideCount": "{count} dia",
		"admin.campaigns.slideEditorLabel": "{number}. dia szerkesztője",
		"admin.campaigns.slideKind": "Diatípus",
		"admin.campaigns.slideKind.setup": "Beállítás",
		"admin.campaigns.slideKind.standard": "Általános",
		"admin.campaigns.slideKind.summary": "Összegzés",
		"admin.campaigns.slideNumber": "{number}. dia",
		"admin.campaigns.slides": "Diák",
		"admin.campaigns.status.archived": "Archivált",
		"admin.campaigns.status.draft": "Piszkozat",
		"admin.campaigns.status.published": "Publikált",
		"admin.campaigns.title": "Kampányok",
		"admin.campaigns.titleEn": "Angol cím",
		"admin.campaigns.titleHu": "Magyar cím",
		"admin.campaigns.tour.emptyStateTag": "Üres állapot",
		"admin.campaigns.tour.stepCount": "{count} lépés + üres állapot sora",
		"admin.campaigns.tour.stepNumber": "{number}. lépés",
		"admin.campaigns.tour.summaryHint":
			"A cím az a sor, amit egy üres dokumentum, alkalmazás vagy tábla mutat; egy kép sosem üres. Ezen a dián más nem jelenik meg.",
		"admin.campaigns.tour.summarySlide": "Üres állapot sora",
		"admin.campaigns.type": "Típus",
		"admin.campaigns.type.feature": "Funkció",
		"admin.campaigns.type.featureNote": "Funkciójegyzet",
		"admin.campaigns.type.firstRun": "Első indítás",
		"admin.campaigns.type.release": "Kiadás",
		"admin.campaigns.type.standard": "Általános",
		"admin.campaigns.type.tour": "Bemutató",
		"admin.campaigns.updatedAt": "Frissítve",
		"admin.campaigns.uploadDesktop": "Asztali kivágás feltöltése",
		"admin.campaigns.uploadMobile": "Mobil kivágás feltöltése",
		"admin.campaigns.uploadingAsset": "Képernyőkép feltöltése…",
		"admin.campaigns.validation.actionDestinationInvalid":
			"A művelet célja csak engedélyezett belső útvonal lehet.",
		"admin.campaigns.validation.actionLabelsRequired":
			"Beállított művelethez angol és magyar műveletcímke szükséges.",
		"admin.campaigns.validation.dataDisclosureRequired":
			"Az első indítási kampányhoz legalább egy adatkezelési általános dia szükséges.",
		"admin.campaigns.validation.desktopAssetRequired":
			"Az asztali kivágott kép kötelező.",
		"admin.campaigns.validation.imageAltRequired":
			"Feltöltött kép esetén az angol/magyar képhelyettesítő szöveg kötelező.",
		"admin.campaigns.validation.localizedContentRequired":
			"Az angol/magyar cím és törzsszöveg kötelező.",
		"admin.campaigns.validation.mobileAssetRequired":
			"A mobil kivágott kép kötelező.",
		"admin.campaigns.validation.nameRequired": "A kampány neve kötelező.",
		"admin.campaigns.validation.noteActionInvalid":
			"Az új funkció művelete appon belüli oldalra mutathat, belső műveletre nem.",
		"admin.campaigns.validation.noteShapeInvalid":
			"Az új funkcióhoz pontosan egy általános, funkció célú dia kell, képernyőkép nélkül.",
		"admin.campaigns.validation.releaseVersionRequired":
			"A kiadási kampányhoz kapcsolt appverzió szükséges.",
		"admin.campaigns.validation.semanticRoleInvalid":
			"A dia szemantikai szerepe érvénytelen.",
		"admin.campaigns.validation.setupControlsPlacementInvalid":
			"Beállítási vezérlők csak első indítási beállítási dián használhatók.",
		"admin.campaigns.validation.setupControlsUnsupported":
			"A beállítási vezérlők között nem támogatott opció szerepel.",
		"admin.campaigns.validation.setupSlideRequired":
			"Az első indítási kampányhoz pontosan egy beállítási dia szükséges.",
		"admin.campaigns.validation.slideLayoutInvalid":
			"A dia elrendezése beállítás, általános vagy összegzés lehet.",
		"admin.campaigns.validation.slideRequired": "Legalább egy dia szükséges.",
		"admin.campaigns.validation.sortOrderInvalid":
			"A diasorrendnek egyedi pozitív egész számokat kell használnia.",
		"admin.campaigns.validation.tourKindInvalid":
			"A bemutatónak egy dokumentumhoz, alkalmazáshoz, táblához vagy képhez kell tartoznia, különben senki nem látja soha.",
		"admin.campaigns.validation.tourShapeInvalid":
			"A bemutatóhoz pontosan egy összegző dia szükséges elsőként, amit pontosan három általános dia követ.",
		"admin.campaigns.validation.typeInvalid":
			"A kampány típusa első indítási, kiadási vagy bemutató kampány lehet.",
		"admin.campaigns.versionShort": "v{version}",
		"admin.capability.chat": "Chat",
		"admin.capability.fileMessageParts": "Fájlok",
		"admin.capability.imageMessageParts": "Képek",
		"admin.capability.modelsEndpoint": "Models API",
		"admin.capability.reasoningControls": "Gondolkodás",
		"admin.capability.streaming": "Stream",
		"admin.capability.structuredOutput": "Strukturált kimenet",
		"admin.capability.tools": "Eszközök",
		"admin.capability.usageReporting": "Használat",
		"admin.capabilityState.detected": "Észlelve",
		"admin.capabilityState.manualOverride": "Kézi felülírás",
		"admin.capabilityState.manualOverrideSupported":
			"Kézi felülírás: támogatott",
		"admin.capabilityState.manualOverrideUnsupported":
			"Kézi felülírás: nem támogatott",
		"admin.capabilityState.notDetected": "Nem észlelve",
		"admin.capabilityState.unknown": "Ismeretlen",
		"admin.checkConnection": "Kapcsolat ellenőrzése",
		"admin.checking": "Ellenőrzés…",
		"admin.codeAppendixDescription":
			"Opcionális extra sorok, amelyek csak akkor kerülnek hozzáfűzésre, ha a beszélgetés kódolásnak tűnik.",
		"admin.compactionUiThreshold": "Tömörítési UI küszöb (token)",
		"admin.completionTokens": "Befejezési tokenek",
		"admin.composerCommandRegistry": "Beviteli parancsregiszter",
		"admin.composerCommandRegistryDescription":
			"Az üzenet írásakor parancsokat és készségeket is lehet választani.",
		"admin.composerCommandRegistryEnabled":
			"Parancsok és készségek a beszélgetésben",
		"admin.connected": "Kapcsolódva",
		"admin.contextLimits": "Kontextuskorlátok",
		"admin.contextLimitsDescription":
			"Hagyd üresen a globális alapértelmezések használatához.",
		"admin.contextLimitsDescriptionBuiltIn":
			"Hagyd üresen a globális alapértelmezések használatához.",
		"admin.contextLimitsDescriptionProvider":
			"A harmadik féltől származó szolgáltatóknál kötelező a maximális modellkontextus.",
		"admin.contextSummarizer": "Kontextus-összefoglaló",
		"admin.contextSummarizerModel": "Kontextus-összefoglaló modellje",
		"admin.contextSummarizerUrl": "Kontextus-összefoglaló URL-je",
		"admin.conversations": "Beszélgetések",
		"admin.users.filterEveryone": "Mindenki",
		"admin.users.filterAdmins": "Adminok",
		"admin.users.filterLabel": "Személyek szűrése",
		"admin.users.removed": "Személy eltávolítva",
		"admin.users.cantRemoveSelf": "Saját magadat nem távolíthatod el.",
		"admin.users.cantRemoveLastAdmin": "Legalább egy adminnak maradnia kell.",
		"admin.users.removePerson": "Személy eltávolítása",
		"admin.users.removeTitle": "Eltávolítod a következőt: {name}?",
		"admin.users.removeMessage":
			"Ezzel eltávolítod a fiókot és a mentett adatokat. Amíg itt maradsz, 8 másodpercig visszavonhatod.",
		"admin.users.twoStepBadgeOn": "Kétlépcsős: be",
		"admin.users.twoStepBadgeOff": "Kétlépcsős: ki",
		"admin.users.searchEmptyHint":
			"Próbálj ki másik nevet vagy e-mail-címet, vagy jeleníts meg mindenkit.",
		"admin.users.emptyHint": "Első lépésként adj hozzá egy személyt.",
		"admin.users.personAdded": "Hozzáadva: {email}.",
		"admin.users.accessLost": "Már nincs adminisztrátori hozzáférésed.",
		"admin.users.errors.remove":
			"A személy eltávolítása sikertelen. Frissítsd a listát, és próbáld újra.",
		"admin.createUser": "Személy hozzáadása",
		"admin.createUserDescription":
			"Új helyi fiók létrehozása, és opcionálisan azonnali adminisztrátori hozzáférés biztosítása.",
		"admin.createUserTitle": "Új személy hozzáadása",
		"admin.creating": "Létrehozás…",
		"admin.defaultNewUserModel": "Új felhasználók alapértelmezett modellje",
		"admin.defaultNewUserModelDescription": `Válaszd ki az újonnan létrehozott felhasználók kezdeti preferált modelljét. Az engedélyezett szolgáltatók jelennek meg elöl, a beépített modellek továbbra is választhatók.`,
		"admin.deleteAccount": "Fiók törlése",
		"admin.deleteAccountDescription": `Ez véglegesen törli a fiókodat, a beszélgetéseidet, a Tudásbázist, az emlékeket, a generált fájlokat, a profilbeállításokat és az avatart. A művelet nem vonható vissza.`,
		"admin.deletePermanently": "Végleges törlés",
		"admin.deleteProviderConfirm":
			'Biztosan törlöd a(z) "{name}" szolgáltatót?',
		"admin.deleting": "Törlés…",
		"admin.demoteToUser": "Lefokozás felhasználóvá",
		"admin.disabled": "Letiltva",
		"admin.disconnected": "Szétkapcsolva",
		"admin.discoverModels": "Modellek felfedezése",
		"admin.displayName": "Megjelenített név",
		"admin.displayNamePlaceholder": "pl. 1. modell",
		"admin.doNotSend": "Ne küldje el",
		"admin.editModel": "Modell szerkesztése",
		"admin.editProvider": "Szolgáltató szerkesztése",
		"admin.email": "E-mail",
		"admin.emailPlaceholder": "felhasznalo@example.com",
		"admin.enabled": "Engedélyezve",
		"admin.enterPasswordConfirm": "Add meg a jelszavad a megerősítéshez:",
		"admin.failedDeleteProvider": "Nem sikerült törölni a szolgáltatót.",
		"admin.failedLoadProviders": "Nem sikerült betölteni a szolgáltatókat.",
		"admin.failedSave": "Nem sikerült menteni.",
		"admin.failedValidateProvider": "Nem sikerült ellenőrizni a szolgáltatót.",
		"admin.favoriteModel": "Kedvenc modell",
		"admin.fillRequiredBuiltIn":
			"Töltsd ki a megjelenített nevet, az alap-URL-t és a modell nevét.",
		"admin.fillRequiredFields":
			"Töltsd ki az összes kötelező szolgáltatói mezőt.",
		"admin.fillRequiredProviderContext":
			"Állítsd be a szolgáltató maximális modellkontextusát.",
		"admin.fillRequiredRateLimitFallback":
			"Töltsd ki az összes engedélyezett sebességkorlátos tartalék mezőt.",
		"admin.hide": "Elrejt",
		"admin.high": "Magas",
		"admin.invalidRateLimitFallbackTimeout":
			"A tartalék időkorlátnak legalább 1000 ms-os egész számnak kell lennie.",
		"admin.joined": "Csatlakozott",
		"admin.lastActive": "Utoljára aktív",
		"admin.loadingModels": "Modellek betöltése...",
		"admin.loadingUsers": "Felhasználók betöltése…",
		"admin.local": "Helyi",
		"admin.low": "Alacsony",
		"admin.max": "Maximális",
		"admin.maxFileUploadDescription":
			"Maximális fájlfeltöltési méret bájtban (alapértelmezett 104857600 = 100 MB).",
		"admin.maxFileUploadSize": "Maximális fájlfeltöltési méret (bájt)",
		"admin.maxMessageLength": "Maximális üzenethossz (karakter)",
		"admin.maxMessageLengthDescription": `Globális tartalékérték, amíg nem ismert a modellspecifikus korlát. Hagyd üresen a legalacsonyabb engedélyezett modellkorlát használatához.`,
		"admin.maxMessageLengthLabel": "Maximális üzenethossz (karakter)",
		"admin.maxModelContext": "Maximális modellkontextus (token)",
		"admin.maxModelContextLabel": "Maximális modellkontextus (token)",
		"admin.autoCalculatedFromMaxContext":
			"Maximális modellkontextusból automatikusan számítva",
		"admin.maxModelContextRequired":
			"Harmadik féltől származó szolgáltatóknál kötelező. Ez a teljes bemeneti és kimeneti kontextusablak.",
		"admin.maxTokens": "Maximális tokenek",
		"admin.maxTokensDescription": `A kiválasztott modellnek átadott \`max_tokens\` érték. Hagyd üresen a szolgáltatói alapértelmezés használatához.`,
		"admin.maxTokensPlaceholder": "Szolgáltatói alapértelmezés használata",
		"admin.medium": "Közepes",
		"admin.memory": "Memória",
		"admin.memoryConsolidationModel": "Memória-összesítő modell",
		"admin.memoryConsolidationModelDescription": `Ez futtatja az éjszakai karbantartást, és ez írja meg az „Amit rólad megjegyeztem” összefoglalót.`,
		"admin.hindsightCurationModel": "Memóriaszerkesztési modell",
		"admin.hindsightCurationModelDescription":
			"A memória szerkesztése és eltávolítása a kiszolgálón beállított Hindsight-átjárómodellt használja. Itt választhatsz helyi átjárómodellt a kiszolgáló beállításának felülírásához. Az automatikus memóriakinyerés a Hindsightban állítható be.",
		"admin.memoryJudgeModel": "Memória bíráló modell",
		"admin.memoryJudgeModelDescription":
			"Ez futtatja a bírálót, amely eldönti, mit érdemes megjegyezni az adott beszélgetésből. Alapértelmezésben az elsődleges csevegőmodelledet használja.",
		"admin.minimal": "Minimális",
		"admin.messages": "Üzenetek",
		"admin.mineruApiDescription":
			"A MinerU API-szerver végpontja. A szolgáltatás futtatásáról lásd: docs/uploads.md.",
		"admin.mineruApiKey": "MinerU API-kulcs",
		"admin.mineruApiKeyDescription":
			"Bearer tokenként küldjük. Helyi, névtelen szervernél hagyd üresen; kulcs csak megosztott vagy felhős MinerU-hoz kell.",
		"admin.mineruApiUrl": "MinerU API URL",
		"admin.mineruBundleMaxBytes": "Elemzési csomag mérethatára",
		"admin.mineruBundleMaxBytesDescription":
			"Egy dokumentum elmentett elemzési csomagjának lemezkerete. A szöveget és a szerkezetet mindig megtartjuk; az ábrák a keret elérése után kimaradnak.",
		"admin.mineruBundleUserQuotaBytes":
			"Elemzési csomagok tárhelye felhasználónként",
		"admin.mineruBundleUserQuotaBytesDescription":
			"Egy fiók összes elemzési csomagjának lemezkerete. A csomag származtatott adat — a dokumentum szövege az adatbázisban van, az Újraelemzés pedig újraépíti —, ezért a keret túllépésekor először a legrégebbi csomagok ábrái vesznek el, majd a teljes csomagok. A 0 azt jelenti, hogy nincs korlát.",
		"admin.mineruCapabilitiesTtlMs": "Képességek gyorsítótára",
		"admin.mineruCapabilitiesTtlMsDescription":
			"Meddig használjuk újra a MinerU verzióját, szintjeit és kimeneti formátumait, mielőtt újra lekérnénk. A 0 minden kinyerésnél újraolvassa.",
		"admin.mineruDefaultTier": "Alapértelmezett minőségi szint",
		"admin.mineruDefaultTierDescription":
			"Az automatikus a szerver legjobb szintjét használja PDF-ekhez és képekhez (Standard, majd Basic, majd Flash); az Office-fájlokat és a weboldalakat mindig Flash szinten olvassa. Olyan szint megadása, amit a szerver nem kínál, hibára futtatja a kinyerést ahelyett, hogy csendben visszavenne a minőségből.",
		"admin.mineruJobTimeoutMs": "Feladat időkorlátja",
		"admin.mineruJobTimeoutMsDescription":
			"Meddig tarthat egy dokumentum a feltöltéstől az eredményig, mielőtt feladjuk és megszakítjuk a távoli feladatot. Nagyon nagy dokumentumokhoz növeld meg.",
		"admin.mineruOcrMode": "Szövegkinyerési mód",
		"admin.mineruOcrModeDescription":
			"Az automatikus fájlonként a MinerU-ra bízza a döntést. A csak szöveg kihagyja az OCR-t; az OCR akkor is lefuttatja, ha a dokumentumban már van szövegréteg.",
		"admin.mineruPollMaxMs": "Leglassabb állapot-lekérdezés",
		"admin.mineruPollMaxMsDescription":
			"Ennél az időköznél áll meg a növekvő várakozás egy hosszú elemzés közben.",
		"admin.mineruPollMinMs": "Leggyorsabb állapot-lekérdezés",
		"admin.mineruPollMinMsDescription":
			"Mennyivel a dokumentum beküldése után kérdezzük le először az állapotát.",
		"admin.mineruRequestTimeoutMs": "Kérés időkorlátja",
		"admin.mineruRequestTimeoutMsDescription":
			"Egyetlen gyors hívás, például egy állapot-lekérdezés időkorlátja. A fájlátvitelekre nem vonatkozik.",
		"admin.mineruStructureChunking": "Szerkezetkövető darabolás",
		"admin.mineruStructureChunkingDescription":
			"A hosszú dokumentumokat blokkhatárokon vágja, így egy táblázat sosem szakad ketté, és rögzíti, mely oldalakat fedi le egy-egy darab. Kikapcsolva egyszerű karakteres darabolásra vált vissza.",
		"admin.mineruTransferTimeoutMs": "Átvitel időkorlátja",
		"admin.mineruTransferTimeoutMsDescription":
			"Fájl MinerU-hoz küldésének vagy az eredmény letöltésének időkorlátja. Lassú kapcsolatnál növeld meg.",
		"admin.model1": "1. modell",
		"admin.model1ApiKey": "1. modell API-kulcsa",
		"admin.model1BaseUrl": "1. modell alap-URL-je",
		"admin.model1CompactionThreshold": "1. modell tömörítési küszöb",
		"admin.model1DisplayName": "1. modell megjelenített neve",
		"admin.model1IconAssetId": "1. modell ikon eszközazonosítója",
		"admin.model1MaxMessageLength": "1. modell maximális üzenethossza",
		"admin.model1MaxModelContext": "1. modell maximális kontextusa",
		"admin.model1Name": "1. modell neve",
		"admin.model1SystemPrompt": "1. modell rendszerpromptja",
		"admin.model1TargetContext": "1. modell célkontextusa",
		"admin.model2": "2. modell",
		"admin.model2ApiKey": "2. modell API-kulcsa",
		"admin.model2BaseUrl": "2. modell alap-URL-je",
		"admin.model2CompactionThreshold": "2. modell tömörítési küszöb",
		"admin.model2DisplayName": "2. modell megjelenített neve",
		"admin.model2Enabled": "2. modell engedélyezése",
		"admin.model2IconAssetId": "2. modell ikon eszközazonosítója",
		"admin.model2MaxMessageLength": "2. modell maximális üzenethossza",
		"admin.model2MaxModelContext": "2. modell maximális kontextusa",
		"admin.model2Name": "2. modell neve",
		"admin.model2SystemPrompt": "2. modell rendszerpromptja",
		"admin.model2TargetContext": "2. modell célkontextusa",
		"admin.model2Visibility": "2. modell láthatósága",
		"admin.model2VisibilityDescription":
			"A 2. modell elrejtése az alkalmazásból, visszaváltással az 1. modellre",
		"admin.modelCapabilities": "Képességek",
		"admin.modelAliasCanonicalCollision":
			"Az alias nem egyezhet meg a kanonikus modellnévvel.",
		"admin.modelAliasInputA11y": "{number}. alias",
		"admin.modelAliasPlaceholder": "pl. accounts/fireworks/models/qwen3p7-max",
		"admin.modelAliases": "Modellaliasok",
		"admin.modelAliasesDescription":
			"Alternatív szolgáltatói modellazonosítók átjárókhoz, például Fireworks AI-hoz.",
		"admin.modelIcon": "Modellikon",
		"admin.modelIconCropTitle": "Modellikon kivágása",
		"admin.modelIconProviderMissing":
			"Nem található a szolgáltató ehhez az ikonfeltöltéshez. Zárd be az űrlapot, majd próbáld újra.",
		"admin.modelIconReadFailed": "Nem sikerült beolvasni a kiválasztott képet.",
		"admin.modelIconSelected": "Kiválasztva: {name}",
		"admin.modelIconSquareRequired":
			"A modellikon képarányának 1:1-nek kell lennie.",
		"admin.modelIconUpdated": "Modellikon frissítve.",
		"admin.modelIconUploadFailed": "Nem sikerült feltölteni a modell ikonját.",
		"admin.modelIconUploading": "Feltöltés...",
		"admin.modelName": "Modell neve",
		"admin.modelNamePlaceholderBuiltIn": "pl. model-1",
		"admin.modelNamePlaceholderProvider":
			"pl. accounts/fireworks/models/llama-v3-70b",
		"admin.modelFallbackLabel": "Modellspecifikus tartalék",
		"admin.modelFallbackNone": "Nincs modellspecifikus tartalék",
		"admin.modelFallbackNoCompatibleOptions":
			"Ehhez a modellhez nincs elérhető kompatibilis modellspecifikus tartalék.",
		"admin.modelFallbackProviderWarning":
			"Vannak olyan modellek, amelyekhez nincs kompatibilis tartalék",
		"admin.modelFallbackModelWarning": "Nincs kompatibilis tartalék",
		"admin.modelFallbackReasonDisabledTarget": "A modell le van tiltva.",
		"admin.modelFallbackReasonCapabilitySource":
			"A forrásmodellnek támogatnia kell ezt: {capability}.",
		"admin.modelFallbackReasonCapabilityFallback":
			"A tartalék modellnek támogatnia kell ezt: {capability}.",
		"admin.modelFallbackReasonUnknownSourceCapability":
			"A forrásmodell {capability} képessége ismeretlen.",
		"admin.modelFallbackReasonGeneric": "Inkompatibilis",
		"admin.modelTimeoutFailoverDescription": `Akkor használatos, ha a kiválasztott szolgáltatói modellhez nincs kompatibilis modellspecifikus tartalék. Az újrapróbálható modellhibák egyszer ezzel a globális tartalék modellel próbálkozhatnak újra.`,
		"admin.modelTimeoutFailoverEnabled":
			"Globális modell tartalék engedélyezése",
		"admin.modelTimeoutFailoverTargetModel": "Globális tartalék modell",
		"admin.modelTimeoutFailoverTimeoutMs": "Tartalék időkorlát (ms)",
		"admin.manageModels": "Modellek kezelése",
		"admin.models": "Modellek",
		"admin.modelGuide": "Modellútmutató",
		"admin.modelGuideBadge": "Útmutató jelvény",
		"admin.modelGuideDescription":
			"Csak rövid, felhasználóknak szóló útmutatás. Ezek a mezők nem befolyásolják az útválasztást, a tartalék modellt, a promptokat vagy a költségeket.",
		"admin.modelGuideNoCost": "Költségmentesként jelenjen meg",
		"admin.modelGuideNoCostDescription":
			"Helyi vagy csomagban lévő modellekhez, amikor az útmutatóban ne ismeretlen költség jelenjen meg.",
		"admin.modelEstimatedSpeed": "Becsült sebesség",
		"admin.modelEstimatedSpeedDescription":
			"Opcionális token/mp becslés, kizárólag az útmutató sebességjelvényének meghatározásához.",
		"admin.modelEstimatedSpeedPlaceholder": "pl. 150",
		"admin.modelGuideNoteEn": "Angol útmutató megjegyzés",
		"admin.modelGuideNoteHu": "Magyar útmutató megjegyzés",
		"admin.modelGuideNotePlaceholder": "Hosszú dokumentumos munkához ajánlott.",
		"admin.modelCanSeeImages": "Lát képeket",
		"admin.modelCanSeeImagesDescription":
			"Alfy elküldi ennek a modellnek a csatolt képeket. Csak akkor jelöld be, ha a modell érti a képeket, felhős modellnél pedig csak akkor, ha a képek elhagyhatják a szervert.",
		"admin.nameId": "Név (azonosító)",
		"admin.nameIdDescription":
			"Változtathatatlan azonosító a modell kiválasztásához.",
		"admin.nameIdPlaceholder": "pl. fireworks-ai",
		"admin.noModelsYet": "Még nincsenek modellek.",
		"admin.noProvidersYet": "Még nincsenek szolgáltatók.",
		"admin.noUsersMatch": "Nincs a szűrőknek megfelelő felhasználó.",
		"admin.none": "Nincs",
		"admin.pricing": "Árazás",
		"admin.pricingMicroDollars": "Mikrodollár 1M tokenenként",
		"admin.pricingPer1m": "USD 1M tokenenként",
		"admin.advancedCachePricing": "Haladó gyorsítótár-árazás",
		"admin.advancedCachePricingDescription":
			"Csak akkor használd, ha a szolgáltató a gyorsítótár-írást vagy a gyorsítótár-miss tokeneket eltérő áron számlázza. Hagyd üresen a normál bemeneti ár használatához.",
		"admin.cacheWriteMissPrice": "Gyorsítótár-írás / miss",
		"admin.cacheWriteMissPlaceholder": "Bemeneti ár használata",
		"admin.inputPrice": "Bemenet",
		"admin.cachedInputPrice": "Gyorsítótárazott bemenet",
		"admin.cacheHitPrice": "Gyorsítótál találat",
		"admin.cacheMissPrice": "Gyorsítótál melléfogás",
		"admin.outputPrice": "Kimenet",
		"admin.openAiCompatible": "OpenAI-kompatibilis",
		"admin.optionalDisplayName": "Opcionális megjelenített név",
		"admin.parallelApiKey": "Parallel API-kulcs",
		"admin.parallelApiKeyDescription":
			"A Parallel webes kereséséhez, weboldalak tartalmának lekéréséhez és képkereséshez szükséges kulcs.",
		"admin.parallelFreeMonthlyUsd": "Parallel ingyenes havi keret",
		"admin.parallelFreeMonthlyUsdDescription":
			"A Parallel hívások addig nem jelentenek költséget a felhasználóknak, amíg a szerver teljes havi használata egy naptári hónapban meg nem haladja ezt az összeget. Utána a szokásos módon számoljuk el. 0 esetén mindig elszámoljuk őket.",
		"admin.password": "Jelszó",
		"admin.passwordPlaceholder": "Legalább {count} karakter",
		"admin.profileTabNote": `A saját fiókod módosításait a Profil lapon végezheted el. Az adminisztrátori szerepkör, a munkamenet-visszavonás és a törlés itt le van tiltva az aktuális felhasználónál.`,
		"admin.promoteToAdmin": "Előléptetés adminisztrátorrá",
		"admin.providerAdded": "Szolgáltató hozzáadva.",
		"admin.providerDefault": "Szolgáltató alapértelmezés",
		"admin.providerDeleted": "Szolgáltató törölve.",
		"admin.providerUpdated": "Szolgáltató frissítve.",
		"admin.providerValid": 'A(z) "{name}" érvényes.',
		"models.keepsNoData": "Nem tárol adatot",
		"models.keepsNoDataHelp":
			"A feltételei szerint nem tanít rajta, és nem őrzi meg, amit kap.",
		"admin.providerPrivacyPolicy": "Adatvédelmi irányelv URL",
		"admin.providerPrivacyPolicyDescription":
			"Opcionális link, amely a modellútmutatóból érhető el, nem a kompakt választóban.",
		"admin.providerPrivacyPolicyPlaceholder":
			"https://provider.example/privacy",
		"admin.providerProcessingRegion": "Adatfeldolgozási régió",
		"admin.providerProcessingRegionDescription":
			"Opcionális kétbetűs országkód kompakt adatvédelmi jelzésként.",
		"admin.providerProcessingRegionPlaceholder": "CN",
		"admin.providers": "Szolgáltatók",
		"admin.rateLimitFallback": "Rate-limit tartalék",
		"admin.rateLimitFallbackApiKey": "Tartalék API-kulcs",
		"admin.rateLimitFallbackBaseUrl": "Tartalék alap-URL",
		"admin.rateLimitFallbackDescription":
			"A szolgáltatói sebességkorlátos válaszok újrapróbálása külön OpenAI-kompatibilis végponton keresztül.",
		"admin.rateLimitFallbackEnabled":
			"Sebességkorlátos tartalék út engedélyezése",
		"admin.rateLimitFallbackModelName": "Tartalék modell neve",
		"admin.rateLimitFallbackProvider": "Tartalék szolgáltató",
		"admin.rateLimitFallbackProviderDesc":
			"Válasszon ki egy meglévő szolgáltatót, amelyet tartalékként használ sebességkorlát esetén.",
		"admin.rateLimitFallbackTimeoutMs": "Tartalék időkorlát (ms)",
		"admin.selectModel": "Válasszon modellt...",
		"admin.selectProvider": "Válasszon szolgáltatót...",
		"admin.rateSizeLimits": "Sebesség- és méretkorlátok",
		"admin.reasoningEffort": "Gondolkodási erőfeszítés",
		"admin.reasoningTokens": "Gondolkodási tokenek",
		"admin.refresh": "Frissítés",
		"admin.removeModelAliasA11y": "{number}. alias eltávolítása",
		"admin.requestTimeoutDescription": `HTTP-kérés és stream időkorlátja milliszekundumban (alapértelmezett 300000 = 5 perc). Növeld meg többkörös keresési munkákhoz.`,
		"admin.requestTimeoutMs": "Kérés időkorlát (ms)",
		"admin.resetAccount": "Fiók visszaállítása",
		"admin.resetAccountButton": "Fiók visszaállítása",
		"admin.resetAccountDescription": `Ez törli a beszélgetéseidet, a Tudásbázist, az emlékeket és a generált fájlokat, de megtartja a bejelentkezési adataidat, a profilbeállításokat, az avatart és a korábbi analitikai adatokat. A visszaállítás befejezése után újra be kell jelentkezned.`,
		"admin.resetting": "Visszaállítás…",
		"admin.revokeSessions": "Munkamenetek visszavonása",
		"admin.role": "Szerepkör",
		"admin.saveChanges": "Változtatások mentése",
		"admin.saveConfiguration": "Konfiguráció mentése",
		"admin.searchByNameOrEmail": "Keresés név vagy e-mail-cím alapján",
		"admin.secretConfigured": "A titkos kulcs már be van állítva",
		"admin.show": "Megjelenítés",
		"admin.summarizerModelDescription":
			"A fenti végpont által kiszolgált modell neve.",
		"admin.summarizerUrlDescription":
			"OpenAI-kompatibilis végpont. Ugyanazt a vLLM-szervert használja, mint a címgenerátor. Hagyd üresen a letiltáshoz.",
		"admin.systemPrompt": "Rendszerprompt",
		"admin.systemPromptDescription": `Állítsd be az összes modellhez használt rendszerpromptot. Beilleszthetsz egy teljes rendszerpromptot, vagy megadhatsz egy referenciakulcsot, például \`alfyai-nemotron\`. Hagyd üresen a modellenkénti alapértelmezésekhez.`,
		"admin.systemPromptLabel": "Rendszerprompt",
		"admin.systemSkills.createTitle": "Készség létrehozása",
		"admin.systemSkills.created": "Készség létrehozva.",
		"admin.systemSkills.description": `Admin által meghatározott készségek kezelése. A felhasználók az engedélyezett, közzétett összefoglalókat látják, de az utasításokat csak adminok szerkeszthetik.`,
		"admin.systemSkills.descriptionPlaceholder":
			"Felhasználóknak megjelenő rövid cél",
		// An example skill NAME, not a label — it has to be a plausible thing a
		// Hungarian admin would type into the field, so it is translated like
		// the description placeholder next to it rather than left in English.
		"admin.systemSkills.displayNamePlaceholder": "Értékelő partner",
		"admin.systemSkills.editTitle": "Készség szerkesztése",
		"admin.systemSkills.empty": "Még nincsenek készségek.",
		"admin.systemSkills.errors.load": "Nem sikerült betölteni a készségeket.",
		"admin.systemSkills.errors.save": "Nem sikerült menteni a készséget.",
		"admin.systemSkills.instructionsPlaceholder":
			"Csak adminoknak látható utasítások ehhez a készséghez",
		"admin.systemSkills.loading": "Készségek betöltése...",
		"admin.systemSkills.new": "Új készség",
		"admin.systemSkills.publish": "Közzététel",
		"admin.systemSkills.publishA11y": "{name} közzététele",
		"admin.systemSkills.published": "Közzétéve",
		"admin.systemSkills.save": "Készség mentése",
		"admin.systemSkills.status.draft": "Vázlat",
		"admin.systemSkills.status.published": "Közzétéve",
		"admin.systemSkills.title": "Készségek",
		"admin.systemSkills.updated": "Készség frissítve.",
		"admin.targetConstructedContext": "Célkontextus (token)",
		"admin.thinkingType": "thinking.type",
		"admin.thirdPartyDescription": `A külső modellek ugyanazt az OpenAI-kompatibilis chat futtatást és csatlakoztatott eszközöket használják, mint a beépített modellek.`,
		"admin.titleGenCodeAppendixEn": "Címgenerátor kódfüggeléke (angol)",
		"admin.titleGenCodeAppendixHu": "Címgenerátor kódfüggeléke (magyar)",
		"admin.titleGenModel": "Címgenerátor modell",
		"admin.titleGenPromptEn": "Címgenerátor prompt (angol)",
		"admin.titleGenPromptHu": "Címgenerátor prompt (magyar)",
		"admin.titleGenUrl": "Címgenerátor URL",
		"admin.titleGenerator": "Címgenerátor",
		"admin.totalTokens": "Összes token",
		"admin.unchanged": "(változatlan)",
		"admin.uploadModelIcon": "Ikon feltöltése",
		"admin.uploadModelIconDescription":
			"Hagyd üresen a jelenlegi ikon megtartásához.",
		"admin.user": "Felhasználó",
		"admin.users": "Felhasználók",
		"admin.usersDescription": `Fiókok létrehozása, adminisztrátori hozzáférés kezelése, munkamenetek visszavonása és felhasználók eltávolítása szükség esetén.`,
		"admin.validationFailed": "Az ellenőrzés sikertelen: {error}",
		"admin.routingRegions.title": "Útvonaltervezési lefedettség",
		"admin.routingRegions.description":
			"A map_route eszköz számára elérhető térképrégiók. A régiókat a szerver a Geofabrikról tölti le, és első használatkor saját OpenRouteService konténerben építi fel; a tétlen régiók leállnak, és igény szerint újraindulnak.",
		"admin.routingRegions.notConfigured":
			"Az útvonaltervezés nincs beállítva (ORS_BASE_URL vagy ROUTING_ON_DEMAND_ENABLED szükséges).",
		"admin.routingRegions.refresh": "Frissítés",
		"admin.routingRegions.request": "Régió előkészítése",
		"admin.routingRegions.requested":
			"A régió letöltése és felépítése sorba került.",
		"admin.routingRegions.unknownId": "Ismeretlen Geofabrik régióazonosító.",
		"admin.routingRegions.idPlaceholder":
			"Geofabrik azonosító, pl. austria vagy bayern",
		"admin.routingRegions.catalogue": "Régiókatalógus",
		"admin.routingRegions.colRegion": "Régió",
		"admin.routingRegions.colStatus": "Állapot",
		"admin.routingRegions.colGeocoder": "Geokódoló",
		"admin.routingRegions.colTransit": "Menetrend",
		"admin.routingRegions.refreshTransit": "Menetrend frissítése",
		"admin.routingRegions.retryFeed": "Forrás újra",
		"admin.routingRegions.feedCount": "{ready}/{total} forrás",
		"admin.routingRegions.transitQueued":
			"A menetrend újraépítése sorba állítva; a régió az új tömegközlekedési gráf elkészültekor indul újra.",
		"admin.routingRegions.colResident": "Állandó",
		"admin.routingRegions.viaSource": "forrás: {source}",
		"admin.routingRegions.retryAt":
			"újrapróbálás: {time} ({attempts}. kísérlet)",
		"admin.routingRegions.attempts": "{attempts} kísérlet",
		"admin.routingRegions.colSize": "Kivonat",
		"admin.routingRegions.colEndpoint": "Végpont",
		"admin.routingRegions.colLastUsed": "Utoljára használva",
		"admin.routingRegions.legacy": "rögzített példány",
		"admin.routingRegions.retry": "Újra",
		"admin.routingRegions.remove": "Eltávolítás",
		"admin.routingRegions.confirmRemove":
			"Eltávolítod ezt a régiót? A konténere és a letöltött adatai törlődnek.",
		"admin.routingRegions.empty": "Még nincs régió.",
		"admin.effectiveConfig.columns.key": "Kulcs",
		"admin.effectiveConfig.columns.override": "Admin felülírás",
		"admin.effectiveConfig.columns.source": "Forrás",
		"admin.effectiveConfig.columns.value": "Tényleges érték",
		"admin.effectiveConfig.description":
			"Honnan származik az egyes futó értékek: itt mentett admin felülírásból, a szerver környezetéből vagy a beépített alapértelmezésből. A titkok el vannak rejtve.",
		"admin.effectiveConfig.empty":
			"Nincs a szűrőnek megfelelő konfigurációs kulcs.",
		"admin.effectiveConfig.errors.load":
			"Nem sikerült betölteni a tényleges konfigurációt.",
		"admin.effectiveConfig.filter": "Kulcsok vagy értékek szűrése",
		"admin.effectiveConfig.filterA11y": "Konfigurációs kulcsok szűrése",
		"admin.effectiveConfig.generatedAt": "Lekérdezve: {time}",
		"admin.effectiveConfig.loading": "Tényleges konfiguráció betöltése…",
		"admin.effectiveConfig.models.enabled": "providers sor engedélyezve",
		"admin.effectiveConfig.models.disabled": "providers sor letiltva",
		"admin.effectiveConfig.models.missing": "nincs providers sor",
		"admin.effectiveConfig.models.resolvedFrom.admin_config_env":
			"admin konfigból / környezetből feloldva",
		"admin.effectiveConfig.models.resolvedFrom.providers_table":
			"a providers táblából feloldva",
		"admin.effectiveConfig.models.resolvedFrom.unresolved": "nem oldható fel",
		"admin.effectiveConfig.models.resolvesTo": "erre oldódik fel: {model}",
		"admin.effectiveConfig.models.shadowed":
			"Elfedett admin felülírások: {keys}",
		"admin.effectiveConfig.models.title": "Beépített modellek feloldása",
		"admin.effectiveConfig.notSet": "nincs beállítva",
		"admin.effectiveConfig.refresh": "Újratöltés",
		"admin.effectiveConfig.source.admin_config": "admin felülírás",
		"admin.effectiveConfig.source.default": "alapértelmezés",
		"admin.effectiveConfig.source.env": "környezet",
		"admin.effectiveConfig.title": "Tényleges konfiguráció",
		"admin.toolHealth.columns.backend": "Háttérszolgáltatás",
		"admin.toolHealth.columns.checked": "Utolsó ellenőrzés",
		"admin.toolHealth.columns.detail": "Részletek",
		"admin.toolHealth.columns.latency": "Késleltetés",
		"admin.toolHealth.columns.status": "Állapot",
		"admin.toolHealth.columns.tool": "Eszköz",
		"admin.toolHealth.description":
			"Az egyes chat-eszközök mögötti szolgáltatások elérhetősége. A próbák 5 másodperces időkorláttal futnak, és néhány percig gyorsítótárazódnak.",
		"admin.toolHealth.empty": "Nincs regisztrált eszköz.",
		"admin.toolHealth.errors.load":
			"Nem sikerült betölteni az eszközállapotot.",
		"admin.toolHealth.lastChecked": "Utolsó ellenőrzés: {time}",
		"admin.toolHealth.loading": "Eszközállapot ellenőrzése…",
		"admin.toolHealth.refresh": "Frissítés",
		"admin.toolHealth.refreshing": "Ellenőrzés…",
		"admin.toolHealth.status.degraded": "Korlátozott",
		"admin.toolHealth.perPerson": "Személyes kapcsolat",
		"admin.toolHealth.routePlanning": "Útvonaltervezés",
		"admin.toolHealth.calculation": "Számítások",
		"admin.toolHealth.connectedCount": "Kapcsolt fiókok: {count}",
		"admin.toolHealth.noCount": "A kapcsolatok száma nem érhető el",
		"admin.toolHealth.notChecked": "Nem lett ellenőrizve",
		"admin.toolHealth.refused":
			"A szolgáltatás elutasította a kapcsolatot. Ellenőrizd a címét, és próbáld újra.",
		"analytics.sortBy": "Rendezés szempontja",
		"analytics.sortAscending": "Növekvő",
		"analytics.sortDescending": "Csökkenő",
		"admin.toolHealth.status.healthy": "Működik",
		"admin.toolHealth.status.unconfigured": "Nincs beállítva",
		"admin.toolHealth.title": "Eszközállapot",
		"admin.webResearch": "Webes kutatás",
		"admin.webResearchDescription":
			"A webes keresést, a weboldalak tartalmának lekérését és a képkeresést a Parallel végzi.",
		"admin.webPushVapidPrivateKey": "Web Push VAPID privát kulcs",
		"admin.webPushVapidPublicKey": "Web Push VAPID nyilvános kulcs",
		"admin.webPushVapidSubject": "Web Push VAPID tárgy",
		"admin.working": "Feldolgozás…",
		"admin.xHigh": "Extra magas",
		"admin.yourPassword": "A jelszavad",
		"analytics.allTime": "Összes idő",
		"analytics.period.thisMonth": "Ebben a hónapban",
		"analytics.period.allTime": "Összes idő",
		"analytics.period.label": "Időszak",
		"analytics.week": "Hét",
		"analytics.month": "Hónap",
		"analytics.year": "Év",
		"analytics.estimatedCost": "Becsült költség",
		"analytics.estimatedCostForPeriod": "Becsült költség · {period}",
		"analytics.whereItGoes": "Hová megy a becsült összeg",
		"analytics.emptyThisMonth": "Ebben a hónapban még nincsenek üzenetek",
		"analytics.emptyTimeline":
			"Ebben az időszakban még nincs megjeleníthető adat",
		"analytics.timelineDescription":
			"Tokenhasználat idő szerint. Az oszlopok a nyílbillentyűkkel járhatók be.",
		"analytics.loadActivityError":
			"A tevékenységed nem tölthető be. Próbáld újra.",
		"analytics.detailsHelp": "Modellek, trendek és a teljes előzményed.",
		"analytics.free": "Ingyenes",
		"analytics.avgResponseTime": "Átlagos válaszidő",
		"analytics.avgTime": "Átlagidő",
		"analytics.chartConversations": "Beszélgetések",
		"analytics.chartMessages": "Üzenetek",
		"analytics.chats": "Beszélgetések",
		"analytics.comparisonVsMonth":
			"{month} hónaphoz képest {direction} {percent}%",
		"analytics.conversations": "Beszélgetések",
		"analytics.cost": "Költség",
		"admin.analytics.costByModel": "Költség modellenként",
		"admin.analytics.firstTokenBySize": "Első token a kérés mérete szerint",
		"admin.analytics.messagesByPerson":
			"Üzenetek és beszélgetések felhasználónként",
		"admin.analytics.estimatedCostPeriod": "Becsült költség · {period}",
		"admin.analytics.noCostData": "Ebben az időszakban nincs modellköltség.",
		"admin.analytics.chartKeyboard":
			"A diagram értékei a nyílbillentyűkkel járhatók be.",
		"analytics.favoriteModel": "Kedvenc modell",
		"analytics.loadingAnalytics": "Analitika betöltése...",
		"analytics.messagesSent": "Elküldött üzenetek",
		"analytics.model": "Modell",
		"analytics.modelUsage": "Modellhasználat",
		"analytics.msgs": "Üzenetek",
		"analytics.nextMonth": "Következő hónap",
		"analytics.nextPerUserMonth": "Következő felhasználónkénti hónap",
		"analytics.noData": "Még nincs analitikai adat.",
		"analytics.output": "Kimenet",
		"analytics.perUserBreakdown": "Felhasználónkénti bontás",
		"analytics.previousMonth": "Előző hónap",
		"analytics.previousPerUserMonth": "Előző felhasználónkénti hónap",
		"analytics.prompt": "Prompt",
		"analytics.reasoning": "Gondolkodás",
		"analytics.reasoningTokens": "Gondolkodási tokenek",
		"analytics.retry": "Újrapróbálkozás",
		"analytics.tokensUsed": "Felhasznált tokenek",
		"analytics.totalConversations": "Összes beszélgetés",
		"analytics.totalMessages": "Összes üzenet",
		"analytics.totalTokens": "Összes token",
		"analytics.totalUsers": "Összes felhasználó",
		"analytics.user": "Felhasználó",
		"analytics.userActivity": "Felhasználói aktivitás",
		"analytics.usageByModel": "Használat modellenként",
		"analytics.excludedUsers": "Kizárt felhasználók",
		"analytics.excludedUsersDescription":
			"A kizárt felhasználók nem jelennek meg a Rendszeráttekintés és a Felhasználónkénti bontás szekciókban. A személyes analitikádat ez nem érinti.",
		"analytics.saving": "Mentés\u2026",
		"analytics.saved": "Mentve",
		"analytics.saveFailed": "Mentés sikertelen",
		"analytics.overview": "Áttekintés",
		"analytics.byUser": "Felhasználónként",
		"analytics.parallelApi": "Parallel API",
		"analytics.provider": "Szolgáltató",
		"analytics.calls": "Hívások",
		"analytics.messages": "Üzenetek",
		"analytics.turbo": "Turbo",
		"analytics.extract": "Extract",
		"analytics.total": "Összesen",
		"analytics.webCalls": "Webhívások",
		"analytics.turboSearches": "Turbo keresések",
		"analytics.extractFetches": "Extract lekérések",
		"analytics.parallelCost": "Parallel költség",
		"analytics.totalCalls": "Összes hívás",
		"analytics.imageSearches": "Képkeresések",
		"analytics.parallelUsage": "Használat eszközönként",
		"analytics.pictureTitle": "Képek a beszélgetésekben · {month}",
		"analytics.pictureScope":
			"A statisztika a figyelembe vett fiókok mentett, nem inkognitóban folytatott beszélgetéseit mutatja. A közös keretbe az összes fiók Parallel-használata beleszámít.",
		"analytics.picturePartial":
			"A kereséseket és az előnézeteket {date} óta mérjük. A költségek a teljes hónapra vonatkoznak.",
		"analytics.pictureHistorical":
			"Ebben a hónapban még nem mértük a képek használatát. Csak a rögzített költségek érhetők el.",
		"analytics.pictureFrequency": "Képkeresést használó beszélgetésfordulók",
		"analytics.pictureRatio": "{searched} / {turns}",
		"analytics.pictureAttempts": "Keresési kísérletek",
		"analytics.pictureExtra": "További keresések ugyanabban a fordulóban",
		"analytics.pictureEmpty": "Találat nélküli keresések",
		"analytics.pictureFailed": "Sikertelen keresések",
		"analytics.pictureCandidates": "Kapott képtalálatok",
		"analytics.pictureOutcomes": "Képek a válaszokban",
		"analytics.pictureShown": "Válaszokba illesztve",
		"analytics.pictureLoaded": "Böngészőben betöltve",
		"analytics.pictureLoadFailed": "Sikertelen betöltés",
		"analytics.pictureUnknown": "Nincs betöltési adat",
		"analytics.pictureOutcomeNote":
			"Minden keresésből származó kép válaszonként egyszer számít. A betöltés a beszélgetés újbóli megnyitásakor is igazolható.",
		"analytics.pictureSpend": "Közös Parallel-keret",
		"analytics.pictureGroup": "Használat",
		"analytics.pictureList": "Listaár",
		"analytics.pictureCovered": "Keretből fedezve",
		"analytics.pictureBilled": "Felszámítva",
		"analytics.pictureAll": "A figyelembe vett fiókok képkeresései",
		"analytics.pictureExtras": "Ebből további keresések",
		"analytics.pictureAllParallel": "Az összes Parallel-eszköz",
		"analytics.pictureRemaining":
			"A havi {allowance} keretből {remaining} maradt.",
		"analytics.pictureExtraMetered":
			"A listaáras használatba {all} képkeresés számított bele, ebből {extra} keresést rögzítettünk további keresésként.",
		"analytics.parallelAllowanceOf":
			"felhasználva a {allowance} ingyenes keretből",
		"analytics.parallelAllowanceResets":
			"Visszaáll: {month} 1. · a felhasználóknak felszámított összeg: {charged}",
		"analytics.parallelCountedAsCost": "Költségként elszámolva",
		"analytics.parallelAtListPrice": "Használat listaáron",
		"analytics.parallelFreeUsage": "Ingyenes használat",
		"analytics.parallelCountedCost": "Elszámolt költség",
		"analytics.parallelMonthlyBreakdownCalls": "Hívások",
		"analytics.monthlyBreakdown": "Havi bontás",
		"analytics.monthlyCost": "Havi költség",
		"analytics.filterModels": "Modellek szűrése…",
		"analytics.filterUsers": "Felhasználók szűrése…",
		"analytics.allUsers": "Minden felhasználó",
		"analytics.allProviders": "Minden szolgáltató",
		"analytics.allModels": "Minden modell",
		"analytics.showRetired": "Kivezetettek megjelenítése",
		"analytics.modelCalls": "Modellhívások",
		"analytics.firstTokenMedian": "Első token medián",
		"analytics.firstTokenP50": "Első token p50",
		"analytics.firstTokenP90": "Első token p90",
		"analytics.generationP50": "Generálás p50",
		"analytics.modelsActiveConfigured": "Aktív / konfigurált modellek",
		"analytics.status": "Állapot",
		"analytics.statusActive": "Aktív",
		"analytics.statusDisabled": "Letiltva",
		"analytics.statusRemoved": "Eltávolítva",
		"analytics.retiredGroupLabel":
			"Kivezetve · már egyik szolgáltató sem kínálja",
		"analytics.toolsAndLatency": "Eszközök és késleltetés",
		"analytics.tools": "Eszközök",
		"analytics.tool": "Eszköz",
		"analytics.failedPercent": "Sikertelen %",
		"analytics.cachedPercent": "Gyorsítótárból kiszolgálva %",
		"analytics.durationP50": "Időtartam p50",
		"analytics.commandsSkillsActions": "Parancsok, készségek és műveletek",
		"analytics.name": "Név",
		"analytics.kind": "Típus",
		"analytics.uses": "Használat",
		"analytics.kindCommand": "Parancs",
		"analytics.kindSkill": "Készség",
		"analytics.kindClick": "Kattintás",
		"analytics.kindRegenerate": "Újragenerálás",
		"analytics.kindEditResend": "Szerkesztés és újraküldés",
		"analytics.latencyByPromptSize": "Késleltetés prompt méret szerint",
		"analytics.promptBucket": "Prompt méret",
		"analytics.turns": "Körök",
		"analytics.reasoningTokensMedian": "Gondolkodási tokenek mediánja",
		"analytics.showingOfTotal": "{shown} / {total} megjelenítve",
		"analytics.viewAllCount": "Mind a(z) {total} megtekintése →",
		"analytics.showFewer": "Kevesebb megjelenítése",
		"campaignCrop.backdropClose": "Kampány képernyőkép-vágó bezárása",
		"campaignCrop.cropAreaLabel": "Kampány képernyőkép kivágási területe",
		"campaignCrop.desktopMetadata": "16:10 asztali kivágás",
		"campaignCrop.mobileMetadata": "9:16 mobil kivágás",
		"campaignCrop.modelIconMetadata": "1:1 modellikon-kivágás",
		"campaignCrop.prepareError":
			"A kampány képernyőkép kivágása nem készíthető elő.",
		"campaignCrop.previewLabel": "Kivágás előnézete",
		"campaignCrop.reset": "Visszaállítás",
		"campaignCrop.save": "Kivágás mentése",
		"campaignCrop.saveError":
			"A kampány képernyőkép kivágásának mentése sikertelen.",
		"campaignCrop.title": "Kampány képernyőkép kivágása",
		"campaignCrop.zoom": "Nagyítás",
		"campaignModal.announcement": "Bejelentés",
		"campaignModal.back": "Vissza",
		"campaignModal.empty": "Nincsenek előnézhető kampánydiák.",
		"campaignModal.finish": "Befejezés",
		"campaignModal.label": "Kampánybejelentés",
		"campaignModal.next": "Következő",
		"campaignModal.preview": "Előnézet",
		"campaignModal.previewLabel": "Kampánybejelentés előnézete",
		"campaignModal.previous": "Előző",
		"campaignModal.progressLabel": "Kampány előrehaladása",
		"campaignModal.progressSlide": "{current}. dia / {total}",
		"campaignModal.setup.label": "Beállítási preferenciák",
		"campaignModal.setup.styleHelp": "Így szól hozzád Alfy alapból",
		"campaignModal.setup.appearanceHelp":
			"Alapból az eszközöd beállítását követi",
		"campaignModal.setup.languageHelp": "Az alkalmazás nyelve",
		"campaignModal.setup.language": "Nyelv",
		"campaignModal.enlarge": "Kép nagyítása",
		"campaignModal.untitled": "Névtelen kampány",
		// A kezdőoldali új-funkció sáv szövegei. Magát a bemutatást az admin
		// írja; ezek a keret szövegei.
		"featureNote.announcement": "Új funkció: {title}",
		"featureNote.dismiss": "Bezárás",
		"featureNote.new": "Új",
		"featureNote.region": "Új funkció",
		settings_admin: "Admin",
		settings_appearance: "Megjelenés",
		settings_autoDetect: "Automatikus",
		settings_avatar: "Profilkép",
		// ADR-0043 slice 18a — Profil csoportosított szakaszok, ikongombok, zsargonmentesítés.
		settings_conversationStyle: "Beszélgetési stílus",
		settings_conversationStyleNote:
			"Hogyan válaszol az AlfyAI alapértelmezés szerint.",
		settings_interfaceLanguage: "Felület nyelve",
		settings_interfaceLanguageNote:
			"A menükben és gombokban használt nyelv. A cím nyelvét lent külön is beállíthatod.",
		settings_sectionAccount: "Fiók",
		settings_sectionAssistant: "Asszisztens",
		settings_sectionDataPrivacy: "Adatok és adatvédelem",
		// Task 14: sticky in-page nav landmark label (jumps between the groups).
		settings_sectionPreferences: "Preferenciák",
		// ADR-0043 slice 18c: 5th Profile section (personal analytics merged in).
		settings_sectionYourActivity: "A tevékenységed",
		// ADR-0043 slice 18b: Skills summary card + full-screen manager.
		settings_skillsManagerSummaryLabel: "Készségek",
		settings_skillsManagerTitle: "Készségek",
		settings_campaignsTab: "Kampányok",
		settings_confirmNewPassword: "Új jelszó megerősítése",
		settings_createUserBtn: "Felhasználó létrehozása",
		settings_createUserDescription:
			"Hozz létre egy új helyi fiókot, és opcionálisan azonnal adj neki admin jogosultságot.",
		settings_createUserTitle: "Felhasználó létrehozása",
		settings_creating: "Létrehozás...",
		settings_currentPassword: "Jelenlegi jelszó",
		settings_archiveDescription:
			"Erősítsd meg a jelszavad, hogy elkészüljön a bejelentkezett fiókod ideiglenes ZIP-archívuma.",
		settings_archiveDownloaded: "Elindult az adatarchívum letöltése.",
		settings_clearMemoryAndKnowledge: "Memória és tudás törlése",
		settings_clearMemoryDescription:
			"Azonnal leállítja az emlékeid használatát, és törli őket a feltöltött és létrehozott dokumentumokkal együtt. Ha a memóriaszolgáltatás nem érhető el, a törlés az újracsatlakozáskor fejeződik be. A személyes utasításaid, beszélgetéseid és fiókod megmaradnak.",
		settings_clearMemorySuccess:
			"A memória és a tudás törölve. A beszélgetéseid továbbra is elérhetők.",
		settings_clearWorkspaceData: "Munkaterületi adatok törlése",
		settings_clearWorkspaceDescription:
			"Ez törli a beszélgetéseket, a Tudásbázis tartalmát, az alkalmazás által kezelt memóriát, a generált fájlokat és a munkaterületi folytonosságot, miközben megtartja a bejelentkezést, a profilbeállításokat, az avatart és a korábbi analitikai adatokat. A befejezés után kijelentkeztetünk.",
		settings_clearing: "Törlés...",
		settings_dangerZone: "Veszélyzóna",
		settings_dark: "Sötét",
		settings_defaultModel: "Alapértelmezett modell",
		settings_deleteAccount: "Fiók törlése",
		settings_deleteAccountDescription: `Ez véglegesen törli a fiókodat, a chat-előzményeket, a tudásbázist, az emlékeket, a generált fájlokat, a profilbeállításokat és az avatart. Ez nem vonható vissza.`,
		settings_deleteAccountTitle: "Fiók törlése",
		settings_deletePermanently: "Végleges törlés",
		settings_deleting: "Törlés...",
		settings_displayName: "Megjelenítési név",
		settings_done: "Kész",
		settings_emailAddress: "E-mail-cím",
		settings_emailExample: "pelda@example.com",
		settings_english: "Angol",
		settings_enterPasswordConfirm: "Add meg a jelszavad a megerősítéshez:",
		settings_hidePassword: "Jelszó elrejtése",
		settings_hungarian: "Magyar",
		settings_lastAdminCannotDelete:
			"Az utolsó adminisztrátori fiók nem törölhető. Előbb adj hozzá vagy nevezz ki egy másik adminisztrátort.",
		settings_light: "Világos",
		settings_memory: "Memória",
		settings_memoryHelp:
			"Bekapcsolva az AlfyAI a beszélgetéseken átívelően megtanulja és megjegyzi a rólad szóló tényeket, hogy személyre szabja a válaszait. Kikapcsolással minden tanulás szünetel — a meglévő emlékeid megmaradnak, de újak nem keletkeznek.",
		settings_newPassword: "Új jelszó",
		settings_optionalDisplayName: "Opcionális megjelenítési név",
		settings_passwordChanged: "Jelszó módosítva.",
		settings_passwordLabel: "Jelszó",
		settings_passwordMismatch: "Az új jelszavak nem egyeznek.",
		settings_passwordTooShort:
			"A jelszónak legalább {count} karakter hosszúnak kell lennie.",
		settings_preferences: "Beállítások",
		settings_privacyPolicy: "Adatvédelmi irányelvek",
		settings_privacyControls: "Adatvédelmi és adatkezelési vezérlők",
		settings_privacyControlsDescription:
			"Töltsd le a fiókarchívumodat, vagy törölj adatokat ebből a munkaterületből. Minden művelethez meg kell adnod a jelszavad, mielőtt bármi változna.",
		settings_deleteAccountPrivacy: "Fiók törlése",
		settings_deleteAccountPrivacyDescription:
			"Ez véglegesen törli a fiókodat és a személyes munkaterületi adataidat, miután leállítja a hozzád tartozó futó munkákat. Csak névtelenített összesített használati és költségadatok maradhatnak meg. A befejezés után kijelentkeztetünk.",
		settings_downloadBeforeDestructive:
			"A folytatás előtt letöltheted az adataidat. A törlő művelet akkor is elérhető marad, ha nem töltesz le archívumot.",
		settings_downloadMyData: "Adataim letöltése",
		settings_downloadingData: "Letöltés előkészítése...",
		settings_profileInformation: "Profiladatok",
		settings_removePhoto: "Kép eltávolítása",
		settings_removing: "Eltávolítás...",
		settings_resetAccount: "Fiók visszaállítása",
		settings_resetAccountDescription: `Ez törli a chat-előzményeket, a tudásbázist, az emlékeket és a generált fájlokat, de megtartja a bejelentkezési adatokat, a profilbeállításokat, az avatart és a korábbi analitikai adatokat. A visszaállítás után újra be kell jelentkezned.`,
		settings_resetAccountTitle: "Fiók visszaállítása",
		settings_resetDescription: `A visszaállítás törli a chat-előzményeket, a tudásbázist, az emlékeket és a generált fájlokat, de meghagyja a bejelentkezést, a profilbeállításokat és az avatart. A törlés véglegesen eltávolítja a fiókot is.`,
		settings_resetMemory: "Memória visszaállítása",
		settings_resetMemoryMessage: `Elfelejtsük mindazt, ami a Tudásbázisban van? Ez eltávolítja a személyiség-memóriát, a feladat-folytonosságot, a chat-közi folytonosságot, a dokumentumokat, az eredményeket, a munkafolyamatokat és a tárolt bizonyítékokat, de megtartja magukat a beszélgetéseket.`,
		settings_resetting: "Visszaállítás...",
		settings_role: "Szerepkör",
		settings_save: "Mentés",
		settings_saving: "Mentés...",
		settings_showPassword: "Jelszó megjelenítése",
		settings_system: "Rendszer",
		settings_systemTab: "Rendszer",
		"admin.analytics": "Statisztika",
		"admin.unsaved": "Nem mentett módosítások",
		"admin.discard": "Elvetés",
		"admin.saveFailed": "Nem sikerült menteni. A módosítások megmaradtak.",
		settings_theme: "Téma",
		settings_titleLanguage: "Cím nyelve",
		settings_user: "Felhasználó",
		settings_userEmailPlaceholder: "felhasznalo@example.com",
		settings_usersTab: "Felhasználók",
		settings_yourName: "A neved",
		settings_yourPasswordPlaceholder: "A jelszavad",
		// --- BEGIN admin Users & Campaigns redesign keys ---
		"admin.users.accountSummary":
			"{total} fiók · {admins} adminisztrátor · {never} még sosem lépett be",
		"admin.users.actions": "Műveletek",
		"admin.users.adminGrantsNote":
			"Az adminisztrátor látja minden beszélgetés metaadatait, mindenkinek módosíthatja a modelleket, és fiókokat törölhet.",
		"admin.users.twoStepSignIn": "Kétlépcsős bejelentkezés",
		"admin.users.owntracksUser": "OwnTracks-felhasználó",
		"admin.users.owntracksUserHelp":
			"Add meg a rekorderen használt felhasználónevet. A hozzárendelés eltávolításához ürítsd ki ezt a mezőt.",
		"admin.users.owntracksUserInvalid":
			"Adj meg egy érvényes felhasználónevet a rekorderhez.",
		"admin.users.messages.owntracksUserSaved":
			"Az OwnTracks-felhasználó mentve.",
		"admin.users.pictureFilter": "Szűrő a szexuális tartalmú képekre",
		"admin.users.pictureFilterOn": "Bekapcsolva",
		"admin.users.pictureFilterExempt": "Kivéve",
		"admin.users.pictureFilterExemptAction": "Kivétel",
		"admin.users.pictureFilterRestoreAction": "Szűrés újra",
		"admin.users.twoStepOnSince":
			"Bekapcsolva: {date} · {count} tartalékkód maradt",
		"admin.users.twoStepOffDetail": "Kikapcsolva",
		"admin.users.twoStepResetAction": "Kétlépcsős bejelentkezés kikapcsolása",
		"admin.users.twoStepResetTitle":
			"Kikapcsolod {name} kétlépcsős bejelentkezését?",
		"admin.users.twoStepResetMessage":
			"Ezzel kikapcsolod, törlöd a tartalékkódjaikat, és mindenhol kijelentkezteted őket. Jelszóval be tudnak jelentkezni, majd újra bekapcsolhatják.",
		"admin.users.twoStepYourCode": "A kódod",
		"admin.users.twoStepReset": "Kikapcsolás",
		"admin.users.twoStepResetDone": "A kétlépcsős bejelentkezés kikapcsolva.",
		"admin.users.twoStepResetFailed":
			"A kétlépcsős bejelentkezés kikapcsolása nem sikerült.",
		"admin.users.twoStepSelfReset":
			"A saját kétlépcsős bejelentkezésedet a saját fiókbeállításaidban módosítsd.",
		"admin.users.twoStepPasswordRequired": "A jelszavad kötelező.",
		"admin.users.twoStepCodeRequired": "A kódod kötelező.",
		"admin.users.createUserDescription":
			"A nevét, jelszavát és modelljét később ő maga módosíthatja. Nincs meghívó e-mail — a jelszót neked kell átadnod.",
		"admin.users.generatePassword": "Generálás",
		"admin.users.errors.action": "A művelet nem sikerült.",
		"admin.users.errors.create": "A felhasználó létrehozása nem sikerült.",
		"admin.users.errors.load": "A felhasználók betöltése nem sikerült.",
		"admin.users.lastActive.days": "{count} napja",
		"admin.users.lastActive.hours": "{count} órája",
		"admin.users.lastActive.minutes": "{count} perce",
		"admin.users.lastActive.never": "Soha",
		"admin.users.lastActive.now": "Épp most",
		"admin.users.lastActive.yesterday": "Tegnap",
		"admin.users.nextPage": "Következő",
		"admin.users.pageOf": "{page} / {pageCount}",
		"admin.users.passwordLongEnough": "{count} karakter — elég hosszú",
		"admin.users.passwordTooShort": "Legalább {count} karakter",
		"admin.users.previousPage": "Előző",
		"admin.users.messages.demoted": "Az admin hozzáférés visszavonva.",
		"admin.users.messages.promoted": "Az admin hozzáférés megadva.",
		"admin.users.messages.sessionsRevoked":
			"Az aktív munkamenetek visszavonva.",
		"admin.users.messages.pictureFilterExempted":
			"Ennél a személynél kikapcsolva a szűrő a szexuális tartalmú képekre.",
		"admin.users.messages.pictureFilterRestored":
			"Ennél a személynél újra be van kapcsolva a szűrő a szexuális tartalmú képekre.",
		"admin.users.promoteMessage":
			"Az adminisztrátor mindenkinek módosíthatja a modelleket és a rendszerpromptot, láthatja mindenki fiókszintű analitikáját, fiókokat hozhat létre és törölhet, és más adminisztrátorokat is kinevezhet. {name} bármikor visszaminősíthető.",
		"admin.users.promoteTitle": "Legyen {name} adminisztrátor?",
		"admin.users.you": "te",
		"admin.campaigns.actionDestination": "Gomb célhelye",
		"admin.campaigns.actionLabel": "Gomb felirata",
		"admin.campaigns.actionLabelPlaceholder": "Próbáld ki",
		"admin.campaigns.addSlide": "Dia hozzáadása",
		"admin.campaigns.analyticsCompletedLabel": "Befejezve",
		"admin.campaigns.analyticsReplayed": "Újranézve",
		"admin.campaigns.analyticsShown": "Megjelenítve",
		"admin.campaigns.analyticsSkipped": "Kihagyva",
		"admin.campaigns.archivedOn": "archiválva: {date}",
		"admin.campaigns.archivedReadOnly":
			"Az archivált kampányok nem módosíthatók. A szerkesztéshez duplikáld piszkozatként.",
		"admin.campaigns.assetAdd": "Hozzáadás",
		"admin.campaigns.assetAttachedShort": "Csatolt képernyőkép",
		"admin.campaigns.assetRecrop": "Újravágás",
		"admin.campaigns.assetRecropUnavailable":
			"Az eredeti feltöltés már nem érhető el ehhez a kivágáshoz. Cseréld a képernyőképet az újravágáshoz.",
		"admin.campaigns.assetRemove": "Eltávolítás",
		"admin.campaigns.assetReplace": "Csere",
		"admin.campaigns.campaignMenuLabel": "Kampány",
		"admin.campaigns.campaignMenuTrigger": "Kampányműveletek",
		"admin.campaigns.checklist.allPass":
			"{passed} / {total} ellenőrzés rendben ·",
		"admin.campaigns.checklist.fail.actionDestination": "Gomb célhelye",
		"admin.campaigns.checklist.fail.actionLabel":
			"Gombfelirat ezen a nyelven: {language}",
		"admin.campaigns.checklist.fail.alt": "{language} alternatív szöveg",
		"admin.campaigns.checklist.fail.dataDisclosure": "Adatkezelési dia",
		"admin.campaigns.checklist.fail.layout": "Dia elrendezése",
		"admin.campaigns.checklist.fail.localizedBody": "{language} szöveg",
		"admin.campaigns.checklist.fail.localizedTitle": "{language} cím",
		"admin.campaigns.checklist.fail.localizedTitleAndBody":
			"{language} cím és szöveg",
		"admin.campaigns.checklist.fail.name": "Kampány neve",
		"admin.campaigns.checklist.fail.noteShape":
			"Egy általános funkciódia, képernyőkép nélkül",
		"admin.campaigns.checklist.fail.order": "Diák sorrendje",
		"admin.campaigns.checklist.fail.purpose": "Dia célja",
		"admin.campaigns.checklist.fail.releaseVersion": "Kiadás verziószáma",
		"admin.campaigns.checklist.fail.setupControls": "Beállítási vezérlők",
		"admin.campaigns.checklist.fail.setupSlide": "Pontosan egy beállítási dia",
		"admin.campaigns.checklist.fail.slides": "Legalább egy dia",
		"admin.campaigns.checklist.fail.tourKind":
			"A bemutató típusa: dokumentum, alkalmazás, tábla vagy kép",
		"admin.campaigns.checklist.fail.tourShape":
			"Egy összegző, utána három általános dia",
		"admin.campaigns.checklist.fail.type": "Kampány típusa",
		"admin.campaigns.checklist.failing": "{count} ellenőrzés nem megy át",
		"admin.campaigns.checklist.inSlideMenu": "a dia ⋯ menüjében",
		"admin.campaigns.checklist.passing": "{count} rendben",
		"admin.campaigns.checklist.readyToPublish": "Publikálásra kész",
		"admin.campaigns.checklist.rule.actionDestination":
			"A gombok célhelyei engedélyezettek",
		"admin.campaigns.checklist.rule.actionLabel":
			"Gombfeliratok mindkét nyelven",
		"admin.campaigns.checklist.rule.alt": "Alternatív szöveg minden képhez",
		"admin.campaigns.checklist.rule.dataDisclosure": "Adatkezelési dia",
		"admin.campaigns.checklist.rule.layout": "Minden diának van elrendezése",
		"admin.campaigns.checklist.rule.localized": "Cím és szöveg mindkét nyelven",
		"admin.campaigns.checklist.rule.name": "Kampány neve",
		"admin.campaigns.checklist.rule.noteShape":
			"Egy általános funkciódia, képernyőkép nélkül",
		"admin.campaigns.checklist.rule.order": "A diák sorrendje érvényes",
		"admin.campaigns.checklist.rule.purpose": "Minden diának van célja",
		"admin.campaigns.checklist.rule.releaseVersion": "Kiadás verziószáma",
		"admin.campaigns.checklist.rule.setupControls":
			"A beállítási vezérlők jó helyen vannak",
		"admin.campaigns.checklist.rule.setupSlide": "Pontosan egy beállítási dia",
		"admin.campaigns.checklist.rule.slides": "Legalább egy dia",
		"admin.campaigns.checklist.rule.tourKind":
			"A bemutató dokumentumhoz, alkalmazáshoz, táblához vagy képhez tartozik",
		"admin.campaigns.checklist.rule.tourShape":
			"Egy összegző dia, utána három általános dia",
		"admin.campaigns.checklist.rule.type": "Kampány típusa",
		"admin.campaigns.checklist.slideHasIssues":
			"Ezen a dián hibás ellenőrzések vannak",
		"admin.campaigns.cropMetadata":
			"{number}. dia · {ratio} · WebP {size} méretben mentve",
		"admin.campaigns.destination.admin": "Adminisztráció",
		"admin.campaigns.destination.chat": "Új beszélgetés",
		"admin.campaigns.destination.chatgptImport": "Importálás ChatGPT-ből",
		"admin.campaigns.destination.home": "Kezdőlap",
		"admin.campaigns.destination.knowledge": "Tudásbázis",
		"admin.campaigns.destination.none": "Nincs gomb",
		"admin.campaigns.destination.notAllowed": "nem engedélyezett célhely",
		"admin.campaigns.destination.profile": "Profil",
		"admin.campaigns.destination.settings": "Beállítások",
		"admin.campaigns.duplicateAsDraft": "Duplikálás piszkozatként",
		"admin.campaigns.editCampaignDescription":
			"Nevezd át a kampányt. A diái változatlanok maradnak.",
		"admin.campaigns.editDetailsTitle": "Kampány adatai",
		"admin.campaigns.fieldError.actionLabel": "A(z) {language} felirat üres.",
		"admin.campaigns.fieldError.alt": "A(z) {language} alternatív szöveg üres.",
		"admin.campaigns.fieldError.body": "A(z) {language} szöveg üres.",
		"admin.campaigns.fieldError.title": "A(z) {language} cím üres.",
		"admin.campaigns.finishedAllSlides": "Mind a(z) {count} diát végignézte",
		"admin.campaigns.howItPerformed": "Hogyan teljesített",
		"admin.campaigns.language.en": "angol",
		"admin.campaigns.language.hu": "magyar",
		"admin.campaigns.liveSince": "élesben {date} óta",
		"admin.campaigns.menu.copyEnToHu": "Angol másolása magyarra",
		"admin.campaigns.menu.deleteSlide": "Dia törlése",
		"admin.campaigns.menu.layout": "Elrendezés — {value}",
		"admin.campaigns.menu.moveDown": "Mozgatás lefelé",
		"admin.campaigns.menu.moveUp": "Mozgatás felfelé",
		"admin.campaigns.menu.purpose": "Cél — {value}",
		"admin.campaigns.menu.setupControls": "Beállítási vezérlők — {count}",
		"admin.campaigns.menu.setupControlsNone": "Beállítási vezérlők — nincs",
		"admin.campaigns.mobileFallsBack": "Az asztali kivágást használja",
		"admin.campaigns.mobileFallsBackHelp":
			"Saját 9:16-os kivágás nélkül a telefonok az asztali képernyőképet mutatják, fekete sávokkal.",
		"admin.campaigns.note.actionHelp": "Opcionális hivatkozás a jegyzet végén.",
		"admin.campaigns.note.bodyHint":
			"Írd le röviden, mire jó a funkció. Telefonon körülbelül 200 karakter fér el kényelmesen.",
		"admin.campaigns.note.count": "{count} jegyzet",
		"admin.campaigns.note.editorTitle": "Jegyzet",
		"admin.campaigns.note.menuLabel": "Jegyzet műveletei",
		"admin.campaigns.note.menuTrigger": "Jegyzet műveletei",
		"admin.campaigns.note.tag": "Jegyzet",
		"admin.campaigns.newCampaign": "Új kampány",
		"admin.campaigns.newCampaignDescription":
			"Adj neki nevet, és válaszd ki, mi ez. A kampány diákból áll; az új funkció egyetlen kártya a kezdőlapon.",
		"admin.campaigns.previewDesktop": "Asztali előnézet",
		"admin.campaigns.previewDevice": "Előnézet mérete",
		"admin.campaigns.previewMobile": "Telefonos előnézet",
		"admin.campaigns.publishedReadOnly":
			"A publikált diák nem módosíthatók. A szerkesztéshez duplikáld piszkozatként.",
		"admin.campaigns.purpose.dataDisclosure": "Adatkezelés",
		"admin.campaigns.purpose.feature": "Funkció",
		"admin.campaigns.saveDetails": "Adatok mentése",
		"admin.campaigns.serverIssues": "A szerver elutasította ezt a kampányt:",
		"admin.campaigns.setupControl.aiStyle": "AI stílus",
		"admin.campaigns.setupControl.modelDefault": "Alapértelmezett modell",
		"admin.campaigns.setupControl.theme": "Téma",
		"admin.campaigns.setupControl.uiLanguage": "Felület nyelve",
		"admin.campaigns.setupControls": "Beállítási vezérlők",
		"admin.campaigns.setupControlsHelp":
			"Ezen a dián megjelenő vezérlők, hogy rögtön be lehessen állítani őket.",
		"admin.campaigns.setupControlsStray":
			"Ez a dia már nem első indítású beállítási dia, ezért ezek a vezérlők blokkolják a publikálást — töröld őket.",
		"admin.campaigns.setupControlsUnavailable":
			"A beállítási vezérlők csak az első indítású kampány beállítási diáján működnek.",
		"admin.campaigns.slideAction": "Gomb",
		"admin.campaigns.slideActionHelp":
			"Opcionális gomb a dián. A célhelyek az alkalmazáson belüli oldalakra korlátozódnak, és ha van célhely, a felirat mindkét nyelven kötelező.",
		"admin.campaigns.slideAlt": "Alternatív szöveg",
		"admin.campaigns.slideAltHelp":
			"A képernyőképet írja le képernyőolvasóknak. Ha van csatolt kép, mindkét nyelven kötelező.",
		"admin.campaigns.slideBody": "Szöveg",
		"admin.campaigns.slideLayout": "Elrendezés",
		"admin.campaigns.slideLayoutHelp":
			"A beállítási dia hordozza az első indítás vezérlőit; a normál dia csak tartalom.",
		"admin.campaigns.slideMenuLabel": "Dia",
		"admin.campaigns.slideMenuTrigger": "{number}. dia műveletei",
		"admin.campaigns.slideOptionsDescription":
			"Az elrendezést, a célt és a beállítási vezérlőket publikáláskor ellenőrizzük.",
		"admin.campaigns.slideOptionsTitle": "{number}. dia beállításai",
		"admin.campaigns.slidePurpose": "Cél",
		"admin.campaigns.slidePurposeHelp":
			"Az első indítású kampányhoz kell legalább egy adatkezelési dia, amely elmondja, mit tárol az alkalmazás.",
		"admin.campaigns.slideTitle": "Cím",
		"admin.campaigns.typeHelp":
			"Az első indítású kampány egyszer köszönti az új fiókokat; a kiadási frissítés mindenkinek bejelent egy verziót; az új funkció egyetlen sor a kezdőlapon egy kisebb funkcióról.",
		"admin.campaigns.untitledCampaign": "Névtelen kampány v{version}",
		"admin.campaigns.updatedOn": "frissítve: {date}",
		// --- END admin Users & Campaigns redesign keys ---
		// ---------------------------------------------------------------
		// Admin System screen redesign. Appended as one block so the three
		// redesign branches do not collide in the middle of the file.
		// ---------------------------------------------------------------
		"admin.system.nav.readOnly": "Csak olvasható",
		"admin.system.pages.general": "Általános",
		"admin.system.pages.models": "Modellek és szolgáltatók",
		"admin.system.pages.aiTasks": "AI-feladatok",
		"admin.system.pages.integrations": "Integrációk és kulcsok",
		"admin.system.pages.limits": "Korlátok",
		"admin.system.pages.skills": "Készségek",
		"admin.system.pages.advanced": "Haladó",
		"admin.system.pages.memory": "Memória",
		"admin.system.pages.diagnostics": "Diagnosztika",
		"admin.system.search.placeholder": "Rendszerbeállítások keresése",
		"admin.system.search.a11y": "Keresés a rendszerbeállításokban",
		"admin.system.search.empty": "Nincs találat erre: „{query}”.",
		"admin.system.search.results": "{count} beállítás illeszkedik",
		"admin.system.search.goTo": "Ugrás ide: {page}",
		"admin.system.appliesImmediately": "Azonnal érvénybe lép",
		"admin.system.unsaved": "Nincs mentve",
		"admin.system.unsavedRow": "{label}: nem mentett módosítás",
		"admin.system.defaultLabel": "Alapérték",
		"admin.system.valueLabel": "Érték",
		"admin.system.settingLabel": "Beállítás",
		"admin.system.takesEffect": "Érvénybe lép",
		"admin.system.effect.live": "azonnal",
		"admin.system.effect.nextRun": "következő futáskor",
		"admin.system.effect.restart": "újraindítás után",
		"admin.system.effect.liveHint":
			"A következő híváskor frissen olvasva — elég menteni.",
		"admin.system.effect.nextRunHint":
			"Az ütemező következő futásának számításakor lép érvénybe.",
		"admin.system.effect.restartHint":
			"Induláskor olvasva — újraindítás szükséges.",
		"admin.system.effect.unwired": "még nincs hatása",
		"admin.system.effect.unwiredHint":
			"Ezt az értéket semmi nem olvassa, ezért a mező csak olvasható, amíg ez így marad.",
		// "ezt módosítani nem csinál semmit" is not a Hungarian sentence — an
		// infinitive cannot be the subject of `csinál`. The deverbal noun can.
		"admin.system.effect.unwiredNote":
			"Még nincs bekötve — a módosítása nem változtat semmin.",
		"admin.system.resetToDefault": "Visszaállítás alapértékre",
		"admin.system.resetToDefaultA11y": "{label} visszaállítása az alapértékre",
		"admin.system.emptyValue": "nincs beállítva",
		"admin.system.invalid.number": "Egész szám szükséges.",
		"admin.system.invalid.min": "Legalább {limit} lehet.",
		"admin.system.invalid.max": "Legfeljebb {limit} lehet.",
		"admin.system.invalid.option": "Válassz a felsorolt értékek közül.",
		"admin.system.invalid.url": "Teljes http:// vagy https:// cím szükséges.",
		"admin.system.invalid.localModel":
			"A háttérben futó feladatokhoz válaszd az AlfyAI egyik saját modelljét.",
		"admin.system.invalidCount": "{count} érték nem menthető",
		"admin.system.invalidCountPlural": "{count} érték nem menthető",
		"admin.discoverNone": "Nem található modell.",
		"admin.discoverFound": "{count} modell található. Létrehozás…",
		"admin.discoverCreated": "{count} modell létrehozva.",
		"admin.discoverFailed":
			"Nem sikerült modelleket felderíteni ennél a szolgáltatónál.",
		"admin.reorderFailed": "Nem sikerült módosítani az átterelési sorrendet.",
		"admin.providerTestOk": "A kapcsolat működik.",
		"admin.providerTestFailed": "A kapcsolat nem jött létre.",
		"admin.system.unit.ms": "ms",
		"admin.system.unit.s": "mp",
		"admin.system.unit.min": "perc",
		"admin.system.unit.days": "nap",
		"admin.system.unit.months": "hónap",
		"admin.system.unit.mb": "MB",
		"admin.system.unit.chars": "karakter",
		"admin.system.unit.tokens": "token",
		"admin.system.unit.words": "szó",
		"admin.system.leave.titleOne": "Elhagyod az 1 nem mentett változást?",
		"admin.system.leave.titleMany":
			"Elhagyod a(z) {count} nem mentett változást?",
		"admin.system.leave.description":
			"Felsoroljuk őket, hogy dönthess — nem csak annyit írunk, hogy „változások”.",
		"admin.system.leave.keepEditing": "Szerkesztés folytatása",
		"admin.system.leave.discardAndLeave": "Elvetés és kilépés",
		"admin.system.leave.saveAndLeave": "Mentés és kilépés",
		"admin.system.secret.set": "Beállítva",
		"admin.system.secret.notSet": "Nincs beállítva",
		"admin.system.secret.replace": "Csere",
		"admin.system.secret.add": "Kulcs hozzáadása",
		"admin.system.secret.cancel": "Marad a jelenlegi",
		"admin.system.secret.lastChanged": "utoljára módosítva: {date}",
		"admin.system.secret.writeOnly":
			"Csak írható — soha nem kerül vissza a böngészőbe.",
		"admin.system.secret.newValue": "{label} új értéke",
		"admin.system.general.title": "Általános",
		"admin.system.general.description":
			"Itt állíthatod be a beszélgetés elérhető funkcióit és a megjelenő verziószámot.",
		"admin.system.providers.title": "Szolgáltatók",
		"admin.system.providers.description":
			"A sorrend a feladatátvétel sorrendje — mozgasd a szolgáltatót a módosításhoz. A képernyő összes modellválasztója az itt bekapcsolt szolgáltatókból épül fel.",
		"admin.system.providers.enabledOnly": "Csak a bekapcsoltak",
		"admin.system.providers.add": "Szolgáltató hozzáadása",
		"admin.system.providers.modelCount": "{count} modell",
		"admin.system.providers.modelCountOne": "1 modell",
		"admin.system.providers.modelsOn": "{provider} modelljei",
		"admin.system.providers.menu": "További műveletek: {provider}",
		"admin.system.providers.discover":
			"Modellek felderítése a /models végpontról",
		"admin.system.providers.manage": "Modellek és árazás kezelése",
		"admin.system.providers.edit": "Szolgáltató szerkesztése",
		"admin.system.providers.test": "Kapcsolat tesztelése",
		"admin.system.providers.delete": "Szolgáltató törlése…",
		"admin.system.providers.moveUp": "{provider} mozgatása felfelé",
		"admin.system.providers.moveDown": "{provider} mozgatása lefelé",
		"admin.system.providers.toggleA11y": "{provider} bekapcsolása",
		"admin.system.providers.expandA11y":
			"{provider} modelljeinek megjelenítése",
		"admin.system.providers.priceWindows": "Ársávok · {count}",
		"admin.system.priceWindows": "Ársávok",
		"admin.system.modelFree": "ingyenes",
		"admin.system.providers.hidden": "Rejtett",
		"admin.system.providers.default": "Alapértelmezett",
		"admin.system.providers.perMillion":
			"{input} / {output} 1M be/ki tokenenként",
		"admin.system.providers.emptyFiltered":
			"Egyetlen szolgáltató sincs bekapcsolva.",
		"admin.system.failover.title": "Időtúllépési átterelés",
		"admin.system.failover.description":
			"Ez minden modellre vonatkozó szabály, ezért külön kártyán van.",
		"admin.system.failover.summary":
			"Ha egy modell {seconds} másodpercen belül nem kezd válaszolni, a kérés egyszer újra lefut ezen: {model}. A felhasználó egy választ lát, hibát soha.",
		"admin.system.failover.summaryOff":
			"Kikapcsolva: a lassú modellt nem próbáljuk újra máshol.",
		"admin.system.failover.enabled":
			"Lassú kérések újrapróbálása másik modellen",
		"admin.system.failover.timeout": "Feladás ennyi után",
		"admin.system.failover.timeoutMeaning":
			"Az első tokenig mérve, nem a teljes válaszig.",
		"admin.system.failover.target": "Újrapróbálás ezen",
		"admin.system.failover.targetMeaning":
			"Válassz valami olcsót, ami mindig elérhető.",
		"admin.system.newAccounts.title": "Új fiókok",
		"admin.system.newAccounts.description":
			"Amit egy felhasználó kap, mielőtt bármit módosítana.",
		"admin.system.newAccounts.meaning":
			"A meglévő fiókok megtartják a választott modelljüket.",
		"admin.system.atlas.title": "Atlas kutatási jelentések",
		"admin.system.atlas.description": "Öt szakasz, öt modellválasztás.",
		"admin.system.atlas.workerEnabled": "Feldolgozó bekapcsolva",
		"admin.system.atlas.tabs.models": "Modellek feladatonként",
		"admin.system.atlas.tabs.worker": "Feldolgozó és korlátok",
		"admin.system.atlas.tabs.depth": "Kutatási mélység",
		"admin.system.atlas.taskColumn": "Feladat",
		"admin.system.atlas.modelColumn": "Modell",
		"admin.system.atlas.inherit": "Öröklés — {model}",
		"admin.system.atlas.inheritNote":
			"Az Öröklésen hagyott feladat az Atlas szintézis- vagy ellenőrző modelljét követi. Ez a kettő a Feldolgozó és korlátok fülön van.",
		"admin.system.atlas.tasks.ask.label": "Kérdés",
		"admin.system.atlas.tasks.ask.meaning":
			"Kutatási feladatleírássá alakítja a kérést, és felteszi a tisztázó kérdést.",
		"admin.system.atlas.tasks.researcher.label": "Kutató",
		"admin.system.atlas.tasks.researcher.meaning":
			"Minden kutatási kérdést lefuttat a weben, és elolvassa az oldalakat.",
		"admin.system.atlas.tasks.outline.label": "Vázlat",
		"admin.system.atlas.tasks.outline.meaning":
			"Eldönti, milyen fejezetei lesznek a jelentésnek, és milyen sorrendben.",
		"admin.system.atlas.tasks.writer.label": "Író",
		"admin.system.atlas.tasks.writer.meaning":
			"Mondatról mondatra megírja a fejezeteket a bizonyítékindex alapján.",
		"admin.system.atlas.tasks.critic.label": "Bíráló",
		"admin.system.atlas.tasks.critic.meaning":
			"Átnézi a lefedettséget, és bekéri a még hiányzó köröket.",
		"admin.system.memory.title": "Memória",
		"admin.system.memory.description":
			"Eldönti, mit érdemes megjegyezni, és éjszaka összevonja a duplikátumokat.",
		"admin.system.titles.title": "Beszélgetéscímek",
		"admin.system.titles.description":
			"Az első üzenetváltás után nevet ad a beszélgetésnek.",
		"admin.system.titles.promptSection": "Prompt",
		"admin.system.titles.langEn": "Angol",
		"admin.system.titles.langHu": "Magyar",
		"admin.system.titles.complete": "kész",
		"admin.system.titles.incomplete": "üres",
		"admin.system.titles.basePrompt": "Rendszerprompt",
		"admin.system.titles.appendix": "Kódfüggelék",
		"admin.system.summarizer.title": "Kontextus-összefoglaló",
		"admin.system.summarizer.description":
			"Tömöríti a hosszú beszélgetéseket, amikor megtelik az ablak.",
		"admin.system.systemPrompt.title": "Rendszerprompt",
		"admin.system.systemPrompt.description":
			"Minden normál beszélgetés elé kerül. Az Atlas és a fenti feladatok saját promptot használnak.",
		"admin.system.charCount": "{count} / {max} karakter",
		"admin.system.integrations.title": "Integrációk és kulcsok",
		"admin.system.integrations.description":
			"A termék összes titkos kulcsa egy helyen, egyféle módon.",
		"admin.system.integrations.webResearch": "Webes kutatás",
		"admin.system.integrations.documentExtraction": "Dokumentumkivonatolás",
		"admin.system.integrations.pictures": "Képek",
		"admin.system.integrations.video": "Videó",
		"admin.system.integrations.videoHelp":
			"Az LTX-szerver készít rövid klipet egy állóképből. A címe nélkül Alfy egyáltalán nem tud videót készíteni.",
		"admin.system.integrations.webPush": "Webes push-értesítések",
		"admin.mineruStatus.title": "MinerU állapota",
		"admin.mineruStatus.description":
			"Amit a beállított MinerU-szerver mond magáról.",
		"admin.mineruStatus.recheck": "Újraellenőrzés",
		"admin.mineruStatus.checking": "Ellenőrzés…",
		"admin.mineruStatus.loading": "A MinerU képességeinek beolvasása…",
		"admin.mineruStatus.reachable": "Elérhető",
		"admin.mineruStatus.unreachable": "Nem érhető el",
		"admin.mineruStatus.unknown": "Még nincs ellenőrizve",
		"admin.mineruStatus.cached": "gyorsítótárból",
		"admin.mineruStatus.checked": "Ellenőrizve: {time}",
		"admin.mineruStatus.endpoint": "Végpont",
		"admin.mineruStatus.version": "Verzió",
		"admin.mineruStatus.tiers": "Minőségi szintek",
		"admin.mineruStatus.outputFormats": "Kimeneti formátumok",
		"admin.mineruStatus.accessLevel": "Hozzáférési szint",
		"admin.mineruStatus.maxFileSize": "Legnagyobb fájl",
		"admin.mineruStatus.maxPages": "Legtöbb oldal fájlonként",
		"admin.mineruStatus.none": "—",
		"admin.mineruStatus.errors.load":
			"Nem sikerült beolvasni a MinerU állapotát",
		"admin.system.limits.title": "Korlátok",
		"admin.system.limits.description":
			"Kemény korlátok. Mindegyiket elutasításként éli meg a felhasználó, ezért mindegyiknél leírjuk, hogyan néz ki az elutasítás.",
		"admin.system.skills.title": "Készségek",
		"admin.system.skills.description":
			"A készség szerkesztése párbeszédablakot nyit, nem a listán belül növő űrlapot, így a lista sosem mozdul el alattad.",
		"admin.system.skills.new": "Új készség",
		"admin.system.skills.editTitle": "Készség szerkesztése",
		"admin.system.skills.createTitle": "Új készség",
		"admin.system.skills.dialogHint":
			"Az itteni módosításokat ez a párbeszédablak menti, nem az oldal mentősávja.",
		"admin.system.skills.menu": "További műveletek: {name}",
		"admin.system.skills.unpublish": "Publikálás visszavonása",
		"admin.system.skills.policyNote":
			"Válaszd ki, meddig legyen aktív a készség, mikor kérdezzen, és hogyan használja a jegyzeteket és a forrásokat.",
		"admin.system.skills.durationPolicy": "Időtartam-szabály",
		"admin.system.skills.questionPolicy": "Kérdezési szabály",
		"admin.system.skills.notesPolicy": "Jegyzetelési szabály",
		"admin.system.skills.sourceScope": "Forráskör",
		"admin.system.skills.duration.next_message": "Csak a következő üzenet",
		"admin.system.skills.duration.session": "A teljes munkamenet",
		"admin.system.skills.question.none": "Soha ne kérdezzen",
		"admin.system.skills.question.ask_when_needed": "Kérdezzen, ha kell",
		"admin.system.skills.notes.none": "Ne készítsen jegyzetet",
		"admin.system.skills.notes.create_private_notes":
			"Készítsen munkajegyzetet",
		"admin.system.skills.scope.selected_sources_only":
			"Csak a kijelölt források",
		"admin.system.skills.scope.all_sources": "Minden forrás",
		"admin.system.skills.scope.web_and_files": "Web és fájlok",
		"admin.system.skills.activationHint": "Soronként egy.",
		"admin.system.advanced.title": "Haladó",
		"admin.system.advanced.restartFree": "Újraindítás nélkül",
		"admin.system.advanced.description":
			"{count} beállítás, amely korábban csak a környezeti fájlban létezett. Mindegyiket frissen olvassuk a következő híváskor, így elég itt menteni — nincs újraindítás, nincs telepítés.",
		// No plural branch: a Hungarian numeral already carries number, so
		// "1 beállítás" and "5 beállítás" take the same singular noun and the
		// same verb. The EN twin needs the branch; this one would be wrong
		// with it.
		"admin.system.advanced.unwiredCount":
			"További {count} beállítás szerepel a listában, de még nincs bekötve semmihez, ezért csak olvasható.",
		"admin.system.advanced.search": "Haladó beállítások szűrése",
		"admin.system.advanced.effectiveConfig": "Tényleges konfiguráció",
		"admin.system.advanced.keyCount": "{count} kulcs",
		"admin.system.advanced.collapse": "{group} összecsukása",
		"admin.system.advanced.expand": "{group} kinyitása",
		"admin.system.advanced.groups.limits": "Erőforráskorlátok",
		"admin.system.advanced.groups.atlas": "Atlas belső beállítások",
		"admin.system.advanced.groups.embeddings": "Beágyazás és újrarangsorolás",
		"admin.system.advanced.groups.memory": "Memória és munkakészlet",
		"admin.system.advanced.groups.routing": "Útvonaltervezés hangolása",
		"admin.system.advanced.groups.models": "Beépített modellek hangolása",
		"admin.system.advanced.groups.integrations": "Integrációk",
		"admin.system.advanced.groups.debug": "Hibakeresés és folyamkorlátok",
		"admin.system.advanced.sandboxTitle": "Homokozó — beépítve",
		"admin.system.advanced.sandboxNote":
			"Sehol nem állítható. Mindig a szigorúbb korlát érvényesül — ezért tűnhet úgy, hogy a bal oldali számokat figyelmen kívül hagyja a rendszer.",
		"admin.system.advanced.teiWarning":
			"A beágyazó modell cseréje nem építi újra a meglévő vektorokat. A tárolt vektorok a régi modell terében maradnak, és nem illeszkednek az újakhoz, amíg újra nem épülnek.",
		"admin.system.advanced.contextRule":
			"Ha módosítod a kontextusablakot, a másik három újraszámolódik — figyelmeztetés 80%-nál, feltöltés 90%-ig, üzenethossz ebből. Amit magad állítasz be, az marad. De ha a feltöltési pont vagy a figyelmeztetés nem kisebb az ablaknál, az egész hármas némán visszaáll a környezeti értékekre, hibaüzenet nélkül.",
		"admin.system.advanced.routingReference":
			"Tájékoztatásul, a környezetben beállítva:",
		"admin.system.advanced.owntracksWarning":
			"Nincs URL-ellenőrzés — a szerver azt tölti le, amit ide írsz.",
		"admin.system.advanced.model1": "1. modell",
		"admin.system.advanced.model2": "2. modell",
		"admin.system.advanced.envOnlyTitle": "Csak környezeti változó",
		"admin.system.advanced.envOnlyNote":
			"Ezek szándékosan a környezeti fájlban maradnak: azt választják meg, milyen konténer fut, hova köt, melyik konténer kap parancsot — vagy éppen az a kulcs, amely minden tárolt szolgáltatói titkot titkosít. Bármelyikükhöz újraindítás kell.",
		"admin.system.diagnostics.title": "Diagnosztika",
		"admin.system.diagnostics.description":
			"Csak olvasható. Ezen az oldalon semmi sem beállítás — ez a rendszer jelenlegi állapota.",
		"admin.system.diagnostics.rerun": "Ellenőrzések újrafuttatása",
		"admin.system.diagnostics.checked": "Ellenőrizve: {time}",
		"admin.system.diagnostics.tabs.toolHealth": "Eszközök állapota",
		"admin.system.diagnostics.tabs.effectiveConfig": "Tényleges konfiguráció",
		"admin.system.diagnostics.tabs.routing": "Útvonal-lefedettség",
		"admin.system.diagnostics.degradedOne": "1 romlott állapotú.",
		"admin.system.diagnostics.degradedMany": "{count} romlott állapotú.",
		"admin.system.diagnostics.degradedDetail":
			"Mindegyik lassabb vagy hiányzó eredményként jelenik meg a beszélgetésben.",
		"admin.system.diagnostics.generated": "Létrehozva: {time} · {count} kulcs",
		"admin.system.diagnostics.filter.overridden": "Csak felülírt · {count}",
		"admin.system.diagnostics.filter.env": "Környezetből · {count}",
		"admin.system.diagnostics.filter.hidden":
			"Sehol nem szerkeszthető · {count}",
		"admin.system.diagnostics.filter.all": "Minden kulcs",
		"admin.system.diagnostics.overridesEnv":
			"felülírja a környezeti értéket: {value}",
		"admin.system.diagnostics.noOverride": "nincs admin felülírás",
		"admin.system.diagnostics.builtInNote":
			"Beépített modellek feloldása: melyik beépített kulcs mire és honnan oldódik fel, és figyelmeztetés, ha egy admin érték elfed egy működő környezeti értéket.",
		"admin.system.diagnostics.routingNote":
			"60 másodpercenként frissül · a nyitott listák nyitva maradnak",
		"admin.system.diagnostics.refreshNow": "Frissítés most",
		"admin.system.dialog.savedHere":
			"Az itteni módosításokat ez a párbeszédablak menti, nem az oldal mentősávja.",
		"admin.system.dialog.providerIdFixed":
			"Létrehozás után rögzített — a konfigurációs kulcsok erre mutatnak.",
		"admin.system.dialog.availability": "Elérhetőség",
		"admin.system.dialog.enabledForEveryone": "Mindenki számára bekapcsolva",
		"admin.system.dialog.icon": "Ikon",
		"admin.system.dialog.iconReplace": "Csere",
		"admin.system.dialog.iconRecrop": "Újravágás",
		"admin.system.dialog.iconRemove": "Eltávolítás",
		"admin.system.dialog.lastTest": "Utolsó teszt: {time}",
		"admin.system.dialog.saveProvider": "Szolgáltató mentése",
		"admin.system.dialog.freeText":
			"Vagy írj be egy modellnevet, amely nincs a listában",
		"admin.system.dialog.useFreeText": "Szabad szöveg használata",
		"admin.system.dialog.usePicker": "Válassz inkább a listából",
		"admin.system.dialog.fallbackWait": "Várakozás átterelés előtt",
		"admin.system.dialog.fallbackDescription":
			"Akkor lép életbe, ha ez a szolgáltató 429-cel válaszol. Független a globális időtúllépési átterelést.",
		"admin.system.deleteProvider.title": "Törlöd ezt: {name}?",
		"admin.system.deleteProvider.message":
			"A modelljei és az árazása is törlődik. Minden rá mutató modellválasztó az alapértelmezett modellre vált.",
		"admin.system.deleteModel.title": "Törlöd ezt: {name}?",
		"admin.system.deleteModel.message":
			"A modell és az ársávjai eltávolításra kerülnek ettől a szolgáltatótól.",
		"admin.system.removeRegion.title": "Eltávolítod ezt: {name}?",
		"admin.system.removeRegion.message":
			"A letöltött kivonat és a felépített gráf törlődik. A régió újbóli kérése újra letölti és újraépíti.",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUTS.label": "Fájl futásonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUTS.meaning":
			"Hány fájlt hozhat létre egy kérés.",
		"admin.system.keys.FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES.label":
			"Forrásadat-korlát",
		"admin.system.keys.FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES.meaning":
			"A legnagyobb adatcsomag, amelyet egy futás beolvashat a beszélgetésből.",
		"admin.system.keys.FILE_PRODUCTION_MAX_PROJECTION_BYTES.label":
			"Származtatott adat korlátja",
		"admin.system.keys.FILE_PRODUCTION_MAX_PROJECTION_BYTES.meaning":
			"A legnagyobb vetület, amely abból az adatcsomagból épül.",
		"admin.system.keys.FILE_PRODUCTION_MAX_PDF_PAGES.label": "Oldal PDF-enként",
		"admin.system.keys.FILE_PRODUCTION_MAX_PDF_PAGES.meaning":
			"Kemény korlát a generált dokumentumra.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_ROWS.label":
			"Sor táblázatonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_ROWS.meaning":
			"Sorok száma egy generált táblázatban.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_COLUMNS.label":
			"Oszlop táblázatonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_TABLE_COLUMNS.meaning":
			"Oszlopok száma abban a táblázatban.",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_DATA_POINTS.label":
			"Adatpont diagramonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_DATA_POINTS.meaning":
			"Adatpontok az összes adatsorban.",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_SERIES.label":
			"Adatsor diagramonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_CHART_SERIES.meaning":
			"Vonalak vagy oszlopcsoportok egy diagramon.",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_COUNT.label":
			"Kép dokumentumonként",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_COUNT.meaning":
			"Egy fájlba beágyazható képek száma.",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_BYTES.label": "Képméret",
		"admin.system.keys.FILE_PRODUCTION_MAX_IMAGE_BYTES.meaning":
			"Képenkénti felső korlát.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES.label":
			"Összes kép",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES.meaning":
			"A képek együttes mérete egy futásban.",
		"admin.system.keys.FILE_PRODUCTION_SANDBOX_TIMEOUT_MS.label":
			"Generálási időkorlát",
		"admin.system.keys.FILE_PRODUCTION_SANDBOX_TIMEOUT_MS.meaning":
			"A fájlt előállító kód futásideje.",
		"admin.system.keys.FILE_PRODUCTION_RENDERER_TIMEOUT_MS.label":
			"Renderelési időkorlát",
		"admin.system.keys.FILE_PRODUCTION_RENDERER_TIMEOUT_MS.meaning":
			"A dokumentummá alakítás futásideje.",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES.label":
			"Kimeneti fájlméret",
		"admin.system.keys.FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES.meaning":
			"Egy előállított fájl felső korlátja.",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES.label":
			"Összes kimenet",
		"admin.system.keys.FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES.meaning":
			"Amennyit egy futás összesen lemezre írhat.",
		"admin.system.keys.FILE_PRODUCTION_STALE_ATTEMPT_MS.label":
			"Elakadt fájlkészítés időkorlátja",
		"admin.system.keys.FILE_PRODUCTION_STALE_ATTEMPT_MS.meaning":
			"Ennyi csend után az elakadt fájl újra felajánlható.",
		"admin.system.keys.FILE_PRODUCTION_WORKER_ENABLED.label": "Fájlkészítő",
		"admin.system.keys.FILE_PRODUCTION_WORKER_ENABLED.meaning":
			"Kikapcsolva az új fájlok sorba állnak, és ez látszik is; semmi nem vész el.",
		"admin.system.keys.DOCUMENT_EXTRACTION_WORKER_ENABLED.label":
			"Dokumentumfeldolgozó",
		"admin.system.keys.DOCUMENT_EXTRACTION_WORKER_ENABLED.meaning":
			"Kikapcsolva minden sorban álló dokumentum vár; semmi nem vész el.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_CONCURRENCY.label":
			"Egyszerre feldolgozott dokumentum",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_CONCURRENCY.meaning":
			"Ennyi dokumentum olvasása fut egyszerre, mindenkit együttvéve.",
		"admin.system.keys.DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY.label":
			"Egyszerre feldolgozott · személyenként",
		"admin.system.keys.DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY.meaning":
			"Megakadályozza, hogy egy valaki foglalja le az összes helyet.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_ATTEMPTS.label":
			"Feldolgozási próbálkozások",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_ATTEMPTS.meaning":
			"Ennyi automatikus próba után lesz a dokumentum sikertelen.",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_BASE_MS.label":
			"Első újrapróbálkozás előtt",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_BASE_MS.meaning":
			"Szünet a második próba előtt; utána háromszorozódik.",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_MAX_MS.label":
			"Leghosszabb újrapróbálkozási szünet",
		"admin.system.keys.DOCUMENT_EXTRACTION_RETRY_MAX_MS.meaning":
			"Ennél tovább a növekvő szünet nem nyúlik.",
		"admin.system.keys.DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS.label":
			"Türelmi idő a dokumentumszolgáltatás kimaradásakor",
		"admin.system.keys.DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS.meaning":
			"Eddig vár a dokumentum, amíg a feldolgozó nem érhető el.",
		"admin.system.keys.DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS.label":
			"Elakadt feldolgozás időkorlátja",
		"admin.system.keys.DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS.meaning":
			"Ennyi csend után másik feldolgozó veszi át a dokumentumot.",
		"admin.system.keys.DOCUMENT_EXTRACTION_HEARTBEAT_MS.label":
			"Feldolgozás életjele",
		"admin.system.keys.DOCUMENT_EXTRACTION_HEARTBEAT_MS.meaning":
			"Ilyen gyakran jelzi a futó feldolgozás, hogy él.",
		"admin.system.keys.DOCUMENT_EXTRACTION_INLINE_BUDGET_MS.label":
			"Feltöltés várakozása szöveges fájlra",
		"admin.system.keys.DOCUMENT_EXTRACTION_INLINE_BUDGET_MS.meaning":
			"Ennyit vár a feltöltés, hogy egy szövegfájl elkészüljön.",
		"admin.system.keys.DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS.label":
			"Küldés várakozása mellékletre",
		"admin.system.keys.DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS.meaning":
			"Ennyit vár a Küldés egy majdnem kész mellékletre.",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES.label":
			"Szövegfájl felső mérete",
		"admin.system.keys.DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES.meaning":
			"Ekkora szövegfájlt olvasunk be közvetlenül, feldolgozó nélkül.",
		"admin.system.keys.ATLAS_STALE_MONTHS.label":
			"Ennyi idő után elavult egy adat",
		"admin.system.keys.ATLAS_STALE_MONTHS.meaning":
			"A régebbi adatok a Korlátok szakaszba kerülnek.",
		"admin.system.keys.TEI_EMBEDDER_URL.label": "Beágyazó végpont",
		"admin.system.keys.TEI_EMBEDDER_URL.meaning":
			"Itt lesz a szövegből vektor. Üresen a szemantikus keresés kikapcsol.",
		"admin.system.keys.TEI_EMBEDDER_MODEL.label": "Beágyazó modell",
		"admin.system.keys.TEI_EMBEDDER_MODEL.meaning":
			"A végponton kiszolgált modell neve.",
		"admin.system.keys.TEI_EMBEDDER_BATCH_SIZE.label":
			"Szöveg beágyazási hívásonként",
		"admin.system.keys.TEI_EMBEDDER_BATCH_SIZE.meaning":
			"Nem haladhatja meg a szerver saját kötegkorlátját.",
		"admin.system.keys.TEI_EMBEDDER_DIMENSIONS.label": "Beágyazás mérete",
		"admin.system.keys.TEI_EMBEDDER_DIMENSIONS.meaning":
			"Minden vektort ennyi értékre vág. A 0 a modell saját méretét hagyja.",
		"admin.system.keys.TEI_RERANKER_URL.label": "Újrarangsoroló végpont",
		"admin.system.keys.TEI_RERANKER_URL.meaning":
			"Újrapontozza a találatokat. Üresen az újrarangsorolás kikapcsol.",
		"admin.system.keys.TEI_RERANKER_MODEL.label": "Újrarangsoroló modell",
		"admin.system.keys.TEI_RERANKER_MODEL.meaning":
			"Az ott kiszolgált modell neve.",
		"admin.system.keys.TEI_RERANKER_MAX_TEXTS.label":
			"Jelölt újrarangsorolásonként",
		"admin.system.keys.TEI_RERANKER_MAX_TEXTS.meaning":
			"Ennyi találat megy egyszerre újrapontozásra.",
		"admin.system.keys.TEI_TIMEOUT_MS.label": "Beágyazási időkorlát",
		"admin.system.keys.TEI_TIMEOUT_MS.meaning":
			"Egy beágyazó- vagy újrarangsoroló-hívás futásideje.",
		"admin.system.keys.HINDSIGHT_URL.label": "A Hindsight szolgáltatás címe",
		"admin.system.keys.HINDSIGHT_URL.meaning":
			"A Hindsight szolgáltatás belső címe. A címet a telepítési beállításokban engedélyezni kell.",
		"admin.system.keys.HINDSIGHT_WORKER_ENABLED.label":
			"Hindsight háttérfeldolgozás",
		"admin.system.keys.HINDSIGHT_WORKER_ENABLED.meaning":
			"Futtatja a sorban álló Hindsight-memóriafeladatokat, ha nincs érvényben a visszaállítási zárolás.",
		"admin.system.keys.HINDSIGHT_CONCURRENCY.label":
			"Párhuzamos Hindsight-feladatok",
		"admin.system.keys.HINDSIGHT_CONCURRENCY.meaning":
			"Ennyi Hindsight-memóriafeladatot futtathat egyszerre az alkalmazás. A modellhívásokat a szolgáltatás külön korlátozza.",
		"admin.system.keys.MEMORY_JUDGE_DRY_RUN.label": "Bíráló próbafutás",
		"admin.system.keys.MEMORY_JUDGE_DRY_RUN.meaning":
			"A bíráló dönt és naplóz, de semmit nem ír a profilba.",
		"admin.system.keys.MEMORY_JUDGE_IDLE_MINUTES.label":
			"Várakozás a bírálat előtt",
		"admin.system.keys.MEMORY_JUDGE_IDLE_MINUTES.meaning":
			"Ennyi csendes perc után vonjuk ki az emlékeket egy beszélgetésből.",
		"admin.system.keys.MEMORY_CONSOLIDATION_INTERVAL_MINUTES.label":
			"Összevonási körút",
		"admin.system.keys.MEMORY_CONSOLIDATION_INTERVAL_MINUTES.meaning":
			"Milyen gyakran vonjuk össze és rendezzük a tárolt emlékeket.",
		"admin.system.keys.MEMORY_RECALL_CORE_PERCENT.label":
			"Alapadatok aránya (%)",
		"admin.system.keys.MEMORY_RECALL_CORE_PERCENT.meaning":
			"A beszélgetésenkénti memóriakeret hány százaléka jut a személy alapadataira.",
		"admin.system.keys.MEMORY_RECALL_PROJECT_PERCENT.label":
			"Projekt aránya (%)",
		"admin.system.keys.MEMORY_RECALL_PROJECT_PERCENT.meaning":
			"Projektbeszélgetésben a memóriakeret hány százaléka jut a projekt saját emlékeire.",
		"admin.system.keys.MEMORY_RETAIN_WAIT_MINUTES.label":
			"Várakozás egy beszélgetés mentésére",
		"admin.system.keys.MEMORY_RETAIN_WAIT_MINUTES.meaning":
			"Hány percig vár egy memóriafeladat, amíg a memóriaszolgáltatás feldolgoz egy beszélgetést vagy egy szerkesztést, mielőtt feladja. A várakozás nem számít próbálkozásnak.",
		"admin.system.keys.MEMORY_CONSOLIDATION_WAIT_MINUTES.label":
			"Várakozás a bejegyzések rendezésére",
		"admin.system.keys.MEMORY_CONSOLIDATION_WAIT_MINUTES.meaning":
			"Hány percig vár egy memóriafeladat, amíg a memóriaszolgáltatás beolvasztja az új tényeket a bejegyzésekbe, és befejezi a munkáját egy ellenőrzés előtt. A várakozás nem számít próbálkozásnak.",
		"admin.system.keys.MEMORY_TEMPORARY_EARLIER_DAYS.label":
			"Átmeneti emlékek elhalványulása",
		"admin.system.keys.MEMORY_TEMPORARY_EARLIER_DAYS.meaning":
			"Hány nappal az utolsó említés után (vagy az esemény után, ha az későbbi) számít egy átmeneti emlék korábbinak, és nem kerül elő magától.",
		"admin.system.keys.MEMORY_ONGOING_QUIET_DAYS.label":
			"Folyamatban lévő emlékek csendessé válása",
		"admin.system.keys.MEMORY_ONGOING_QUIET_DAYS.meaning":
			"Hány nap kell új hír nélkül ahhoz, hogy egy folyamatban lévő tevékenység csendesnek számítson.",
		"admin.system.keys.MEMORY_ONGOING_EARLIER_DAYS.label":
			"Folyamatban lévő emlékek elhalványulása",
		"admin.system.keys.MEMORY_ONGOING_EARLIER_DAYS.meaning":
			"Hány nap kell új hír nélkül ahhoz, hogy egy folyamatban lévő tevékenység korábbinak számítson, és ne kerüljön elő magától.",
		"admin.system.keys.MEMORY_EARLIER_RERANK_MIN.label":
			"Korábbi emlék visszahozása: pontszám",
		"admin.system.keys.MEMORY_EARLIER_RERANK_MIN.meaning":
			"Mekkora pontszámot (0 és 1 között) kell adnia az újrarangsorolónak egy korábbi emléknek az üzenethez, hogy előkerüljön. Minél kisebb, annál több emlék tér vissza.",
		"admin.system.keys.MEMORY_EARLIER_RERANK_WORD_MIN.label":
			"Korábbi emlék: pontszám egyező szavaknál",
		"admin.system.keys.MEMORY_EARLIER_RERANK_WORD_MIN.meaning":
			"Alacsonyabb pontszám (0 és 1 között), amely akkor is elég, ha az üzenet egy lényeges szót is megoszt a korábbi emlékkel. Az előző pontszámnál soha nem számít magasabbnak.",
		"admin.system.keys.MEMORY_MAINTENANCE_INTERVAL_MINUTES.label":
			"Karbantartási körút",
		"admin.system.keys.MEMORY_MAINTENANCE_INTERVAL_MINUTES.meaning":
			"Felhasználónkénti karbantartás, például beágyazások pótlása. A 0 kikapcsolja.",
		"admin.system.keys.WORKING_SET_DOCUMENT_TOKEN_BUDGET.label":
			"Token dokumentumonként",
		"admin.system.keys.WORKING_SET_DOCUMENT_TOKEN_BUDGET.meaning":
			"Egy csatolt dokumentumból ennyi jut el a promptba.",
		"admin.system.keys.WORKING_SET_PROMPT_TOKEN_BUDGET.label":
			"Token a teljes munkakészletre",
		"admin.system.keys.WORKING_SET_PROMPT_TOKEN_BUDGET.meaning":
			"Ha növeled, kiszorítja a beszélgetés előzményeit.",
		"admin.system.keys.SMALL_FILE_THRESHOLD_CHARS.label":
			"Fájl beillesztése ez alatt",
		"admin.system.keys.SMALL_FILE_THRESHOLD_CHARS.meaning":
			"A rövidebb fájlok egyben kerülnek be, nem darabolva.",
		"admin.system.keys.ORS_COVERAGE_LABEL.label": "Lefedettség megnevezése",
		"admin.system.keys.ORS_COVERAGE_LABEL.meaning":
			"A modell ezt a régiónevet ismeri, így meg tudja mondani, miért nincs útvonal.",
		"admin.system.keys.ROUTING_REGION_IDLE_MINUTES.label":
			"Tétlen régiók leállítása ennyi után",
		"admin.system.keys.ROUTING_REGION_IDLE_MINUTES.meaning":
			"A használaton kívüli régiókonténer leáll.",
		"admin.system.keys.ROUTING_GTFS_REFRESH_DAYS.label": "Menetrend frissítése",
		"admin.system.keys.ROUTING_GTFS_REFRESH_DAYS.meaning":
			"Ilyen idős menetrendet töltünk le újra, éjszaka.",
		"admin.system.keys.ROUTING_GTFS_MAX_MB.label":
			"Menetrend-letöltés korlátja",
		"admin.system.keys.ROUTING_GTFS_MAX_MB.meaning":
			"Egy menetrendletöltés felső korlátja.",
		"admin.system.keys.ROUTING_REGION_MAX_PBF_MB.label":
			"Térképkivonat korlátja",
		"admin.system.keys.ROUTING_REGION_MAX_PBF_MB.meaning":
			"Egy régió letöltésének felső korlátja.",
		"admin.system.keys.ROUTING_GTFS_FEED_EXCLUDE.label":
			"Kihagyott menetrendek",
		"admin.system.keys.ROUTING_GTFS_FEED_EXCLUDE.meaning":
			"Kihagyandó menetrendek — itt orvosolható egy licencprobléma.",
		"admin.system.keys.MODEL_1_MAX_TOKENS.label": "Max. kimeneti token",
		"admin.system.keys.MODEL_1_MAX_TOKENS.meaning":
			"A szolgáltatónak küldött kimeneti korlát. Üresen a szolgáltató alapértéke.",
		"admin.system.keys.MODEL_1_REASONING_EFFORT.label":
			"Gondolkodási erőfeszítés",
		"admin.system.keys.MODEL_1_REASONING_EFFORT.meaning":
			"Szolgáltatói beállítás arról, mennyit gondolkodjon a modell.",
		"admin.system.keys.MODEL_1_THINKING_TYPE.label": "Gondolkodás",
		"admin.system.keys.MODEL_1_THINKING_TYPE.meaning":
			"A thinking.type szolgáltatói beállítás, Anthropic-alakú API-khoz.",
		"admin.system.keys.MODEL_1_MAX_MODEL_CONTEXT.label": "Kontextusablak",
		"admin.system.keys.MODEL_1_MAX_MODEL_CONTEXT.meaning":
			"A modell saját kontextusablaka tokenben.",
		"admin.system.keys.MODEL_1_COMPACTION_UI_THRESHOLD.label":
			"Figyelmeztetés ennél",
		"admin.system.keys.MODEL_1_COMPACTION_UI_THRESHOLD.meaning":
			"Itt jelzi a felület, hogy telik a kontextus.",
		"admin.system.keys.MODEL_1_TARGET_CONSTRUCTED_CONTEXT.label":
			"Prompt feltöltése eddig",
		"admin.system.keys.MODEL_1_TARGET_CONSTRUCTED_CONTEXT.meaning":
			"A promptösszeállítás célértéke a kimeneti tartalék előtt.",
		"admin.system.keys.MODEL_1_MAX_MESSAGE_LENGTH.label": "Leghosszabb üzenet",
		"admin.system.keys.MODEL_1_MAX_MESSAGE_LENGTH.meaning":
			"A leghosszabb felhasználói üzenet, amit ez a modell elfogad.",
		"admin.system.keys.MODEL_2_MAX_TOKENS.label": "Max. kimeneti token",
		"admin.system.keys.MODEL_2_MAX_TOKENS.meaning":
			"A szolgáltatónak küldött kimeneti korlát. Üresen a szolgáltató alapértéke.",
		"admin.system.keys.MODEL_2_REASONING_EFFORT.label":
			"Gondolkodási erőfeszítés",
		"admin.system.keys.MODEL_2_REASONING_EFFORT.meaning":
			"Szolgáltatói beállítás arról, mennyit gondolkodjon a modell.",
		"admin.system.keys.MODEL_2_THINKING_TYPE.label": "Gondolkodás",
		"admin.system.keys.MODEL_2_THINKING_TYPE.meaning":
			"A thinking.type szolgáltatói beállítás, Anthropic-alakú API-khoz.",
		"admin.system.keys.MODEL_2_MAX_MODEL_CONTEXT.label": "Kontextusablak",
		"admin.system.keys.MODEL_2_MAX_MODEL_CONTEXT.meaning":
			"A modell saját kontextusablaka tokenben.",
		"admin.system.keys.MODEL_2_COMPACTION_UI_THRESHOLD.label":
			"Figyelmeztetés ennél",
		"admin.system.keys.MODEL_2_COMPACTION_UI_THRESHOLD.meaning":
			"Itt jelzi a felület, hogy telik a kontextus.",
		"admin.system.keys.MODEL_2_TARGET_CONSTRUCTED_CONTEXT.label":
			"Prompt feltöltése eddig",
		"admin.system.keys.MODEL_2_TARGET_CONSTRUCTED_CONTEXT.meaning":
			"A promptösszeállítás célértéke a kimeneti tartalék előtt.",
		"admin.system.keys.MODEL_2_MAX_MESSAGE_LENGTH.label": "Leghosszabb üzenet",
		"admin.system.keys.MODEL_2_MAX_MESSAGE_LENGTH.meaning":
			"A leghosszabb felhasználói üzenet, amit ez a modell elfogad.",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_ID.label":
			"Google alkalmazásazonosító",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_ID.meaning":
			"Ez azonosítja a szervert a Google felé, amikor valaki Naptárt vagy Névjegyeket csatlakoztat.",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_SECRET.label":
			"Google alkalmazástitok",
		"admin.system.keys.GOOGLE_OAUTH_CLIENT_SECRET.meaning":
			"Üresen a Google-kapcsolat „nincs beállítva” állapotot jelez.",
		"admin.system.keys.ONEDRIVE_CLIENT_ID.label":
			"Microsoft-alkalmazásazonosító",
		"admin.system.keys.ONEDRIVE_CLIENT_ID.meaning":
			"A kiválasztott OneDrive- és Outlook-szolgáltatásokhoz.",
		"admin.system.keys.ONEDRIVE_CLIENT_SECRET.label":
			"Microsoft-alkalmazástitok",
		"admin.system.keys.ONEDRIVE_CLIENT_SECRET.meaning":
			"Üresen a Microsoft-kapcsolat „nincs beállítva” állapotot jelez.",
		"admin.system.keys.OWNTRACKS_RECORDER_URL.label": "OwnTracks rögzítő",
		"admin.system.keys.OWNTRACKS_RECORDER_URL.meaning":
			"A helyelőzmények forrása.",
		"admin.system.keys.OWNTRACKS_RECORDER_USER.label": "OwnTracks felhasználó",
		"admin.system.keys.OWNTRACKS_RECORDER_USER.meaning":
			"A rögzítő basic-auth felhasználója.",
		"admin.system.keys.OWNTRACKS_RECORDER_PASS.label": "OwnTracks jelszó",
		"admin.system.keys.OWNTRACKS_RECORDER_PASS.meaning":
			"A rögzítő basic-auth jelszava.",
		"admin.system.keys.NATIVE_HISTORY_ENABLED.label":
			"Előzmények natív üzenetként",
		"admin.system.keys.NATIVE_HISTORY_ENABLED.meaning":
			"Kikapcsolva egyetlen lapos szövegblokk megy. Ez a kapcsoló a visszaállás.",
		"admin.system.keys.TITLE_GEN_URL.label": "Címgeneráló végpont",
		"admin.system.keys.TITLE_GEN_URL.meaning":
			"Itt készülnek a beszélgetéscímek.",
		"admin.system.keys.CONTEXT_SUMMARIZER_URL.label": "Összefoglaló végpont",
		"admin.system.keys.CONTEXT_SUMMARIZER_URL.meaning":
			"Itt tömörödik a hosszú kontextus. Alapból a címgeneráló végpontra esik vissza.",
		"admin.system.keys.PARALLEL_FREE_MONTHLY_USD.label":
			"Parallel ingyenes havi keret",
		"admin.system.keys.PARALLEL_FREE_MONTHLY_USD.meaning":
			"A Parallel hívások addig ingyenesek a felhasználóknak, amíg a szerver egésze egy naptári hónapban meg nem haladja ezt az összeget.",
		"admin.system.keys.MINERU_API_URL.label": "MinerU végpont",
		"admin.system.keys.MINERU_API_URL.meaning":
			"Itt elemződnek a feltöltött dokumentumok. Elérhetőnek kell lennie erről a szerverről.",
		"admin.system.keys.COMFYUI_URL.label": "Képszerver",
		"admin.system.keys.COMFYUI_URL.meaning":
			"A képeket készítő ComfyUI-szerver. Üresen hagyva nincs képkészítés.",
		"admin.system.keys.IMAGE_MODEL.label": "Képmodell",
		"admin.system.keys.IMAGE_MODEL.meaning":
			"Melyik modellel készülnek az új képek. A H3 12 MP-en készít képet, módosításkor viszont a kép rövidebb oldala 2048 px; átlátszó hátteret nem tud. A Qwennél marad az 1 MP, a 4 MP-es nyomat és az átlátszó kép. A már sorban álló képek megtartják a saját modelljüket.",
		"admin.system.keys.COMFYUI_H3_URL.label": "H3-as képszerver",
		"admin.system.keys.COMFYUI_H3_URL.meaning":
			"A H3-as képmodell külön ComfyUI-szervere. Csak akkor használja, ha a képmodell H3; üresen hagyva nincs H3-as képkészítés.",
		"admin.system.keys.COMFYUI_LTX_URL.label": "Videószerver",
		"admin.system.keys.COMFYUI_LTX_URL.meaning":
			"A ComfyUI-szerver, amely az LTX-et futtatja és rövid videókat készít. Üresen hagyva nincs videókészítés.",
		"admin.system.keys.TTS_ENABLED.label": "Felolvasás",
		"admin.system.keys.TTS_ENABLED.meaning":
			"Minden kész válaszra hangszórót tesz, amely a beszédszolgáltatással felolvassa.",
		"admin.system.keys.TTS_URL.label": "Beszédszolgáltatás",
		"admin.system.keys.TTS_URL.meaning":
			"A felolvasó beszédszolgáltatás címe ezen a gépen (http://127.0.0.1:1920). Amíg üres, a felolvasás ki van kapcsolva.",
		"admin.system.keys.LTX_CAPTION_URL.label": "Képaláírás-végpont",
		"admin.system.keys.LTX_CAPTION_URL.meaning":
			"OpenAI-kompatibilis csevegőszerver, amely a mozgásötletet az LTX által olvasott képaláírás-stílusra írja át. Üresen hagyva a mozgásötlet változatlanul kerül a videóhoz.",
		"admin.system.keys.LTX_CAPTION_MODEL.label": "Képaláírás-modell",
		"admin.system.keys.LTX_CAPTION_MODEL.meaning":
			"A modell, amelyet a képaláírás-végponttól kér. Az átíráshoz erre és a végpontra is szükség van.",
		"admin.system.keys.IMAGE_REFERENCE_CAP.label": "Forrásképek egy képhez",
		"admin.system.keys.IMAGE_REFERENCE_CAP.meaning":
			"Egy kép elkészítéséhez vagy módosításához legfeljebb ennyi képet használhat Alfy (1–10). Minden további kép kb. 2 GiB-ot kér a képszervertől. Egy üzenetben ennél több kép is lehet.",
		"admin.system.keys.IMAGE_EXPLICIT_FILTER_ENABLED.label":
			"Szűrő a szexuális tartalmú képekre",
		"admin.system.keys.IMAGE_EXPLICIT_FILTER_ENABLED.meaning":
			"Alfy nem teljesíti a szexuális tartalmú képkéréseket, és minden elkészült képet ez a szerver ellenőriz, mielőtt bárki látná; ami szexuális tartalmúnak tűnik, azt nem mutatja meg és nem őrzi meg. Mindenkinél be van kapcsolva, hacsak itt ki nem kapcsolod. A Felhasználóknál egy-egy embert külön is kivehetsz alóla.",
		"admin.system.keys.MINERU_API_KEY.label": "MinerU API-kulcs",
		"admin.system.keys.MINERU_API_KEY.meaning":
			"Üresen névtelen hozzáférést jelent, amit a helyi MinerU megenged.",
		"admin.system.keys.MINERU_DEFAULT_TIER.label":
			"Alapértelmezett minőségi szint",
		"admin.system.keys.MINERU_DEFAULT_TIER.meaning":
			"Az automatikus a szerver legjobb szintjét választja. A nem kínált szint hibára futtatja a kinyerést.",
		"admin.system.keys.MINERU_OCR_MODE.label": "Szövegkinyerési mód",
		"admin.system.keys.MINERU_OCR_MODE.meaning":
			"Az automatikus fájlonként dönt; a másik kettő csak szöveget vagy OCR-t kényszerít.",
		"admin.system.keys.MINERU_JOB_TIMEOUT_MS.label": "Feladat időkorlátja",
		"admin.system.keys.MINERU_JOB_TIMEOUT_MS.meaning":
			"A teljes dokumentum határideje a feltöltéstől az eredményig.",
		"admin.system.keys.MINERU_POLL_MIN_MS.label":
			"Leggyorsabb állapot-lekérdezés",
		"admin.system.keys.MINERU_POLL_MIN_MS.meaning":
			"Az első várakozás, mielőtt rákérdeznénk, kész van-e az elemzés.",
		"admin.system.keys.MINERU_POLL_MAX_MS.label":
			"Leglassabb állapot-lekérdezés",
		"admin.system.keys.MINERU_POLL_MAX_MS.meaning":
			"Itt áll meg az állapot-lekérdezések közti növekvő várakozás.",
		"admin.system.keys.MINERU_REQUEST_TIMEOUT_MS.label": "Kérés időkorlátja",
		"admin.system.keys.MINERU_REQUEST_TIMEOUT_MS.meaning":
			"Egyetlen gyors hívás időkorlátja, nem a fájlátvitelé.",
		"admin.system.keys.MINERU_TRANSFER_TIMEOUT_MS.label": "Átvitel időkorlátja",
		"admin.system.keys.MINERU_TRANSFER_TIMEOUT_MS.meaning":
			"Dokumentum küldésének vagy az eredmény letöltésének időkorlátja.",
		"admin.system.keys.MINERU_CAPABILITIES_TTL_MS.label":
			"Képességek gyorsítótára",
		"admin.system.keys.MINERU_CAPABILITIES_TTL_MS.meaning":
			"Meddig használjuk újra a MinerU verzióját és szintlistáját. A 0 mindig újraolvassa.",
		"admin.system.keys.MINERU_BUNDLE_MAX_BYTES.label":
			"Elemzési csomag mérethatára",
		"admin.system.keys.MINERU_BUNDLE_MAX_BYTES.meaning":
			"Dokumentumonkénti lemezkeret. Elérésekor az ábrák maradnak ki, a szöveg sosem.",
		"admin.system.keys.MINERU_BUNDLE_USER_QUOTA_BYTES.label":
			"Elemzési csomagok tárhelye felhasználónként",
		"admin.system.keys.MINERU_BUNDLE_USER_QUOTA_BYTES.meaning":
			"Egy fiók összes elemzési csomagjának lemezkerete. A csomagok származtatott adatok — a szöveg az adatbázisban van, az Újraelemzés újraépíti őket —, ezért a keret túllépésekor először a legrégebbi csomagok ábrái vesznek el, majd a teljes csomagok. A 0 azt jelenti, hogy nincs korlát.",
		"admin.system.keys.MINERU_STRUCTURE_CHUNKING_ENABLED.label":
			"Szerkezetkövető darabolás",
		"admin.system.keys.MINERU_STRUCTURE_CHUNKING_ENABLED.meaning":
			"Blokkhatárokon vágja a dokumentumokat, így egy táblázat sosem szakad ketté. Kikapcsolva ez a visszaállás.",
		"admin.system.keys.CONTEXT_DIAGNOSTICS_DEBUG.label":
			"Kontextus-diagnosztika",
		"admin.system.keys.CONTEXT_DIAGNOSTICS_DEBUG.meaning":
			"Extra naplózás arról, hogyan állt össze egy-egy prompt.",
		"admin.system.keys.ATTACHMENT_TRACE_DEBUG.label": "Csatolmány-nyomkövetés",
		"admin.system.keys.ATTACHMENT_TRACE_DEBUG.meaning":
			"Naplózza, hogyan lesz a feltöltésből kész csatolmány.",
		"admin.system.keys.NORMAL_CHAT_DEBUG_OUTBOUND.label":
			"Kimenő üzenet naplózása",
		"admin.system.keys.NORMAL_CHAT_DEBUG_OUTBOUND.meaning":
			"Szerepeket, résztípusokat és tokenbecslést naplóz — üzenettartalmat soha.",
		"admin.system.keys.CONCURRENT_STREAM_LIMIT.label": "Egyidejű válaszok",
		"admin.system.keys.CONCURRENT_STREAM_LIMIT.meaning":
			"Ennyi beszélgetésválasz futhat egyszerre az egész szerveren.",
		"admin.system.keys.PER_USER_STREAM_LIMIT.label":
			"Egyidejű válasz felhasználónként",
		"admin.system.keys.PER_USER_STREAM_LIMIT.meaning":
			"Ennyi választ streamelhet egyszerre egy fiók.",
		"admin.system.keys.ATLAS_V3_CRITIC_ROUNDS.label": "Bírálati körök",
		"admin.system.keys.ATLAS_V3_CRITIC_ROUNDS.meaning":
			"Hányszor küldheti vissza a bíráló a jelentést további munkára.",
		"admin.system.keys.ATLAS_V3_RESEARCHER_CONCURRENCY.label":
			"Egyszerre futó kutatók",
		"admin.system.keys.ATLAS_V3_RESEARCHER_CONCURRENCY.meaning":
			"Ennyi kutatási kérdés fut párhuzamosan.",
		"admin.system.keys.ATLAS_V3_SEARCHES_PER_STEP.label": "Keresés lépésenként",
		"admin.system.keys.ATLAS_V3_SEARCHES_PER_STEP.meaning":
			"Ennyi webes keresést futtathat egy kutatási lépés.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW.label":
			"Olvasott oldalak · áttekintés",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW.meaning":
			"Ennyi oldalt nyit meg kérdésenként az áttekintő jelentés.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH.label":
			"Olvasott oldalak · részletes",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH.meaning":
			"Ennyi oldalt nyit meg kérdésenként a részletes jelentés.",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE.label":
			"Olvasott oldalak · kimerítő",
		"admin.system.keys.ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE.meaning":
			"Ennyi oldalt nyit meg kérdésenként a kimerítő jelentés.",
		"admin.system.keys.ATLAS_V3_LANGUAGE_STANDARD_HU.label":
			"Magyar nyelvi szabvány",
		"admin.system.keys.ATLAS_V3_LANGUAGE_STANDARD_HU.meaning":
			"Magyar nyelvű jelentésre alkalmazza a magyar stílusszabályokat.",
		// ── everyday-screens redesign ─────────────────────────────────────
		"analytics.activeUsers": "Aktív felhasználók",
		"analytics.chartScaleLabel": "Skála",
		"analytics.tokenUsagePerMonth": "Tokenhasználat havonta",
		"analytics.tokenUsagePerWeek": "Tokenhasználat hetente",
		"analytics.tokenUsagePerYear": "Tokenhasználat évente",
		"analytics.costByProvider": "Becsült költség szolgáltatónként",
		"analytics.currentPeriodSolid":
			"Az utolsó oszlop a folyamatban lévő időszak — tömören rajzolva, hogy egy féltöltött időszakot senki ne nézzen visszaesésnek.",
		"analytics.estimatedCostThisMonth": "Becsült költség ebben a hónapban",
		"analytics.estimatedCostAllTime": "Becsült költség, összesen",
		"analytics.llmCost": "LLM",
		"analytics.noChartData": "Ehhez az időszakhoz még nincs mit ábrázolni.",
		"analytics.parallelCostLabel": "Parallel",
		"analytics.otherProviders": "Egyéb szolgáltatók",
		"analytics.splitBarLabel": "Miből áll össze a becslés",
		"analytics.timelineGranularity": "Diagram időszaka",
		"analytics.usageByModelPeriod": "Használat modellenként · {period}",
		"analytics.systemAnalyticsDescription":
			"A kiszolgáló összes fiókja. Csak adminisztrátoroknak.",
		// ── end everyday-screens redesign ─────────────────────────────────

		// ── PROFILE REDESIGN + CONSISTENCY PASS ─────────────────────────
		// Ugyanazok a kulcsok, ugyanabban a sorrendben, mint az `en` blokk
		// végén.
		"settings.sectionNavLabel": "Beállítások szakaszai",
		"settings.accountLede": "A profilod és a bejelentkezési adataid.",
		"settings.connectionsLede":
			"Kezeld azokat a fiókokat, amelyekhez Alfy hozzáférhet.",
		"profileTab.learnFromChats": "Tanulás a beszélgetéseinkből",
		"profileTab.seeRemembers": "Mit jegyzett meg Alfy",

		"account.email": "E-mail",
		"account.change": "Módosítás",
		"account.photo": "Fotó",
		"account.photoHelp": "A neved mellett jelenik meg.",
		"account.changePhoto": "Fotó módosítása",
		"account.photoRemoveFailed":
			"Nem sikerült eltávolítani a fotót. Próbáld újra.",
		"account.nameHelp": "Alfy így szólít meg.",
		"account.saved": "Mentve",
		"account.changeEmail": "E-mail módosítása",
		"account.saveEmail": "E-mail mentése",
		"account.emailHelp": "A következő bejelentkezéskor az új címet használd.",
		"account.password": "Jelszó",
		"account.changePassword": "Jelszó módosítása",
		"account.twoStepOff": "Ki",
		"account.twoStepOn": "Be",
		"account.twoStepBack": "Vissza",
		"profileTab.newPasswordPlaceholder": "Legalább {count} karakter",
		"profileTab.passwordNeedsCurrent":
			"Add meg a jelenlegi jelszavad a cseréhez.",
		"profileTab.passwordNeedsNew": "Add meg az új jelszót a cseréhez.",
		"profileTab.emailNeedsPassword":
			"Add meg a jelenlegi jelszavad az e-mail-cím módosításához.",
		"profileTab.currentPasswordWrong": "Hibás a jelenlegi jelszó.",
		"profileTab.currentPasswordTooManyAttempts":
			"Túl sok hibás jelszó. Várj egy pillanatot, majd próbáld újra.",
		"profileTab.signedOutOtherDevices":
			"A többi eszközödön kijelentkeztettünk.",

		// Fiókbiztonság — kétlépcsős bejelentkezés (a fiókkártya sora és a
		// párbeszédei). A spec §3.4 szövege szó szerinti.
		"profileTab.twoStepTitle": "Kétlépcsős bejelentkezés",
		"profileTab.twoStepOffHelp": "Bejelentkezéskor kérj kódot a telefonodról.",
		"profileTab.twoStepOnHelp":
			"Bekapcsolva: {date} · {count} / {total} tartalékkód maradt.",
		"profileTab.twoStepFewLeft":
			"Már csak {count} tartalékkód maradt. Készíts újat.",
		"profileTab.twoStepTurnOn": "Bekapcsolás",
		"profileTab.twoStepTurnOff": "Kikapcsolás",
		"profileTab.twoStepNewCodes": "Új tartalékkódok",
		"profileTab.twoStepStepOf": "{step}. lépés a 3-ból",
		"profileTab.twoStepSetupTitle": "Olvasd be ezt a kódot",
		"profileTab.twoStepSetupLine":
			"Nyisd meg a hitelesítő alkalmazást (Google Authenticator, Apple Passwords, 1Password), és olvasd be.",
		"profileTab.twoStepCantScan": "Nem tudod beolvasni? Írd be ezt a kulcsot:",
		"profileTab.twoStepCopy": "Másolás",
		"profileTab.twoStepCopied": "Másolva",
		"profileTab.twoStepNext": "Tovább",
		"profileTab.twoStepEnterCodeTitle": "Írd be az alkalmazásban látható kódot",
		"profileTab.twoStepEnterCodeLine":
			"Írd be az AlfyAI 6 jegyű kódját. Semmi sem kapcsol be, amíg nem működik.",
		"profileTab.twoStepVerify": "Ellenőrzés",
		"profileTab.twoStepSaveCodesTitle": "Mentsd el a tartalékkódokat",
		"profileTab.twoStepSaveCodesLine":
			"Ha elveszíted a telefonodat, mindegyik kód egyszer beenged. Tartsd biztonságos helyen.",
		"profileTab.twoStepSavedAck": "Elmentettem őket biztonságos helyre",
		"profileTab.twoStepDone": "Kész",
		"profileTab.twoStepDownload": "Letöltés",
		"profileTab.twoStepDisableTitle":
			"Kikapcsolod a kétlépcsős bejelentkezést?",
		"profileTab.twoStepDisableMessage":
			"Adj meg egy aktuális kódot vagy tartalékkódot.",
		"profileTab.twoStepNewCodesTitle": "Új tartalékkódokat készítesz?",
		"profileTab.twoStepNewCodesMessage":
			"Adj meg egy aktuális kódot vagy tartalékkódot. A régi kódok érvénytelenné válnak.",
		"profileTab.twoStepCodeOrBackup": "Kód vagy tartalékkód",
		"profileTab.twoStepWrongCode": "Ez a kód nem működött.",
		"profileTab.twoStepTooManyAttempts":
			"Túl sok hibás kód. Várj egy kicsit, és próbáld újra.",
		"profileTab.twoStepUnavailable":
			"A kétlépcsős bejelentkezés nem elérhető. Keresd az adminodat.",
		"profileTab.twoStepNotOn": "A kétlépcsős bejelentkezés nincs bekapcsolva.",
		"profileTab.twoStepNoSetup": "Kezdd újra a beállítást.",
		"profileTab.twoStepAlreadyOn":
			"A kétlépcsős bejelentkezés már be van kapcsolva. Előbb kapcsold ki.",
		"profileTab.twoStepCodeRequired": "Adj meg egy kódot vagy tartalékkódot.",
		"profileTab.twoStepAuthenticatorCodeRequired":
			"Írd be a hitelesítő alkalmazás kódját.",
		"profileTab.twoStepOneCodeOnly":
			"Csak kódot vagy csak tartalékkódot küldj.",
		"profileTab.twoStepSetupFailed": "A beállítást nem sikerült elindítani.",

		// A tevékenységed — összegzőkártya és teljes nézet.
		"profileTab.activityDesc": "A saját használatod — senki másé.",
		"profileTab.activityOpen": "Részletek",
		"profileTab.messages": "Üzenetek",
		"profileTab.conversations": "Beszélgetések",
		"profileTab.activityEmpty": "Még nincs rögzített adat.",

		// Beállítások.
		"profileTab.preferencesDesc": "Minden új beszélgetésre érvényes.",
		"profileTab.defaultModelHelp":
			"Ez a modell válaszol, ha nem választottál külön a beszélgetéshez.",
		"profileTab.otherModelsAvailable": "még {count} modell érhető el",
		"profileTab.langEnglish": "English",
		"profileTab.langHungarian": "Magyar",
		"profileTab.appearanceHelp":
			"Az eszközödet követi, amíg nem választasz mást.",
		"profileTab.titleLanguageHelp":
			"Ezen a nyelven készülnek az új beszélgetéscímek.",
		"profileTab.timeZone": "Időzóna",
		"profileTab.timeZoneHelp": "Ebből tudja az AlfyAI, mennyi az idő nálad.",
		"profileTab.timeZoneThisDevice": "Ez az eszköz",
		"profileTab.timeZoneOthers": "Más időzónák",
		"profileTab.sendWithEnter": "Küldés Enterrel",
		"profileTab.sendWithEnterHelp":
			"Az Enter elküldi az üzenetet, a Shift+Enter új sort kezd. Érintőképernyőn az Enter továbbra is új sort kezd.",
		"profileTab.sendWithEnterOn": "Be",
		"profileTab.sendWithEnterOff": "Ki",

		// Az asszisztens viselkedése.
		"profileTab.assistantDesc": "Mit tanulhat meg és mit követhet az AlfyAI.",
		"profileTab.personalInstructions": "Személyes utasítások",
		"profileTab.personalInstructionsHelp":
			"Minden beszélgetésben érvényes. Egy projekten belül a projekt utasításai élveznek elsőbbséget.",
		"profileTab.personalInstructionsAdd": "Utasítások hozzáadása",
		"profileTab.personalInstructionsEdit": "Szerkesztés",
		"profileTab.personalInstructionsEmpty": "Nincs beállítva",
		"profileTab.memoryOn": "Be",
		"profileTab.memoryOff": "Ki",
		"profileTab.picturesAndVideos": "Képek és videók",
		"profileTab.picturesAndVideosHelp":
			"Alfy képeket és rövid videókat készít, ha kéred. Kikapcsolva nem készít, a meglévők megmaradnak.",
		"profileTab.picturesAndVideosOn": "Be",
		"profileTab.picturesAndVideosOff": "Ki",
		"profileTab.skillsHelp":
			"Rövid utasítások, amelyeket az AlfyAI egy-egy feladattípusnál követ. A teljes kezelőt nyitja meg.",
		"profileTab.skillsSummary": "Saját készségeid · {count} bekapcsolva",

		// Adatok és adatvédelem.
		"profileTab.dataPrivacyDesc":
			"Olvasd el a tájékoztatót, hozd be az adataid, vidd is ki.",
		"profileTab.privacyPolicyHelp": "Mit tárolunk, meddig, és ki láthatja.",
		"profileTab.readThePolicy": "Tájékoztató elolvasása",
		"profileTab.importHelp":
			"Hozd át a régi beszélgetéseid, és folytasd, ahol abbahagytad.",
		"profileTab.downloadHelp":
			"ZIP a beszélgetéseidről, dokumentumaidról, emlékeidről, fájljaidról, képeidről, videóidról és a csatlakoztatott fiókjaid listájáról.",
		"profileTab.prepareArchive": "Archívum előkészítése",
		"profileTab.importChooseZip": "Válassz egy ZIP-fájlt…",

		// Ami nem vonható vissza.
		"profileTab.dangerTitle": "Ami nem vonható vissza",
		"profileTab.dangerDesc":
			"Mindegyik a jelszavadat kéri, mielőtt bármi megváltozna.",
		"profileTab.clearMemoryHelp":
			"Törli a megjegyzett kontextust, a dokumentumokat és a bizonyítéknyomokat. A beszélgetéseid megmaradnak, és bejelentkezve maradsz.",
		"profileTab.clearWorkspaceHelp":
			"Törli a beszélgetéseket, dokumentumokat, a memóriát és a készült fájlokat. A bejelentkezésed, a profilod és a profilképed megmarad, majd kiléptet.",
		"profileTab.deleteAccountHelp":
			"Véglegesen törli a fiókodat és a személyes munkaterületi adataidat. Csak a névtelen használati összesítők maradnak.",
		"profileTab.clearAction": "Törlés…",
		// "Delete…" cannot also be "Törlés…": the irreversible card puts all
		// three buttons side by side, and in English two of them say "Clear…"
		// and the third says something else on purpose. The account row is the
		// permanent one, which is the word Hungarian has for the difference.
		"profileTab.deleteAction": "Végleges törlés…",

		// Profilkép-szerkesztő — korábban minden szövege beégetett angol volt.
		"avatarEditor.title": "Profilkép feltöltése",
		"avatarEditor.dropZone":
			"Húzz ide egy képet, vagy kattints a kiválasztáshoz",
		"avatarEditor.dropZoneLabel": "Profilkép-feltöltési terület",
		"avatarEditor.formats":
			"JPEG, PNG, WebP, GIF, HEIC, AVIF, BMP, TIFF · legfeljebb 20 MB",
		"avatarEditor.rotateLeft": "Forgatás balra 90°",
		"avatarEditor.rotateRight": "Forgatás jobbra 90°",
		"avatarEditor.rotation": "Forgatás",
		// The slider and the "+" button are two controls in one dialog, so they
		// cannot share an accessible name: the buttons keep the natural
		// in/out pair and the slider is named for what it sets.
		"avatarEditor.zoom": "Nagyítás mértéke",
		"avatarEditor.zoomIn": "Nagyítás",
		"avatarEditor.zoomOut": "Kicsinyítés",
		"avatarEditor.preview": "Előnézet",
		"avatarEditor.cropKeyboard":
			"Fotó kivágása. A nyílbillentyűkkel mozgathatod a fotót.",
		"avatarEditor.chooseDifferent": "Másik kép választása",
		"avatarEditor.cancel": "Mégse",
		"avatarEditor.upload": "Feltöltés",
		"avatarEditor.errorNotImage": "Válassz egy képfájlt.",
		"avatarEditor.errorTooLarge": "A fájl túl nagy. A felső határ 20 MB.",
		"avatarEditor.errorProcess": "A kép feldolgozása nem sikerült.",
		"avatarEditor.errorUpload": "A kép feltöltése nem sikerült.",
		// ── END PROFILE REDESIGN + CONSISTENCY PASS ─────────────────────
		// ── MEMORY HEALTH (Administration → Memory) ─────────────────────
		"admin.memoryHealth.description":
			"Mit jegyez meg Alfy az emberekről a beszélgetéseikből, és rendben megy-e ez.",
		"admin.memoryHealth.loading": "A fiókok memóriájának betöltése…",
		"admin.memoryHealth.loadFailed":
			"Nem sikerült betölteni a memória állapotát.",
		"admin.memoryHealth.stale": "Ez nem friss",
		"admin.memoryHealth.staleText":
			"A legutóbbi ellenőrzés nem sikerült. Az itt látható állapot ideje: {time}.",
		"admin.memoryHealth.headline.workerOff":
			"Alfy most semmit sem jegyez meg: a memória ki van kapcsolva",
		"admin.memoryHealth.headline.workerOffText":
			"A „{setting}” beállítás ki van kapcsolva. Az új üzenetek várnak, és a törlések is. Bekapcsolás után folytatódnak.",
		"admin.memoryHealth.headline.workerOffAction": "Beállítás megnyitása",
		"admin.memoryHealth.headline.restoreHold":
			"Alfy most semmit sem jegyez meg: egy visszaállított mentés ellenőrzése folyik",
		"admin.memoryHealth.headline.restoreHoldText":
			"Amíg a kiszolgálón az ellenőrzés be nem fejeződik, új emlék nem készül, és törlés sem történik.",
		"admin.memoryHealth.headline.draining":
			"Alfy pár percig semmit sem jegyez meg: az alkalmazás mindjárt újraindul",
		"admin.memoryHealth.headline.drainingText":
			"Az újraindulás után magától folytatja.",
		"admin.memoryHealth.headline.unreachable":
			"Alfy most semmit sem jegyez meg: a Hindsight nem érhető el",
		"admin.memoryHealth.headline.unreachableText":
			"A Hindsight az a szolgáltatás, amely az emlékeket őrzi. Nézd meg, hogy fut-e. Az új üzenetek addig várnak.",
		"admin.memoryHealth.headline.wrongVersion":
			"Lehet, hogy a memória nem működik: a Hindsight verziója nem megfelelő",
		"admin.memoryHealth.headline.wrongVersionText":
			"Az alkalmazásnak nem az a Hindsight-verzió kell, amelyik most fut. Frissítsd azt, amelyik a régebbi.",
		"admin.memoryHealth.headline.wrongSetup":
			"Lehet, hogy a memória nem működik: a Hindsight nincs jól beállítva",
		"admin.memoryHealth.headline.wrongSetupText":
			"Válasz érkezik, de az alkalmazást nem fogadja el. Ellenőrizd a kiszolgálón a Hindsight címét és kulcsait.",
		"admin.memoryHealth.headline.notConfigured":
			"Alfy most semmit sem jegyez meg: a Hindsight nincs beállítva",
		"admin.memoryHealth.headline.notConfiguredText":
			"Az alkalmazásnak hiányzik a Hindsight címe vagy kulcsa. Ezeket a kiszolgálón kell megadni.",
		"admin.memoryHealth.headline.attention": "{count} fiók figyelmet igényel",
		"admin.memoryHealth.headline.attentionText":
			"Nyiss meg lent egy fiókot: ott látod, mi a baj, és mit tehetsz.",
		"admin.memoryHealth.headline.deletedAccounts":
			"{count} törlés nem fejeződött be",
		"admin.memoryHealth.headline.nobody":
			"Még senki sem használja a Hindsightot",
		"admin.memoryHealth.headline.nobodyText":
			"Az első ilyen fiókig itt nincs mit figyelni.",
		"admin.memoryHealth.headline.paused": "{count} fiók szünetel",
		"admin.memoryHealth.headline.pausedText":
			"Alfy ott semmi újat nem jegyez meg, amíg lent meg nem nyitod {count, plural, one {a fiókot} other {a fiókokat}}, és meg nem nyomod a Folytatás gombot.",
		"admin.memoryHealth.headline.notOnHindsight":
			"{count} fiók nem használja a Hindsightot",
		"admin.memoryHealth.headline.notOnHindsightText":
			"Oda semmi sem kerül be, pedig a memória be van kapcsolva. A többi fiókkal nincs teendőd.",
		"admin.memoryHealth.headline.leftOut": "{count} üzenet kimaradt",
		"admin.memoryHealth.headline.leftOutText":
			"Több fiókból maradtak ki, ezért a baj valószínűleg nem egyetlen üzenettel van. Nyisd meg lent azokat a fiókokat, amelyeknél ezt látod, és nyomd meg az Újrapróbálás gombot.",
		"admin.memoryHealth.headline.working": "A memória működik",
		"admin.memoryHealth.headline.workingText":
			"Néhány üzenet még feldolgozásra vár. Ez így rendben van.",
		"admin.memoryHealth.headline.deletingText":
			"Néhány törlés még folyamatban van. Ez így rendben van.",
		"admin.memoryHealth.headline.leftoversText":
			"Néhány dolgot még nem sikerült megjegyezni, de most nincs teendőd.",
		"admin.memoryHealth.headline.repairingText":
			"Valami nem sikerült, de az alkalmazás magától rendbe teszi. Nincs teendőd.",
		"admin.memoryHealth.headline.unknown":
			"A Hindsight állapota még nem ismert",
		"admin.memoryHealth.headline.unknownText":
			"Egyik fiók sem igényel figyelmet, de a Hindsight még nem válaszolt az ellenőrzésre.",
		"admin.memoryHealth.headline.fine": "Mindenki memóriája rendben van",
		"admin.memoryHealth.headline.fineText":
			"Semmi sem vár, és semmi sem hiúsult meg.",
		"admin.memoryHealth.deletedAccounts.failed":
			"A már nem létező fiókok emlékeiből maradhatott valami a Hindsightban: {count} törlés nem fejeződött be.",
		"admin.memoryHealth.deletedAccounts.waiting":
			"A már nem létező fiókok emlékeinek törlése még tart: {count} van hátra.",
		"admin.memoryHealth.hindsight.title": "Hindsight",
		"admin.memoryHealth.hindsight.description":
			"Az emlékeket őrző szolgáltatás.",
		"admin.memoryHealth.hindsight.checkFailed": "Nem sikerült ellenőrizni",
		"admin.memoryHealth.hindsight.ok": "Működik",
		"admin.memoryHealth.hindsight.unreachable": "Nem érhető el",
		"admin.memoryHealth.hindsight.wrongVersion": "Nem megfelelő verzió",
		"admin.memoryHealth.hindsight.wrongSetup": "Nincs jól beállítva",
		"admin.memoryHealth.hindsight.notConfigured": "Nincs beállítva",
		"admin.memoryHealth.hindsight.notChecked":
			"Nincs ellenőrizve: még egy fiók sem használja",
		"admin.memoryHealth.stat.attention": "Figyelmet igényel",
		"admin.memoryHealth.stat.waiting": "Várakozik",
		"admin.memoryHealth.stat.failed": "Sikertelen",
		"admin.memoryHealth.stat.oldestWaiting": "Leghosszabb várakozás",
		"admin.memoryHealth.stat.setAside": "és {count} kimaradt",
		"admin.memoryHealth.stat.repairing": "és {count} javítás alatt",
		"admin.memoryHealth.stat.none": "Nincs",
		"admin.memoryHealth.age.now": "1 percen belül",
		"admin.memoryHealth.age.minutes": "{count} perc",
		"admin.memoryHealth.age.hours": "{count} óra",
		"admin.memoryHealth.age.days": "{count} nap",
		"admin.memoryHealth.lasting.now": "az imént",
		"admin.memoryHealth.lasting.minutes": "{count} perce",
		"admin.memoryHealth.lasting.hours": "{count} órája",
		"admin.memoryHealth.lasting.days": "{count} napja",
		"admin.memoryHealth.ago.now": "az imént",
		"admin.memoryHealth.ago.minutes": "{count} perce",
		"admin.memoryHealth.ago.hours": "{count} órája",
		"admin.memoryHealth.ago.days": "{count} napja",
		"admin.memoryHealth.accounts.title": "Fiókok",
		"admin.memoryHealth.accounts.attention": "Figyelmet igényelnek",
		"admin.memoryHealth.accounts.others": "Mindenki más",
		"admin.memoryHealth.accounts.empty": "Még nincsenek fiókok",
		"admin.memoryHealth.accounts.showAll": "Mind a(z) {count} megjelenítése",
		"admin.memoryHealth.accounts.lastLearned": "Utoljára tanult: {when}",
		"admin.memoryHealth.accounts.neverLearned": "Még semmit sem jegyzett meg",
		"admin.memoryHealth.state.needsLook": "Rá kell nézned",
		"admin.memoryHealth.state.workerMissing": "Leállt a tanulás",
		"admin.memoryHealth.state.stuck": "Elakadt",
		"admin.memoryHealth.state.failed": "Valami nem sikerült",
		"admin.memoryHealth.state.setAside": "Kimaradt egy üzenet",
		"admin.memoryHealth.state.repairing": "Javítás alatt",
		"admin.memoryHealth.state.paused": "Szünetel",
		"admin.memoryHealth.state.learning": "Most tanul",
		"admin.memoryHealth.state.waiting": "Várakozik",
		"admin.memoryHealth.state.off": "Kikapcsolt memória",
		"admin.memoryHealth.state.erasing": "Törlés alatt",
		"admin.memoryHealth.state.notOnHindsight": "Nem használ Hindsightot",
		"admin.memoryHealth.state.healthy": "Naprakész",
		"admin.memoryHealth.explain.needsLook": "Ez nem jön rendbe magától.",
		"admin.memoryHealth.explain.workerMissing":
			"Az alkalmazás tanulásért felelős része egy ideje nem foglalkozott ezzel a fiókkal. Ha ez néhány percen belül nem változik, indítsd újra az alkalmazást.",
		"admin.memoryHealth.explain.stuck":
			"Valami sokkal tovább tart, mint kellene.",
		"admin.memoryHealth.explain.failed":
			"Valamit nem sikerült megjegyezni, módosítani vagy törölni. A lenti lista megmutatja, mit.",
		"admin.memoryHealth.explain.setAside":
			"Egy üzenetet nem sikerült feldolgozni, ezért kimaradt, a többi pedig sorra került. Semmi sem vár miatta.",
		"admin.memoryHealth.explain.repairing":
			"Valami nem sikerült. Az alkalmazás magától újrapróbálja, és ha egy üzenettel többször sem boldogul, kihagyja, hogy a többi haladhasson. Nincs teendőd.",
		"admin.memoryHealth.explain.paused":
			"Ezt a fiókot egy adminisztrátor szüneteltette. Az új üzenetek és a javítások a folytatásig várnak. Amire Alfy már emlékszik, azt továbbra is használja.",
		"admin.memoryHealth.explain.learning":
			"Alfy most tanul ennek a felhasználónak az üzeneteiből.",
		"admin.memoryHealth.explain.waiting":
			"Üzenetek várnak a sorukra. A fiókok felváltva kerülnek sorra.",
		"admin.memoryHealth.explain.off":
			"A felhasználó kikapcsolta a memóriát, ezért Alfy semmit sem jegyez meg. A törlések ilyenkor is lefutnak. Csak ő kapcsolhatja vissza.",
		"admin.memoryHealth.explain.erasing":
			"Ennek a felhasználónak a memóriája törlés alatt áll.",
		"admin.memoryHealth.explain.notOnHindsight":
			"Ez a fiók nem használja a Hindsightot, ezért oda semmi sem kerül be.",
		"admin.memoryHealth.explain.healthy":
			"Semmi sem vár, és semmi sem hiúsult meg.",
		"admin.memoryHealth.reason.blockedForGood":
			"Valami nem fejeződött be rendesen a Hindsightban, gyakran egy hozzáadott emlék, és lehet, hogy újabb üzenetek várnak miatta. Az alkalmazás nem nyúl hozzá, mert azzal a felhasználó saját szavait törölhetné.",
		"admin.memoryHealth.reason.bankClosed":
			"Egy módosítás vagy törlés a felhasználó memóriájából többet érintett, mint amennyit az alkalmazás biztonságosan újra tud dolgozni, ezért azt a részt lezárta. Alfy nem használja, és nem is bővíti. Ezen az oldalon semmivel sem lehet újra megnyitni.",
		"admin.memoryHealth.reason.moveUnfinished":
			"A fiók átköltöztetése a Hindsightra elkezdődött, de nem fejeződött be, ezért Alfy erről a felhasználóról semmi újat nem jegyez meg. Ez magától nem folytatódik, és ezen az oldalon semmivel sem lehet befejezni.",
		"admin.memoryHealth.reason.hindsightAway":
			"A Hindsight órák óta semmit sem fejezett be, ezért Alfy nem jegyzi meg a felhasználó üzeneteit. Többnyire a Hindsight vagy a modellje nem működik, néha pedig egyetlen üzenettel nem boldogul. Az alkalmazás tovább próbálkozik, és emiatt semmit sem hagy ki végleg. Először a Hindsightot és a modelljét nézd meg.",
		"admin.memoryHealth.reason.repeatedSetAsides":
			"Egy napon belül három üzenet maradt ki, ezért az alkalmazás abbahagyta az automatikus javítást. A baj valószínűleg nem egyetlen üzenettel van.",
		"admin.memoryHealth.reason.deletionFailed":
			"Amit a felhasználó törölt, abból maradhatott valami a Hindsightban, mert a törlés nem fejeződött be.",
		"admin.memoryHealth.reason.messageLeftOut":
			"A felhasználó egyik üzenete még megvan egy beszélgetésben, de hiányzik abból, amit Alfy megjegyzett. Az alkalmazás háromszor próbálta újra feldolgozni, sikertelenül. Ez valószínűleg az alkalmazás hibája, ezért valakinek utána kell néznie.",
		"admin.memoryHealth.reason.runningTooLong":
			"Alfy túl régóta dolgozik ugyanazon.",
		"admin.memoryHealth.reason.waitingTooLong":
			"Lenne mit feldolgozni, de órák óta semmi sem készült el.",
		"admin.memoryHealth.reason.deletionWaiting":
			"Amit a felhasználó törölt, abból valami már órák óta arra vár, hogy a Hindsightból is kikerüljön.",
		"admin.memoryHealth.reason.editWaiting":
			"A felhasználó módosított egy emléket, és ez már órák óta arra vár, hogy a Hindsightban is elkészüljön. Az alkalmazás tovább próbálkozik. Többnyire a Hindsight vagy a modellje nem működik, ezért először azokat nézd meg.",
		"admin.memoryHealth.reason.editHeld":
			"A felhasználó módosított egy emléket, de ez már órák óta nem készült el, mert a Hindsightban még ott van valami, amit az alkalmazás már töröltetni próbált. Az alkalmazás tovább próbálkozik. Először a Hindsightot nézd meg.",
		"admin.memoryHealth.reason.pausedTooLong":
			"Ez a fiók szünetel, és emiatt valami már több mint egy napja vár. Ha a szünetre már nincs szükség, nyomd meg a Folytatás gombot.",
		"admin.memoryHealth.reason.manySetAside":
			"A felhasználó több üzenetét nem sikerült feldolgozni, ezért kimaradtak. Próbáld újra őket. Ha megint kimaradnak, a baj valószínűleg nem egyetlen üzenettel van.",
		"admin.memoryHealth.reason.blocked":
			"Egy üzenet feldolgozását nem sikerült befejezni, és az újabbak emiatt várnak. Amíg ez nem oldódik meg, Alfy semmi újat nem jegyez meg.",
		"admin.memoryHealth.account.since": "Mióta",
		"admin.memoryHealth.account.lastLearned": "Utoljára tanult",
		"admin.memoryHealth.account.oldestWaiting": "Várakozás kezdete",
		"admin.memoryHealth.account.worker": "Utoljára sorra került",
		"admin.memoryHealth.account.workerNever": "Még nem",
		"admin.memoryHealth.account.pausedSince": "Szünetel azóta",
		"admin.memoryHealth.account.repairing": "Magától rendbe jön",
		"admin.memoryHealth.account.gone": "Ez a fiók már nem létezik.",
		"admin.memoryHealth.problems.title": "Problémák",
		"admin.memoryHealth.problems.loading": "A problémák betöltése…",
		"admin.memoryHealth.problems.loadFailed":
			"Nem sikerült betölteni a problémákat.",
		"admin.memoryHealth.problems.partial":
			"A legrégebbi {shown} alapján, összesen {total} van.",
		"admin.memoryHealth.problems.retryAlone":
			"Az újrapróbálás önmagában nem oldja meg.",
		"admin.memoryHealth.problems.waitsBehind":
			"Folytatódik, amint az megoldódott.",
		"admin.memoryHealth.problems.nextTry":
			"Az alkalmazás magától újrapróbálja: {time}",
		"admin.memoryHealth.problem.unreachable":
			"A Hindsight vagy a helyi modell nem volt elérhető",
		"admin.memoryHealth.problem.tooSlow": "A Hindsight nem végzett időben",
		"admin.memoryHealth.problem.interrupted": "A munka félbeszakadt",
		"admin.memoryHealth.problem.notLearned": "Ezt nem sikerült megjegyezni",
		"admin.memoryHealth.problem.blocked":
			"Egy másik, sikertelen elem tartja fel",
		"admin.memoryHealth.problem.editRefused":
			"A módosítást a rendszer elutasította",
		"admin.memoryHealth.problem.editUnfinished":
			"A módosítás nem fejeződött be",
		"admin.memoryHealth.problem.deletionUnfinished":
			"A törlés nem fejeződött be",
		"admin.memoryHealth.problem.withdrawn":
			"A felhasználó módosította vagy visszavonta",
		"admin.memoryHealth.problem.setup": "Valami nincs jól beállítva",
		"admin.memoryHealth.problem.unknown": "Ismeretlen hiba",
		"admin.memoryHealth.problem.earlierTry":
			"Egy korábbi próbálkozás nem sikerült",
		"admin.memoryHealth.kind.chat": "{count} üzenet",
		"admin.memoryHealth.kind.note": "{count} hozzáadott emlék",
		"admin.memoryHealth.kind.edit": "{count} módosítás",
		"admin.memoryHealth.kind.removal": "{count} eltávolított emlék",
		"admin.memoryHealth.kind.cleanup": "{count} törlés",
		"admin.memoryHealth.kind.repair": "{count} javítás",
		"admin.memoryHealth.kind.bankSetup": "A memória előkészítése",
		"admin.memoryHealth.status.failed": "sikertelen",
		"admin.memoryHealth.status.setAside": "kimaradt",
		"admin.memoryHealth.status.retrying": "újrapróbálás alatt",
		"admin.memoryHealth.status.runningTooLong": "túl sokáig tart",
		"admin.memoryHealth.status.unfinished": "még nincs kész",
		"admin.memoryHealth.waitsFor.otherWork":
			"Arra vár, hogy ugyanebben a memóriában valami más befejeződjön",
		"admin.memoryHealth.waitsFor.repair":
			"Arra vár, hogy ugyanennek a memóriának a javítása befejeződjön",
		"admin.memoryHealth.waitsFor.hindsight":
			"Arra vár, hogy a Hindsight végezzen vele",
		"admin.memoryHealth.waitsFor.answer":
			"Arra vár, hogy a Hindsight vagy a helyi modell újra válaszoljon",
		"admin.memoryHealth.waitsFor.resume": "Arra vár, hogy véget érjen a szünet",
		"admin.memoryHealth.waitsFor.turn": "Arra vár, hogy sorra kerüljön",
		"admin.memoryHealth.waitsFor.nextTry": "A következő próbálkozásra vár",
		"admin.memoryHealth.waitsFor.running": "Alfy éppen dolgozik rajta",
		"admin.memoryHealth.details.title": "Technikai részletek",
		"admin.memoryHealth.details.more": "és még {count}",
		"admin.memoryHealth.details.worker": "Feldolgozó",
		"admin.memoryHealth.details.release": "Kiadás",
		"admin.memoryHealth.actions.none":
			"Erre a bajra ezen az oldalon még nincs gomb.",
		"admin.memoryHealth.actions.noneNow":
			"Erre most nincs gomb. Nézd meg újra, ha a várakozó elemek elkészültek.",
		"admin.memoryHealth.action.retry": "Újrapróbálás",
		"admin.memoryHealth.action.retryText":
			"Újra megpróbál {count} sikertelen elemet.",
		"admin.memoryHealth.action.retryDone":
			"{count} elemet újrapróbál az alkalmazás. Ez eltarthat egy ideig.",
		"admin.memoryHealth.action.retryNothing": "Már nem volt mit újrapróbálni.",
		"admin.memoryHealth.action.retryWaits":
			"Most nem indulhatott semmi új, mert ennél a fióknál még folyamatban van valami.",
		"admin.memoryHealth.action.retryFollows":
			"További {count} elem ezután magától sorra kerül.",
		"admin.memoryHealth.action.retryAgain":
			"További {count} elemhez nyomd meg még egyszer az Újrapróbálás gombot, ha a többi elkészült.",
		"admin.memoryHealth.action.repair": "Javítás…",
		"admin.memoryHealth.action.repairText":
			"Kihagy {count} sikertelen üzenetet, hogy a többi haladhasson.",
		"admin.memoryHealth.action.repairTitle": "Megjavítod a memóriát? ({name})",
		"admin.memoryHealth.action.repairChange":
			"Kikerül a Hindsightból, amit {count} sikertelen üzenetből eltárolt. Az emiatt várakozók ezután sorra kerülhetnek.",
		"admin.memoryHealth.action.repairKeep":
			"Maguk a beszélgetések változatlanok maradnak, és az is, amit Alfy más üzenetekből tanult. A kihagyott üzeneteket később újrapróbálhatod.",
		"admin.memoryHealth.action.repairConfirm": "Javítás",
		"admin.memoryHealth.action.repairDone":
			"{count} üzenet javítása elindul, és magától lefut.",
		"admin.memoryHealth.action.repairNothing": "Már nem volt mit javítani.",
		"admin.memoryHealth.action.clear": "Takarítás…",
		"admin.memoryHealth.action.clearText":
			"Eltávolít {count} várakozó üzenetet, amelyet közben töröltek.",
		"admin.memoryHealth.action.clearTitle":
			"Eltávolítod a törölt üzenetek maradványait?",
		"admin.memoryHealth.action.clearChange":
			"{count} törölt üzenet kikerül a várakozók közül. Ebből semmi sem jutott el a Hindsightig.",
		"admin.memoryHealth.action.clearKeep":
			"A meglévő beszélgetésekhez, az emlékekhez és a folyamatban lévő törlésekhez nem nyúl.",
		"admin.memoryHealth.action.clearConfirm": "Eltávolítás",
		"admin.memoryHealth.action.clearDone": "{count} üzenet eltávolítva.",
		"admin.memoryHealth.action.clearNothing": "Már nem volt mit eltávolítani.",
		"admin.memoryHealth.action.pause": "Szüneteltetés…",
		"admin.memoryHealth.action.pauseText":
			"Ennél a fióknál leállítja a tanulást, amíg nem folytatod.",
		"admin.memoryHealth.action.pauseTitle":
			"Szünetelteted a memóriát? ({name})",
		"admin.memoryHealth.action.pauseChange":
			"Alfy a folytatásig nem tanul ennek a felhasználónak az üzeneteiből. Az új üzenetek várnak. Ami már folyamatban van, az befejeződik.",
		"admin.memoryHealth.action.pauseKeep":
			"A felhasználó saját memóriakapcsolója nem változik, és Alfy továbbra is használja, amire már emlékszik. A törlések ilyenkor is elindulnak, de előfordulhat, hogy meg kell várniuk egy várakozó módosítást vagy egy már a Hindsightnak elküldött üzenetet.",
		"admin.memoryHealth.action.pauseConfirm": "Szüneteltetés",
		"admin.memoryHealth.action.pauseDone":
			"Szünetel. A folytatásig Alfy semmi újat nem jegyez meg.",
		"admin.memoryHealth.action.pauseNothing": "Már eddig is szünetelt.",
		"admin.memoryHealth.action.resume": "Folytatás",
		"admin.memoryHealth.action.resumeText":
			"A tanulás a várakozó üzenetekkel folytatódik.",
		"admin.memoryHealth.action.resumeDone":
			"Folytatódik. A várakozó üzenetek sorra kerülnek.",
		"admin.memoryHealth.action.resumeNothing": "Már nem szünetelt.",
		"admin.memoryHealth.action.failed":
			"Ez nem sikerült. Nézd meg lent az állapotot, aztán próbáld újra.",
		// ── END MEMORY HEALTH ───────────────────────────────────────────
	},
} as const;

export default settingsDict;
