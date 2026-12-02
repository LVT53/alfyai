# Privacy Policy

Last updated: (the day this version ships)

AlfyAI ("we", "us") is a private AI assistant. This policy explains, in plain words, what AlfyAI keeps about you, what it sends to other services and why, who can see it, how long it stays, and what you can do about it. It describes what the app actually does. Privacy questions are welcome at levente@alfydesign.com.

## About this policy

- AlfyAI is run for a small, invited group of people (family and friends). There is no public sign-up: an administrator creates every account.
- AlfyAI is not a company. It is an independent project, run by one person, who is responsible for it and for your data (the data controller). When this policy says "we", it means that person.
- AlfyAI runs on our own server in Hungary. Your chats, files, memory and settings are stored there.
- Some features send data to outside services: a cloud AI model you pick, web search, an account you connect, error reports. This policy names each one and says what it receives. We keep that to what each feature needs: your memory and connected accounts reach a cloud model only if its provider keeps no data, and background jobs never leave our own hardware.
- This policy covers the AlfyAI app and its public pages (sign-in, About and this page). A service you connect, or a cloud model provider you choose, also handles what it receives under its own privacy policy.

## At a glance

- Your chats, files, memory and settings are stored on our server, in your account only. Other members cannot see them.
- You choose the AI model for each chat. A model on our own hardware keeps the request with us. A cloud model gets your messages, what you attach and your display name, but never your email address.
- Your memory and your connected accounts go to a cloud model only if its provider is marked "Keeps no data": its terms say it neither trains on nor keeps what it receives. Even then, connected data goes as a summary made by our own model, unless you turn that off.
- Memory learns from what you write, so replies fit you. You can see, change and remove what it keeps, turn it off, or use incognito chats.
- Connecting your other accounts (Google, Microsoft, Apple and others) is optional. AlfyAI reads them only for your chats, changes nothing without your click, and withdraws its access when you disconnect, where the service allows it.
- Web search runs through Parallel Web Systems. Error reports go to Sentry, with your account id only.
- We do not sell your data, show you ads, or use your chats to train AI models.
- You can download all your data, clear parts of it, or delete your account yourself, in Settings.

## Your account and signing in

What we keep about your account:

- Your name, email address and role (member or administrator). An administrator creates your account and sets your first password. You can change your name, email address and password in Settings.
- Your password, stored only as a bcrypt hash. We never store the password itself, and we cannot read it.
- Two-step sign-in, if you turn it on: the secret your authenticator app uses, stored encrypted, and your backup codes, stored only as keyed hashes. Each backup code works once.
- Your sessions. When you sign in, we make a random token. Your browser keeps it in a cookie, and we store only a hash of it. A session lasts 2.5 days, or 17 days if you tick "Remember me". Signing out ends it, and expired sessions are deleted automatically within minutes.
- Your settings: language, theme, default model, the language of chat titles, your time zone (your browser detects it, and you can change it), your personal instructions (text you write for every chat), your read-aloud voices and speed, and your choices for memory, pictures and videos, "Send with Enter" and connected data.
- If this installation uses OwnTracks, the OwnTracks user the administrator assigned to you.
- A profile picture, if you add one.
- When you were last active, updated at most every five minutes.

What we do not keep:

- Failed sign-ins are counted only in the server's memory, for 15 minutes, to slow down password guessing. After too many, each new try waits a few seconds first, but you are never locked out. The counts are never stored.
- The app does not store your IP address or device details with your account. The one exception is browser notifications, described in "Web search, research and maps".

## Cookies and browser storage

AlfyAI sets three cookies. None is for advertising, analytics or tracking, and there are no third-party cookies.

- `session` keeps you signed in. Page scripts cannot read it, it is sent only over HTTPS, and other sites cannot use it in the background. It lasts 2.5 days, or 17 days with "Remember me".
- `signin_attempt` exists only between your password and your code during two-step sign-in. Page scripts cannot read it, it goes only to the sign-in addresses, and it lasts five minutes.
- A language cookie remembers on this device the language you picked, English or Magyar, so pages show it even when you are signed out. Before you sign in, English is the default. The English | Magyar switch on the public pages and your language setting in the app both write it, and the app refreshes it from your account each time it loads. It holds only the language and is not part of your account.

Your browser also keeps a few things on your device, so pages look right as they load. They stay until you clear the site's data in your browser:

- In local storage: your theme, language, the model and thinking level you picked, the time zone your browser detected, the sidebar and panel layout, which connections you switched off in a chat, and whether you have seen a tip.
- In session storage, only while the tab is open: text you started typing on the home page, and where you had scrolled.

AlfyAI's pages load no scripts, fonts or pictures from other sites. Our fonts are served by AlfyAI itself. If error reporting is on, your browser sends error reports to Sentry (see "Usage records, logs and error reports").

## Chats and projects

- Each chat is saved in your account: your messages, the replies, the model's reasoning when it shows one, the tools it used with a short summary of each result (at most 1,500 characters), the sources it cited, and your attachments.
- A model on our own hardware writes a short title for each chat from its first exchange. In long chats, it may also summarise the older parts so the chat still fits. These summaries are saved with the chat.
- Text you typed in a chat but did not send is saved on our server as a draft, so it survives a reload. It is cleared when you send it.
- Projects group chats and files. A project's memory stays inside that project.
- AlfyAI keeps a search index of your chats and documents so you can search them. Only you can search your own.
- When AlfyAI asks you a question in a chat, the question and your answer are saved with the chat.
- AlfyAI has no way to share a chat with other members or with the public.
- You can import chats from a ChatGPT export. You pick which conversations to import. AlfyAI reads the export on our server, keeps only the chats you picked, and does not keep the ZIP file. A model on our own hardware writes a short summary of each imported chat.
- Deleting a chat removes its messages, the files and other things made in it that are not used anywhere else, its research reports, and what memory learned from it. Usage records stay, without the chat's title (see "Usage records, logs and error reports").

## Incognito chats

- You choose incognito when you start a chat, before the first message. It then stays on for that chat. It cannot be turned off, so nothing from it can be learned later.
- Memory does not learn from an incognito chat, and remembered information is not added to it. "/remember" does not work there.
- It is "saved-but-untracked". It is saved like any chat: it appears in your chat list and search, it is included in your data download, and you can delete it. But its replies are left out of usage and cost statistics, tool activity and memory activity records, apart from the few records below.
- The model you pick still receives it, as in any chat, and that may be a cloud model. Web search, connected accounts and other tools work as usual, with the same limits on what reaches a cloud model.
- A few records are still made, none of them with the chat's title: a note that the chat exists (for monthly chat counts), cost records for helper-model calls and web searches made for it, and the anonymous run record kept for every reply (see "Usage records, logs and error reports").

## Uploads and the Knowledge Base

- Files you upload, to a chat or to your Knowledge Base, are stored on our server in your account, together with the text read from them. The usual limit is 100 MB per file.
- Text is read on our own hardware, including text in pictures and scanned pages. We use no outside reading or OCR service.
- To find the right passages, AlfyAI makes search copies of your documents (embeddings) and ranks passages for each question. This also runs on our own hardware.
- When a file is attached to a message, or AlfyAI finds it relevant in your Knowledge Base or project, its text goes to the model answering, which may be a cloud model.
- A picture you attach goes as a picture only to a model the administrator has marked as able to see images, which may be a cloud model. AlfyAI shrinks it first (at most 1,600 pixels on the long side) and keeps your original unchanged. If a model on our own hardware can see images, it then writes a short description of the picture, which is saved and used in later turns instead of the picture. A cloud model never writes this description. A model that cannot see gets the text read from the picture instead.
- If you upload the same file twice, AlfyAI keeps one copy.
- Deleting a file removes the file, its text and its passages. Its search copy is removed later by routine maintenance. Unfinished uploads are deleted after six hours.

## Things AlfyAI makes for you

- Documents, boards, slides and apps are saved in your account with their earlier versions, until you delete them.
- Apps AlfyAI builds run in a locked-down frame. They cannot reach the internet, your cookies or the rest of AlfyAI.
- Files AlfyAI produces, such as PDFs, documents and spreadsheets, are made in a sealed sandbox on our server with no network access.
- Pictures and videos are made on our own hardware. We send the picture maker your description and any pictures you gave it to start from. The results are saved in your account. The picture maker's own working copies are deleted within about a day.
- A filter on our own hardware checks every picture, and every frame of a video, for explicit content. It is on by default, and an administrator can turn it off for a person. Blocked results are never saved in your account.
- For a video, a model on our own hardware may first turn your idea into a fuller description.
- You can switch pictures and videos off in Settings. What was already made stays until you delete it.
- Read aloud makes speech on our own hardware. AlfyAI sends it the words to read, sentence by sentence, and only words that are really in your reply, document or report. No audio and no text is saved or written to logs. Your own voices are only settings: a name, a base voice and five sliders. You never upload a recording, and AlfyAI never uses your microphone.

## Memory

- Memory helps AlfyAI remember useful things about you across chats: your preferences, plans, limits and project decisions. It can include personal subjects, such as health or family, when you write about them. Questions, quotes, made-up examples and one-off requests are not kept.
- It learns from the messages you write, not from AlfyAI's replies, your files or your connected accounts. You can also add things yourself on the Memory page, or with "/remember" in a chat. When you import chats, or when your account moves to the current memory, you choose whether earlier chats are included.
- Learning happens in the background on our own hardware. Our memory service runs on our server and uses only AI models on our own hardware. It cannot be pointed at an outside service.
- When memory is on, relevant remembered information is added to each request in a chat, if the model runs on our own hardware or its provider is marked "Keeps no data". A cloud model without that mark answers without your memory, and AlfyAI tells you so once. The model can also look up your memory when it needs to, under the same rule.
- Personal memory is used in all your chats. Project memory is used only inside its project.
- On the Memory page you can search what is kept, add, edit and remove entries, and read an overview. The overview is written on our own hardware and is never sent to chats.
- When you remove an entry, AlfyAI stops showing and using it at once, and no text of it is kept.
- When you delete a chat, what memory learned from it is withdrawn.
- Turning memory off in Settings ("Learn from our chats") stops learning, stops using memory in replies, and hides your entries. Messages still waiting to be learned are dropped. What is already kept stays until you clear it, so turning memory back on brings it back.
- "Clear memory" (Settings › Data & privacy, with your password) deletes your memory, your uploaded documents, and the documents, boards, slides and apps AlfyAI made for you. Our memory service deletes its copy right after, or as soon as it is reachable again. Your chats, the files AlfyAI produced and your pictures stay.
- AlfyAI also keeps a memory activity log: which documents you opened or refined, and similar events, with names and times but not your messages. Entries older than 90 days are deleted.
- On accounts that still use the earlier memory system, memory also reads AlfyAI's replies, with an instruction to skip anything from connected accounts, and it learns from imported chats without asking first. Its model, too, runs only on our own hardware. The Memory page then shows "Your new memory is being prepared" instead of the entries, which you can read in your data download. Deleting a chat does not withdraw what that system learned from it, and "Clear workspace" does not clear it: "Clear memory" removes it completely, its reports included.

## AI models: local and cloud

You choose the model for each chat in the model picker. The Model guide beside it lists each provider with the country where it processes requests and a link to its privacy policy, where the administrator has added them. It also says whether each provider gets your memory and connected accounts.

- Local models run on our own hardware (today a Qwen model). The request to the model stays on our infrastructure. Web search, connected accounts and error reports can still reach outside services, as described in this policy.
- Cloud models are run by other companies. AlfyAI currently offers a Kimi model hosted by Fireworks AI and a model from DeepSeek, used directly through DeepSeek's API. If the Fireworks model cannot complete an eligible request, AlfyAI can retry it with DeepSeek. The global fallback is self-hosted.
- An administrator marks a cloud provider "Keeps no data" only when its terms say it neither trains on nor keeps what it receives. The Model guide shows the result for each provider: "Gets your memory and connected accounts", or "Doesn't get your memory or connected accounts".

If you choose a third-party cloud model, its provider receives what the model needs, each time it answers:

- your message and the chat so far (older parts may be summarised by our own model);
- your display name, so the model can address you, but never your email address;
- your personal instructions, and your local date, time and time zone;
- the text of files you attach, or that AlfyAI finds relevant in your Knowledge Base or project;
- pictures you attach, if the model is marked as able to see images;
- the web search results used for the answer;
- only if its provider is marked "Keeps no data": remembered information (when memory is on and the chat is not incognito), and data from your connected accounts, Google user data included, as a summary made by our own model while private processing is on, which is the default.

When a cloud model answers without your memory or connected accounts, AlfyAI says so once in the chat. The same rule holds when a request moves to another model after a failure: a provider without the mark never receives your memory or connected data.

A provider does not receive your password, your cookies, your email address or your account number. AlfyAI sends no identifier for you apart from your display name.

- What you type or attach is yours to send, so AlfyAI does not hold it back from a model you choose. Each cloud provider handles requests under its own terms.
- Background helper jobs run only on models on our own hardware: chat titles, summaries of long and imported chats, memory, private processing, and the stored descriptions of pictures and videos. A cloud model that looked at a picture never writes its stored description.
- Administrators decide which providers and models are offered, which providers are marked "Keeps no data", which models can see images, and which model takes over when one fails. Provider keys are stored encrypted.

## Web search, research and maps

- Web search, reading web pages and picture search go through Parallel Web Systems. It receives search terms and a short research goal that the model writes from your chat, the addresses of pages to read, and picture search terms. It does not receive your name, your email address or your whole chat, but search terms come from your chat, so they can contain details from it. Requests come from our server, with AlfyAI's own key.
- Searches happen when the model decides one is needed, when you press the web search button, and when an Atlas report or a check of an app AlfyAI built needs facts. If your newest message contains links (up to five), AlfyAI reads those pages before the model answers. Refreshing a web block on a board also reads its page.
- Atlas researches a question in several rounds, with many searches and page reads through Parallel. The report, its sources and the evidence it gathered are saved with your chat until you delete it.
- To show a website's icon, our server asks the website itself. If that fails, it asks DuckDuckGo's icon service, which receives only the website's name. Pictures from search results are fetched by our server from their publishers and shown to you as small copies. These sites see our server, not you.
- AlfyAI fetches an address on its own only when it comes from your own messages or from a tool's result, such as a search, never from an address a model wrote.
- Pictures used in a report are fetched once, when the report is made. Opening a finished report contacts no one.
- Maps and routes: AlfyAI finds places and works out routes on our own servers, using OpenStreetMap data. Map images come from OpenStreetMap's tile servers through our server, so those servers see which part of the map is shown, not who asked. Map images are kept on our server for up to 30 days.
- Search results are kept in the server's memory for 30 minutes, so a repeated question does not search again. Website icons are kept in memory for up to 7 days.
- Notifications: you can ask to be told when an Atlas report is ready, with the bell beside Atlas. Your browser then gives AlfyAI a push address, which we store with your browser's name and version. When the report is ready, AlfyAI sends "Atlas complete" and the report's title through your browser maker's push service (for example Google, Mozilla or Apple). The message is encrypted, so the push service cannot read it. To stop, block notifications for AlfyAI in your browser. AlfyAI then forgets the push address the next time it tries to use it.

## Connections to your other accounts

How connections work:

- Connecting accounts is optional. You choose which accounts to connect, and which parts of each one AlfyAI may use.
- AlfyAI uses a connection only in your chats: when it is switched on for that chat, or set to "Use it without asking", and your message needs it. It does not copy your accounts into its own storage (apart from the Bosch ride summaries described below) and does not sync them in the background. It reads what a question needs, when it is asked. Connections also work in incognito chats.
- Connected data reaches a cloud model only if its provider is marked "Keeps no data". With any other cloud model, AlfyAI answers without your accounts and says so once.
- If your calendar or mail is switched on for a chat and your message seems to be about your day or your mail, AlfyAI also looks at your next 48 hours of events (up to 10) and up to 5 unread messages (sender and subject), and adds them to that one request, under the same rules. Nothing of this is saved, apart from what ends up in the chat.
- AlfyAI never changes a connected account on its own. Changes are off for each connection until you allow them. Even then, AlfyAI only proposes a change, such as an email to send or an event to create, and nothing happens until you explicitly review and confirm that specific change. A proposal you do not confirm within 30 minutes expires and is deleted. A proposal you confirm or cancel stays with the chat.
- Private processing ("Keep connected data on AlfyAI's own model", in Settings › Connections) is on unless you turn it off. While it is on and you use a cloud model, a model on AlfyAI's own server, not on your device, reads what your accounts return, and the cloud model receives only a summary. Some details still pass in full, such as file names, event times, places and repository names. If no summary can be made, the cloud model gets nothing from that account.
- If you turn private processing off, a cloud model marked "Keeps no data" receives what your accounts return: for example event details, mail text, file contents, contact details, tasks, locations and ride data, and photo thumbnails if it can see images. Before connected data first goes to a third-party cloud model, AlfyAI shows a one-time warning, so you can continue or keep it on AlfyAI's own model.
- For each connection we store the account name or email address, the server address you entered, the permissions granted, your settings for it, and when it was last used. Passwords, tokens and keys are encrypted at rest (AES-GCM) and used only to sign in to that service for you. What a connection returns appears in the chat: in the answer and in a short summary of each result.
- Administrators see only how many connections of each kind exist, not your accounts or their data.

When you disconnect:

- AlfyAI deletes what it stored for that connection, including its passwords and tokens, and withdraws its access at the service where the service allows it.
- Google: AlfyAI revokes its access at Google.
- GitHub: AlfyAI revokes the token you gave it, and GitHub tells you it was revoked. A token for another GitHub server, such as your company's own, you delete there yourself.
- Nextcloud: AlfyAI deletes the app password it created on your Nextcloud.
- Microsoft and Apple give apps no way to do this. The confirmation says so and points you to where you remove AlfyAI's access yourself: your Microsoft account's app permissions, and your Apple Account's app-specific passwords.
- For the other services, you can remove AlfyAI's access in that service's own settings, for example the API keys named "AlfyAI" on your Immich server.
- If a service does not confirm the revocation, AlfyAI still deletes its own copy and tells you. Nothing else is deleted at the service. Chats and proposals that used the connection stay until you delete them.

What each kind of connection does:

- Google: see "Google user data".
- Microsoft (Outlook, OneDrive and, for work or school accounts, Teams): reads your mail, calendar, contacts and OneDrive files, and Teams chats, channel messages and channel files. Changes need separate permission: sending, drafting, deleting and flagging mail; creating and changing events; uploading, moving and deleting files and making view links; sending Teams messages and reactions.
- Apple iCloud: reads your calendar, contacts and iCloud Mail. It can create and change events, and send, delete and flag mail, after you confirm. It uses an app-specific password you create at Apple.
- Other email (any mailbox with IMAP): reads and searches your mail (message text up to 20,000 characters, attachment names and sizes only). It can send, move to trash and flag mail after you confirm. Your mail password is stored encrypted.
- CalDAV (a calendar server you name): reads calendars, tasks and contacts. Read only.
- Nextcloud: reads and searches your files and shows previews. It can upload, move and delete files, create folders and make share links, after you confirm. AlfyAI signs in with an app password it creates for itself.
- Immich: searches your photos by content, date, place and person, and shows albums and thumbnails. With a separate key from you, it can add photos to an album called "AlfyAI". It never changes or deletes your photos.
- Plex: reads your watch history, libraries, what you are watching and your playlists. Read only. You sign in through plex.tv.
- OwnTracks: if this installation runs a location recorder, the administrator assigns your OwnTracks user to your account. When you connect, you see and can pick only your own devices, and a device can belong to one account only. AlfyAI then reads that device's last position, its recent history (by default the last 7 days), places and distances. Your phone sends its location to the recorder, not to AlfyAI. If you save a home position for distance questions, we store it with the connection.
- Bosch eBike Flow: reads your bikes and ride summaries. Ride details, fitness data and GPS routes need separate permission. Read only. You sign in through Bosch, or run a small helper on your own computer. Your ride summaries are kept with the connection, encrypted, so AlfyAI can answer quickly. This connection starts with "Use it without asking" on; you can turn it off.
- GitHub: reads repositories, files, issues, pull requests, commits and build results. Read only. Your access token is stored encrypted.

Each connection contacts only that service's own servers, or the server address you entered.

## Google user data

When you connect a Google account, the permissions you grant determine which services AlfyAI can access. You choose the services when you connect. Calendar and Contacts are preselected, and you can untick any of them.

What AlfyAI accesses:

- Your Google account's email address (openid, userinfo.email), so you can see which account is connected.
- Google Calendar (calendar.readonly): your calendars, events (title, time, place, link) and free or busy times. Where calendar editing is offered, it needs a separate permission (calendar.events), and AlfyAI creates, changes or deletes an event only after you confirm that change.
- Google Contacts (contacts.readonly): finds people you mention, with their names, email addresses, phone numbers and organisations. Read only.
- Google Tasks (tasks.readonly, or tasks if you allow changes): your task lists and open tasks. If you allow changes, it can create, update, complete or delete a task after you confirm.
- Gmail (gmail.readonly, or gmail.modify if you allow changes), offered to a small group while we test it: your labels, message lists (sender, subject, date and a short preview), messages (text up to 10,000 characters; attachment names and sizes, never their contents) and threads. If you allow changes, it can send, draft, move to trash, flag and label mail, each only after you confirm.
- Google Drive (drive.readonly, or drive if you allow changes), offered to a small group while we test it: lists and searches your files, and reads Docs, Slides and the first sheet of a spreadsheet as text (up to 25 MB). If you allow changes, it can upload, move, move to trash, create folders and make a view link for anyone with the link, each only after you confirm.

How AlfyAI uses it:

- Only to show and answer questions about your calendar, contacts, tasks, mail and files in your chats, including the look at upcoming events and unread mail described in "Connections to your other accounts", and to make the changes you confirm.
- Not for memory: memory learns only from what you type, and the earlier memory system is told to skip anything from connected accounts. Not for ads, profiling or anything else. Activity records note only that a Google tool ran, whether it worked, how long it took and with which model.

How it is stored:

- We store your Google account's email address, the permissions granted and your access tokens. The tokens are encrypted at rest (AES-GCM).
- We keep no stored copy of your mail, files, events, contacts or tasks. AlfyAI reads them from Google when a question needs them (a look at your upcoming events and unread mail is held in the server's memory for 3 minutes). What you asked about appears in the chat itself: in the answer, in a short summary of each result, and in any change AlfyAI proposed (an email or event, for example). A proposal you do not confirm expires after 30 minutes and is deleted. The rest stays until you delete the chat, clear your workspace or delete your account.

Who receives it:

- The AI model that writes your answer: a model on our own hardware, or a cloud model whose provider is marked "Keeps no data". While private processing is on, which is the default, even that cloud model receives only a summary made by our own model.
- Other cloud models never receive your Google data.
- Google, for the requests AlfyAI makes for you.
- No one else. Administrators cannot see your Google data in AlfyAI.

Limited Use:

Google’s API Services User Data Policy and its Limited Use requirements apply to both data received from Google Workspace APIs and information derived from it. AlfyAI uses that data to provide the connected features you use. We do not sell it, use it for advertising, or use it ourselves to train or improve generalized AI models. The sections on AI models and connections explain when a provider can receive data or a summary.

AlfyAI's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements. In particular:

- We use Google data only to provide and improve the features you use in AlfyAI.
- We transfer it only as needed to provide those features (for example to the AI model you chose, to write your answer), to keep AlfyAI secure, or to comply with the law.
- We do not use or transfer it for advertising, including personalised or interest-based advertising.
- We do not sell it, and we do not use it to decide creditworthiness or for lending.
- We do not use it to train or improve generalized AI or machine-learning models. We send it only to cloud model providers marked "Keeps no data", whose terms say they neither train on nor keep what they receive.
- No person reads your Google data unless you ask us to about a specific item, it is needed for security (such as investigating abuse), or the law requires it.

Removing access:

- Remove the connection in Settings › Connections. AlfyAI then revokes its access at Google and deletes the stored tokens and settings.
- If Google does not confirm the revocation, AlfyAI still deletes its copy and tells you. You can always check, or remove AlfyAI yourself, in your Google Account's security settings, under third-party apps and services.
- Details already included in saved chats can remain until you delete them. Deleting the chat, clearing your workspace or deleting your account removes them.

## Usage records, logs and error reports

Usage and cost records:

- For each reply and each background model call, AlfyAI records which model and provider was used, how many tokens, how long it took, what it cost, the chat it belonged to (with its title) and the month. Web searches and picture searches are counted the same way.
- When a chat is deleted, on its own or by clearing your workspace, its title is removed from these records. Incognito chats leave no title in them.
- AlfyAI also records activity without content: which tools ran and whether they worked, which commands and skills you used, when you clicked a suggested follow-up or asked for a new answer, and which announcements and guided tours you have seen.
- You can see your own usage in Settings. Administrators see totals per person (messages, chats, tokens, cost, most-used model), not chat titles or content.
- These records are deleted when your account is deleted.
- AlfyAI also keeps an anonymous record of every model run, with no link to you or the chat: which model, how long it took, how many tokens, what it cost and whether it worked. It stays after your account is deleted.

Server logs:

- Our server writes technical logs: times, ids, errors and counts. We keep chat text out of them, but some lines include short previews, such as a new chat's title. Our web server's own logs may also hold the IP address and time of each request. We keep these logs for up to 30 days.

Error reports (Sentry):

- When something breaks, AlfyAI sends an error report to Sentry, an error-monitoring service. A report carries your account id only, never your email address or name, with technical details such as the error and the page address. No session replays are recorded.
- AlfyAI also sends Sentry timing data for a sample of page loads.
- Sentry, Inc. is based in the United States, and error reports may be stored there. Sentry deletes them when its retention period ends, under its own privacy policy.

## Who else sees your data

People:

- Other members cannot see your chats, files, memory, settings or connected accounts.
- Administrators run AlfyAI. In the app they can create and delete accounts, change roles, end your sessions, reset your two-step sign-in, turn the picture filter off for you, assign your OwnTracks user, and set up models and providers (including which providers keep no data), skills and announcements. They see your name, email address, role, when you were last active, how many sessions you have, whether two-step sign-in is on, and the usage totals above. The app gives them no way to read your chats, files, memory or connected data.
- The people who operate the server can technically reach everything stored on it. We look at stored data only to keep AlfyAI working and secure, to answer a request you make, or when the law requires it.

Outside services:

- Cloud AI model providers you choose (today Fireworks AI and DeepSeek): what a reply needs; your memory and connected accounts only if the provider is marked "Keeps no data" (see "AI models: local and cloud").
- Parallel Web Systems: search terms, research goals, page addresses and picture search terms.
- Websites and picture publishers: requests from our server for pages, icons and pictures from your results.
- DuckDuckGo: the name of a website whose icon we could not get from the site itself.
- OpenStreetMap's tile servers: which part of a map is shown.
- Your browser maker's push service: an encrypted Atlas notice, if you turned notifications on.
- Sentry: error reports, with your account id only.
- The accounts you connect: the requests needed to read what you ask about, to make the changes you confirm, and to withdraw AlfyAI's access when you disconnect. This happens with local and cloud models alike.

We do not sell your data, share it for advertising, or give it to data brokers. We do not use your chats to train AI models.

## How long we keep your data

Saved chats, files and remembered information remain available while your account is active. Nothing you create expires on its own; it stays until you delete it:

- Account details and settings: until your account is deleted.
- Chats (incognito ones too), projects, files, documents, pictures, videos and reports: until you delete them, clear your workspace or delete your account.
- Drafts: until you send or delete the text.
- Memory: until you remove an entry, clear your memory or delete your account. A removed entry keeps no text. The memory activity log keeps 90 days.
- Connections: until you disconnect. A proposal you do not confirm expires after 30 minutes and is then deleted; proposals you confirm or cancel stay with their chat.
- Sessions: 2.5 or 17 days. The two-step sign-in cookie: five minutes.
- Usage and cost records: until your account is deleted, and a deleted chat's title is removed from them. Anonymous run records: kept.
- Server logs and error reports: see "Usage records, logs and error reports".
- Short-lived copies: search results for 30 minutes and calendar and mail look-ups for 3 minutes, in the server's memory; website icons for up to 7 days; map images for up to 30 days; unfinished uploads for 6 hours; the picture maker's working copies for about a day.
- Backups: see "Backups and restores".
- Words you delete leave the search index the next time it is tidied, which happens at every update of AlfyAI. Search copies of deleted files are removed by routine maintenance.
- A cloud provider's or connected service's handling of requests it received is governed by its own terms.

## Backups and restores

- Before every update of AlfyAI, we copy the database, which holds your chats, settings and encrypted credentials. The copy stays on the same server, readable only by AlfyAI's own server account. We keep the newest seven copies.
- Something you delete can remain in a backup until that backup is replaced.
- We restore a backup only to recover from a failure. After a restore, memory stays unavailable until the removals and deletions made since that backup have been applied again.

## Your controls and rights

These controls are in Settings and work without asking anyone. We offer them to everyone, wherever you live.

- "Download my data", the Account Data Archive (Settings › Data & privacy, with your password): a ZIP made on the spot, with a page that opens in your browser. It holds your profile and settings, projects, all chats (incognito ones too), memory, skills and notes, read-aloud voices, a usage summary, the files you uploaded, files AlfyAI generated, readable copies of your documents, the pictures AlfyAI made for you, and the list of your connections (without their passwords, tokens or keys). It does not hold passwords, sessions, two-step secrets, server logs, the hidden instructions sent to models, the model's reasoning, raw tool data, search copies or proposed changes. It is made for reading, not for importing elsewhere.
- Delete single items: chats, files, documents, memory entries, connections.
- "Clear memory" (with your password): deletes your memory, your uploaded documents, and the documents, boards, slides and apps AlfyAI made. Your chats, produced files, pictures and account stay.
- "Clear workspace" (with your password): deletes your chats, files, knowledge, memory, the things AlfyAI made and your drafts, turns off notifications, and signs you out everywhere. Your login, settings, profile picture, connections and usage records stay, without the titles of the deleted chats.
- "Delete account", account erasure (with your password): stops any work still running for you, then deletes your account and everything in it, usage records included. Only anonymous records remain: one per model run, with no link to you or your chats, used for anonymous aggregate usage and cost totals. If you are an administrator, announcements, shared skills and model settings you set up stay for everyone else, without your name. The last administrator cannot delete their own account. An administrator can also delete an account, with the same result.
- Everyday choices: turn memory off, use incognito chats, choose models that run on our own hardware, keep private processing on, turn off pictures and videos, and block notifications in your browser.
- Corrections: change your name, email address and password in Settings. For anything else, or to ask what we hold about you, write to levente@alfydesign.com.
- If data protection law gives you rights (for example in the EU or the UK), you can ask to see, correct, delete or move your data, and to restrict or object to how we use it. You can also complain to the Hungarian National Authority for Data Protection and Freedom of Information (NAIH, naih.hu). We process your data on these legal bases: to provide the service you use (your account, your chats and what you ask AlfyAI to do); your consent, for the optional connections and features you turn on; and our legitimate interest in keeping AlfyAI secure and working (security records, logs and error reports).

## Security

- Passwords are stored as bcrypt hashes. Sessions use random tokens, stored only as hashes, in cookies that page scripts cannot read and that travel only over HTTPS.
- Two-step sign-in with an authenticator app is available, with one-time backup codes.
- Password guessing is slowed with growing waits, without locking you out.
- Changing your email address or password, downloading your data, clearing data and deleting your account all ask for your password again, and share one limit on wrong tries.
- Connected-account passwords, tokens and keys, the two-step secret, and model provider keys are encrypted at rest with AES-GCM, using 256-bit keys made from a secret held only on the server.
- Every request is checked against your account, so you reach only your own data.
- Files AlfyAI produces and apps it builds run with no network access.
- When our server fetches a picture or website icon for you, it reaches only public addresses over HTTPS and never sends your cookies.
- Your chats, files and memory are stored in our databases on the server without a separate layer of encryption.
- No online service can guarantee absolute security. Please use a strong, unique password, and turn on two-step sign-in.

## Children

AlfyAI is not directed to children, and we do not knowingly collect personal data from them. Accounts are created only by an administrator. If you believe a child has been using AlfyAI, contact us and we will delete the account and its data.

## Changes to this policy

We may update this policy as AlfyAI's features evolve. Changes are reflected in the "Last updated" date above, and the current version is always available at this page. If a change meaningfully reduces your privacy, we will announce it in the app before it takes effect.

## Contact us

AlfyAI is a small, independently operated service, run by the person or business named in "About this policy". This policy is written to describe plainly and accurately what actually happens to your data, rather than as formal legal boilerplate. Questions, requests or complaints about this policy or your data can be sent to levente@alfydesign.com. A person reads and answers every message.

---

## Appendix A: Evidence

Paths are in the repository at origin/main `20592ab5b` (worktree `alfyai-ui-refresh-design`). "3.0" names the slice of `docs/plans/ui-refresh-2026-12/PLAN.md` that makes a sentence true, as decided in SPEC §2.14 (2 December); until that slice lands, the code cited beside it still does what the first draft described. "Today's" means `src/lib/i18n/legal.ts` (English, dated November 30, 2026).

- **About this policy**: accounts only by an admin, `src/lib/server/services/user-admin.ts:281-330` (the only `insert(users)` besides the detached system owner, `account-lifecycle/index.ts:394`); public route and contact, `docs/adr/0044-connections-ui-redesign.md:17`; one server, `src/lib/server/services/login-rate-limit.ts:7-10`. Country, authority and legal basis: Claude's readings in SPEC §2.14, marked for the owner.
- **At a glance**: summarises the sections below.
- **Your account and signing in**: users table `src/lib/server/db/schema.ts:23-136`; sessions hold id, user, expiry only `schema.ts:140-146`; bcrypt cost 12, 2.5/17-day sessions, hashed tokens, sweep `src/lib/server/services/auth.ts:19-27, 197-238, 440-458`, `auth-sweep.ts:15`; two-step secret through the vault `schema.ts:148-158`, keyed backup-code hash `two-step/codes.ts:1-30`; limiter in memory only `login-rate-limit.ts:1-80`; last seen `src/hooks.server.ts:195-218, 364-370`; avatar `src/routes/api/settings/avatar/+server.ts:2, 17-18`; time zone and instructions `schema.ts:35-41, 100-107`. 3.0: the OwnTracks user per account (H5).
- **Cookies and browser storage**: `session` cookie `auth.ts:464-482`; `signin_attempt` `two-step/challenges.ts:19-21, 56-76`; local storage `src/app.html:29`, `src/lib/stores/theme.ts:34-57`, `settings.ts:36-223`, `ui.ts:156-287`, `src/lib/components/document-workspace/DocumentWorkspace.svelte:1252`, `src/lib/components/chat/MessageInput.svelte:1374-1386, 2060`, `src/lib/client/connections/composer-selection.ts:136-156`; session storage `src/lib/client/conversation-session.ts:29-37, 201`, `src/lib/components/chat/MessageArea.svelte:495-507`; no outside origins in the CSP, self-hosted fonts `svelte.config.js:44-105`, `src/app.css:8-52`. 3.0: the language cookie, SPEC §2.13 "Language" (P1, R21).
- **Chats and projects**: messages with `thinking` and `tool_calls` `schema.ts:345-356`; 1,500-character result digest `normal-chat-tools/tool-result-digest.ts:6`, `normal-chat-tools/shared.ts:971-975`; drafts `schema.ts:1521-1539`, `chat-turn/finalize-steps.ts:173`; search index `workspace-search/search-index.ts:11-19`; delete `cleanup/conversation-cleanup.ts:25-60`; no share route under `src/routes`; import `src/routes/api/chat/import/+server.ts:33-70`, `chatgpt-import/index.ts:175-200, 343-381`. 3.0: titles and summaries on own models only (H1: `env.ts:705, 718-719`, `chatgpt-import/summarizer.ts:92-94`); a deleted chat's title leaves the usage records (H6).
- **Incognito chats**: one-way, before the first message `conversations.ts:429-470`; memory gates `memory-profile/chat-delivery.ts:92-96`, `chat-turn/context-selection.ts:407-419`; turn ledger refuses incognito `analytics.ts:3480-3481`; still written `conversations.ts:101-106`, `analytics.ts:2784-2800, 2867-2928`, run log `schema.ts:3248-3285`; listed and exported `workspace-search/chats.ts:195-231`, `account-data-archive/index.ts:1232-1262`. 3.0: no title in those rows (H6).
- **Uploads and the Knowledge Base**: storage and dedupe `knowledge/store/attachments.ts:798, 839, 949`; 100 MB `env.ts:1126`; extraction `extraction/extractors/registry.ts:18`, `env.ts:986`, on the box `deploy/README.md:661-720`; embeddings and rerank `tei-embedder.ts:41-103`, `semantic-embedding-refresh.ts:81-120`; pictures `vision/AGENTS.md` ("Who receives pixels"), `vision/prepare-image.ts:15`; deletion `knowledge/store/cleanup.ts:84-146`, `memory-maintenance.ts:345-367`; 6 hours `knowledge/upload-temp-sweep.ts:24`. 3.0: stored descriptions only by an own model (H1: `vision/describe.ts:9-60`). Knowledge Base text is not gated by "Keeps no data" (H2 gates memory and connected data only).
- **Things AlfyAI makes for you**: sandbox, no network `src/lib/server/sandbox/AGENTS.md:3, 16`; app frame `artifacts/app/sandbox-response.ts:66-78`; pictures and videos `images/AGENTS.md:7, 12-13, 75, 91-93`, `env.ts:987-990`; filter `images/picture-check/policy.ts:1-9`; switch `schema.ts:68-78`; read aloud `read-aloud/AGENTS.md:15-18`, `read-aloud/speech-client.ts:20-25, 83`, `deploy/speech-service/AGENTS.md:5-8`; voices `schema.ts:3286-3317`; no microphone `security-headers.ts:44-57`. 3.0: the video description on own models only (H1: `video-caption.ts:18-23, 228-262`).
- **Memory**: authority per account `schema.ts:3327-3340`, `env.ts:793`; learns the user's message only `memory-profile/chat-delivery.ts:284-312`; what is kept `memory-profile/contracts.ts:67-76`; private endpoints `memory-profile/private-endpoint.ts:25-40`, `deploy/hindsight/compose.yaml:17-19`; Memory page empty for earlier accounts `memory-profile/native-read.ts:223-235`, `src/routes/(app)/knowledge/_components/KnowledgeMemoryView.svelte:984`; Clear memory deletes every artifact but produced files `account-lifecycle/index.ts:108-147`, `knowledge/types.ts:16-26`; chat deletion withdraws native sources only `memory-profile/chat-delivery.ts:428-449`; earlier system learns imports unasked `chatgpt-import/index.ts:174-200`, Clear workspace leaves its items (`memory_projection_state` resets `memory` only, `account-lifecycle/user-scoped-tables.ts`); activity log 90 days `memory-behavior-log.ts:339-383`; the switch's name, PLAN line 377. 3.0: recall only for own or "Keeps no data" models (H2: `chat-turn/context-selection.ts:407-453`); the earlier system's model local (H1: `env.ts:799-805`); a removed memory keeps no text (H6: `memory-profile/curation-runner.ts:564-568`); Clear memory removes the earlier system's reports (H6: `account-lifecycle/user-scoped-tables.ts:500-506`).
- **AI models: local and cloud**: providers with region and privacy link `schema.ts:1617-1648`, `providers.ts:118-127`, `available-models.ts:198-210`, `src/lib/components/chat/ModelSelectionGuideModal.svelte:209-230`; local time `normal-chat-context.ts:433-452`; no user id, cache key is a hash of the request's shape `normal-chat-model/index.ts:882-937`; fallbacks `normal-chat-model/failover.ts:203-227, 454-496`; private processing refuses a cloud distiller `connections/locality.ts:100-138`. 3.0: no email (H1: `normal-chat-context.ts:345-372`); helpers local only (H1: `env.ts:705, 718-719, 799-805`, `vision/describe.ts`); "Keeps no data" flag, guide lines and the once-said note (H2). Fireworks/Kimi, DeepSeek and the self-hosted global fallback are kept from today's (`legal.ts:51-56`).
- **Web search, research and maps**: Parallel only, server-side key `parallel-search/client.ts:124, 178-240`; research and page reads `normal-chat-tools/research-web-tool.ts:152-205`, `normal-chat-tools/fetch-url.ts:5-8`; pasted links `normal-chat-context.ts:733-760`; app check `artifacts/app/verify.ts:527-566`; Atlas `atlas-v3/config.ts:159-262`, `schema.ts:2341-2438`; icons and DuckDuckGo `src/lib/server/favicon/fetch.ts:66-92`, `src/routes/api/favicon/+server.ts:29-52`; search pictures `src/routes/api/image-search/thumbnail/+server.ts:19-42`, `image-search.ts:169-217`; ADR-0068 `docs/adr/0068-model-output-never-picks-an-address-fetched-without-a-click.md:5-26`; report pictures `file-production/image-loader.ts:150-190`; maps `map-tiles/tile-cache.ts:28-29`, `env.ts:1105-1107`, `src/routes/api/map-tiles/[z]/[x]/[y]/+server.ts:55-94`, `docs/configuration.md:242-243`; caches `normal-chat-tools/tool-result-cache.ts:21-22`; push `schema.ts:245-263`, `browser-push.ts:58-99, 132-190, 207-235`, `atlas/research-runner.ts:227-232`.
- **Connections to your other accounts**: catalog `connections/registry.ts:8-21, 58-159`; Microsoft permissions `src/lib/shared/microsoft-permissions.ts:1-18`; calendar and mail look `chat-turn/proactive-connector-context.ts:1-70`; confirm always `connections/write-guard.ts:239-243`; 30 minutes `connections/pending-writes.ts:77`; writes off by default `schema.ts:2878-2929`; one-time warning `connections/locality.ts:1-70`; vault `connections/vault.ts:9-40`; admin counts `tool-health/deps.ts:70-85`; GitHub token is user-pasted `providers/github.ts:1-5, 81-95`; Nextcloud app password by login flow `src/routes/api/connections/nextcloud/start/+server.ts`, `poll/+server.ts`; Immich keys AlfyAI mints `providers/immich.ts:236-260, 429`; Plex `providers/plex.ts:1-10`; Bosch `providers/bosch-flow-details.ts:3-16`, `providers/bosch-flow-bridge.ts:93-100, 358-363`; IMAP `providers/imap.ts:694-1113`, `providers/imap-write.ts:549-553`. 3.0: connected data only to "Keeps no data" providers (H2); private processing on by default and renamed (H3: `schema.ts:87-99`, `i18n/connections.ts:658-662, 876-881`); revoke on disconnect (H4: `src/routes/api/connections/[id]/+server.ts:291-305`, `connections/store.ts:499-505`; GitHub's revoke for pasted tokens is `POST https://api.github.com/credentials/revoke`, which notifies the owner, read at docs.github.com/en/rest/credentials/revoke on 2 December); OwnTracks assigned devices only (H5: `providers/owntracks.ts:139-236, 312-330`); expired proposals swept (H6: `pending-writes.ts:155-165`).
- **Google user data**: endpoints and base scopes `providers/google.ts:38-40, 72-80`; consent URL `providers/google.ts:397-421`; scope map `connections/registry.ts:171-177`, `src/lib/shared/gmail-scopes.ts`, `google-drive-scopes.ts`, `google-tasks-scopes.ts`, `google-calendar.ts`; Gmail and Drive pilots, calendar editing flag `providers/google-optional-services.ts:17-38`, `env.ts:1346-1372`; reads `providers/google-calendar.ts:224-416`, `providers/contacts.ts:83-96`, `providers/google-tasks.ts:131-175`, `providers/gmail-mail.ts:236-427`, `providers/google-drive-files.ts:270-330`; writes `providers/gmail-mail-writes.ts:126-212`, `providers/google-drive-writes.ts:34-38, 309-340`; not memory `memory-profile/chat-delivery.ts:291`, `chat-turn/proactive-connector-context.ts:10-15`; content-free analytics `activity-events.ts:61-66`. 3.0: Google data only to "Keeps no data" providers (H2: `connections/locality.ts`); revoked at `https://oauth2.googleapis.com/revoke` on disconnect (H4). The first Limited Use paragraph is today's, word for word (`legal.ts:67-70`).
- **Usage records, logs and error reports**: tables `schema.ts:1876-2058`; no foreign key, so rows outlive a chat `schema.ts:1909-1990`; admin read model `analytics.ts:337-378, 1707-2006`, `user-admin.ts:75-204`; announcements `schema.ts:2766-2792`; run log `schema.ts:3248-3285`, `chat-turn/run-log.ts:1-40`; logs to the journal `deploy/langflow-chat.service:17-18`; title preview logged `chat-turn/conversation-title.ts:87-90`; browser tracing `src/hooks.client.ts:21-43`, `src/lib/sentry-config.ts:1-3`. 3.0: titles cleared on chat deletion and absent for incognito (H6: `cleanup/conversation-cleanup.ts`, `analytics.ts:2784-2800, 2867-2928`); Sentry with the account id only and no replays (H6: `src/hooks.server.ts:364-370`, `hooks.client.ts:42`).
- **Who else sees your data**: admin routes `src/routes/api/admin/**` (none reads another person's chats, files or memory); `user-admin.ts:281-470`; operator trusted `deploy/hindsight/README.md:51`. 3.0: the OwnTracks user in the admin's Users sheet (H5); the "Keeps no data" switch in the provider form (H2).
- **How long we keep your data**: erasure and reset registry `account-lifecycle/user-scoped-tables.ts` (usage rows `:672-686`); `account-lifecycle/index.ts:157-310`; caches `normal-chat-tools/tool-result-cache.ts:21-22`, `chat-turn/proactive-connector-cache.ts:29-30`, `src/routes/api/favicon/+server.ts:29-36`, `map-tiles/tile-cache.ts:28-29`, `images/AGENTS.md:13`; index tidied at deploy `workspace-search/search-index.ts:11-19`. 3.0: H6 as above.
- **Backups and restores**: `deploy/README.md:59, 64-121` (newest 7, mode 700/600, same server); memory backups `deploy/hindsight/README.md:131-141`; restore hold `src/hooks.server.ts:332-339`.
- **Your controls and rights**: `privacy-controls/index.ts:1-60`; routes `src/routes/api/settings/account/+server.ts:29-100`; archive `account-data-archive/index.ts:66, 96-103, 293, 609-700`; clear and erase `account-lifecycle/index.ts:108-310`; admin content detached `account-lifecycle/index.ts:312-360`, ADR-0031; anonymous run log `schema.ts:3248-3256`; names "Download my data", "Clear memory", "Clear workspace", "Delete account" from `settings.ts:943` and `docs/design/ui-refresh-2026-12/mockups/prefs/prefs.js:118-124`. 3.0: pictures and the connections list join the download, the Delete account dialog's words (H6: `account-data-archive/index.ts`, `src/lib/i18n/settings.ts:889-905`).
- **Security**: `auth.ts:26-27, 47-71, 197-213, 396`; `login-rate-limit.ts:1-80`; vault `connections/vault.ts:9-40`; provider keys `providers.ts:96-112`; two-step `schema.ts:148-158`; sandbox `sandbox/AGENTS.md:16`; outbound fetch `src/lib/server/outbound/fetch.ts:17-22, 94-95`; HTTPS `deploy/apache-site.conf:4-8`, `security-headers.ts:217`. 3.0: H5 closes the OwnTracks exception.
- **Children**: admin-only accounts `user-admin.ts:281`; text kept from today's.
- **Changes to this policy**: text kept from today's; in-app announcements exist (`announcement-campaigns.ts`).
- **Contact us**: `docs/adr/0044-connections-ui-redesign.md:17`; text kept from today's (`legal.ts:113-114`).

## Decided (2 December)

1. Identity and law: the legal name stays the owner's to fill; the server's country (Hungary), the authority (NAIH) and the legal basis (the service, consent for connections, a legitimate interest in security logs) are Claude's readings, filled and marked for the owner to confirm.
2. Retention outside the code: log retention, Sentry's region and retention, other backups, and backup and disk encryption stay the owner's to state; marked.
3. Cloud providers and Limited Use: only providers the admin marks "Keeps no data" receive memory, connected data or Google user data, and helper jobs run only on AlfyAI's own models (H1, H2).
4. Sentry: reports carry the account id only, no email or name, and no session replays (H6).
5. Memory: whether every account has moved stays the owner's to state (marked); a removed memory keeps no text, and Clear memory also removes the earlier system's reports (H6).
6. OwnTracks: the admin assigns each person's OwnTracks user; only those devices are listed and bindable, and a device binds to one account (H5).
7. Fixes, not disclosures: disconnecting revokes at Google, GitHub and the Nextcloud app password, and points to where to remove Microsoft and Apple access (H4); expired proposals are swept; deleting a chat clears its title in the usage records; incognito leaves no titles; the Delete account dialog is corrected; "Download my data" adds pictures and the connections list (H6).
8. Private processing is on by default for every account and renamed "Keep connected data on AlfyAI's own model" (H3); which Google services go into the verification submission stays the owner's to state (marked).

- Filled on 2 December from the owner's answer ("AlfyAI is not incorporated in any form ... it's a 1 man team, just me"): the controller is the one person who runs the project (no company, no name published; the contact address stays); the server is in Hungary; the authority is NAIH; the legal bases are the service, consent and security. Logs are promised for up to 30 days: the server's journald and web-server log rotation must be set to match (an ops step, not Codex's). Unknowns were removed rather than guessed: other backups, disk encryption, the memory move, the Google verification scope.
