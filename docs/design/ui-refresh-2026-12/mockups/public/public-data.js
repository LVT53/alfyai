/* The "Sign in and public pages" mockup: every English word the page draws, in one file, so a later Hungarian pass has one
   file to translate. Synthetic demo content only: Anna Kovács. The Privacy and About words are the real ones, copied from
   src/lib/i18n/legal.ts and src/routes/about/+page.svelte (the package worktree), cut only at the end of a sentence. */
window.PB_DATA = (function () {
	"use strict";

	/* ---- the family: the top bar, the foot, the language switch ---- */
	var FAMILY = {
		brand: "AlfyAI",
		langLabel: "Language",
		english: "English",
		magyar: "Magyar",
		magyarToast: "In the app this reloads the page in Hungarian and remembers your choice on this device.",
		footLabel: "About and privacy",
		about: "About",
		privacy: "Privacy",
		signIn: "Sign in",
	};

	/* ---- Sign in ---- */
	var SIGNIN = {
		title: "Sign in",
		line: "Welcome back.",
		email: "Email address",
		emailPh: "you@example.com",
		password: "Password",
		passwordPh: "••••••••",
		showPassword: "Show password",
		hidePassword: "Hide password",
		remember: "Remember me",
		submit: "Sign in",
		submitBusy: "Signing in…",
		forgot: "Forgot your password? Ask your admin.",
		notices: {
			fill: "Please fill in both email and password.",
			wrong: "Wrong email or password.",
			session: "Your session ended. Sign in again to pick up where you left off.",
			throttle: function (n) { return "Too many tries. Wait " + n + (n === 1 ? " second" : " seconds") + ", then try again."; },
			restart: "AlfyAI is restarting. Try again in a minute.",
			again: "Too many tries. Sign in again.",
			codeWrong: function (n) { return "That code didn't work. " + n + (n === 1 ? " try" : " tries") + " left."; },
			codeFill: "Enter the six-digit code.",
			backupFill: "Enter a backup code.",
		},
		code: {
			title: "Enter your code",
			line: "Open your authenticator app and type the 6-digit code for AlfyAI.",
			label: "Code",
			verify: "Verify",
			verifyBusy: "Verifying…",
			useBackup: "Use a backup code instead",
			back: "Back to sign in",
		},
		backup: {
			title: "Enter a backup code",
			line: "Use one of the backup codes you saved when you turned on two-step sign-in. Each works once.",
			label: "Backup code",
			ph: "XXXXX-XXXXX",
			verify: "Verify",
			useApp: "Use your authenticator app instead",
			back: "Back to sign in",
		},
		signedIn: function (where) { return "Signed in. Opening " + where + "."; },
		whereHome: "Home",
		whereChat: "“Q3 Revenue Deep-Dive”",
		/* the demo values */
		demoEmail: "anna.kovacs@example.com",
		demoPassword: "correct horse",
		wrongPassword: "wrong",
		goodCode: "123456",
		goodBackup: "ABCDE-12345",
		tries: 5,
		throttleSeconds: 8,
		states: [
			["empty", "Empty"],
			["wrong", "Wrong password"],
			["session", "Session ended"],
			["throttle", "Too many tries"],
			["restart", "Restarting"],
			["code", "Code"],
			["code-wrong", "Wrong code"],
			["backup", "Backup code"],
		],
	};

	/* ---- the error page ---- */
	var ERRORS = {
		notfound: { icon: "circle-help", title: "This page doesn't exist", text: "It may have moved, or the address has a typo.", actions: [["home", "Go home", "primary"]] },
		failed: { icon: "triangle-alert", title: "Something went wrong", text: "Reload the page. If it keeps happening, tell your admin.", actions: [["reload", "Reload", "primary"], ["home", "Go home", "secondary"]] },
		chat: { icon: "message-square", title: "This chat doesn't exist", text: "It may have been deleted.", actions: [["home", "Go home", "primary"]] },
		reloadToast: "In the app this loads the page again.",
		homeGreeting: "Midweek, Anna. What's moving?",
		homeBack: "Back to the error",
		composerPh: "Type a message...",
		states: [
			["notfound", "Page not found"],
			["failed", "Something went wrong"],
			["chat", "Unknown chat"],
			["signedout", "Signed out"],
			["fallback", "The static fallback"],
		],
	};

	/* ---- About (the real words) ---- */
	var ABOUT = {
		title: "Your AI assistant",
		intro: "Ask in English or Hungarian.",
		open: "Open AlfyAI",
		signIn: "Sign in",
		example: "Example",
		exampleLabel: "Example conversation, not a real chat",
		ask: "Where should we walk in Budapest?",
		answer: "Cross Liberty Bridge for a view along the Danube.",
		doc: "A riverside walk",
		stops: ["Fővám tér", "Liberty Bridge", "Gellért tér"],
		usesLabel: "What you can do",
		uses: [
			{ icon: "messages-square", title: "Ask", text: "Ask about a photo or file." },
			{ icon: "search", title: "Research", text: "Explore a topic with sources." },
			{ icon: "file-text", title: "Create", text: "Make documents, pictures, and slides." },
		],
		access: "Google access",
		accessNote: "Connecting is optional. Disconnect anytime in Settings.",
		privacyLink: "Privacy policy",
		rows: [
			{ icon: "calendar", title: "Google Calendar", text: "Alfy can check your events and free time." },
			{ icon: "users", title: "Google Contacts", text: "Alfy can find contact details when you ask." },
		],
		openToast: "In the app this goes to sign in, or straight to your chats when you are already signed in.",
	};

	/* ---- Privacy: the revised, much longer policy (the draft of 2 December, written by the coordinator, in briefs/PRIVACY-DRAFT.md; its appendices
	   are not on the page). Every ## is a section of the index with an anchor. Paragraphs, lists and any [OWNER: ...] blank are as written: the page
	   draws a blank (none is left) as an amber wash with its words, and `code` in a monospace. A "label" is a short line that ends in a colon and leads what follows. ---- */
	var PRIVACY = {
		title: "Privacy policy",
		updated: "Last updated: (the day this version ships)",
		intro: "AlfyAI (\"we\", \"us\") is a private AI assistant. This policy explains, in plain words, what AlfyAI keeps about you, what it sends to other services and why, who can see it, how long it stays, and what you can do about it. It describes what the app actually does. Privacy questions are welcome at levente@alfydesign.com.",
		indexLabel: "Privacy policy sections",
		note: "The whole revised policy for 3.0, as written: every blank the owner had to fill is filled in.",
		sections: [
			{
				id: "about-this-policy",
				title: "About this policy",
				blocks: [
					{"ul":["AlfyAI is run for a small, invited group of people (family and friends). There is no public sign-up: an administrator creates every account.","AlfyAI is not a company. It is an independent project, run by one person, who is responsible for it and for your data (the data controller). When this policy says \"we\", it means that person.","AlfyAI runs on our own server in Hungary. Your chats, files, memory and settings are stored there.","Some features send data to outside services: a cloud AI model you pick, web search, an account you connect, error reports. This policy names each one and says what it receives. We keep that to what each feature needs: your memory and connected accounts reach a cloud model only if its provider keeps no data, and background jobs never leave our own hardware.","This policy covers the AlfyAI app and its public pages (sign-in, About and this page). A service you connect, or a cloud model provider you choose, also handles what it receives under its own privacy policy."]},
				],
			},
			{
				id: "at-a-glance",
				title: "At a glance",
				blocks: [
					{"ul":["Your chats, files, memory and settings are stored on our server, in your account only. Other members cannot see them.","You choose the AI model for each chat. A model on our own hardware keeps the request with us. A cloud model gets your messages, what you attach and your display name, but never your email address.","Your memory and your connected accounts go to a cloud model only if its provider is marked \"Keeps no data\": its terms say it neither trains on nor keeps what it receives. Even then, connected data goes as a summary made by our own model, unless you turn that off.","Memory learns from what you write, so replies fit you. You can see, change and remove what it keeps, turn it off, or use incognito chats.","Connecting your other accounts (Google, Microsoft, Apple and others) is optional. AlfyAI reads them only for your chats, changes nothing without your click, and withdraws its access when you disconnect, where the service allows it.","Web search runs through Parallel Web Systems. Error reports go to Sentry, with your account id only.","We do not sell your data, show you ads, or use your chats to train AI models.","You can download all your data, clear parts of it, or delete your account yourself, in Settings."]},
				],
			},
			{
				id: "your-account-and-signing-in",
				title: "Your account and signing in",
				blocks: [
					{"label":"What we keep about your account:"},
					{"ul":["Your name, email address and role (member or administrator). An administrator creates your account and sets your first password. You can change your name, email address and password in Settings.","Your password, stored only as a bcrypt hash. We never store the password itself, and we cannot read it.","Two-step sign-in, if you turn it on: the secret your authenticator app uses, stored encrypted, and your backup codes, stored only as keyed hashes. Each backup code works once.","Your sessions. When you sign in, we make a random token. Your browser keeps it in a cookie, and we store only a hash of it. A session lasts 2.5 days, or 17 days if you tick \"Remember me\". Signing out ends it, and expired sessions are deleted automatically within minutes.","Your settings: language, theme, default model, the language of chat titles, your time zone (your browser detects it, and you can change it), your personal instructions (text you write for every chat), your read-aloud voices and speed, and your choices for memory, pictures and videos, \"Send with Enter\" and connected data.","If this installation uses OwnTracks, the OwnTracks user the administrator assigned to you.","A profile picture, if you add one.","When you were last active, updated at most every five minutes."]},
					{"label":"What we do not keep:"},
					{"ul":["Failed sign-ins are counted only in the server's memory, for 15 minutes, to slow down password guessing. After too many, each new try waits a few seconds first, but you are never locked out. The counts are never stored.","The app does not store your IP address or device details with your account. The one exception is browser notifications, described in \"Web search, research and maps\"."]},
				],
			},
			{
				id: "cookies-and-browser-storage",
				title: "Cookies and browser storage",
				blocks: [
					{"p":"AlfyAI sets three cookies. None is for advertising, analytics or tracking, and there are no third-party cookies."},
					{"ul":["`session` keeps you signed in. Page scripts cannot read it, it is sent only over HTTPS, and other sites cannot use it in the background. It lasts 2.5 days, or 17 days with \"Remember me\".","`signin_attempt` exists only between your password and your code during two-step sign-in. Page scripts cannot read it, it goes only to the sign-in addresses, and it lasts five minutes.","A language cookie remembers on this device the language you picked, English or Magyar, so pages show it even when you are signed out. Before you sign in, English is the default. The English | Magyar switch on the public pages and your language setting in the app both write it, and the app refreshes it from your account each time it loads. It holds only the language and is not part of your account."]},
					{"p":"Your browser also keeps a few things on your device, so pages look right as they load. They stay until you clear the site's data in your browser:"},
					{"ul":["In local storage: your theme, language, the model and thinking level you picked, the time zone your browser detected, the sidebar and panel layout, which connections you switched off in a chat, and whether you have seen a tip.","In session storage, only while the tab is open: text you started typing on the home page, and where you had scrolled."]},
					{"p":"AlfyAI's pages load no scripts, fonts or pictures from other sites. Our fonts are served by AlfyAI itself. If error reporting is on, your browser sends error reports to Sentry (see \"Usage records, logs and error reports\")."},
				],
			},
			{
				id: "chats-and-projects",
				title: "Chats and projects",
				blocks: [
					{"ul":["Each chat is saved in your account: your messages, the replies, the model's reasoning when it shows one, the tools it used with a short summary of each result (at most 1,500 characters), the sources it cited, and your attachments.","A model on our own hardware writes a short title for each chat from its first exchange. In long chats, it may also summarise the older parts so the chat still fits. These summaries are saved with the chat.","Text you typed in a chat but did not send is saved on our server as a draft, so it survives a reload. It is cleared when you send it.","Projects group chats and files. A project's memory stays inside that project.","AlfyAI keeps a search index of your chats and documents so you can search them. Only you can search your own.","When AlfyAI asks you a question in a chat, the question and your answer are saved with the chat.","AlfyAI has no way to share a chat with other members or with the public.","You can import chats from a ChatGPT export. You pick which conversations to import. AlfyAI reads the export on our server, keeps only the chats you picked, and does not keep the ZIP file. A model on our own hardware writes a short summary of each imported chat.","Deleting a chat removes its messages, the files and other things made in it that are not used anywhere else, its research reports, and what memory learned from it. Usage records stay, without the chat's title (see \"Usage records, logs and error reports\")."]},
				],
			},
			{
				id: "incognito-chats",
				title: "Incognito chats",
				blocks: [
					{"ul":["You choose incognito when you start a chat, before the first message. It then stays on for that chat. It cannot be turned off, so nothing from it can be learned later.","Memory does not learn from an incognito chat, and remembered information is not added to it. \"/remember\" does not work there.","It is \"saved-but-untracked\". It is saved like any chat: it appears in your chat list and search, it is included in your data download, and you can delete it. But its replies are left out of usage and cost statistics, tool activity and memory activity records, apart from the few records below.","The model you pick still receives it, as in any chat, and that may be a cloud model. Web search, connected accounts and other tools work as usual, with the same limits on what reaches a cloud model.","A few records are still made, none of them with the chat's title: a note that the chat exists (for monthly chat counts), cost records for helper-model calls and web searches made for it, and the anonymous run record kept for every reply (see \"Usage records, logs and error reports\")."]},
				],
			},
			{
				id: "uploads-and-the-knowledge-base",
				title: "Uploads and the Knowledge Base",
				blocks: [
					{"ul":["Files you upload, to a chat or to your Knowledge Base, are stored on our server in your account, together with the text read from them. The usual limit is 100 MB per file.","Text is read on our own hardware, including text in pictures and scanned pages. We use no outside reading or OCR service.","To find the right passages, AlfyAI makes search copies of your documents (embeddings) and ranks passages for each question. This also runs on our own hardware.","When a file is attached to a message, or AlfyAI finds it relevant in your Knowledge Base or project, its text goes to the model answering, which may be a cloud model.","A picture you attach goes as a picture only to a model the administrator has marked as able to see images, which may be a cloud model. AlfyAI shrinks it first (at most 1,600 pixels on the long side) and keeps your original unchanged. If a model on our own hardware can see images, it then writes a short description of the picture, which is saved and used in later turns instead of the picture. A cloud model never writes this description. A model that cannot see gets the text read from the picture instead.","If you upload the same file twice, AlfyAI keeps one copy.","Deleting a file removes the file, its text and its passages. Its search copy is removed later by routine maintenance. Unfinished uploads are deleted after six hours."]},
				],
			},
			{
				id: "things-alfyai-makes-for-you",
				title: "Things AlfyAI makes for you",
				blocks: [
					{"ul":["Documents, boards, slides and apps are saved in your account with their earlier versions, until you delete them.","Apps AlfyAI builds run in a locked-down frame. They cannot reach the internet, your cookies or the rest of AlfyAI.","Files AlfyAI produces, such as PDFs, documents and spreadsheets, are made in a sealed sandbox on our server with no network access.","Pictures and videos are made on our own hardware. We send the picture maker your description and any pictures you gave it to start from. The results are saved in your account. The picture maker's own working copies are deleted within about a day.","A filter on our own hardware checks every picture, and every frame of a video, for explicit content. It is on by default, and an administrator can turn it off for a person. Blocked results are never saved in your account.","For a video, a model on our own hardware may first turn your idea into a fuller description.","You can switch pictures and videos off in Settings. What was already made stays until you delete it.","Read aloud makes speech on our own hardware. AlfyAI sends it the words to read, sentence by sentence, and only words that are really in your reply, document or report. No audio and no text is saved or written to logs. Your own voices are only settings: a name, a base voice and five sliders. You never upload a recording, and AlfyAI never uses your microphone."]},
				],
			},
			{
				id: "memory",
				title: "Memory",
				blocks: [
					{"ul":["Memory helps AlfyAI remember useful things about you across chats: your preferences, plans, limits and project decisions. It can include personal subjects, such as health or family, when you write about them. Questions, quotes, made-up examples and one-off requests are not kept.","It learns from the messages you write, not from AlfyAI's replies, your files or your connected accounts. You can also add things yourself on the Memory page, or with \"/remember\" in a chat. When you import chats, or when your account moves to the current memory, you choose whether earlier chats are included.","Learning happens in the background on our own hardware. Our memory service runs on our server and uses only AI models on our own hardware. It cannot be pointed at an outside service.","When memory is on, relevant remembered information is added to each request in a chat, if the model runs on our own hardware or its provider is marked \"Keeps no data\". A cloud model without that mark answers without your memory, and AlfyAI tells you so once. The model can also look up your memory when it needs to, under the same rule.","Personal memory is used in all your chats. Project memory is used only inside its project.","On the Memory page you can search what is kept, add, edit and remove entries, and read an overview. The overview is written on our own hardware and is never sent to chats.","When you remove an entry, AlfyAI stops showing and using it at once, and no text of it is kept.","When you delete a chat, what memory learned from it is withdrawn.","Turning memory off in Settings (\"Learn from our chats\") stops learning, stops using memory in replies, and hides your entries. Messages still waiting to be learned are dropped. What is already kept stays until you clear it, so turning memory back on brings it back.","\"Clear memory\" (Settings › Data & privacy, with your password) deletes your memory, your uploaded documents, and the documents, boards, slides and apps AlfyAI made for you. Our memory service deletes its copy right after, or as soon as it is reachable again. Your chats, the files AlfyAI produced and your pictures stay.","AlfyAI also keeps a memory activity log: which documents you opened or refined, and similar events, with names and times but not your messages. Entries older than 90 days are deleted.","On accounts that still use the earlier memory system, memory also reads AlfyAI's replies, with an instruction to skip anything from connected accounts, and it learns from imported chats without asking first. Its model, too, runs only on our own hardware. The Memory page then shows \"Your new memory is being prepared\" instead of the entries, which you can read in your data download. Deleting a chat does not withdraw what that system learned from it, and \"Clear workspace\" does not clear it: \"Clear memory\" removes it completely, its reports included."]},
				],
			},
			{
				id: "ai-models-local-and-cloud",
				title: "AI models: local and cloud",
				blocks: [
					{"p":"You choose the model for each chat in the model picker. The Model guide beside it lists each provider with the country where it processes requests and a link to its privacy policy, where the administrator has added them. It also says whether each provider gets your memory and connected accounts."},
					{"ul":["Local models run on our own hardware (today a Qwen model). The request to the model stays on our infrastructure. Web search, connected accounts and error reports can still reach outside services, as described in this policy.","Cloud models are run by other companies. AlfyAI currently offers a Kimi model hosted by Fireworks AI and a model from DeepSeek, used directly through DeepSeek's API. If the Fireworks model cannot complete an eligible request, AlfyAI can retry it with DeepSeek. The global fallback is self-hosted.","An administrator marks a cloud provider \"Keeps no data\" only when its terms say it neither trains on nor keeps what it receives. The Model guide shows the result for each provider: \"Gets your memory and connected accounts\", or \"Doesn't get your memory or connected accounts\"."]},
					{"p":"If you choose a third-party cloud model, its provider receives what the model needs, each time it answers:"},
					{"ul":["your message and the chat so far (older parts may be summarised by our own model);","your display name, so the model can address you, but never your email address;","your personal instructions, and your local date, time and time zone;","the text of files you attach, or that AlfyAI finds relevant in your Knowledge Base or project;","pictures you attach, if the model is marked as able to see images;","the web search results used for the answer;","only if its provider is marked \"Keeps no data\": remembered information (when memory is on and the chat is not incognito), and data from your connected accounts, Google user data included, as a summary made by our own model while private processing is on, which is the default."]},
					{"p":"When a cloud model answers without your memory or connected accounts, AlfyAI says so once in the chat. The same rule holds when a request moves to another model after a failure: a provider without the mark never receives your memory or connected data."},
					{"p":"A provider does not receive your password, your cookies, your email address or your account number. AlfyAI sends no identifier for you apart from your display name."},
					{"ul":["What you type or attach is yours to send, so AlfyAI does not hold it back from a model you choose. Each cloud provider handles requests under its own terms.","Background helper jobs run only on models on our own hardware: chat titles, summaries of long and imported chats, memory, private processing, and the stored descriptions of pictures and videos. A cloud model that looked at a picture never writes its stored description.","Administrators decide which providers and models are offered, which providers are marked \"Keeps no data\", which models can see images, and which model takes over when one fails. Provider keys are stored encrypted."]},
				],
			},
			{
				id: "web-search-research-and-maps",
				title: "Web search, research and maps",
				blocks: [
					{"ul":["Web search, reading web pages and picture search go through Parallel Web Systems. It receives search terms and a short research goal that the model writes from your chat, the addresses of pages to read, and picture search terms. It does not receive your name, your email address or your whole chat, but search terms come from your chat, so they can contain details from it. Requests come from our server, with AlfyAI's own key.","Searches happen when the model decides one is needed, when you press the web search button, and when an Atlas report or a check of an app AlfyAI built needs facts. If your newest message contains links (up to five), AlfyAI reads those pages before the model answers. Refreshing a web block on a board also reads its page.","Atlas researches a question in several rounds, with many searches and page reads through Parallel. The report, its sources and the evidence it gathered are saved with your chat until you delete it.","To show a website's icon, our server asks the website itself. If that fails, it asks DuckDuckGo's icon service, which receives only the website's name. Pictures from search results are fetched by our server from their publishers and shown to you as small copies. These sites see our server, not you.","AlfyAI fetches an address on its own only when it comes from your own messages or from a tool's result, such as a search, never from an address a model wrote.","Pictures used in a report are fetched once, when the report is made. Opening a finished report contacts no one.","Maps and routes: AlfyAI finds places and works out routes on our own servers, using OpenStreetMap data. Map images come from OpenStreetMap's tile servers through our server, so those servers see which part of the map is shown, not who asked. Map images are kept on our server for up to 30 days.","Search results are kept in the server's memory for 30 minutes, so a repeated question does not search again. Website icons are kept in memory for up to 7 days.","Notifications: you can ask to be told when an Atlas report is ready, with the bell beside Atlas. Your browser then gives AlfyAI a push address, which we store with your browser's name and version. When the report is ready, AlfyAI sends \"Atlas complete\" and the report's title through your browser maker's push service (for example Google, Mozilla or Apple). The message is encrypted, so the push service cannot read it. To stop, block notifications for AlfyAI in your browser. AlfyAI then forgets the push address the next time it tries to use it."]},
				],
			},
			{
				id: "connections-to-your-other-accounts",
				title: "Connections to your other accounts",
				blocks: [
					{"label":"How connections work:"},
					{"ul":["Connecting accounts is optional. You choose which accounts to connect, and which parts of each one AlfyAI may use.","AlfyAI uses a connection only in your chats: when it is switched on for that chat, or set to \"Use it without asking\", and your message needs it. It does not copy your accounts into its own storage (apart from the Bosch ride summaries described below) and does not sync them in the background. It reads what a question needs, when it is asked. Connections also work in incognito chats.","Connected data reaches a cloud model only if its provider is marked \"Keeps no data\". With any other cloud model, AlfyAI answers without your accounts and says so once.","If your calendar or mail is switched on for a chat and your message seems to be about your day or your mail, AlfyAI also looks at your next 48 hours of events (up to 10) and up to 5 unread messages (sender and subject), and adds them to that one request, under the same rules. Nothing of this is saved, apart from what ends up in the chat.","AlfyAI never changes a connected account on its own. Changes are off for each connection until you allow them. Even then, AlfyAI only proposes a change, such as an email to send or an event to create, and nothing happens until you explicitly review and confirm that specific change. A proposal you do not confirm within 30 minutes expires and is deleted. A proposal you confirm or cancel stays with the chat.","Private processing (\"Keep connected data on AlfyAI's own model\", in Settings › Connections) is on unless you turn it off. While it is on and you use a cloud model, a model on AlfyAI's own server, not on your device, reads what your accounts return, and the cloud model receives only a summary. Some details still pass in full, such as file names, event times, places and repository names. If no summary can be made, the cloud model gets nothing from that account.","If you turn private processing off, a cloud model marked \"Keeps no data\" receives what your accounts return: for example event details, mail text, file contents, contact details, tasks, locations and ride data, and photo thumbnails if it can see images. Before connected data first goes to a third-party cloud model, AlfyAI shows a one-time warning, so you can continue or keep it on AlfyAI's own model.","For each connection we store the account name or email address, the server address you entered, the permissions granted, your settings for it, and when it was last used. Passwords, tokens and keys are encrypted at rest (AES-GCM) and used only to sign in to that service for you. What a connection returns appears in the chat: in the answer and in a short summary of each result.","Administrators see only how many connections of each kind exist, not your accounts or their data."]},
					{"label":"When you disconnect:"},
					{"ul":["AlfyAI deletes what it stored for that connection, including its passwords and tokens, and withdraws its access at the service where the service allows it.","Google: AlfyAI revokes its access at Google.","GitHub: AlfyAI revokes the token you gave it, and GitHub tells you it was revoked. A token for another GitHub server, such as your company's own, you delete there yourself.","Nextcloud: AlfyAI deletes the app password it created on your Nextcloud.","Microsoft and Apple give apps no way to do this. The confirmation says so and points you to where you remove AlfyAI's access yourself: your Microsoft account's app permissions, and your Apple Account's app-specific passwords.","For the other services, you can remove AlfyAI's access in that service's own settings, for example the API keys named \"AlfyAI\" on your Immich server.","If a service does not confirm the revocation, AlfyAI still deletes its own copy and tells you. Nothing else is deleted at the service. Chats and proposals that used the connection stay until you delete them."]},
					{"label":"What each kind of connection does:"},
					{"ul":["Google: see \"Google user data\".","Microsoft (Outlook, OneDrive and, for work or school accounts, Teams): reads your mail, calendar, contacts and OneDrive files, and Teams chats, channel messages and channel files. Changes need separate permission: sending, drafting, deleting and flagging mail; creating and changing events; uploading, moving and deleting files and making view links; sending Teams messages and reactions.","Apple iCloud: reads your calendar, contacts and iCloud Mail. It can create and change events, and send, delete and flag mail, after you confirm. It uses an app-specific password you create at Apple.","Other email (any mailbox with IMAP): reads and searches your mail (message text up to 20,000 characters, attachment names and sizes only). It can send, move to trash and flag mail after you confirm. Your mail password is stored encrypted.","CalDAV (a calendar server you name): reads calendars, tasks and contacts. Read only.","Nextcloud: reads and searches your files and shows previews. It can upload, move and delete files, create folders and make share links, after you confirm. AlfyAI signs in with an app password it creates for itself.","Immich: searches your photos by content, date, place and person, and shows albums and thumbnails. With a separate key from you, it can add photos to an album called \"AlfyAI\". It never changes or deletes your photos.","Plex: reads your watch history, libraries, what you are watching and your playlists. Read only. You sign in through plex.tv.","OwnTracks: if this installation runs a location recorder, the administrator assigns your OwnTracks user to your account. When you connect, you see and can pick only your own devices, and a device can belong to one account only. AlfyAI then reads that device's last position, its recent history (by default the last 7 days), places and distances. Your phone sends its location to the recorder, not to AlfyAI. If you save a home position for distance questions, we store it with the connection.","Bosch eBike Flow: reads your bikes and ride summaries. Ride details, fitness data and GPS routes need separate permission. Read only. You sign in through Bosch, or run a small helper on your own computer. Your ride summaries are kept with the connection, encrypted, so AlfyAI can answer quickly. This connection starts with \"Use it without asking\" on; you can turn it off.","GitHub: reads repositories, files, issues, pull requests, commits and build results. Read only. Your access token is stored encrypted."]},
					{"p":"Each connection contacts only that service's own servers, or the server address you entered."},
				],
			},
			{
				id: "google-user-data",
				title: "Google user data",
				blocks: [
					{"p":"When you connect a Google account, the permissions you grant determine which services AlfyAI can access. You choose the services when you connect. Calendar and Contacts are preselected, and you can untick any of them."},
					{"label":"What AlfyAI accesses:"},
					{"ul":["Your Google account's email address (openid, userinfo.email), so you can see which account is connected.","Google Calendar (calendar.readonly): your calendars, events (title, time, place, link) and free or busy times. Where calendar editing is offered, it needs a separate permission (calendar.events), and AlfyAI creates, changes or deletes an event only after you confirm that change.","Google Contacts (contacts.readonly): finds people you mention, with their names, email addresses, phone numbers and organisations. Read only.","Google Tasks (tasks.readonly, or tasks if you allow changes): your task lists and open tasks. If you allow changes, it can create, update, complete or delete a task after you confirm.","Gmail (gmail.readonly, or gmail.modify if you allow changes), offered to a small group while we test it: your labels, message lists (sender, subject, date and a short preview), messages (text up to 10,000 characters; attachment names and sizes, never their contents) and threads. If you allow changes, it can send, draft, move to trash, flag and label mail, each only after you confirm.","Google Drive (drive.readonly, or drive if you allow changes), offered to a small group while we test it: lists and searches your files, and reads Docs, Slides and the first sheet of a spreadsheet as text (up to 25 MB). If you allow changes, it can upload, move, move to trash, create folders and make a view link for anyone with the link, each only after you confirm."]},
					{"label":"How AlfyAI uses it:"},
					{"ul":["Only to show and answer questions about your calendar, contacts, tasks, mail and files in your chats, including the look at upcoming events and unread mail described in \"Connections to your other accounts\", and to make the changes you confirm.","Not for memory: memory learns only from what you type, and the earlier memory system is told to skip anything from connected accounts. Not for ads, profiling or anything else. Activity records note only that a Google tool ran, whether it worked, how long it took and with which model."]},
					{"label":"How it is stored:"},
					{"ul":["We store your Google account's email address, the permissions granted and your access tokens. The tokens are encrypted at rest (AES-GCM).","We keep no stored copy of your mail, files, events, contacts or tasks. AlfyAI reads them from Google when a question needs them (a look at your upcoming events and unread mail is held in the server's memory for 3 minutes). What you asked about appears in the chat itself: in the answer, in a short summary of each result, and in any change AlfyAI proposed (an email or event, for example). A proposal you do not confirm expires after 30 minutes and is deleted. The rest stays until you delete the chat, clear your workspace or delete your account."]},
					{"label":"Who receives it:"},
					{"ul":["The AI model that writes your answer: a model on our own hardware, or a cloud model whose provider is marked \"Keeps no data\". While private processing is on, which is the default, even that cloud model receives only a summary made by our own model.","Other cloud models never receive your Google data.","Google, for the requests AlfyAI makes for you.","No one else. Administrators cannot see your Google data in AlfyAI."]},
					{"label":"Limited Use:"},
					{"p":"Google’s API Services User Data Policy and its Limited Use requirements apply to both data received from Google Workspace APIs and information derived from it. AlfyAI uses that data to provide the connected features you use. We do not sell it, use it for advertising, or use it ourselves to train or improve generalized AI models. The sections on AI models and connections explain when a provider can receive data or a summary."},
					{"p":"AlfyAI's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements. In particular:"},
					{"ul":["We use Google data only to provide and improve the features you use in AlfyAI.","We transfer it only as needed to provide those features (for example to the AI model you chose, to write your answer), to keep AlfyAI secure, or to comply with the law.","We do not use or transfer it for advertising, including personalised or interest-based advertising.","We do not sell it, and we do not use it to decide creditworthiness or for lending.","We do not use it to train or improve generalized AI or machine-learning models. We send it only to cloud model providers marked \"Keeps no data\", whose terms say they neither train on nor keep what they receive.","No person reads your Google data unless you ask us to about a specific item, it is needed for security (such as investigating abuse), or the law requires it."]},
					{"label":"Removing access:"},
					{"ul":["Remove the connection in Settings › Connections. AlfyAI then revokes its access at Google and deletes the stored tokens and settings.","If Google does not confirm the revocation, AlfyAI still deletes its copy and tells you. You can always check, or remove AlfyAI yourself, in your Google Account's security settings, under third-party apps and services.","Details already included in saved chats can remain until you delete them. Deleting the chat, clearing your workspace or deleting your account removes them."]},
				],
			},
			{
				id: "usage-records-logs-and-error-reports",
				title: "Usage records, logs and error reports",
				blocks: [
					{"label":"Usage and cost records:"},
					{"ul":["For each reply and each background model call, AlfyAI records which model and provider was used, how many tokens, how long it took, what it cost, the chat it belonged to (with its title) and the month. Web searches and picture searches are counted the same way.","When a chat is deleted, on its own or by clearing your workspace, its title is removed from these records. Incognito chats leave no title in them.","AlfyAI also records activity without content: which tools ran and whether they worked, which commands and skills you used, when you clicked a suggested follow-up or asked for a new answer, and which announcements and guided tours you have seen.","You can see your own usage in Settings. Administrators see totals per person (messages, chats, tokens, cost, most-used model), not chat titles or content.","These records are deleted when your account is deleted.","AlfyAI also keeps an anonymous record of every model run, with no link to you or the chat: which model, how long it took, how many tokens, what it cost and whether it worked. It stays after your account is deleted."]},
					{"label":"Server logs:"},
					{"ul":["Our server writes technical logs: times, ids, errors and counts. We keep chat text out of them, but some lines include short previews, such as a new chat's title. Our web server's own logs may also hold the IP address and time of each request. We keep these logs for up to 30 days."]},
					{"label":"Error reports (Sentry):"},
					{"ul":["When something breaks, AlfyAI sends an error report to Sentry, an error-monitoring service. A report carries your account id only, never your email address or name, with technical details such as the error and the page address. No session replays are recorded.","AlfyAI also sends Sentry timing data for a sample of page loads.","Sentry, Inc. is based in the United States, and error reports may be stored there. Sentry deletes them when its retention period ends, under its own privacy policy."]},
				],
			},
			{
				id: "who-else-sees-your-data",
				title: "Who else sees your data",
				blocks: [
					{"label":"People:"},
					{"ul":["Other members cannot see your chats, files, memory, settings or connected accounts.","Administrators run AlfyAI. In the app they can create and delete accounts, change roles, end your sessions, reset your two-step sign-in, turn the picture filter off for you, assign your OwnTracks user, and set up models and providers (including which providers keep no data), skills and announcements. They see your name, email address, role, when you were last active, how many sessions you have, whether two-step sign-in is on, and the usage totals above. The app gives them no way to read your chats, files, memory or connected data.","The people who operate the server can technically reach everything stored on it. We look at stored data only to keep AlfyAI working and secure, to answer a request you make, or when the law requires it."]},
					{"label":"Outside services:"},
					{"ul":["Cloud AI model providers you choose (today Fireworks AI and DeepSeek): what a reply needs; your memory and connected accounts only if the provider is marked \"Keeps no data\" (see \"AI models: local and cloud\").","Parallel Web Systems: search terms, research goals, page addresses and picture search terms.","Websites and picture publishers: requests from our server for pages, icons and pictures from your results.","DuckDuckGo: the name of a website whose icon we could not get from the site itself.","OpenStreetMap's tile servers: which part of a map is shown.","Your browser maker's push service: an encrypted Atlas notice, if you turned notifications on.","Sentry: error reports, with your account id only.","The accounts you connect: the requests needed to read what you ask about, to make the changes you confirm, and to withdraw AlfyAI's access when you disconnect. This happens with local and cloud models alike."]},
					{"p":"We do not sell your data, share it for advertising, or give it to data brokers. We do not use your chats to train AI models."},
				],
			},
			{
				id: "how-long-we-keep-your-data",
				title: "How long we keep your data",
				blocks: [
					{"p":"Saved chats, files and remembered information remain available while your account is active. Nothing you create expires on its own; it stays until you delete it:"},
					{"ul":["Account details and settings: until your account is deleted.","Chats (incognito ones too), projects, files, documents, pictures, videos and reports: until you delete them, clear your workspace or delete your account.","Drafts: until you send or delete the text.","Memory: until you remove an entry, clear your memory or delete your account. A removed entry keeps no text. The memory activity log keeps 90 days.","Connections: until you disconnect. A proposal you do not confirm expires after 30 minutes and is then deleted; proposals you confirm or cancel stay with their chat.","Sessions: 2.5 or 17 days. The two-step sign-in cookie: five minutes.","Usage and cost records: until your account is deleted, and a deleted chat's title is removed from them. Anonymous run records: kept.","Server logs and error reports: see \"Usage records, logs and error reports\".","Short-lived copies: search results for 30 minutes and calendar and mail look-ups for 3 minutes, in the server's memory; website icons for up to 7 days; map images for up to 30 days; unfinished uploads for 6 hours; the picture maker's working copies for about a day.","Backups: see \"Backups and restores\".","Words you delete leave the search index the next time it is tidied, which happens at every update of AlfyAI. Search copies of deleted files are removed by routine maintenance.","A cloud provider's or connected service's handling of requests it received is governed by its own terms."]},
				],
			},
			{
				id: "backups-and-restores",
				title: "Backups and restores",
				blocks: [
					{"ul":["Before every update of AlfyAI, we copy the database, which holds your chats, settings and encrypted credentials. The copy stays on the same server, readable only by AlfyAI's own server account. We keep the newest seven copies.","Something you delete can remain in a backup until that backup is replaced.","We restore a backup only to recover from a failure. After a restore, memory stays unavailable until the removals and deletions made since that backup have been applied again."]},
				],
			},
			{
				id: "your-controls-and-rights",
				title: "Your controls and rights",
				blocks: [
					{"p":"These controls are in Settings and work without asking anyone. We offer them to everyone, wherever you live."},
					{"ul":["\"Download my data\", the Account Data Archive (Settings › Data & privacy, with your password): a ZIP made on the spot, with a page that opens in your browser. It holds your profile and settings, projects, all chats (incognito ones too), memory, skills and notes, read-aloud voices, a usage summary, the files you uploaded, files AlfyAI generated, readable copies of your documents, the pictures AlfyAI made for you, and the list of your connections (without their passwords, tokens or keys). It does not hold passwords, sessions, two-step secrets, server logs, the hidden instructions sent to models, the model's reasoning, raw tool data, search copies or proposed changes. It is made for reading, not for importing elsewhere.","Delete single items: chats, files, documents, memory entries, connections.","\"Clear memory\" (with your password): deletes your memory, your uploaded documents, and the documents, boards, slides and apps AlfyAI made. Your chats, produced files, pictures and account stay.","\"Clear workspace\" (with your password): deletes your chats, files, knowledge, memory, the things AlfyAI made and your drafts, turns off notifications, and signs you out everywhere. Your login, settings, profile picture, connections and usage records stay, without the titles of the deleted chats.","\"Delete account\", account erasure (with your password): stops any work still running for you, then deletes your account and everything in it, usage records included. Only anonymous records remain: one per model run, with no link to you or your chats, used for anonymous aggregate usage and cost totals. If you are an administrator, announcements, shared skills and model settings you set up stay for everyone else, without your name. The last administrator cannot delete their own account. An administrator can also delete an account, with the same result.","Everyday choices: turn memory off, use incognito chats, choose models that run on our own hardware, keep private processing on, turn off pictures and videos, and block notifications in your browser.","Corrections: change your name, email address and password in Settings. For anything else, or to ask what we hold about you, write to levente@alfydesign.com.","If data protection law gives you rights (for example in the EU or the UK), you can ask to see, correct, delete or move your data, and to restrict or object to how we use it. You can also complain to the Hungarian National Authority for Data Protection and Freedom of Information (NAIH, naih.hu). We process your data on these legal bases: to provide the service you use (your account, your chats and what you ask AlfyAI to do); your consent, for the optional connections and features you turn on; and our legitimate interest in keeping AlfyAI secure and working (security records, logs and error reports)."]},
				],
			},
			{
				id: "security",
				title: "Security",
				blocks: [
					{"ul":["Passwords are stored as bcrypt hashes. Sessions use random tokens, stored only as hashes, in cookies that page scripts cannot read and that travel only over HTTPS.","Two-step sign-in with an authenticator app is available, with one-time backup codes.","Password guessing is slowed with growing waits, without locking you out.","Changing your email address or password, downloading your data, clearing data and deleting your account all ask for your password again, and share one limit on wrong tries.","Connected-account passwords, tokens and keys, the two-step secret, and model provider keys are encrypted at rest with AES-GCM, using 256-bit keys made from a secret held only on the server.","Every request is checked against your account, so you reach only your own data.","Files AlfyAI produces and apps it builds run with no network access.","When our server fetches a picture or website icon for you, it reaches only public addresses over HTTPS and never sends your cookies.","Your chats, files and memory are stored in our databases on the server without a separate layer of encryption.","No online service can guarantee absolute security. Please use a strong, unique password, and turn on two-step sign-in."]},
				],
			},
			{
				id: "children",
				title: "Children",
				blocks: [
					{"p":"AlfyAI is not directed to children, and we do not knowingly collect personal data from them. Accounts are created only by an administrator. If you believe a child has been using AlfyAI, contact us and we will delete the account and its data."},
				],
			},
			{
				id: "changes-to-this-policy",
				title: "Changes to this policy",
				blocks: [
					{"p":"We may update this policy as AlfyAI's features evolve. Changes are reflected in the \"Last updated\" date above, and the current version is always available at this page. If a change meaningfully reduces your privacy, we will announce it in the app before it takes effect."},
				],
			},
			{
				id: "contact-us",
				title: "Contact us",
				blocks: [
					{"p":"AlfyAI is a small, independently operated service, run by the person or business named in \"About this policy\". This policy is written to describe plainly and accurately what actually happens to your data, rather than as formal legal boilerplate. Questions, requests or complaints about this policy or your data can be sent to levente@alfydesign.com. A person reads and answers every message."},
				],
			},
		],
	};

	/* ---- Where it went: today's piece -> its 3.0 home. kind: changed | moved | removed | new ---- */
	var MAP = [
		{ today: "The login card: 448px, a border, a shadow and 8px corners", where: "No card. The page ground, the gold mark, a serif “Sign in”, one muted line (“Welcome back.”), like the drawn “AlfyAI is updating” page.", kind: "changed" },
		{ today: "A tinted-outline “Sign in” button and 6px fields with a shadow; the button ships disabled until the page has loaded", where: "The Soft kit's solid clay button and soft fields: 44px high on a phone, 16px text so iOS does not zoom.", kind: "changed" },
		{ today: "The password eye: 14px, with no padding, not in the Tab order (built twice, here and in Settings)", where: "A real 44px button you can reach with Tab, the kit's one eye.", kind: "changed" },
		{ today: "“Invalid email or password”, English only, in an outlined line", where: "“Wrong email or password.” in a kit notice under the fields, with a key in both languages.", kind: "changed" },
		{ today: "The yellow line on the card: “Your session has expired. Sign in again to pick up where you left off.”", where: "“Your session ended. Sign in again to pick up where you left off.” in a warning notice under the fields.", kind: "changed" },
		{ today: "“Too many failed sign-in attempts. Please wait a moment and try again.” while the server waits up to 8 seconds", where: "“Too many tries. Wait {n} seconds, then try again.”, counting down from the server's Retry-After.", kind: "changed" },
		{ today: "A deploy's Apache 503 page, or the browser's own “Failed to fetch”, shown as text on the card", where: "“AlfyAI is restarting. Try again in a minute.”", kind: "new" },
		{ today: "The code step: a 15.2px field, Verify, and two links about 28px high; a pasted “123 456” is likely cut to five digits", where: "One large code field that sends itself on the sixth digit and takes “123 456”; “Use a backup code instead” and “Back to sign in” are 44px text buttons. The backup step is the same.", kind: "changed" },
		{ today: "“That code didn't work. {n} tries left.” in an outlined line", where: "The same words, in a notice under the field; the digits clear and the caret goes back.", kind: "changed" },
		{ today: "No way out of the card: no Forgot password, About, Privacy or language", where: "“Forgot your password? Ask your admin.”, the foot (About, Privacy) and the language switch.", kind: "new" },
		{ today: "A signed-out deep link always ends on Home", where: "After sign-in you land on the address you came for (a same-site path only).", kind: "new" },
		{ today: "English on every hard load, even right after a Hungarian reader's session ends", where: "English stays the default. The English | Magyar switch saves your choice in a cookie on this device, outside the account, and the page uses it before sign-in. No guess from the browser's language.", kind: "changed" },
		{ today: "“Page not found”, “404” and Go home on a bare card: no sidebar, a red triangle", where: "The kit's empty state in the main column, with the sidebar exactly as it was (the error never opens or closes it): “This page doesn't exist”, one line, Go home. No number on screen.", kind: "changed" },
		{ today: "“Something went wrong”, a status number, and “Try reloading” with no Reload button", where: "“Something went wrong” · “Reload the page. If it keeps happening, tell your admin.” · Reload · Go home.", kind: "changed" },
		{ today: "An unknown chat, a chat that fails to load, or someone else's project: a silent jump to Home", where: "“This chat doesn't exist” · “It may have been deleted.” · Go home (a project says the same).", kind: "new" },
		{ today: "SvelteKit's bare fallback when the server itself fails: “500 / Internal Error”, a system font, no mark", where: "A static src/error.html in the family: the mark, “Something went wrong”, Reload. It has no server, so it is the one page that follows the browser's language.", kind: "new" },
		{ today: "/about: three wordmark styles, an outlined “Sign in →”, a black “Open AlfyAI →”, its own 100svh scroller", where: "The family bar with a Soft “Sign in”, a Soft solid “Open AlfyAI”, normal page scrolling.", kind: "changed" },
		{ today: "/about: the example chat reads as a real conversation to a screen reader; its words sit in the page file", where: "Drawn with the kit's chat pieces and marked “Example”; the words move into the i18n files (English and Hungarian, with the parity test).", kind: "changed" },
		{ today: "/about: “Privacy policy” links drop ?lang, so a Hungarian reader lands on the English policy", where: "Every link on the public pages keeps the language.", kind: "changed" },
		{ today: "/privacy: a sans “Privacy Policy”, the header at the page's left edge while the text is centred, one muted footer link", where: "A serif “Privacy policy”; the family bar and foot share the column's edge.", kind: "changed" },
		{ today: "/privacy: thirteen sections in one scroll (2907px on desktop, 5508px on a phone), no contents, no anchors", where: "The revised policy: twenty-two sections with the kit's section index (a list on the left; on a phone the current section opens the list as a sheet) and an anchor on every section.", kind: "new" },
		{ today: "/privacy: bullets typed as “• ” lines in one paragraph", where: "Real lists, in the revised policy.", kind: "changed" },
		{ today: "/privacy: a short policy that says less than the app does (nothing on cookies, uploads, memory, web search, most connections, usage records or backups)", where: "The revised, much longer policy for 3.0, 22 sections, with the owner's answers filled in.", kind: "changed" },
		{ today: "Four title patterns: “Sign in”, “Page not found”, “About AlfyAI — AlfyAI”, “Privacy Policy — AlfyAI”", where: "One pattern, “{page} — AlfyAI” (a small call of mine). An error's title may carry its status; nothing on screen does.", kind: "changed" },
		{ today: "Four pages with their own padding and no safe-area inset, though the page asks for viewport-fit=cover", where: "One column with safe-area padding for the notch and the home bar, and an h1 and a <main> on every page.", kind: "changed" },
	];

	/* the server changes this needs, plainly (the 3.0 deck says no new back-end: these are small) */
	var SERVER = [
		"Language before sign-in: English by default; the English | Magyar switch saves the choice in a cookie on this device, outside the account, and the root layout's server render uses it, instead of resetting to English on every hard load. No guess from the browser's language.",
		"Return to the address you came for: the gate adds ?next= (a same-site path only) and sign-in goes there.",
		"The sign-in error carries a code that the page turns into words, so “Wrong email or password.” exists in both languages.",
		"An unknown chat or project shows the not-found state instead of redirecting Home.",
		"A new static src/error.html: a file, no code.",
	];

	/* the owner's decisions of 2 December 2026, one line each (their answers to the four questions) */
	var DECISIONS = [
		{ topic: "signin", q: "English is the default before sign-in. The English | Magyar switch stays and your choice is remembered on this device (a cookie), outside your account. There is no guess from the browser's language." },
		{ topic: "signin", q: "After sign-in you land on the address you came for, as drawn (a same-site path only)." },
		{ topic: "errors", q: "An error keeps the sidebar exactly as it was and never opens or closes it. Closed looks better here, but one that was already open stays open." },
		{ topic: "errors", q: "An unknown chat or project says so instead of jumping Home." },
		{ topic: "errors", q: "The static fallback has no server, so it is the one page that still follows the browser's language." },
		{ topic: "privacy", q: "Privacy keeps its section index (a list on the left, a sheet on a phone). The policy is revised and made much longer so the index makes sense there: the 22 sections on this page are the revised policy, with every blank the owner had to fill now filled in." },
	];

	return { FAMILY: FAMILY, SIGNIN: SIGNIN, ERRORS: ERRORS, ABOUT: ABOUT, PRIVACY: PRIVACY, MAP: MAP, SERVER: SERVER, DECISIONS: DECISIONS };
})();
