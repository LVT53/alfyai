// Connections-related i18n strings (Issue 7.0 — foundation for the
// Connections management panels built in 7.1-7.5).

const connectionsDict = {
	en: {
		"connections.writeConfirm.question.create_task": "Add this task?",
		"connections.writeConfirm.approve.create_task": "Add task",
		"connections.writeConfirm.done.create_task": "Task added",
		"connections.writeConfirm.question.update_task": "Change this task?",
		"connections.writeConfirm.approve.update_task": "Save changes",
		"connections.writeConfirm.done.update_task": "Task updated",
		"connections.writeConfirm.question.complete_task":
			"Mark this task complete?",
		"connections.writeConfirm.approve.complete_task": "Mark complete",
		"connections.writeConfirm.done.complete_task": "Task completed",
		"connections.writeConfirm.question.delete_task": "Delete this task?",
		"connections.writeConfirm.approve.delete_task": "Delete task",
		"connections.writeConfirm.done.delete_task": "Task deleted",
		"connections.writeConfirm.fact.taskList": "Task list",
		"connections.writeConfirm.fact.taskDue": "Due date",
		"connections.writeConfirm.fact.taskNotes": "Notes",
		"connections.wizard.bosch.redirectMismatch":
			"Bosch rejected this Redirect URI. In the Bosch Partner Portal, open the Smart System client for the client ID you entered. Add the exact address below as its Redirect URI and save, then try signing in again. If you can’t edit that client, register a new one with this address and enter the new client ID here.",
		"connections.capabilityAbout.cycling":
			"Read your bikes, rides and cycling statistics.",
		"connections.bosch.bikes": "Bike names",
		"connections.bosch.bikesHint":
			"Choose the names Alfy uses for your bikes in chat.",
		"connections.bosch.bikeLabel": "Bike · {id}",
		"connections.bosch.bikesEmpty":
			"No bikes are shared yet. In Bosch Flow, open Manage Access and allow your bike. This list refreshes automatically.",
		"connections.bosch.bikesLoadFail": "Your bikes couldn’t be loaded.",
		"connections.bosch.nameSaveFail":
			"The bike name couldn’t be saved. Try again.",
		"connections.bosch.nameSaved": "Bike name saved.",
		"connections.wizard.bosch.chatAccess":
			"For this chat, open the plug beside the message box and turn on Bosch eBike Flow. To use Bosch by default, open its account in Settings → Connections and turn on “Use it without asking”.",
		"connections.wizard.bosch.chatChoice":
			"For this chat, open the plug beside the message box and turn Bosch eBike Flow on or off.",
		"connections.wizard.bosch.saved": "Bosch permissions saved.",
		"connections.oauthReturn.reason.bosch_oauth_failed":
			"Bosch could not finish sign-in. Check the client ID and redirect address in your Bosch app.",
		"connections.oauthReturn.reason.bosch_oauth_invalid_state":
			"This sign-in expired. Start again from Connections.",
		"connections.oauthReturn.reason.bosch_oauth_denied":
			"Bosch sign-in was cancelled.",
		"connections.wizard.bosch.bikeReminder":
			"In Bosch Flow, open Manage Access and enable your app for each bike you want to share.",
		"connections.wizard.bosch.authorizeAgain": "Sign in to Bosch again",
		"connections.wizard.bosch.saveFail":
			"Your changes couldn’t be saved. Try again.",
		"connections.wizard.bosch.submitFail":
			"Alfy couldn’t start Bosch sign-in. Check the client details and try again.",
		"connections.wizard.bosch.loadFail":
			"Alfy couldn’t load your Bosch settings. Try again.",
		"connections.wizard.bosch.copyFail":
			"The address is selected. Copy it using your browser.",
		"connections.wizard.bosch.copied": "Copied",
		"connections.wizard.bosch.copy": "Copy",
		"connections.wizard.bosch.migrate": "Set up in AlfyAI",
		"connections.wizard.bosch.legacy":
			"Your bike is connected through a private helper. You can move setup into AlfyAI by signing in with your existing Bosch app.",
		"connections.wizard.bosch.signin": "Sign in with Bosch",
		"connections.wizard.bosch.allowAll": "Allow all supported data",
		"connections.wizard.bosch.locationHint": "Recorded coordinates and routes.",
		"connections.wizard.bosch.location": "Precise ride locations",
		"connections.wizard.bosch.fitnessHint":
			"Cadence, rider power and calories.",
		"connections.wizard.bosch.fitness": "Fitness measurements",
		"connections.wizard.bosch.detailsHint":
			"Components, serial numbers, dealer notes and ride statistics.",
		"connections.wizard.bosch.details": "Bike and service records",
		"connections.wizard.bosch.base":
			"Connecting lets Alfy fetch bike names, ride dates and distances when you ask. AlfyAI stores your sign-in securely for future questions.",
		"connections.wizard.bosch.permissions": "What can Alfy read?",
		"connections.wizard.bosch.registrationHint":
			"Create a personal app in the Bosch Partner Portal, or edit your existing one. Enter these addresses in Bosch, then paste the client ID below.",
		"connections.wizard.bosch.registration": "Register your Bosch app",
		"connections.wizard.bosch.confidential": "My Bosch app has a client secret",
		"connections.wizard.bosch.secret": "Client secret",
		"connections.wizard.bosch.clientId": "Bosch client ID",
		"connections.wizard.bosch.manage": "Manage bike access",
		"connections.wizard.bosch.detailConsent":
			"“Allow all supported data” selects technical and service records, fitness measurements and precise ride coordinates. You can change each permission in Connections.",
		"connections.wizard.bosch.bikeAccess":
			"After Bosch sign-in, reopen the Bosch Flow Data Act page. Choose “Manage Access”. Under the bike you want AlfyAI to read, switch on your personal client. Repeat for each bike you want to share, then ask AlfyAI about your rides.",
		"connections.wizard.bosch.steps": "Bosch registration instructions",
		"connections.wizard.bosch.register":
			"Choose “I am a user”, review “Data processing consent”, then select “Confirm”.",
		"connections.wizard.bosch.client":
			"Under “Client application”, name your app and paste the Login URL and Redirect URI from AlfyAI Connections.",
		"connections.wizard.bosch.submitClient":
			"Leave “Confidential client” off (PKCE), select “Submit” and keep your client ID.",
		"connections.wizard.bosch.enable":
			"Choose “Bosch Smart System” and sign in with the same SingleKey ID. Find your app, select “Enable service” and review which bike data you are sharing. Bosch then returns you to AlfyAI Settings.",
		"connections.wizard.bosch.pair":
			"Return to Connections, paste your Bosch client ID and select the data you want Alfy to read. If “Confidential client” is off, leave the client secret blank. Choose “Sign in with Bosch”.",
		"connections.wizard.bosch.hosting":
			"AlfyAI hosts the connection. Bosch’s individual agreement covers advance notice for a third-party host in section 1.1.3 and credential handling in section 5.8.",
		"connections.capability.cycling": "Cycling",
		"connections.wizard.bosch.subtitle":
			"Connect your bike using your own Bosch account.",
		"connections.wizard.bosch.selfHost": "Run the bridge yourself",
		"connections.wizard.bosch.download": "Download the bridge",
		"connections.wizard.bosch.code": "AlfyAI pairing key",
		"connections.wizard.bosch.oneTime":
			"Copy this key into “AlfyAI pairing key” on your private rider setup page. It is shown only here.",
		"connections.wizard.bosch.rotate":
			"Creating a new key disconnects the previous bridge. Your synced rides are kept.",
		"connections.wizard.bosch.create": "Create pairing key",
		"connections.writeConfirm.fact.teamsChannel": "Channel",
		"connections.capability.teams": "Teams",
		"connections.writeConfirm.risk.teamsLink":
			"Anyone in your organization with this link can view the item.",
		"connections.writeConfirm.note.teamsFailed":
			"Check the conversation in Teams before trying again. Teams may already have applied the change.",
		"connections.writeConfirm.question.teams_send": "Send this Teams message?",
		"connections.writeConfirm.approve.teams_send": "Send message",
		"connections.writeConfirm.done.teams_send": "Message sent",
		"connections.writeConfirm.question.teams_reply":
			"Post this reply in the channel?",
		"connections.writeConfirm.approve.teams_reply": "Post reply",
		"connections.writeConfirm.done.teams_reply": "Reply posted",
		"connections.writeConfirm.question.teams_set_reaction":
			"Add this reaction?",
		"connections.writeConfirm.approve.teams_set_reaction": "Add reaction",
		"connections.writeConfirm.done.teams_set_reaction": "Reaction added",
		"connections.writeConfirm.question.teams_remove_reaction":
			"Remove your reaction?",
		"connections.writeConfirm.approve.teams_remove_reaction": "Remove reaction",
		"connections.writeConfirm.done.teams_remove_reaction": "Reaction removed",
		"connections.writeConfirm.fact.uploadSource": "Selected attachment",
		"connections.writeConfirm.fact.uploadSize": "File size",
		"connections.writeConfirm.fact.uploadDestination": "Channel destination",
		"connections.writeConfirm.fact.teamsOriginal": "Message",
		"connections.writeConfirm.fact.teamsReaction": "Reaction",
		"connections.actions.connect": "Connect",
		"connections.actions.disconnect": "Disconnect",
		"connections.actions.reconnect": "Reconnect",
		"connections.actions.viewDetails": "View details",
		"connections.addConnection.title": "Add a connection",
		"connections.addConnection.groupProducts": "Products",
		"connections.addConnection.groupCustom": "Custom integrations",
		"connections.row.capabilitiesA11y": "Capabilities: {list}",
		"connections.googleSignIn.label": "Continue with Google",
		"connections.allowWrites.label": "Allow writes",
		"connections.allowWrites.warning":
			"Writing is off by default. When on, AlfyAI can modify this account only after you confirm each change.",
		"connections.capabilities.label": "Capabilities",
		"connections.capability.calendar": "Calendar",
		"connections.capability.contacts": "Contacts",
		"connections.capability.email": "Email",
		"connections.capability.files": "Files",
		"connections.capability.location": "Location",
		"connections.capability.media": "Media",
		"connections.capability.photos": "Photos",
		"connections.capability.repos": "Repositories",
		"connections.capability.tasks": "Tasks",
		"connections.capability.teams_chat": "Teams chats",
		"connections.capability.teams_channels": "Teams channels",
		"connections.capability.teams_files": "Teams channel files",
		"connections.defaultOn.help":
			"When on, AlfyAI can use this connection automatically without asking each time.",
		"connections.defaultOn.label": "Default on",
		"connections.disconnectConfirm.title": "Disconnect {provider}?",
		"connections.disconnect.revoked":
			"Disconnected. {provider} no longer lets AlfyAI in.",
		"connections.disconnect.revokeFailed":
			"Disconnected here, but {provider} didn't confirm. You can remove AlfyAI's access there too.",
		"connections.disconnect.localOnly":
			"Disconnecting here only removes AlfyAI’s saved access.",
		"connections.disconnect.removeThere":
			"To remove AlfyAI's access completely, open your {provider} account's app permissions.",
		"connections.disconnect.requested":
			"Disconnected. {provider} accepted the request to revoke the token.",
		"connections.disconnect.applePasswords":
			"Apple Account › App-Specific Passwords",
		"connections.disconnect.microsoftPersonal":
			"Personal Microsoft account permissions",
		"connections.disconnect.microsoftWork": "Work or school app permissions",
		"connections.disconnect.githubNotice":
			"GitHub will revoke this token and email its owner. Revoking the token also stops other apps that use it.",
		"connections.disconnect.githubManual":
			"To revoke the token, open Settings › Developer settings › Personal access tokens on your GitHub server and delete the token you used for AlfyAI.",
		"connections.disconnect.immichManual":
			"If Immich cannot revoke the keys, open Account Settings › API Keys in Immich and delete AlfyAI (read-only) and AlfyAI (album write) if listed.",
		"connections.empty": "No connections yet.",
		"connections.status.connected": "Connected",
		"connections.status.disconnected": "Disconnected",
		"connections.status.error": "Error",
		"connections.status.needsReauth": "Needs reauthorization",
		"connections.status.noDetail": "No additional details available.",
		"connections.title": "Connections",
		"connections.writeAllowlist.addA11y": "Add folder",
		"connections.writeAllowlist.addPlaceholder": "/folder/path",
		"connections.writeAllowlist.confirmNote":
			"Writes to this connection are confirmed individually before they happen.",
		"connections.writeAllowlist.empty":
			"No folders added yet — writes default to /AlfyAI.",
		"connections.writeAllowlist.label": "Allowed folders",
		"connections.writeAllowlist.removeA11y": "Remove {path}",
		"connections.writeAllowlist.suggestionsA11y": "Folder suggestions",
		"connections.writeAllowlist.suggestionsLoading": "Loading folders…",

		// Issue 7.3 — connect wizard (ConnectWizardModal) + OAuth-return notice.
		"connections.wizard.titleConnect": "Connect {provider}",
		"connections.wizard.titleReconnect": "Reconnect {provider}",
		"connections.wizard.connecting": "Connecting…",
		"connections.wizard.genericError":
			"Something went wrong. Please try again.",
		"connections.wizard.selectAtLeastOne": "Select at least one capability.",
		"connections.wizard.back": "Back",

		"connections.wizard.oauth.intro":
			"Choose what AlfyAI can access, then continue to {provider} to grant permission.",
		"connections.wizard.oauth.continue": "Continue to {provider}",
		"connections.wizard.oauth.redirecting": "Redirecting to {provider}…",
		"connections.wizard.oauth.notConfigured":
			"{provider} connect isn't configured on this server yet. Ask your administrator to set it up.",

		"connections.wizard.nextcloud.serverUrlLabel": "Server URL",
		"connections.wizard.nextcloud.serverUrlPlaceholder": "cloud.example.com",
		"connections.wizard.nextcloud.help":
			"We'll open a new tab where you can log in to Nextcloud and approve AlfyAI.",
		"connections.wizard.nextcloud.waiting":
			"Waiting for you to approve in Nextcloud…",
		"connections.wizard.nextcloud.checkApproval": "I've approved",
		"connections.wizard.nextcloud.timeout":
			"This took too long — the login link may have expired. Please try again.",

		"connections.wizard.immich.serverUrlLabel": "Server URL",
		"connections.wizard.immich.serverUrlPlaceholder": "cloud.example.com",
		"connections.wizard.immich.emailLabel": "Email",
		"connections.wizard.immich.passwordLabel": "Password",
		"connections.wizard.immich.help":
			"Use the same email and password you use to log in to your Immich server.",

		"connections.wizard.github.tokenLabel": "Personal access token",
		"connections.wizard.github.tokenPlaceholder": "ghp_... or github_pat_...",
		"connections.wizard.github.help":
			'Create a token at github.com → Settings → Developer settings → Personal access tokens. A fine-grained token with read-only "Contents", "Issues", and "Pull requests" repository permissions is enough, or a classic token with the "repo" scope (read access only is used).',
		"connections.wizard.github.generateLink":
			"Create one at github.com/settings/tokens",
		"connections.wizard.github.advanced": "Advanced: custom server (Gitea/GHE)",
		"connections.wizard.github.baseUrlLabel": "API base URL (optional)",
		"connections.wizard.github.baseUrlPlaceholder": "git.example.com/api/v1",
		"connections.wizard.github.baseUrlHelp":
			"Leave blank for github.com. Set this only to connect a self-hosted Gitea or GitHub Enterprise Server instead.",

		"connections.wizard.apple.appleIdLabel": "Apple ID",
		"connections.wizard.apple.appPasswordLabel": "App-specific password",
		"connections.wizard.apple.help":
			"Generate an app-specific password at appleid.apple.com and paste it here — your regular Apple ID password won't work.",
		"connections.wizard.apple.generateLink":
			"Generate one at appleid.apple.com",

		"connections.wizard.caldav.serverUrlLabel": "CalDAV/CardDAV server URL",
		"connections.wizard.caldav.serverUrlPlaceholder":
			"cloud.example.com/remote.php/dav",
		"connections.wizard.caldav.usernameLabel": "Username",
		"connections.wizard.caldav.appPasswordLabel": "App password",
		"connections.wizard.caldav.help":
			"Works with any standards-compliant CalDAV/CardDAV server (Nextcloud, Fastmail, mailbox.org, Baïkal, Radicale, …), for your calendar, contacts, and tasks — whichever of those your server supports. Use an app-specific password if your server supports one, rather than your normal account password.",

		"connections.wizard.email.emailLabel": "Email address",
		"connections.wizard.email.imapHostLabel": "IMAP server",
		"connections.wizard.email.imapPortLabel": "Port",
		"connections.wizard.email.imapSecureLabel": "Use SSL/TLS",
		"connections.wizard.email.passwordLabel": "App password",
		"connections.wizard.email.smtpHostLabel": "SMTP server (optional)",
		"connections.wizard.email.smtpPortLabel": "SMTP port (optional)",
		"connections.wizard.email.help":
			"If your mail provider requires an app password, enter it here.",

		// Issue R4 (ADR 0044 Decision 4) — step 1 of the Email wizard: choose
		// Alfy Email / Other (IMAP) before showing a form.
		"connections.wizard.email.choosePath": "How is your mailbox hosted?",
		"connections.wizard.email.path.alfy.name": "Alfy Email",
		"connections.wizard.email.path.alfy.description":
			"Email hosted on AlfyAI's own server.",
		"connections.wizard.email.path.other.name": "Other (IMAP)",
		"connections.wizard.email.path.other.description": "Any other mailbox.",

		"connections.wizard.email.alfy.help":
			"For mailboxes hosted on AlfyAI's own server — just enter your email address and password.",
		"connections.wizard.email.alfy.passwordLabel": "Password",
		"connections.wizard.email.alfy.errorHint":
			"If this doesn't work, your domain's mail server may use a different address — try \"Other (IMAP)\" to enter it manually.",

		"connections.wizard.owntracks.help":
			"Pick which device is yours. AlfyAI will only ever read this device's location.",
		"connections.wizard.owntracks.notConfigured":
			"OwnTracks isn't configured on this server. Ask your administrator to set the OwnTracks Recorder URL.",
		"connections.wizard.owntracks.empty":
			"No devices are available under your assigned OwnTracks user yet.",
		"connections.owntracks.noneAssigned":
			"No device is assigned to you yet. Ask your admin.",
		"connections.owntracks.deviceUnavailable":
			"This device is no longer available. Choose another device.",
		"connections.wizard.owntracks.deviceOption": "{otUser} / {otDevice}",

		"connections.wizard.contacts.notAvailable":
			"Connecting Contacts directly isn't available yet — connect Google, Apple, or Nextcloud instead to bring in contacts.",

		// Task 10 — OwnTracks home location editor (ConnectionDetailModal),
		// owntracks-only. Setting this enables the "distance" tool action's
		// "how far am I from home" branch (ownTracksHomeReference).
		"connections.ownTracksHome.label": "Home location",
		"connections.ownTracksHome.help":
			"Saving your home coordinates lets AlfyAI answer “how far am I from home”.",
		"connections.ownTracksHome.latLabel": "Latitude",
		"connections.ownTracksHome.lonLabel": "Longitude",
		"connections.ownTracksHome.save": "Save",
		"connections.ownTracksHome.clear": "Clear",
		"connections.ownTracksHome.invalidLat":
			"Latitude must be between -90 and 90.",
		"connections.ownTracksHome.invalidLon":
			"Longitude must be between -180 and 180.",
		"connections.ownTracksHome.saveError": "Failed to save home location.",

		"connections.oauthReturn.success": "Connected to {provider}.",
		"connections.oauthReturn.error": "Couldn't connect: {reason}",
		"connections.oauthReturn.reason.google_oauth_wrong_account":
			"Choose the same Google account you connected to AlfyAI.",
		"connections.oauthReturn.reason.google_oauth_denied":
			"You declined the Google permission request.",
		"connections.oauthReturn.reason.google_oauth_invalid_request":
			"Google's response was missing required information.",
		"connections.oauthReturn.reason.google_oauth_invalid_state":
			"Your session expired before Google could finish. Please try again.",
		"connections.oauthReturn.reason.google_oauth_state_mismatch":
			"This request didn't match your session. Please try again.",
		"connections.oauthReturn.reason.google_oauth_failed":
			"Google couldn't complete the connection. Please try again.",
		"connections.google.driveBlurb": "Drive, Calendar, Contacts and Tasks",
		"connections.google.gmailDriveBlurb":
			"Gmail, Drive, Calendar, Contacts and Tasks",
		"connections.google.driveReadAbout":
			"Find and read files in this Google Drive account.",
		"connections.google.tasksManage": "Request Google Tasks editing",
		"connections.google.tasksManageAbout":
			"Turn on changes to create, edit, complete, or delete a task. You confirm each change in chat.",
		"connections.google.driveManage": "Request Google Drive management",
		"connections.google.driveManageAbout":
			"Create, edit, move, trash or share files. Each change needs your confirmation in chat.",
		"connections.google.gmailBlurb": "Gmail, Calendar, Contacts and Tasks",
		"connections.google.gmailManage": "Request Gmail management",
		"connections.google.gmailManageAbout":
			"Manage drafts, labels and messages, including sending. Each change requires your confirmation in chat.",
		"connections.google.gmailReadAbout":
			"Read and search messages and threads in this Gmail account.",
		"connections.google.gmailWriteSub":
			"Confirm each email change or send in chat.",
		"connections.google.optionalEditing": "Request Google Calendar editing",
		"connections.google.optionalEditingAbout":
			"After connecting, turn on Let Alfy write when you are ready. Each change asks for confirmation.",
		"connections.microsoft.optionalWrites":
			"Optional changes · each requires your confirmation",
		"connections.microsoft.write.files": "Edit OneDrive files",
		"connections.microsoft.write.calendar": "Edit calendar events",
		"connections.microsoft.write.email": "Manage email and drafts",
		"connections.microsoft.write.send": "Send email",
		"connections.microsoft.write.teams_chat":
			"Send chat messages and reactions",
		"connections.microsoft.write.teams_channels":
			"Post, reply and react in channels",
		"connections.microsoft.write.teams_files": "Manage channel files",
		"connections.oauthReturn.reason.onedrive_oauth_admin_approval":
			"Your organization requires an administrator to approve these permissions. Ask your IT team for access, then reconnect.",
		"connections.oauthReturn.reason.onedrive_oauth_wrong_account":
			"Choose the same Microsoft account you are reconnecting.",
		"connections.oauthReturn.reason.onedrive_oauth_denied":
			"You declined the Microsoft permission request.",
		"connections.oauthReturn.reason.onedrive_oauth_invalid_request":
			"Microsoft's response was missing required information.",
		"connections.oauthReturn.reason.onedrive_oauth_invalid_state":
			"Your session expired before Microsoft could finish. Please try again.",
		"connections.oauthReturn.reason.onedrive_oauth_state_mismatch":
			"This request didn't match your session. Please try again.",
		"connections.oauthReturn.reason.onedrive_oauth_failed":
			"Microsoft couldn't complete the connection. Please try again.",
		"connections.oauthReturn.reason.generic": "Please try again.",

		// The composer asks before sharing connected-account details with a cloud model.
		"connections.cloudWarning.title": "Sending data to a cloud model",
		"connections.cloudWarning.description":
			"This chat model is a third-party cloud model. Data from your connected accounts (like calendar, email, or files) may be sent to it to answer your message. You can continue or have AlfyAI’s own model process the data on AlfyAI’s server.",

		// The permission card (WriteConfirmCard.svelte): Alfy asks before it
		// changes anything in a connected account. write-card.ts on the server
		// names what is being done, these say it. The question and the button
		// are per action, because "Save it" on an email is a wrong promise.
		"connections.writeConfirm.openShare": "Open shared link",
		"connections.writeConfirm.cardLabel": "Needs your OK: {title}",
		"connections.writeConfirm.confirm": "Confirm",
		"connections.writeConfirm.cancel": "Cancel",
		"connections.writeConfirm.actionA11y": "{action}: {title}",
		"connections.writeConfirm.writesDisabled":
			"Changes are turned off for this account. Turn them on in Connections, then confirm again.",
		"connections.writeConfirm.progress.cancel": "Cancelling…",
		"connections.writeConfirm.progress.calendarCreate": "Adding event…",
		"connections.writeConfirm.progress.calendarUpdate": "Saving changes…",
		"connections.writeConfirm.progress.calendarDelete": "Deleting event…",
		"connections.writeConfirm.note.googleCalendarFailed":
			"Check Google Calendar to see whether the change went through. If you still need it, ask again.",
		"connections.writeConfirm.busy": "Working…",
		"connections.writeConfirm.moreWaiting": "{count} more waiting",
		"connections.writeConfirm.showAll": "Show all",
		"connections.writeConfirm.showLess": "Show less",
		"connections.writeConfirm.confirmError": "That didn't work. Try again.",
		"connections.writeConfirm.cancelError": "Couldn't cancel this. Try again.",

		"connections.writeConfirm.question.emailSend": "Send this email?",
		"connections.writeConfirm.question.emailDraft": "Save this draft?",
		"connections.writeConfirm.question.emailEditDraft":
			"Save these draft changes?",
		"connections.writeConfirm.question.emailSendDraft":
			"Send this saved draft?",
		"connections.writeConfirm.question.emailTrash": "Move this email to Trash?",
		"connections.writeConfirm.question.emailMarkRead":
			"Mark this email as read?",
		"connections.writeConfirm.question.emailMarkUnread":
			"Mark this email as unread?",
		"connections.writeConfirm.question.emailAddLabel": "Apply this label?",
		"connections.writeConfirm.question.emailRemoveLabel": "Remove this label?",
		"connections.writeConfirm.question.emailFlag": "Flag this email?",
		"connections.writeConfirm.question.emailUnflag":
			"Remove the flag from this email?",
		"connections.writeConfirm.question.calendarCreate": "Add this event?",
		"connections.writeConfirm.question.calendarUpdate": "Change this event?",
		"connections.writeConfirm.question.calendarDelete": "Delete this event?",
		"connections.writeConfirm.question.folderMove":
			"Move this folder and its contents?",
		"connections.writeConfirm.question.folderRename": "Rename this folder?",
		"connections.writeConfirm.question.folderDelete":
			"Move this folder and its contents to the trash?",
		"connections.writeConfirm.question.folderShare":
			"Create a public link to this folder and everything in it?",
		"connections.writeConfirm.question.filesSave": "Save this file?",
		"connections.writeConfirm.question.filesReplace": "Replace this file?",
		"connections.writeConfirm.question.filesMove": "Move this file?",
		"connections.writeConfirm.question.filesRename": "Rename this file?",
		"connections.writeConfirm.question.filesDelete":
			"Move this file to the trash?",
		"connections.writeConfirm.question.filesCreateFolder":
			"Create this folder?",
		"connections.writeConfirm.question.filesShareLink": "Create a public link?",
		"connections.writeConfirm.question.photosAddToAlbum":
			"Add these photos to the album?",

		"connections.writeConfirm.approve.emailSend": "Send",
		"connections.writeConfirm.approve.emailDraft": "Save draft",
		"connections.writeConfirm.approve.emailEditDraft": "Save changes",
		"connections.writeConfirm.approve.emailSendDraft": "Send draft",
		"connections.writeConfirm.approve.emailTrash": "Move to Trash",
		"connections.writeConfirm.approve.emailMarkRead": "Mark as read",
		"connections.writeConfirm.approve.emailMarkUnread": "Mark as unread",
		"connections.writeConfirm.approve.emailAddLabel": "Apply label",
		"connections.writeConfirm.approve.emailRemoveLabel": "Remove label",
		"connections.writeConfirm.approve.emailFlag": "Flag",
		"connections.writeConfirm.approve.emailUnflag": "Remove flag",
		"connections.writeConfirm.approve.calendarCreate": "Add event",
		"connections.writeConfirm.approve.calendarUpdate": "Save changes",
		"connections.writeConfirm.approve.calendarDelete": "Delete",
		"connections.writeConfirm.approve.filesSave": "Save",
		"connections.writeConfirm.approve.filesReplace": "Replace",
		"connections.writeConfirm.approve.filesMove": "Move",
		"connections.writeConfirm.approve.filesRename": "Rename",
		"connections.writeConfirm.approve.filesDelete": "Move to trash",
		"connections.writeConfirm.approve.filesCreateFolder": "Create",
		"connections.writeConfirm.approve.filesShareLink": "Create link",
		"connections.writeConfirm.approve.photosAddToAlbum": "Add",

		// What a settled card says in the activity row it folds into.
		"connections.writeConfirm.done.generic": "Done",
		"connections.writeConfirm.done.emailSend": "Sent",
		"connections.writeConfirm.done.emailDraft": "Draft saved",
		"connections.writeConfirm.done.emailEditDraft": "Draft updated",
		"connections.writeConfirm.done.emailSendDraft": "Submitted for sending",
		"connections.writeConfirm.done.emailTrash": "Moved to Trash",
		"connections.writeConfirm.done.emailMarkRead": "Marked as read",
		"connections.writeConfirm.done.emailMarkUnread": "Marked as unread",
		"connections.writeConfirm.done.emailAddLabel": "Label applied",
		"connections.writeConfirm.done.emailRemoveLabel": "Label removed",
		"connections.writeConfirm.done.emailFlag": "Flagged",
		"connections.writeConfirm.done.emailUnflag": "Flag removed",
		"connections.writeConfirm.done.calendarCreate": "Added",
		"connections.writeConfirm.done.calendarUpdate": "Changed",
		"connections.writeConfirm.done.calendarDelete": "Deleted",
		"connections.writeConfirm.done.filesSave": "Saved",
		"connections.writeConfirm.done.filesReplace": "Replaced",
		"connections.writeConfirm.done.filesMove": "Moved",
		"connections.writeConfirm.done.filesRename": "Renamed",
		"connections.writeConfirm.done.filesDelete": "Moved to trash",
		"connections.writeConfirm.done.filesCreateFolder": "Created",
		"connections.writeConfirm.done.filesShareLink": "Link created",
		"connections.writeConfirm.done.photosAddToAlbum": "Added",
		"connections.writeConfirm.status.cancelled": "Cancelled",
		"connections.writeConfirm.status.failed": "Failed",
		"connections.writeConfirm.status.expired": "Expired",
		// Deliberately NOT phrased as a failure: nothing was attempted and
		// nothing went wrong, the proposal just went stale. The second
		// sentence is the whole point of the line — it names the one move
		// left, which is to ask again.
		"connections.writeConfirm.note.expired":
			"This request expired. Ask again to redo it.",
		// A failed row usually means the write was ATTEMPTED, and it may have
		// reached the provider before the error, so this line must not promise
		// that nothing changed. It can also come from a definite refusal (an
		// unregistered provider, `unsupported_operation`) where nothing was
		// sent; "may not have gone through" still tells the truth there.
		// Check the account before trying again.
		"connections.writeConfirm.note.gmailSendFailed":
			"Check Sent in Gmail before sending again.",
		"connections.writeConfirm.note.outlookSendFailed":
			"Check Sent Items in Outlook before sending again. If the email is there, Outlook already accepted it.",
		"connections.writeConfirm.note.failed":
			"This may not have gone through. Check the connected account before trying again.",

		"connections.writeConfirm.fact.to": "To",
		"connections.writeConfirm.fact.mailLabel": "Label",
		"connections.writeConfirm.fact.cc": "Cc",
		"connections.writeConfirm.fact.cancellationRecipients":
			"Attendees Outlook will send cancellation notices to",
		"connections.writeConfirm.fact.bcc": "Bcc",
		"connections.writeConfirm.fact.attachments": "Attachment",
		"connections.writeConfirm.fact.from": "From",
		"connections.writeConfirm.fact.driveItem": "Drive item ID",
		"connections.writeConfirm.fact.newName": "New name",
		"connections.writeConfirm.fact.newTime": "New time",
		"connections.writeConfirm.fact.newPlace": "New place",
		"connections.writeConfirm.fact.newNotes": "New notes",
		"connections.writeConfirm.fact.photos": "Photos",

		"connections.writeConfirm.risk.replacesFileForGood":
			"The current file will be gone for good.",
		"connections.writeConfirm.risk.replacesFileUnchecked":
			"The current file may not be recoverable.",
		"connections.writeConfirm.risk.deletesWholeSeries":
			"This deletes every event in the series.",
		"connections.writeConfirm.risk.changesWholeSeries":
			"This changes every event in the series.",
		"connections.writeConfirm.risk.cannotUndo": "This can't be undone.",
		"connections.writeConfirm.risk.publicLink":
			"Anyone with the link can open this.",
		"connections.writeConfirm.risk.outsideAllowedFolders":
			"This is outside the folders you chose for Alfy.",

		// ─────────────────────────────────────────────────────────────────
		// CONNECTIONS REDESIGN — everything below this line is new copy for
		// the redesigned Connections tab, its dialogs, its error states and
		// its chat surfaces. One visual grammar for every state (a coloured
		// dot, a word, a sentence saying what happened and when), plainer
		// words in place of the old jargon ("Needs sign-in again", not "Needs
		// reauthorization"), and a way out of every failure.
		//
		// The pre-redesign keys above are deliberately LEFT IN PLACE: the
		// status words in particular are still referenced by tests and by the
		// accessible labels of surfaces that have not been reworked.
		// ─────────────────────────────────────────────────────────────────

		// Status words — the one word in a row's status column.
		"connections.status.needsSignIn": "Needs sign-in again",
		"connections.status.unreachable": "Can't reach it",
		"connections.status.turnedOff": "Turned off",

		// Status sentences — the "what happened and when" line underneath.
		// Every one has a no-timestamp variant, because a connection that has
		// never been used (or never changed state) has no honest date to name.
		"connections.status.sentence.lastUsed": "Last used {when}.",
		"connections.status.sentence.readyNotUsedYet":
			"Connected on {when}. Not used yet.",
		"connections.status.sentence.needsSignInOn":
			"{provider} stopped accepting the saved permission on {when}.",
		"connections.status.sentence.needsSignIn":
			"{provider} stopped accepting the saved permission.",
		"connections.status.sentence.unreachableAt":
			"Alfy couldn't reach {provider} on {when}.",
		"connections.status.sentence.unreachable":
			"Alfy couldn't reach {provider}.",
		"connections.status.sentence.turnedOffOn": "You turned this off on {when}.",
		"connections.status.sentence.turnedOff": "This connection is turned off.",

		// Recovery actions — each names what it will actually do.
		"connections.actions.signInAgain": "Sign in again",
		"connections.actions.fixThis": "Fix this",
		"connections.actions.connectAgain": "Connect again",
		"connections.actions.details": "Details",
		"connections.actions.done": "Done",
		"connections.actions.askAgain": "Ask again",
		// The discovered-grant equivalent of "Ask again". Nothing was refused
		// for a CalDAV server that simply had no address books when we looked;
		// reconnecting re-runs the discovery, which is the only thing that can
		// find one added since.
		"connections.actions.lookAgain": "Look again",
		"connections.actions.tryAgain": "Try again",
		"connections.actions.dismiss": "Dismiss",
		"connections.actions.whatWentWrong": "What went wrong?",
		"connections.actions.manage": "Manage",
		"connections.actions.disconnectProvider": "Disconnect {provider}",
		"connections.actions.open": "Open",
		"connections.actions.openItNow": "Open it now",

		// The tab itself.
		"connections.yourConnections": "Your connections",
		"connections.accountCount":
			"{count} account{count, plural, one {} other {s}}",
		"connections.addConnection.setUpYourself": "Set one up yourself",
		"connections.addConnection.alreadyConnected": "Already connected",

		// One line per provider saying what it brings, so the add grid reads
		// as a choice rather than a row of logos.
		"connections.provider.nextcloud.blurb": "Your files and contacts",
		"connections.provider.immich.blurb": "Your photo library",
		"connections.provider.imap.name": "Other email",
		"connections.provider.imap.blurb": "Read and draft your mail",
		"connections.provider.google.blurb": "Your calendar, contacts and tasks",
		"connections.provider.bosch.blurb": "Your bikes, rides and distance ridden",
		"connections.provider.apple.blurb":
			"Your iCloud calendar, contacts and mail",
		"connections.provider.plex.blurb":
			"Movies, TV shows and music on your server",
		"connections.provider.owntracks.blurb":
			"Where you are, from your own phone",
		"connections.provider.github.blurb": "Your repositories and issues",
		"connections.provider.onedrive.blurb":
			"OneDrive, Outlook and work or school Teams",
		"connections.provider.caldav.blurb":
			"Any standards-based calendar or address book",
		"connections.provider.contacts.blurb": "A CardDAV address book",

		// Capability chips on a row.
		"connections.chip.denied": "{capability} — not allowed",
		"connections.chip.writesFolders":
			"Writes to {count} folder{count, plural, one {} other {s}}",
		"connections.chip.writesDefaultFolder": "Writes to /AlfyAI",
		"connections.chip.writesConfirm": "Writes, with your OK",
		"connections.chip.writesDrafts": "Drafts, with your OK",

		// What each capability actually lets Alfy do — shown under its switch
		// in the detail dialog and next to its checkbox in the OAuth wizard.
		"connections.capabilityAbout.calendar":
			"Read your events so Alfy can answer questions about your week.",
		"connections.capabilityAbout.contacts":
			"Read names and addresses so Alfy can find people you mention.",
		"connections.capabilityAbout.email":
			"Read your mail so Alfy can answer questions about it.",
		"connections.capabilityAbout.files": "Read your files and folders.",
		"connections.capabilityAbout.location":
			"Read this one device's position. No other device is visible.",
		"connections.capabilityAbout.media": "Read your library.",
		"connections.capabilityAbout.photos": "Read your photo library.",
		"connections.capabilityAbout.repos": "Read your repositories and issues.",
		"connections.capabilityAbout.tasks": "Read your task lists.",
		"connections.capabilityAbout.teams_chat":
			"Read conversations in your work or school Teams account.",
		"connections.capabilityAbout.teams_channels":
			"Read posts and replies in your work or school channels.",
		"connections.capabilityAbout.teams_files":
			"Find and download files from your work or school channels.",

		"connections.capability.movies": "Movies",
		"connections.capability.tv": "TV Shows",
		"connections.capability.music": "Music",
		"connections.capabilityAbout.movies": "Browse movies in your Plex library.",
		"connections.capabilityAbout.tv": "Browse shows, seasons and episodes.",
		"connections.capabilityAbout.music":
			"Browse artists, albums, tracks and playlists.",

		// The privacy control, now the first thing on the page.
		"connections.locality.headline":
			"Keep connected data on AlfyAI's own model",
		"connections.locality.summary":
			"AlfyAI’s own model processes connected data on AlfyAI’s server. Eligible cloud models can receive a summary.",
		"connections.locality.tooltip":
			"With this off, a cloud provider marked as keeping no data can receive connected-account details.",
		"connections.locality.badgeOn": "On",
		"connections.locality.badgeOff": "Off",
		// A locality read that failed is not the same answer as "off". The
		// switch used to show "off" either way — a definite answer about where
		// this user's data goes, given when we had no answer at all.
		"connections.locality.badgeUnknown": "Unknown",
		"connections.locality.unknown":
			"We couldn't check where your connected data is processed. Nothing changed.",

		// Detail dialog.
		"connections.detail.whatAlfyMayUse": "What Alfy may use",
		"connections.detail.howItBehaves": "How it behaves",
		"connections.detail.useWithoutAsking": "Use it without asking",
		"connections.detail.useWithoutAskingSub":
			"Alfy reaches for {provider} on its own when a question needs it.",
		"connections.detail.useWithoutAskingHelp":
			"On, Alfy reaches for this account whenever a question needs it. Off, it only uses {provider} when you turn connections on for that message.",
		"connections.detail.letAlfyWrite": "Let Alfy write",
		"connections.detail.letAlfyWriteSub":
			"Off by default. Every change still needs your OK first.",
		"connections.detail.letAlfyWriteHelp":
			"Writing is off by default. When on, Alfy can change this account only after you confirm each change.",
		"connections.detail.immichWriteKey.intro":
			"To add photos to an “AlfyAI” album, Immich needs a second key that is allowed to write. Enter your Immich password once and Alfy makes it. The password is not stored.",
		"connections.detail.immichWriteKey.turnOn": "Turn on",
		"connections.detail.immichWriteKey.wrongPassword":
			"That password didn't work. Check it and try again.",
		"connections.detail.immichWriteKey.failed":
			"Couldn't create the key. Check that Immich is reachable, then try again.",
		"connections.detail.writeConfirmNote":
			"Every change is confirmed individually before it happens.",
		"connections.detail.googleWriteConsent":
			"Google will ask for permission to edit events. You confirm each change in chat.",
		"connections.detail.writeConfirmNoteCalendar":
			"Calendar changes only, and each one needs your OK.",
		"connections.detail.foldersLabel": "Folders Alfy may write to",
		"connections.detail.deniedSub":
			"You didn't allow this, so there is nothing to switch on.",
		"connections.detail.deniedSubDiscovered":
			"Your server doesn't offer this, so there is nothing to switch on.",
		"connections.detail.grantedOn": "You allowed this on {when}.",
		"connections.detail.readOnlyNote":
			"{provider} is read-only — Alfy can never change it.",
		"connections.detail.signInBanner":
			"{provider} stopped accepting the saved permission on {when}. Signing in again takes about twenty seconds.",
		"connections.detail.signInBannerNoDate":
			"{provider} stopped accepting the saved permission. Signing in again takes about twenty seconds.",
		"connections.detail.unreachableBanner":
			"Alfy couldn't reach {provider} on {when}.",
		"connections.detail.unreachableBannerNoDate":
			"Alfy couldn't reach {provider}.",
		"connections.detail.turnedOffBanner":
			"This connection is turned off. Connect it again to start using it.",
		"connections.detail.homeHeading": "Home",
		"connections.detail.homeIntro":
			"Lets Alfy answer “how far am I from home”. Coordinates stay on this server.",
		"connections.detail.technicalDetail": "Technical detail",
		"connections.ownTracksHome.saveHome": "Save home",

		// Disconnect confirmation — says what is lost and what is not.
		"connections.disconnectConfirm.body":
			"Alfy loses access to {what}. Nothing is deleted from {provider}, and you can connect it again later.",
		"connections.disconnectConfirm.bodyNoCapabilities":
			"Alfy loses access to this account. Nothing is deleted from {provider}, and you can connect it again later.",
		"connections.disconnectConfirm.foldersNoteOne":
			"The write folder you set is forgotten too.",
		"connections.disconnectConfirm.foldersNoteMany":
			"The {count} write folders you set are forgotten too.",

		// Error and recovery states.
		"connections.states.loadFailed.title": "We couldn't load your connections",
		"connections.states.loadFailed.body":
			"Something went wrong on this server — your accounts are still connected. Nothing was changed.",
		"connections.states.saveFailed.title": "That change didn't save",
		"connections.states.saveFailed.body":
			"{change} didn't reach the server, so nothing changed. Nothing else was touched.",
		"connections.states.saveFailed.capabilityOn":
			"Turning on {capability} for {provider}",
		"connections.states.saveFailed.capabilityOff":
			"Turning off {capability} for {provider}",
		"connections.states.saveFailed.defaultOnOn":
			"Turning on “Use it without asking” for {provider}",
		"connections.states.saveFailed.defaultOnOff":
			"Turning off “Use it without asking” for {provider}",
		"connections.states.saveFailed.writesOn":
			"Turning on “Let Alfy write” for {provider}",
		"connections.states.saveFailed.writesOff":
			"Turning off “Let Alfy write” for {provider}",
		"connections.states.saveFailed.folders":
			"Changing the write folders for {provider}",
		"connections.states.saveFailed.home":
			"Saving the home location for {provider}",
		"connections.states.saveFailed.disconnect": "Disconnecting {provider}",
		"connections.states.saveFailed.privacyOn": "Turning on private processing",
		"connections.states.saveFailed.privacyOff":
			"Turning off private processing",
		"connections.states.partialGrant.title":
			"You allowed {allowed}, but not {missing}",
		"connections.states.partialGrant.titleNoneAllowed":
			"{provider} didn't allow {missing}",
		"connections.states.partialGrant.body":
			"{provider} only granted part of what Alfy asked for, so {missing} stays off.",
		"connections.states.partialGrant.ask": "Ask for {missing}",
		"connections.states.partialGrant.keep": "Keep it as it is",
		"connections.states.popupBlocked.title":
			"Your browser blocked the {provider} tab",
		"connections.states.popupBlocked.body":
			"The sign-in page opens in a new tab. Allow pop-ups for this site, or open it here.",
		"connections.states.connecting.title": "Connecting {provider}",
		"connections.states.connecting.hint": "Usually about five seconds.",

		// Wizard — plainer words, and a real way out of the "ask your
		// administrator" dead end on a one-person server.
		"connections.wizard.oauth.subtitle":
			"Choose what Alfy may use. You approve it again on {provider}'s own page.",
		"connections.wizard.nextcloud.waitingTitle": "Waiting for you to approve",
		"connections.wizard.nextcloud.waitingBody":
			"We opened {provider} in a new tab. Approve there, then come back to this one.",
		"connections.wizard.nextcloud.expires":
			"The link expires in {minutes} minute{minutes, plural, one {} other {s}}",
		"connections.wizard.nextcloud.approved": "I've approved it",
		"connections.wizard.nextcloud.subtitle":
			"Enter the address of your Nextcloud, and we'll open it so you can approve Alfy there.",
		"connections.wizard.email.title": "Connect your mail",
		"connections.wizard.email.subtitle": "Where is your mailbox?",
		"connections.wizard.email.path.alfy.description2":
			"The mailbox hosted on this server.",
		"connections.wizard.email.path.other.name2": "Somewhere else",
		"connections.wizard.email.path.other.description2":
			"Any other mailbox. You will need its server address.",
		"connections.wizard.github.subtitle":
			"GitHub does not use a normal sign-in for this.",
		"connections.wizard.github.tokenLabel2": "Access token",
		"connections.wizard.github.tokenHelp":
			"A token is a long password you create on GitHub. You choose what it may see, and you can revoke it there at any time.",
		"connections.wizard.github.createOn": "Create one on GitHub",
		"connections.wizard.github.differentServer":
			"Use a different server (Gitea, GitHub Enterprise)",
		"connections.wizard.owntracks.subtitle":
			"Which of these phones is yours? Alfy will only ever read that one.",
		"connections.wizard.owntracks.useThisDevice": "Use this device",
		"connections.wizard.owntracks.lastSeen": "Last seen {when}",
		"connections.wizard.notSetUp.subtitle": "Not set up on this server yet.",
		"connections.wizard.notSetUp.bodyAdmin":
			"{provider} needs an app id and secret before anyone can connect it. You are the administrator of this server, so you can add them yourself.",
		"connections.wizard.notSetUp.bodyMember":
			"{provider} needs an app id and secret before anyone can connect it. Ask whoever runs this server to add them.",
		"connections.wizard.notSetUp.ownTracksAdmin":
			"OwnTracks needs the address of your recorder before anyone can connect it. You are the administrator of this server, so you can add it yourself.",
		"connections.wizard.notSetUp.ownTracksMember":
			"OwnTracks needs the address of your recorder before anyone can connect it. Ask whoever runs this server to add it.",
		"connections.wizard.notSetUp.trail":
			"Administration → System → Advanced → Integrations",
		"connections.detail.appleEnableSub":
			"Choose this service and verify your Apple account.",
		"connections.wizard.apple.mailAddress":
			"iCloud Mail address (if different from your Apple ID)",
		"connections.wizard.apple.subtitle":
			"Apple needs a password made just for Alfy, not your usual one.",
		"connections.wizard.immich.subtitle":
			"Sign in the same way you sign in to your own Immich server.",
		"connections.wizard.plex.subtitle":
			"Sign in with Plex to find your media servers.",
		"connections.wizard.plex.start": "Connect with Plex",

		"connections.wizard.plex.expired":
			"This Plex sign-in has expired. Start again to continue.",
		"connections.wizard.plex.connected": "Connected to {name}.",
		"connections.wizard.plex.unreachable":
			"AlfyAI couldn’t connect to {name}. Check that the server is online and reachable from AlfyAI, then retry.",
		"connections.wizard.plex.noGrant":
			"Plex hasn’t granted access to {name}. Check that your Plex account has library access on this server, then check for servers again.",
		"connections.wizard.plex.busy":
			"Plex is busy. Wait a moment, then try again.",
		"connections.wizard.plex.selectError":
			"Couldn’t finish connecting to {name}. Try again.",
		"connections.wizard.plex.discoveryError":
			"Couldn’t fetch your Plex servers. Try again.",
		"connections.wizard.plex.startError":
			"Couldn’t start Plex sign-in. Try again.",
		"connections.wizard.plex.connecting": "Connecting to {name}…",
		"connections.wizard.plex.retry": "Retry connection",
		"connections.wizard.plex.another": "Choose another server",
		"connections.wizard.plex.noServers":
			"You’re signed in. Plex hasn’t listed any media servers for this account. Check that you own a server or have received library access.",
		"connections.wizard.plex.refresh": "Check for servers again",
		"connections.wizard.plex.choose": "Choose a Plex server",
		"connections.wizard.plex.unnamedServer": "Plex server {number}",
		"connections.wizard.plex.waiting":
			"Approve AlfyAI in Plex, then return to this tab.",
		"connections.wizard.plex.open": "Open Plex sign-in",
		"connections.wizard.caldav.subtitle":
			"For any calendar or address book that speaks the standard protocol.",
		"connections.wizard.contacts.subtitle": "Not available on its own yet.",

		// Chat surfaces.
		"connections.chat.setupHint":
			"Connect an account in your profile to use it in chat.",
		"connections.chat.openSettings": "Open Connections",
		"connections.chat.useMyConnections": "Use my connections",
		"connections.chat.accountsEnabled": "{enabled} of {total} accounts enabled",
		"connections.chat.noAccounts": "No accounts connected yet",
		"connections.chat.needsAttention": "{provider} needs attention",
		"connections.chat.toggleLabel": "Connections · {count}",
		"connections.chat.cloudTitle": "Share connected data with a cloud model?",
		"connections.chat.cloudBody":
			"You picked {cloudModel}, which runs at {vendor}. Data from your connected accounts would be sent there to answer this.",
		"connections.chat.cloudBodyNoVendor":
			"You picked {cloudModel}, a cloud model. Data from your connected accounts would be sent there to answer this.",
		"connections.chat.cloudLocalRow": "{localModel}, on AlfyAI’s server",
		"connections.chat.cloudLocalRowGeneric":
			"AlfyAI’s own model, on its server",
		"connections.chat.cloudLocalNote": "can share a summary",
		"connections.chat.cloudRemoteRow": "{cloudModel}, at {vendor}",
		"connections.chat.cloudRemoteRowNoVendor": "{cloudModel}, in the cloud",
		"connections.chat.cloudRemoteNote": "sees your data",
		"connections.chat.cloudKeepLocal": "Use private processing",
		"connections.chat.cloudPrivateSetting":
			"“{action}” also turns on “{setting}” in Settings › Connections.",
		"connections.chat.cloudSend": "Send to {cloudModel}",
		"connections.chat.cloudSendGeneric": "Send it anyway",
		"connections.chat.cloudAskedOnce": "Asked once per account.",
	},
	hu: {
		"connections.writeConfirm.question.create_task":
			"Felveszed ezt a feladatot?",
		"connections.writeConfirm.approve.create_task": "Feladat felvétele",
		"connections.writeConfirm.done.create_task": "Feladat felvéve",
		"connections.writeConfirm.question.update_task":
			"Módosítod ezt a feladatot?",
		"connections.writeConfirm.approve.update_task": "Módosítások mentése",
		"connections.writeConfirm.done.update_task": "Feladat módosítva",
		"connections.writeConfirm.question.complete_task":
			"Késznek jelölöd ezt a feladatot?",
		"connections.writeConfirm.approve.complete_task": "Késznek jelölés",
		"connections.writeConfirm.done.complete_task": "Feladat késznek jelölve",
		"connections.writeConfirm.question.delete_task": "Törlöd ezt a feladatot?",
		"connections.writeConfirm.approve.delete_task": "Feladat törlése",
		"connections.writeConfirm.done.delete_task": "Feladat törölve",
		"connections.writeConfirm.fact.taskList": "Feladatlista",
		"connections.writeConfirm.fact.taskDue": "Határidő",
		"connections.writeConfirm.fact.taskNotes": "Jegyzetek",
		"connections.wizard.bosch.redirectMismatch":
			"A Bosch elutasította ezt a visszairányítási címet. A Bosch Partner Portal felületén nyisd meg a megadott kliensazonosítóhoz tartozó Smart System-klienst. A Redirect URI mezőbe másold be pontosan az alábbi címet, mentsd el, majd próbálj újra bejelentkezni. Ha a kliens nem szerkeszthető, regisztrálj egy újat ezzel a címmel, és itt add meg az új kliensazonosítót.",
		"connections.capabilityAbout.cycling":
			"Kerékpárok, utak és kerékpáros statisztikák olvasása.",
		"connections.bosch.bikes": "Kerékpárnevek",
		"connections.bosch.bikesHint":
			"Add meg, milyen néven hivatkozzon Alfy a kerékpárjaidra a beszélgetésekben.",
		"connections.bosch.bikeLabel": "Kerékpár · {id}",
		"connections.bosch.bikesEmpty":
			"Még nincs megosztott kerékpárod. A Bosch Flow „Manage Access” menüjében engedélyezd a kerékpárod megosztását. Ez a lista automatikusan frissül.",
		"connections.bosch.bikesLoadFail": "Nem sikerült betölteni a kerékpárokat.",
		"connections.bosch.nameSaveFail":
			"Nem sikerült menteni a kerékpár nevét. Próbáld újra.",
		"connections.bosch.nameSaved": "Kerékpárnév mentve.",
		"connections.wizard.bosch.chatAccess":
			"Ebben a beszélgetésben az üzenetmező melletti dugó ikonra kattintva kapcsolhatod be a Bosch eBike Flow-t. Ha alapértelmezésként is szeretnéd használni, a Beállítások → Kapcsolatok alatt nyisd meg a Bosch-fiókot, és kapcsold be a „Használhatja rákérdezés nélkül” lehetőséget.",
		"connections.wizard.bosch.chatChoice":
			"Ebben a beszélgetésben az üzenetmező melletti dugó ikonra kattintva kapcsolhatod be vagy ki a Bosch eBike Flow-t.",
		"connections.wizard.bosch.saved": "A Bosch-engedélyek mentve.",
		"connections.oauthReturn.reason.bosch_oauth_failed":
			"A Bosch-bejelentkezés nem sikerült. Ellenőrizd a Bosch-alkalmazás kliensazonosítóját és átirányítási címét.",
		"connections.oauthReturn.reason.bosch_oauth_invalid_state":
			"A bejelentkezés lejárt. Indítsd újra a Kapcsolatok oldalon.",
		"connections.oauthReturn.reason.bosch_oauth_denied":
			"A Bosch-bejelentkezés megszakadt.",
		"connections.wizard.bosch.bikeReminder":
			"A Bosch Flow Manage Access menüjében kapcsold be az alkalmazást minden megosztani kívánt kerékpárnál.",
		"connections.wizard.bosch.authorizeAgain": "Új bejelentkezés a Boschnál",
		"connections.wizard.bosch.saveFail":
			"Nem sikerült menteni a módosításokat. Próbáld újra.",
		"connections.wizard.bosch.submitFail":
			"Nem sikerült elindítani a Bosch-bejelentkezést. Ellenőrizd a kliensadatokat, majd próbáld újra.",
		"connections.wizard.bosch.loadFail":
			"Alfy nem tudta betölteni a Bosch-beállításokat. Próbáld újra.",
		"connections.wizard.bosch.copyFail":
			"A címet kijelöltük. Másold ki a böngésződben.",
		"connections.wizard.bosch.copied": "Másolva",
		"connections.wizard.bosch.copy": "Másolás",
		"connections.wizard.bosch.migrate": "Beállítás az AlfyAI-ban",
		"connections.wizard.bosch.legacy":
			"A kerékpárod egy privát segédprogramon keresztül kapcsolódik. Ha itt szeretnéd kezelni, jelentkezz be a meglévő Bosch-alkalmazásoddal.",
		"connections.wizard.bosch.signin": "Bejelentkezés a Boschnál",
		"connections.wizard.bosch.allowAll": "Minden támogatott adat engedélyezése",
		"connections.wizard.bosch.locationHint":
			"Rögzített koordináták és útvonalak.",
		"connections.wizard.bosch.location": "Pontos helyadatok",
		"connections.wizard.bosch.fitnessHint":
			"Pedálfordulat, teljesítmény és kalória.",
		"connections.wizard.bosch.fitness": "Edzésadatok",
		"connections.wizard.bosch.detailsHint":
			"Alkatrészek, gyári számok, szervizbejegyzések és útstatisztikák.",
		"connections.wizard.bosch.details": "Kerékpár- és szervizadatok",
		"connections.wizard.bosch.base":
			"Csatlakozás után Alfy kérésre lekérheti a kerékpárok nevét, az utak dátumát és távolságát. Az AlfyAI biztonságosan tárolja a hozzáférést a későbbi kérdéseidhez.",
		"connections.wizard.bosch.permissions": "Mit olvashat Alfy?",
		"connections.wizard.bosch.registrationHint":
			"Hozz létre egy személyes alkalmazást a Bosch Partner Portal felületén, vagy nyisd meg a meglévőt. Add meg a Boschnál az alábbi címeket, majd illeszd be ide a kapott kliensazonosítót.",
		"connections.wizard.bosch.registration": "Bosch-alkalmazás regisztrálása",
		"connections.wizard.bosch.confidential":
			"A Bosch-alkalmazásomhoz titkos kulcs tartozik",
		"connections.wizard.bosch.secret": "Kliens titkos kulcsa",
		"connections.wizard.bosch.clientId": "Bosch kliensazonosító",
		"connections.wizard.bosch.manage": "Kerékpáros hozzáférés kezelése",
		"connections.wizard.bosch.detailConsent":
			"A „Minden támogatott adat engedélyezése” kiválasztja a műszaki és szervizadatokat, az edzésadatokat és a pontos útvonalat is. Az egyes engedélyeket a Kapcsolatok menüben módosíthatod.",
		"connections.wizard.bosch.bikeAccess":
			"A Bosch-bejelentkezés után nyisd meg újra a Bosch Flow Data Act oldalát, és válaszd a „Manage Access” menüt. A megosztani kívánt kerékpár alatt kapcsold be a személyes kliensedet. Ismételd meg minden megosztandó kerékpárnál, majd kérdezz rá az útjaidra az AlfyAI-ban.",
		"connections.wizard.bosch.steps": "Bosch regisztrációs útmutató",
		"connections.wizard.bosch.register":
			"Válaszd az „I am a user” lehetőséget, olvasd el a „Data processing consent” nyilatkozatot, majd válaszd a „Confirm” gombot.",
		"connections.wizard.bosch.client":
			"A „Client application” alatt nevezd el az alkalmazást, és illeszd be a Login URL és a Redirect URI címét az AlfyAI Kapcsolatok oldaláról.",
		"connections.wizard.bosch.submitClient":
			"Hagyd kikapcsolva a „Confidential client” beállítást (PKCE), válaszd a „Submit” gombot, és őrizd meg az ügyfélazonosítódat (client ID).",
		"connections.wizard.bosch.enable":
			"Válaszd a „Bosch Smart System” lehetőséget, és ugyanazzal a SingleKey ID-val jelentkezz be. A saját alkalmazásod sorában válaszd az „Enable service” lehetőséget, és ellenőrizd, mely adatokat osztod meg. A Bosch ezután visszairányít az AlfyAI beállításaihoz.",
		"connections.wizard.bosch.pair":
			"Térj vissza a Kapcsolatok oldalra, illeszd be a Bosch kliensazonosítót, és válaszd ki, milyen adatokat olvashat Alfy. Ha a „Confidential client” ki van kapcsolva, a titkos kulcsot hagyd üresen. Válaszd a „Bejelentkezés a Boschnál” gombot.",
		"connections.wizard.bosch.hosting":
			"A kapcsolatot az AlfyAI üzemelteti. A Bosch egyéni megállapodásának 1.1.3. pontja a külső üzemeltető előzetes bejelentéséről, az 5.8. pont a hitelesítő adatok kezeléséről szól.",
		"connections.capability.cycling": "Kerékpározás",
		"connections.wizard.bosch.subtitle":
			"Csatlakoztasd a kerékpárodat a saját Bosch-fiókoddal.",
		"connections.wizard.bosch.selfHost": "A híd futtatása saját gépen",
		"connections.wizard.bosch.download": "A híd letöltése",
		"connections.wizard.bosch.code": "AlfyAI párosítási kulcs",
		"connections.wizard.bosch.oneTime":
			"Másold a kulcsot a saját beállítási oldaladon az „AlfyAI párosítási kulcs” mezőbe. Csak itt látható.",
		"connections.wizard.bosch.rotate":
			"Új kulcs létrehozásakor a régi híd hozzáférése megszűnik. A szinkronizált utak megmaradnak.",
		"connections.wizard.bosch.create": "Párosítási kulcs létrehozása",
		"connections.writeConfirm.fact.teamsChannel": "Csatorna",
		"connections.capability.teams": "Teams",
		"connections.writeConfirm.risk.teamsLink":
			"A szervezeteden belül a hivatkozás birtokában bárki megtekintheti az elemet.",
		"connections.writeConfirm.note.teamsFailed":
			"Újabb próbálkozás előtt ellenőrizd a beszélgetést a Teamsben. Lehet, hogy a módosítás már megtörtént.",
		"connections.writeConfirm.question.teams_send":
			"Elküldöd ezt a Teams-üzenetet?",
		"connections.writeConfirm.approve.teams_send": "Üzenet küldése",
		"connections.writeConfirm.done.teams_send": "Üzenet elküldve",
		"connections.writeConfirm.question.teams_reply":
			"Közzéteszed ezt a választ a csatornán?",
		"connections.writeConfirm.approve.teams_reply": "Válasz közzététele",
		"connections.writeConfirm.done.teams_reply": "Válasz közzétéve",
		"connections.writeConfirm.question.teams_set_reaction":
			"Hozzáadod ezt a reakciót?",
		"connections.writeConfirm.approve.teams_set_reaction": "Reakció hozzáadása",
		"connections.writeConfirm.done.teams_set_reaction": "Reakció hozzáadva",
		"connections.writeConfirm.question.teams_remove_reaction":
			"Eltávolítod a reakciódat?",
		"connections.writeConfirm.approve.teams_remove_reaction":
			"Reakció eltávolítása",
		"connections.writeConfirm.done.teams_remove_reaction":
			"Reakció eltávolítva",
		"connections.writeConfirm.fact.uploadSource": "Kiválasztott melléklet",
		"connections.writeConfirm.fact.uploadSize": "Fájlméret",
		"connections.writeConfirm.fact.uploadDestination": "Célcsatorna",
		"connections.writeConfirm.fact.teamsOriginal": "Üzenet",
		"connections.writeConfirm.fact.teamsReaction": "Reakció",
		"connections.actions.connect": "Csatlakoztatás",
		"connections.actions.disconnect": "Leválasztás",
		"connections.actions.reconnect": "Újracsatlakoztatás",
		"connections.actions.viewDetails": "Részletek megtekintése",
		"connections.addConnection.title": "Kapcsolat hozzáadása",
		"connections.addConnection.groupProducts": "Termékek",
		"connections.addConnection.groupCustom": "Egyéni integrációk",
		"connections.row.capabilitiesA11y": "Képességek: {list}",
		"connections.googleSignIn.label": "Csatlakozás Google-fiókkal",
		"connections.allowWrites.label": "Írás engedélyezése",
		"connections.allowWrites.warning":
			"Az írás alapértelmezetten ki van kapcsolva. Ha bekapcsolod, az AlfyAI csak a jóváhagyásod után módosíthatja ezt a fiókot, minden egyes változtatásnál.",
		"connections.capabilities.label": "Képességek",
		"connections.capability.calendar": "Naptár",
		"connections.capability.contacts": "Névjegyek",
		"connections.capability.email": "E-mail",
		"connections.capability.files": "Fájlok",
		"connections.capability.location": "Helymeghatározás",
		"connections.capability.media": "Média",
		"connections.capability.photos": "Fényképek",
		"connections.capability.repos": "Tárolók",
		"connections.capability.tasks": "Feladatok",
		"connections.capability.teams_chat": "Teams-csevegések",
		"connections.capability.teams_channels": "Teams-csatornák",
		"connections.capability.teams_files": "Teams-csatornafájlok",
		"connections.defaultOn.help":
			"Ha bekapcsolod, az AlfyAI automatikusan használhatja ezt a kapcsolatot, anélkül hogy minden alkalommal rákérdezne.",
		"connections.defaultOn.label": "Alapértelmezetten bekapcsolva",
		"connections.disconnectConfirm.title": "Leválasztod ezt: {provider}?",
		"connections.disconnect.revoked":
			"Leválasztva. A(z) {provider} már nem engedi be az AlfyAI-t.",
		"connections.disconnect.revokeFailed":
			"Itt leválasztva, de a(z) {provider} nem erősítette meg. Ott is eltávolíthatod az AlfyAI hozzáférését.",
		"connections.disconnect.localOnly":
			"Az itteni leválasztás csak az AlfyAI mentett hozzáférését törli.",
		"connections.disconnect.removeThere":
			"Az AlfyAI hozzáférésének teljes eltávolításához nyisd meg a(z) {provider} fiókod alkalmazásengedélyeit.",
		"connections.disconnect.requested":
			"Leválasztva. A(z) {provider} fogadta a token visszavonására vonatkozó kérést.",
		"connections.disconnect.applePasswords":
			"Apple-fiók › Alkalmazásspecifikus jelszavak",
		"connections.disconnect.microsoftPersonal":
			"Személyes Microsoft-fiók alkalmazásengedélyei",
		"connections.disconnect.microsoftWork":
			"Munkahelyi vagy iskolai alkalmazásengedélyek",
		"connections.disconnect.githubNotice":
			"A GitHub visszavonja a tokent, és e-mailben értesíti a tulajdonosát. A token a többi azt használó alkalmazásban is érvénytelenné válik.",
		"connections.disconnect.githubManual":
			"A token visszavonásához nyisd meg a GitHub-szervereden a Settings › Developer settings › Personal access tokens menüt, és töröld az AlfyAI-hoz használt tokent.",
		"connections.disconnect.immichManual":
			"Ha az Immich nem tudja visszavonni a kulcsokat, nyisd meg benne az Account Settings › API Keys menüt, és töröld az AlfyAI (read-only) és az AlfyAI (album write) kulcsot, ha szerepelnek a listán.",
		"connections.empty": "Még nincs kapcsolat.",
		"connections.status.connected": "Csatlakoztatva",
		"connections.status.disconnected": "Leválasztva",
		"connections.status.error": "Hiba",
		"connections.status.needsReauth": "Újbóli hitelesítés szükséges",
		"connections.status.noDetail": "Nincs további részlet.",
		"connections.title": "Kapcsolatok",
		"connections.writeAllowlist.addA11y": "Mappa hozzáadása",
		"connections.writeAllowlist.addPlaceholder": "/mappa/elérési út",
		"connections.writeAllowlist.confirmNote":
			"Az ehhez a kapcsolathoz tartozó írásokat egyenként jóvá kell hagynod, mielőtt megtörténnek.",
		"connections.writeAllowlist.empty":
			"Még nincs hozzáadott mappa — az írások alapértelmezetten ide kerülnek: /AlfyAI.",
		"connections.writeAllowlist.label": "Engedélyezett mappák",
		"connections.writeAllowlist.removeA11y": "{path} eltávolítása",
		"connections.writeAllowlist.suggestionsA11y": "Mappajavaslatok",
		"connections.writeAllowlist.suggestionsLoading": "Mappák betöltése…",

		// Issue 7.3 — connect wizard (ConnectWizardModal) + OAuth-return notice.
		"connections.wizard.titleConnect": "{provider} csatlakoztatása",
		"connections.wizard.titleReconnect": "{provider} újracsatlakoztatása",
		"connections.wizard.connecting": "Csatlakozás…",
		"connections.wizard.genericError": "Hiba történt. Kérjük, próbáld újra.",
		"connections.wizard.selectAtLeastOne": "Válassz legalább egy képességet.",
		"connections.wizard.back": "Vissza",

		"connections.wizard.oauth.intro":
			"Válaszd ki, mihez férhet hozzá az AlfyAI, majd folytasd a(z) {provider} szolgáltatásnál a hozzájárulás megadásához.",
		"connections.wizard.oauth.continue": "Folytatás itt: {provider}",
		"connections.wizard.oauth.redirecting": "Átirányítás ide: {provider}…",
		"connections.wizard.oauth.notConfigured":
			"A(z) {provider} csatlakozás még nincs beállítva ezen a szerveren. Kérd meg a rendszergazdát, hogy állítsa be.",

		"connections.wizard.nextcloud.serverUrlLabel": "Szerver URL",
		"connections.wizard.nextcloud.serverUrlPlaceholder": "felho.pelda.hu",
		"connections.wizard.nextcloud.help":
			"Nyitunk egy új lapot, ahol bejelentkezhetsz a Nextcloudba, és jóváhagyhatod az AlfyAI-t.",
		"connections.wizard.nextcloud.waiting":
			"Várakozás a jóváhagyásodra a Nextcloudban…",
		"connections.wizard.nextcloud.checkApproval": "Jóváhagytam",
		"connections.wizard.nextcloud.timeout":
			"Ez túl sokáig tartott — a bejelentkezési link lejárhatott. Kérjük, próbáld újra.",

		"connections.wizard.immich.serverUrlLabel": "Szerver URL",
		"connections.wizard.immich.serverUrlPlaceholder": "felho.pelda.hu",
		"connections.wizard.immich.emailLabel": "E-mail",
		"connections.wizard.immich.passwordLabel": "Jelszó",
		"connections.wizard.immich.help":
			"Add meg ugyanazt az e-mail-címet és jelszót, amellyel az Immich szerveredre bejelentkezel.",

		"connections.wizard.github.tokenLabel": "Személyes hozzáférési token",
		"connections.wizard.github.tokenPlaceholder": "ghp_... vagy github_pat_...",
		"connections.wizard.github.help":
			"Hozz létre egy tokent itt: github.com → Settings → Developer settings → Personal access tokens. Egy finomszemcsés (fine-grained) token, csak olvasási „Contents”, „Issues” és „Pull requests” repó-jogosultságokkal elég, vagy egy klasszikus token a „repo” hatókörrel (csak az olvasási hozzáférést használjuk).",
		"connections.wizard.github.generateLink":
			"Hozz létre egyet a github.com/settings/tokens oldalon",
		"connections.wizard.github.advanced":
			"Speciális: egyéni szerver (Gitea/GHE)",
		"connections.wizard.github.baseUrlLabel": "API alap URL (nem kötelező)",
		"connections.wizard.github.baseUrlPlaceholder": "git.pelda.hu/api/v1",
		"connections.wizard.github.baseUrlHelp":
			"Hagyd üresen a github.com-hoz. Csak akkor add meg, ha egy önhosztolt Gitea vagy GitHub Enterprise Server példányhoz szeretnél csatlakozni.",

		"connections.wizard.apple.appleIdLabel": "Apple ID",
		"connections.wizard.apple.appPasswordLabel": "Alkalmazásspecifikus jelszó",
		"connections.wizard.apple.help":
			"Készíts egy alkalmazásspecifikus jelszót az appleid.apple.com oldalon, és illeszd be ide — a szokásos Apple ID jelszavad nem fog működni.",
		"connections.wizard.apple.generateLink":
			"Készíts egyet az appleid.apple.com oldalon",

		"connections.wizard.caldav.serverUrlLabel": "CalDAV/CardDAV szerver URL",
		"connections.wizard.caldav.serverUrlPlaceholder":
			"felho.pelda.hu/remote.php/dav",
		"connections.wizard.caldav.usernameLabel": "Felhasználónév",
		"connections.wizard.caldav.appPasswordLabel": "Alkalmazásjelszó",
		"connections.wizard.caldav.help":
			"Bármely szabványos CalDAV/CardDAV szerverrel működik (Nextcloud, Fastmail, mailbox.org, Baïkal, Radicale, …), a naptáradhoz, névjegyeidhez és feladataidhoz — attól függően, hogy a szervered melyiket támogatja. Ha a szervered támogatja, használj alkalmazásspecifikus jelszót a szokásos fiókjelszavad helyett.",

		"connections.wizard.email.emailLabel": "E-mail-cím",
		"connections.wizard.email.imapHostLabel": "IMAP szerver",
		"connections.wizard.email.imapPortLabel": "Port",
		"connections.wizard.email.imapSecureLabel": "SSL/TLS használata",
		"connections.wizard.email.passwordLabel": "Alkalmazásjelszó",
		"connections.wizard.email.smtpHostLabel": "SMTP szerver (nem kötelező)",
		"connections.wizard.email.smtpPortLabel": "SMTP port (nem kötelező)",
		"connections.wizard.email.help":
			"Ha a levelezőszolgáltatód alkalmazásjelszót kér, azt add meg.",

		// Issue R4 (ADR 0044 Decision 4) — az e-mail varázsló 1. lépése: Alfy
		// Email / Egyéb (IMAP) kiválasztása az űrlap megjelenítése előtt.
		"connections.wizard.email.choosePath": "Hol üzemel a postafiókod?",
		"connections.wizard.email.path.alfy.name": "Alfy Email",
		"connections.wizard.email.path.alfy.description":
			"Az AlfyAI saját szerverén tárolt e-mail.",
		"connections.wizard.email.path.other.name": "Egyéb (IMAP)",
		"connections.wizard.email.path.other.description": "Bármely más postafiók.",

		"connections.wizard.email.alfy.help":
			"Az AlfyAI saját szerverén tárolt postafiókokhoz — csak add meg az e-mail-címedet és a jelszavadat.",
		"connections.wizard.email.alfy.passwordLabel": "Jelszó",
		"connections.wizard.email.alfy.errorHint":
			"Ha ez nem működik, előfordulhat, hogy a domainod levelezőszervere másik címet használ — próbáld az „Egyéb (IMAP)” lehetőséget, és add meg kézzel.",

		"connections.wizard.owntracks.help":
			"Válaszd ki, melyik eszköz a tiéd. Az AlfyAI kizárólag ennek az eszköznek a helyadatait fogja tudni olvasni.",
		"connections.wizard.owntracks.notConfigured":
			"Az OwnTracks nincs beállítva ezen a szerveren. Kérd meg a rendszergazdát, hogy állítsa be az OwnTracks Recorder URL-t.",
		"connections.wizard.owntracks.empty":
			"A hozzád rendelt OwnTracks-felhasználóhoz még nem érhető el eszköz.",
		"connections.owntracks.noneAssigned":
			"Még nincs hozzád rendelt eszköz. Szólj az adminnak.",
		"connections.owntracks.deviceUnavailable":
			"Ez az eszköz már nem érhető el. Válassz másik eszközt.",
		"connections.wizard.owntracks.deviceOption": "{otUser} / {otDevice}",

		"connections.wizard.contacts.notAvailable":
			"A Névjegyek közvetlen csatlakoztatása még nem elérhető — csatlakoztasd inkább a Google-t, az Apple-t vagy a Nextcloudot a névjegyek behozatalához.",

		// Task 10 — OwnTracks otthon-hely szerkesztő (ConnectionDetailModal),
		// csak owntracks esetén. A beállítása lehetővé teszi a „distance”
		// eszközművelet „milyen messze vagyok otthontól” ágát
		// (ownTracksHomeReference).
		"connections.ownTracksHome.label": "Otthoni helyzet",
		"connections.ownTracksHome.help":
			"Az otthoni koordináták mentésével az AlfyAI meg tudja válaszolni, hogy „milyen messze vagyok otthontól”.",
		"connections.ownTracksHome.latLabel": "Szélesség",
		"connections.ownTracksHome.lonLabel": "Hosszúság",
		"connections.ownTracksHome.save": "Mentés",
		"connections.ownTracksHome.clear": "Törlés",
		"connections.ownTracksHome.invalidLat":
			"A szélességnek -90 és 90 között kell lennie.",
		"connections.ownTracksHome.invalidLon":
			"A hosszúságnak -180 és 180 között kell lennie.",
		"connections.ownTracksHome.saveError":
			"Nem sikerült menteni az otthoni helyzetet.",

		"connections.oauthReturn.success": "Csatlakoztatva: {provider}.",
		"connections.oauthReturn.error": "Nem sikerült csatlakozni: {reason}",
		"connections.oauthReturn.reason.google_oauth_wrong_account":
			"Azt a Google-fiókot válaszd, amelyet az AlfyAI-hoz csatlakoztattál.",
		"connections.oauthReturn.reason.google_oauth_denied":
			"Elutasítottad a Google jogosultságkérését.",
		"connections.oauthReturn.reason.google_oauth_invalid_request":
			"A Google válaszából hiányoztak a szükséges adatok.",
		"connections.oauthReturn.reason.google_oauth_invalid_state":
			"A munkameneted lejárt, mielőtt a Google befejezhette volna. Kérjük, próbáld újra.",
		"connections.oauthReturn.reason.google_oauth_state_mismatch":
			"Ez a kérés nem egyezett a munkameneteddel. Kérjük, próbáld újra.",
		"connections.oauthReturn.reason.google_oauth_failed":
			"A Google nem tudta befejezni a csatlakozást. Kérjük, próbáld újra.",
		"connections.google.driveBlurb": "Drive, Naptár, Névjegyek és Feladatok",
		"connections.google.gmailDriveBlurb":
			"Gmail, Drive, Naptár, Névjegyek és Feladatok",
		"connections.google.driveReadAbout":
			"Fájlok keresése és olvasása ebben a Google Drive-fiókban.",
		"connections.google.tasksManage":
			"Google Tasks-szerkesztési engedély kérése",
		"connections.google.tasksManageAbout":
			"A módosítások engedélyezésével feladatokat hozhatsz létre, szerkeszthetsz, jelölhetsz meg készként vagy törölhetsz. Minden módosítást a beszélgetésben hagysz jóvá.",
		"connections.google.driveManage": "Google Drive-kezelési engedély kérése",
		"connections.google.driveManageAbout":
			"Fájlok létrehozása, szerkesztése, áthelyezése, kukába helyezése és megosztása. Minden módosítást a beszélgetésben hagysz jóvá.",
		"connections.google.gmailBlurb": "Gmail, Naptár, Névjegyek és Feladatok",
		"connections.google.gmailManage": "Gmail-kezelési engedély kérése",
		"connections.google.gmailManageAbout":
			"Piszkozatok, címkék és üzenetek kezelése, beleértve a küldést is. Minden módosítást a beszélgetésben hagysz jóvá.",
		"connections.google.gmailReadAbout":
			"Üzenetek és beszélgetések olvasása és keresése ebben a Gmail-fiókban.",
		"connections.google.gmailWriteSub":
			"A levelek módosítását és küldését a beszélgetésben hagyod jóvá.",
		"connections.google.optionalEditing":
			"Google Naptár szerkesztési engedélyének kérése",
		"connections.google.optionalEditingAbout":
			"Csatlakozás után te kapcsolhatod be az írást. Minden módosítást külön jóváhagysz.",
		"connections.microsoft.optionalWrites":
			"Választható módosítások · mindegyiket külön jóváhagyod",
		"connections.microsoft.write.files": "OneDrive-fájlok szerkesztése",
		"connections.microsoft.write.calendar": "Naptáresemények szerkesztése",
		"connections.microsoft.write.email": "Levelek és piszkozatok kezelése",
		"connections.microsoft.write.send": "Levelek küldése",
		"connections.microsoft.write.teams_chat":
			"Csevegőüzenetek és reakciók küldése",
		"connections.microsoft.write.teams_channels":
			"Csatornabejegyzések, válaszok és reakciók küldése",
		"connections.microsoft.write.teams_files": "Csatornafájlok kezelése",
		"connections.oauthReturn.reason.onedrive_oauth_admin_approval":
			"A szervezetednél rendszergazdai jóváhagyás szükséges ezekhez az engedélyekhez. Kérj hozzáférést az informatikai csapatodtól, majd csatlakozz újra.",
		"connections.oauthReturn.reason.onedrive_oauth_wrong_account":
			"Válaszd ki az újracsatlakoztatni kívánt Microsoft-fiókot.",
		"connections.oauthReturn.reason.onedrive_oauth_denied":
			"Elutasítottad a Microsoft jogosultságkérését.",
		"connections.oauthReturn.reason.onedrive_oauth_invalid_request":
			"A Microsoft válaszából hiányoztak a szükséges adatok.",
		"connections.oauthReturn.reason.onedrive_oauth_invalid_state":
			"A munkameneted lejárt, mielőtt a Microsoft befejezhette volna. Kérjük, próbáld újra.",
		"connections.oauthReturn.reason.onedrive_oauth_state_mismatch":
			"Ez a kérés nem egyezett a munkameneteddel. Kérjük, próbáld újra.",
		"connections.oauthReturn.reason.onedrive_oauth_failed":
			"A Microsoft nem tudta befejezni a csatlakozást. Kérjük, próbáld újra.",
		"connections.oauthReturn.reason.generic": "Kérjük, próbáld újra.",

		// The composer asks before sharing connected-account details with a cloud model.
		"connections.cloudWarning.title": "Adatküldés egy felhőmodellnek",
		"connections.cloudWarning.description":
			"Ez a csevegőmodell egy harmadik féltől származó felhőalapú modell. A csatlakoztatott fiókjaid adatai (például naptár, e-mail vagy fájlok) elküldődhetnek neki az üzeneted megválaszolásához. Folytathatod, vagy az AlfyAI saját modelljére bízhatod az adatok feldolgozását az AlfyAI szerverén.",

		// Az engedélykártya (WriteConfirmCard.svelte): Alfy megkérdez, mielőtt
		// bármit módosítana egy csatlakoztatott fiókban.
		"connections.writeConfirm.openShare": "Megosztott link megnyitása",
		"connections.writeConfirm.cardLabel": "Jóváhagyásra vár: {title}",
		"connections.writeConfirm.confirm": "Jóváhagyás",
		"connections.writeConfirm.cancel": "Mégse",
		"connections.writeConfirm.actionA11y": "{action}: {title}",
		"connections.writeConfirm.writesDisabled":
			"A módosítás le van tiltva ennél a fióknál. Kapcsold be a Kapcsolatok beállításaiban, majd erősítsd meg a kérést.",
		"connections.writeConfirm.progress.cancel": "Megszakítás…",
		"connections.writeConfirm.progress.calendarCreate": "Esemény hozzáadása…",
		"connections.writeConfirm.progress.calendarUpdate": "Módosítások mentése…",
		"connections.writeConfirm.progress.calendarDelete": "Esemény törlése…",
		"connections.writeConfirm.note.googleCalendarFailed":
			"Nézd meg a Google Naptárban, hogy megtörtént-e a módosítás. Ha még szükséges, kérd újra.",
		"connections.writeConfirm.busy": "Feldolgozás…",
		"connections.writeConfirm.moreWaiting": "Még {count} vár",
		"connections.writeConfirm.showAll": "Mutasd mind",
		"connections.writeConfirm.showLess": "Kevesebb",
		"connections.writeConfirm.confirmError": "Nem sikerült. Próbáld újra.",
		"connections.writeConfirm.cancelError":
			"Nem sikerült megszakítani. Próbáld újra.",

		"connections.writeConfirm.question.emailSend": "Elküldjem ezt az e-mailt?",
		"connections.writeConfirm.question.emailDraft":
			"Mentsem ezt a piszkozatot?",
		"connections.writeConfirm.question.emailEditDraft":
			"Mentsem a piszkozat módosításait?",
		"connections.writeConfirm.question.emailSendDraft":
			"Elküldjem ezt a mentett piszkozatot?",
		"connections.writeConfirm.question.emailTrash":
			"A kukába tegyem ezt az e-mailt?",
		"connections.writeConfirm.question.emailMarkRead":
			"Olvasottnak jelöljem ezt az e-mailt?",
		"connections.writeConfirm.question.emailMarkUnread":
			"Olvasatlannak jelöljem ezt az e-mailt?",
		"connections.writeConfirm.question.emailAddLabel":
			"Alkalmazzam ezt a címkét?",
		"connections.writeConfirm.question.emailRemoveLabel":
			"Eltávolítsam ezt a címkét?",
		"connections.writeConfirm.question.emailFlag":
			"Megjelöljem ezt az e-mailt?",
		"connections.writeConfirm.question.emailUnflag":
			"Levegyem a jelölést erről az e-mailről?",
		"connections.writeConfirm.question.calendarCreate":
			"Felvegyem ezt az eseményt?",
		"connections.writeConfirm.question.calendarUpdate":
			"Módosítsam ezt az eseményt?",
		"connections.writeConfirm.question.calendarDelete":
			"Töröljem ezt az eseményt?",
		"connections.writeConfirm.question.folderMove":
			"Áthelyezzem a mappát a tartalmával együtt?",
		"connections.writeConfirm.question.folderRename":
			"Átnevezzem ezt a mappát?",
		"connections.writeConfirm.question.folderDelete":
			"A kukába tegyem a mappát a tartalmával együtt?",
		"connections.writeConfirm.question.folderShare":
			"Létrehozzak nyilvános linket a mappához és a teljes tartalmához?",
		"connections.writeConfirm.question.filesSave": "Elmentsem ezt a fájlt?",
		"connections.writeConfirm.question.filesReplace": "Felülírjam ezt a fájlt?",
		"connections.writeConfirm.question.filesMove": "Áthelyezzem ezt a fájlt?",
		"connections.writeConfirm.question.filesRename": "Átnevezzem ezt a fájlt?",
		"connections.writeConfirm.question.filesDelete":
			"A kukába tegyem ezt a fájlt?",
		"connections.writeConfirm.question.filesCreateFolder":
			"Létrehozzam ezt a mappát?",
		"connections.writeConfirm.question.filesShareLink":
			"Létrehozzak nyilvános linket?",
		"connections.writeConfirm.question.photosAddToAlbum":
			"Hozzáadjam a fotókat az albumhoz?",

		"connections.writeConfirm.approve.emailSend": "Küldés",
		"connections.writeConfirm.approve.emailDraft": "Piszkozat mentése",
		"connections.writeConfirm.approve.emailEditDraft": "Módosítások mentése",
		"connections.writeConfirm.approve.emailSendDraft": "Piszkozat küldése",
		"connections.writeConfirm.approve.emailTrash": "Kukába",
		"connections.writeConfirm.approve.emailMarkRead": "Olvasott",
		"connections.writeConfirm.approve.emailMarkUnread": "Olvasatlan",
		"connections.writeConfirm.approve.emailAddLabel": "Címke alkalmazása",
		"connections.writeConfirm.approve.emailRemoveLabel": "Címke eltávolítása",
		"connections.writeConfirm.approve.emailFlag": "Megjelölés",
		"connections.writeConfirm.approve.emailUnflag": "Jelölés levétele",
		"connections.writeConfirm.approve.calendarCreate": "Felvétel",
		"connections.writeConfirm.approve.calendarUpdate": "Módosítás",
		"connections.writeConfirm.approve.calendarDelete": "Törlés",
		"connections.writeConfirm.approve.filesSave": "Mentés",
		"connections.writeConfirm.approve.filesReplace": "Felülírás",
		"connections.writeConfirm.approve.filesMove": "Áthelyezés",
		"connections.writeConfirm.approve.filesRename": "Átnevezés",
		"connections.writeConfirm.approve.filesDelete": "Kukába",
		"connections.writeConfirm.approve.filesCreateFolder": "Létrehozás",
		"connections.writeConfirm.approve.filesShareLink": "Link létrehozása",
		"connections.writeConfirm.approve.photosAddToAlbum": "Hozzáadás",

		"connections.writeConfirm.done.generic": "Kész",
		"connections.writeConfirm.done.emailSend": "Elküldve",
		"connections.writeConfirm.done.emailDraft": "Piszkozat mentve",
		"connections.writeConfirm.done.emailEditDraft": "Piszkozat módosítva",
		"connections.writeConfirm.done.emailSendDraft": "Küldésre átadva",
		"connections.writeConfirm.done.emailTrash": "A kukában",
		"connections.writeConfirm.done.emailMarkRead": "Olvasottnak jelölve",
		"connections.writeConfirm.done.emailMarkUnread": "Olvasatlannak jelölve",
		"connections.writeConfirm.done.emailAddLabel": "Címke alkalmazva",
		"connections.writeConfirm.done.emailRemoveLabel": "Címke eltávolítva",
		"connections.writeConfirm.done.emailFlag": "Megjelölve",
		"connections.writeConfirm.done.emailUnflag": "Jelölés levéve",
		"connections.writeConfirm.done.calendarCreate": "Felvéve",
		"connections.writeConfirm.done.calendarUpdate": "Módosítva",
		"connections.writeConfirm.done.calendarDelete": "Törölve",
		"connections.writeConfirm.done.filesSave": "Elmentve",
		"connections.writeConfirm.done.filesReplace": "Felülírva",
		"connections.writeConfirm.done.filesMove": "Áthelyezve",
		"connections.writeConfirm.done.filesRename": "Átnevezve",
		"connections.writeConfirm.done.filesDelete": "A kukában",
		"connections.writeConfirm.done.filesCreateFolder": "Létrehozva",
		"connections.writeConfirm.done.filesShareLink": "Link létrehozva",
		"connections.writeConfirm.done.photosAddToAlbum": "Hozzáadva",
		"connections.writeConfirm.status.cancelled": "Megszakítva",
		"connections.writeConfirm.status.failed": "Nem sikerült",
		"connections.writeConfirm.status.expired": "Lejárt",
		"connections.writeConfirm.note.expired":
			"Ez a kérés lejárt. Kérd újra, ha még kell.",
		"connections.writeConfirm.note.gmailSendFailed":
			"Újraküldés előtt ellenőrizd az Elküldött mappát a Gmailben.",
		"connections.writeConfirm.note.outlookSendFailed":
			"Újraküldés előtt ellenőrizd az Elküldött elemek mappát az Outlookban. Ha ott van a levél, az Outlook már elfogadta.",
		"connections.writeConfirm.note.failed":
			"Lehet, hogy nem ment át. Nézd meg a csatlakoztatott fiókot, mielőtt újra próbálod.",

		"connections.writeConfirm.fact.to": "Címzett",
		"connections.writeConfirm.fact.mailLabel": "Címke",
		"connections.writeConfirm.fact.cc": "Másolat",
		"connections.writeConfirm.fact.cancellationRecipients":
			"Résztvevők száma, akiknek az Outlook lemondási értesítést küld",
		"connections.writeConfirm.fact.bcc": "Titkos másolat",
		"connections.writeConfirm.fact.attachments": "Melléklet",
		"connections.writeConfirm.fact.from": "Feladó",
		"connections.writeConfirm.fact.driveItem": "Drive-elem azonosítója",
		"connections.writeConfirm.fact.newName": "Új név",
		"connections.writeConfirm.fact.newTime": "Új időpont",
		"connections.writeConfirm.fact.newPlace": "Új helyszín",
		"connections.writeConfirm.fact.newNotes": "Új jegyzet",
		"connections.writeConfirm.fact.photos": "Fotók",

		"connections.writeConfirm.risk.replacesFileForGood":
			"A jelenlegi fájl végleg elvész.",
		"connections.writeConfirm.risk.replacesFileUnchecked":
			"A jelenlegi fájl lehet, hogy nem hozható vissza.",
		"connections.writeConfirm.risk.deletesWholeSeries":
			"Ez a sorozat minden eseményét törli.",
		"connections.writeConfirm.risk.changesWholeSeries":
			"Ez a sorozat minden eseményét módosítja.",
		"connections.writeConfirm.risk.cannotUndo": "Ez nem vonható vissza.",
		"connections.writeConfirm.risk.publicLink": "A linkkel bárki megnyithatja.",
		"connections.writeConfirm.risk.outsideAllowedFolders":
			"Ez kívül esik az Alfynak kijelölt mappákon.",

		// ─────────────────────────────────────────────────────────────────
		// KAPCSOLATOK ÚJRATERVEZÉS — az alábbi kulcsok mind az újratervezett
		// Kapcsolatok fülhöz, párbeszédeihez, hibaállapotaihoz és
		// csevegőfelületeihez tartoznak. Egyetlen vizuális nyelvtan minden
		// állapotra (színes pötty, egy szó, és egy mondat arról, mi történt
		// és mikor), a régi szakzsargon helyett hétköznapi szavak, és minden
		// hibából vezet kiút.
		//
		// A fenti, újratervezés előtti kulcsok szándékosan MEGMARADNAK.
		// ─────────────────────────────────────────────────────────────────

		"connections.status.needsSignIn": "Újra be kell jelentkezned",
		"connections.status.unreachable": "Nem érhető el",
		"connections.status.turnedOff": "Kikapcsolva",

		"connections.status.sentence.lastUsed": "Utoljára használva: {when}.",
		"connections.status.sentence.readyNotUsedYet":
			"Csatlakoztatva ekkor: {when}. Még nem volt használatban.",
		"connections.status.sentence.needsSignInOn":
			"A(z) {provider} {when} óta nem fogadja el a mentett engedélyt.",
		"connections.status.sentence.needsSignIn":
			"A(z) {provider} már nem fogadja el a mentett engedélyt.",
		"connections.status.sentence.unreachableAt":
			"Az Alfy nem érte el a(z) {provider} szolgáltatást ekkor: {when}.",
		"connections.status.sentence.unreachable":
			"Az Alfy nem érte el a(z) {provider} szolgáltatást.",
		"connections.status.sentence.turnedOffOn":
			"Ezt te kapcsoltad ki ekkor: {when}.",
		"connections.status.sentence.turnedOff": "Ez a kapcsolat ki van kapcsolva.",

		"connections.actions.signInAgain": "Bejelentkezés újra",
		"connections.actions.fixThis": "Javítsuk meg",
		"connections.actions.connectAgain": "Csatlakoztatás újra",
		"connections.actions.details": "Részletek",
		"connections.actions.done": "Kész",
		"connections.actions.askAgain": "Kérjük el újra",
		"connections.actions.lookAgain": "Nézzük meg újra",
		"connections.actions.tryAgain": "Próbáld újra",
		"connections.actions.dismiss": "Elvetés",
		"connections.actions.whatWentWrong": "Mi történt pontosan?",
		"connections.actions.manage": "Kezelés",
		"connections.actions.disconnectProvider": "{provider} leválasztása",
		"connections.actions.open": "Megnyitás",
		"connections.actions.openItNow": "Nyissuk meg most",

		"connections.yourConnections": "A kapcsolataid",
		"connections.accountCount": "{count} fiók",
		"connections.addConnection.setUpYourself": "Állítsd be te magad",
		"connections.addConnection.alreadyConnected": "Már csatlakoztatva",

		"connections.provider.nextcloud.blurb": "A fájljaid és névjegyeid",
		"connections.provider.immich.blurb": "A fényképtárad",
		"connections.provider.imap.name": "Egyéb e-mail",
		"connections.provider.imap.blurb": "Leveleid olvasása és fogalmazása",
		"connections.provider.google.blurb": "A naptárad, névjegyeid és feladataid",
		"connections.provider.bosch.blurb":
			"Kerékpárjaid, útjaid és a megtett távolság",
		"connections.provider.apple.blurb":
			"iCloud-naptárad, névjegyeid és leveleid",
		"connections.provider.plex.blurb":
			"Filmek, sorozatok és zenék a szerveredről",
		"connections.provider.owntracks.blurb": "Hol vagy — a saját telefonodról",
		"connections.provider.github.blurb": "A tárolóid és hibajegyeid",
		"connections.provider.onedrive.blurb":
			"OneDrive, Outlook, valamint munkahelyi vagy iskolai Teams",
		"connections.provider.caldav.blurb":
			"Bármely szabványos naptár vagy címjegyzék",
		"connections.provider.contacts.blurb": "Egy CardDAV címjegyzék",

		"connections.chip.denied": "{capability} — nincs engedélyezve",
		"connections.chip.writesFolders": "{count} mappába írhat",
		"connections.chip.writesDefaultFolder": "Ide írhat: /AlfyAI",
		"connections.chip.writesConfirm": "Írhat, a jóváhagyásoddal",
		"connections.chip.writesDrafts": "Piszkozatok, a jóváhagyásoddal",

		"connections.capabilityAbout.calendar":
			"Elolvassa az eseményeidet, hogy az Alfy válaszolni tudjon a hetedről.",
		"connections.capabilityAbout.contacts":
			"Elolvassa a neveket és címeket, hogy az Alfy megtalálja, akit említesz.",
		"connections.capabilityAbout.email":
			"Elolvassa a leveleidet, hogy az Alfy válaszolni tudjon róluk.",
		"connections.capabilityAbout.files": "Elolvassa a fájljaidat és mappáidat.",
		"connections.capabilityAbout.location":
			"Ennek az egy eszköznek a helyzetét olvassa. Más eszköz nem látható.",
		"connections.capabilityAbout.media": "Elolvassa a könyvtáradat.",
		"connections.capabilityAbout.photos": "Elolvassa a fényképtáradat.",
		"connections.capabilityAbout.repos":
			"Elolvassa a tárolóidat és hibajegyeidet.",
		"connections.capabilityAbout.tasks": "Elolvassa a feladatlistáidat.",
		"connections.capabilityAbout.teams_chat":
			"Csevegések olvasása a munkahelyi vagy iskolai Teams-fiókodból.",
		"connections.capabilityAbout.teams_channels":
			"Bejegyzések és válaszok olvasása a munkahelyi vagy iskolai csatornáidon.",
		"connections.capabilityAbout.teams_files":
			"Fájlok keresése és letöltése a munkahelyi vagy iskolai csatornáidról.",
		"connections.capability.movies": "Filmek",
		"connections.capability.tv": "Sorozatok",
		"connections.capability.music": "Zene",
		"connections.capabilityAbout.movies":
			"Filmek böngészése a Plex-könyvtáradban.",
		"connections.capabilityAbout.tv":
			"Sorozatok, évadok és epizódok böngészése.",
		"connections.capabilityAbout.music":
			"Előadók, albumok, dalok és lejátszási listák böngészése.",

		"connections.locality.headline":
			"A csatolt adatokat az AlfyAI saját modellje kezelje",
		"connections.locality.summary":
			"Az AlfyAI saját modellje az AlfyAI szerverén dolgozza fel a csatolt adatokat. Az erre jogosult felhőmodellek összefoglalót kaphatnak.",
		"connections.locality.tooltip":
			"Kikapcsolt állapotban a csatolt fiókok adatait olyan felhőszolgáltató kaphatja meg, amely nem tárol adatot.",
		"connections.locality.badgeOn": "Be",
		"connections.locality.badgeOff": "Ki",
		"connections.locality.badgeUnknown": "Ismeretlen",
		"connections.locality.unknown":
			"Nem sikerült ellenőrizni, hol dolgozzuk fel a csatlakoztatott adataidat. Semmi nem változott.",

		"connections.detail.whatAlfyMayUse": "Mit használhat az Alfy",
		"connections.detail.howItBehaves": "Hogyan viselkedik",
		"connections.detail.useWithoutAsking": "Használhatja rákérdezés nélkül",
		"connections.detail.useWithoutAskingSub":
			"Az Alfy magától nyúl a(z) {provider} szolgáltatáshoz, ha egy kérdéshez szükség van rá.",
		"connections.detail.useWithoutAskingHelp":
			"Bekapcsolva az Alfy magától nyúl ehhez a fiókhoz, valahányszor egy kérdéshez kell. Kikapcsolva csak akkor használja a(z) {provider} szolgáltatást, ha az adott üzenetnél bekapcsolod a kapcsolatokat.",
		"connections.detail.letAlfyWrite": "Az Alfy írhat is",
		"connections.detail.letAlfyWriteSub":
			"Alapból kikapcsolva. Minden változtatáshoz akkor is kell a jóváhagyásod.",
		"connections.detail.letAlfyWriteHelp":
			"Az írás alapból ki van kapcsolva. Ha bekapcsolod, az Alfy csak azután módosíthatja ezt a fiókot, hogy minden egyes változtatást jóváhagytál.",
		"connections.detail.immichWriteKey.intro":
			"Hogy az Alfy fotókat tehessen az „AlfyAI” albumba, az Immichnek külön, írásra jogosult kulcs kell. Add meg egyszer az Immich-jelszavadat, és az Alfy létrehozza. A jelszót nem tároljuk.",
		"connections.detail.immichWriteKey.turnOn": "Bekapcsolás",
		"connections.detail.immichWriteKey.wrongPassword":
			"Nem jó a jelszó. Ellenőrizd, és próbáld újra.",
		"connections.detail.immichWriteKey.failed":
			"Nem sikerült létrehozni a kulcsot. Nézd meg, elérhető-e az Immich, és próbáld újra.",
		"connections.detail.writeConfirmNote":
			"Minden változtatást egyenként hagysz jóvá, mielőtt megtörténik.",
		"connections.detail.googleWriteConsent":
			"A Google engedélyt kér az események szerkesztésére. Minden módosítást te hagysz jóvá a beszélgetésben.",
		"connections.detail.writeConfirmNoteCalendar":
			"Csak naptárváltozások, és mindegyikhez kell a jóváhagyásod.",
		"connections.detail.foldersLabel": "Mappák, ahová az Alfy írhat",
		"connections.detail.deniedSub":
			"Ezt nem engedélyezted, így nincs mit bekapcsolni.",
		"connections.detail.deniedSubDiscovered":
			"A szervered ezt nem kínálja, így nincs mit bekapcsolni.",
		"connections.detail.grantedOn": "Ezt {when} engedélyezted.",
		"connections.detail.readOnlyNote":
			"A(z) {provider} csak olvasható — az Alfy soha nem tudja módosítani.",
		"connections.detail.signInBanner":
			"A(z) {provider} {when} óta nem fogadja el a mentett engedélyt. Az újbóli bejelentkezés körülbelül húsz másodperc.",
		"connections.detail.signInBannerNoDate":
			"A(z) {provider} már nem fogadja el a mentett engedélyt. Az újbóli bejelentkezés körülbelül húsz másodperc.",
		"connections.detail.unreachableBanner":
			"Az Alfy nem érte el a(z) {provider} szolgáltatást ekkor: {when}.",
		"connections.detail.unreachableBannerNoDate":
			"Az Alfy nem érte el a(z) {provider} szolgáltatást.",
		"connections.detail.turnedOffBanner":
			"Ez a kapcsolat ki van kapcsolva. Csatlakoztasd újra, hogy használni tudd.",
		"connections.detail.homeHeading": "Otthon",
		"connections.detail.homeIntro":
			"Ezzel az Alfy megválaszolja, hogy „milyen messze vagyok otthontól”. A koordináták ezen a szerveren maradnak.",
		"connections.detail.technicalDetail": "Technikai részlet",
		"connections.ownTracksHome.saveHome": "Otthon mentése",

		"connections.disconnectConfirm.body":
			"Az Alfy elveszíti a hozzáférést ehhez: {what}. A(z) {provider} szolgáltatásból semmi nem törlődik, és később újra csatlakoztathatod.",
		"connections.disconnectConfirm.bodyNoCapabilities":
			"Az Alfy elveszíti a hozzáférést ehhez a fiókhoz. A(z) {provider} szolgáltatásból semmi nem törlődik, és később újra csatlakoztathatod.",
		"connections.disconnectConfirm.foldersNoteOne":
			"A beállított írási mappa is elfelejtődik.",
		"connections.disconnectConfirm.foldersNoteMany":
			"A beállított {count} írási mappa is elfelejtődik.",

		"connections.states.loadFailed.title":
			"Nem sikerült betölteni a kapcsolataidat",
		"connections.states.loadFailed.body":
			"Valami hiba történt ezen a szerveren — a fiókjaid továbbra is csatlakoztatva vannak. Semmi nem változott.",
		"connections.states.saveFailed.title": "Ez a változtatás nem mentődött el",
		"connections.states.saveFailed.body":
			"{change} nem jutott el a szerverig, így semmi nem változott. Máshoz nem nyúltunk.",
		"connections.states.saveFailed.capabilityOn":
			"A(z) {capability} bekapcsolása ehhez: {provider}",
		"connections.states.saveFailed.capabilityOff":
			"A(z) {capability} kikapcsolása ehhez: {provider}",
		"connections.states.saveFailed.defaultOnOn":
			"A „Használhatja rákérdezés nélkül” bekapcsolása ehhez: {provider}",
		"connections.states.saveFailed.defaultOnOff":
			"A „Használhatja rákérdezés nélkül” kikapcsolása ehhez: {provider}",
		"connections.states.saveFailed.writesOn":
			"Az „Az Alfy írhat is” bekapcsolása ehhez: {provider}",
		"connections.states.saveFailed.writesOff":
			"Az „Az Alfy írhat is” kikapcsolása ehhez: {provider}",
		"connections.states.saveFailed.folders":
			"Az írási mappák módosítása ehhez: {provider}",
		"connections.states.saveFailed.home":
			"Az otthoni helyzet mentése ehhez: {provider}",
		"connections.states.saveFailed.disconnect": "A(z) {provider} leválasztása",
		"connections.states.saveFailed.privacyOn":
			"A privát feldolgozás bekapcsolása",
		"connections.states.saveFailed.privacyOff":
			"A privát feldolgozás kikapcsolása",
		"connections.states.partialGrant.title":
			"A(z) {allowed} engedélyezve lett, a(z) {missing} nem",
		"connections.states.partialGrant.titleNoneAllowed":
			"A(z) {provider} nem engedélyezte ezt: {missing}",
		"connections.states.partialGrant.body":
			"A(z) {provider} csak részben adta meg, amit az Alfy kért, így a(z) {missing} kikapcsolva marad.",
		"connections.states.partialGrant.ask": "Kérjük el ezt: {missing}",
		"connections.states.partialGrant.keep": "Maradjon így",
		"connections.states.popupBlocked.title":
			"A böngésződ blokkolta a(z) {provider} lapot",
		"connections.states.popupBlocked.body":
			"A bejelentkezési oldal új lapon nyílik meg. Engedélyezd a felugró ablakokat ehhez az oldalhoz, vagy nyisd meg itt.",
		"connections.states.connecting.title": "Csatlakozás: {provider}",
		"connections.states.connecting.hint": "Általában öt másodperc körül.",

		"connections.wizard.oauth.subtitle":
			"Válaszd ki, mit használhat az Alfy. Ezt a(z) {provider} saját oldalán is jóváhagyod majd.",
		"connections.wizard.nextcloud.waitingTitle": "Várunk a jóváhagyásodra",
		"connections.wizard.nextcloud.waitingBody":
			"A(z) {provider} szolgáltatást új lapon nyitottuk meg. Hagyd jóvá ott, majd gyere vissza ide.",
		"connections.wizard.nextcloud.expires": "A link {minutes} perc múlva lejár",
		"connections.wizard.nextcloud.approved": "Jóváhagytam",
		"connections.wizard.nextcloud.subtitle":
			"Add meg a Nextcloudod címét, és megnyitjuk, hogy ott jóváhagyhasd az Alfyt.",
		"connections.wizard.email.title": "Csatlakoztasd a leveleidet",
		"connections.wizard.email.subtitle": "Hol van a postafiókod?",
		"connections.wizard.email.path.alfy.description2":
			"Az ezen a szerveren üzemelő postafiók.",
		"connections.wizard.email.path.other.name2": "Valahol máshol",
		"connections.wizard.email.path.other.description2":
			"Bármely más postafiók. Szükség lesz a szerver címére.",
		"connections.wizard.github.subtitle":
			"A GitHub ehhez nem a szokásos bejelentkezést használja.",
		"connections.wizard.github.tokenLabel2": "Hozzáférési token",
		"connections.wizard.github.tokenHelp":
			"A token egy hosszú jelszó, amelyet a GitHubon hozol létre. Te döntöd el, mit láthat, és bármikor vissza is vonhatod ott.",
		"connections.wizard.github.createOn": "Hozz létre egyet a GitHubon",
		"connections.wizard.github.differentServer":
			"Másik szerver használata (Gitea, GitHub Enterprise)",
		"connections.wizard.owntracks.subtitle":
			"Melyik telefon a tiéd? Az Alfy kizárólag azt az egyet fogja olvasni.",
		"connections.wizard.owntracks.useThisDevice": "Ezt az eszközt használom",
		"connections.wizard.owntracks.lastSeen": "Utoljára látva: {when}",
		"connections.wizard.notSetUp.subtitle":
			"Ezen a szerveren még nincs beállítva.",
		"connections.wizard.notSetUp.bodyAdmin":
			"A(z) {provider} csatlakoztatásához előbb kell egy alkalmazásazonosító és egy titkos kulcs. Te vagy ennek a szervernek a rendszergazdája, így magad is hozzáadhatod őket.",
		"connections.wizard.notSetUp.bodyMember":
			"A(z) {provider} csatlakoztatásához előbb kell egy alkalmazásazonosító és egy titkos kulcs. Kérd meg azt, aki ezt a szervert üzemelteti, hogy adja hozzá őket.",
		"connections.wizard.notSetUp.ownTracksAdmin":
			"Az OwnTracks csatlakoztatásához előbb meg kell adni a rekordered címét. Te vagy ennek a szervernek a rendszergazdája, így magad is megadhatod.",
		"connections.wizard.notSetUp.ownTracksMember":
			"Az OwnTracks csatlakoztatásához előbb meg kell adni a rekorder címét. Kérd meg azt, aki ezt a szervert üzemelteti, hogy adja meg.",
		"connections.wizard.notSetUp.trail":
			"Adminisztráció → Rendszer → Speciális → Integrációk",
		"connections.detail.appleEnableSub":
			"Válaszd ki a szolgáltatást, majd igazold az Apple-fiókodat.",
		"connections.wizard.apple.mailAddress":
			"iCloud Mail-cím (ha eltér az Apple ID-tól)",
		"connections.wizard.apple.subtitle":
			"Az Apple-höz kifejezetten az Alfy számára készített jelszó kell, nem a szokásos.",
		"connections.wizard.immich.subtitle":
			"Jelentkezz be ugyanúgy, ahogy a saját Immich szerveredre szoktál.",
		"connections.wizard.plex.subtitle":
			"Jelentkezz be a Plexbe a médiaszervereid megkereséséhez.",
		"connections.wizard.plex.start": "Csatlakozás Plexszel",

		"connections.wizard.plex.expired":
			"Ez a Plex-bejelentkezés lejárt. A folytatáshoz indítsd újra.",
		"connections.wizard.plex.connected": "Csatlakoztatva: {name}.",
		"connections.wizard.plex.unreachable":
			"Az AlfyAI nem tudott csatlakozni ehhez a szerverhez: {name}. Ellenőrizd, hogy a szerver működik-e, és elérhető-e az AlfyAI számára, majd próbáld újra.",
		"connections.wizard.plex.noGrant":
			"A Plex nem adott hozzáférést ehhez a szerverhez: {name}. Ellenőrizd, hogy a Plex-fiókod hozzáfér-e a szerver egyik könyvtárához, majd keresd meg újra a szervereket.",
		"connections.wizard.plex.busy":
			"A Plex foglalt. Várj egy kicsit, majd próbáld újra.",
		"connections.wizard.plex.selectError":
			"Nem sikerült befejezni a csatlakozást ehhez a szerverhez: {name}. Próbáld újra.",
		"connections.wizard.plex.discoveryError":
			"Nem sikerült lekérni a Plex-szervereidet. Próbáld újra.",
		"connections.wizard.plex.startError":
			"Nem sikerült elindítani a Plex-bejelentkezést. Próbáld újra.",
		"connections.wizard.plex.connecting": "Csatlakozás: {name}…",
		"connections.wizard.plex.retry": "Csatlakozás újrapróbálása",
		"connections.wizard.plex.another": "Másik szerver választása",
		"connections.wizard.plex.noServers":
			"Bejelentkeztél. A Plex nem sorolt fel médiaszervert ehhez a fiókhoz. Ellenőrizd, hogy tartozik-e hozzá saját szerver vagy megosztott könyvtár.",
		"connections.wizard.plex.refresh": "Szerverek újbóli keresése",
		"connections.wizard.plex.choose": "Válassz Plex-szervert",
		"connections.wizard.plex.unnamedServer": "{number}. Plex-szerver",
		"connections.wizard.plex.waiting":
			"Engedélyezd az AlfyAI hozzáférését a Plexben, majd térj vissza erre a lapra.",
		"connections.wizard.plex.open": "Plex-bejelentkezés megnyitása",
		"connections.wizard.caldav.subtitle":
			"Bármely naptárhoz vagy címjegyzékhez, amely a szabványos protokollt beszéli.",
		"connections.wizard.contacts.subtitle": "Önállóan még nem elérhető.",

		"connections.chat.setupHint":
			"A profilodban kapcsolhatsz fiókot a beszélgetéshez.",
		"connections.chat.openSettings": "Kapcsolatok megnyitása",
		"connections.chat.useMyConnections": "Használja a kapcsolataimat",
		"connections.chat.accountsEnabled":
			"{total} fiókból {enabled} engedélyezve",
		"connections.chat.noAccounts": "Még nincs csatlakoztatott fiók",
		"connections.chat.needsAttention": "A(z) {provider} figyelmet igényel",
		"connections.chat.toggleLabel": "Kapcsolatok · {count}",
		"connections.chat.cloudTitle":
			"Megosztod a csatolt adatokat egy felhőmodellel?",
		"connections.chat.cloudBody":
			"A(z) {cloudModel} modellt választottad, amely a(z) {vendor} szolgáltatásnál fut. A csatlakoztatott fiókjaid adatai oda kerülnének a válaszhoz.",
		"connections.chat.cloudBodyNoVendor":
			"A(z) {cloudModel} modellt választottad, amely felhőben fut. A csatlakoztatott fiókjaid adatai oda kerülnének a válaszhoz.",
		"connections.chat.cloudLocalRow": "{localModel}, az AlfyAI szerverén",
		"connections.chat.cloudLocalRowGeneric":
			"Az AlfyAI saját modellje a szerverén",
		"connections.chat.cloudLocalNote": "összefoglalót továbbíthat",
		"connections.chat.cloudRemoteRow": "{cloudModel}, itt: {vendor}",
		"connections.chat.cloudRemoteRowNoVendor": "{cloudModel}, a felhőben",
		"connections.chat.cloudRemoteNote": "látja az adataidat",
		"connections.chat.cloudKeepLocal": "Privát feldolgozás",
		"connections.chat.cloudPrivateSetting":
			"A „{action}” választásával a Beállítások › Kapcsolatok alatt ezt a beállítást is bekapcsolod: „{setting}”.",
		"connections.chat.cloudSend": "Küldés ide: {cloudModel}",
		"connections.chat.cloudSendGeneric": "Küldés mégis",
		"connections.chat.cloudAskedOnce": "Fiókonként egyszer kérdezzük.",
	},
} as const;

export default connectionsDict;
