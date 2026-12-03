/**
 * The Feature Guide (the `/guide` page): the page's own words, each section's
 * name and intro, and each entry's name, line and (for Try it) example.
 *
 * Its own namespace, so the whole page is one audited prefix (`guide.`): an
 * entry that landed in EN and not in HU would show a Hungarian reader the raw
 * key on the page that exists to name every feature.
 *
 * The entry names are the features' names. The Hungarian uses one word per
 * thing across the page and the words the real controls already wear
 * (Tudásbázis, Könyvtár, Gondolkodás, Tábla, Kép, Előzmények), not the
 * drifted ones. Which entries exist, and what each one does, is
 * `src/lib/components/guide/guide-content.ts`; a drawing's words are not here,
 * they reuse the real controls' own keys.
 */
const guideDict = {
	en: {
		// ── The page ───────────────────────────────────────────────────────
		"guide.title": "What AlfyAI can do",
		"guide.subtitle":
			"A map of everything here. Try it starts a chat with an example you can change before sending.",
		// The name of the row of chips that jump to the six sections.
		"guide.sectionsLabel": "Sections",
		"guide.tryIt": "Try it",
		"guide.tryItA11y": "Try it: {name}",
		"guide.showMe": "Show me",
		"guide.showMeA11y": "Show me: {name}",
		"guide.new": "NEW",
		// Said when Try it finds an unsent message in Home's box and leaves it be.
		"guide.tryItDraftKept":
			"Your unsent message is still in the box, so the example was not added.",

		// ── The six sections ───────────────────────────────────────────────
		"guide.section.ask.name": "Ask",
		"guide.section.ask.intro":
			"Ask anything, in English or Hungarian. Alfy decides when to search, calculate or look something up.",
		"guide.section.make.name": "Make",
		"guide.section.make.intro":
			"Ask for something you will keep. It opens beside the chat and you change it together.",
		"guide.section.knowsYou.name": "It knows you",
		"guide.section.knowsYou.intro":
			"Alfy learns what matters to you. You can see, correct or switch off all of it.",
		"guide.section.yourThings.name": "Your things",
		"guide.section.yourThings.intro":
			"Bring in what you already have: documents and accounts.",
		"guide.section.organized.name": "Stay organized",
		"guide.section.organized.intro":
			"Find anything, and keep your chats where you want them.",
		"guide.section.account.name": "Your account",
		"guide.section.account.intro": "Language, sign-in and your data.",

		// ── Ask ────────────────────────────────────────────────────────────
		"guide.entry.askAnything.name": "Ask anything",
		"guide.entry.askAnything.line":
			"Pick a model and a style under the box. Thinking is on; switch it off in the + menu.",
		"guide.entry.chooseModel.name": "Choose a model",
		"guide.entry.chooseModel.line":
			"Open Model from the + menu to compare speed and cost. Use the info icon beside a model’s name to see whether it gets your memory and connected accounts.",
		"guide.entry.webAndLinks.name": "Web and links",
		"guide.entry.webAndLinks.line":
			"Alfy can find current information, cite its sources and show photos that help you tell things apart.",
		"guide.entry.webAndLinks.example":
			"How can I tell a USB-C plug from a Micro-USB plug at a glance?",
		"guide.entry.pictureOrFile.name": "Show it a picture or a file",
		"guide.entry.pictureOrFile.line":
			"Use Attach or drag a file onto the chat to add it, then ask Alfy about it.",
		"guide.entry.mapsAndTravel.name": "Maps and travel",
		"guide.entry.mapsAndTravel.line":
			"Routes, travel times and public transport, on a map.",
		"guide.entry.mapsAndTravel.example":
			"How do I get from Keleti station to the airport by public transport?",
		"guide.entry.atlasResearch.name": "Atlas research",
		"guide.entry.atlasResearch.line":
			"A deep report with sources; a bell tells you when it is ready.",
		"guide.entry.roomUsed.name": "Room used",
		"guide.entry.roomUsed.line":
			"Open the ring to see what fills the chat and its estimated cost. When it is almost full, you can carry a summary into a new chat.",
		"guide.entry.steerAReply.name": "Steer a reply",
		"guide.entry.steerAReply.line":
			"Edit a message, regenerate a reply, branch the chat, or add a follow-up. Use /clear to clear a draft and its attachments. Undo brings them back.",
		"guide.entry.asksFirst.name": "Alfy asks first",
		"guide.entry.asksFirst.line":
			"When a request could go two ways, Alfy asks with answers to click.",
		"guide.entry.asksFirst.example": "Help me choose a laptop.",
		"guide.entry.listenToAReply.name": "Listen to a reply or a document",
		"guide.entry.listenToAReply.line":
			"Press the speaker under a reply, or at the top of a document or a report, to hear it, and follow the words as they are read.",
		"guide.entry.listenToAReply.example":
			"Tell me a short story about a lighthouse keeper.",

		// ── Make ───────────────────────────────────────────────────────────
		"guide.entry.documents.name": "Documents",
		"guide.entry.documents.line":
			"Write and edit together. Select text to ask Alfy, and undo any change it makes.",
		"guide.entry.documents.example":
			"Draft a polite letter to my landlord about the broken heating.",
		"guide.entry.apps.name": "Apps",
		"guide.entry.apps.line":
			"Small working tools: a quiz, a calculator, a tracker.",
		"guide.entry.apps.example": "Make a times-table quiz for a nine-year-old.",
		"guide.entry.canvases.name": "Canvases",
		"guide.entry.canvases.line":
			"Arrange charts, maps and photos on a board, and pin notes to blocks or spots.",
		"guide.entry.canvases.example": "Plan a weekend in Vienna on a board.",
		"guide.entry.pictures.name": "Pictures",
		"guide.entry.pictures.line":
			"Make a picture from words, or change one. In picture History, choose “Prompt Alfy sent” to read the instructions for that version.",
		"guide.entry.pictures.example":
			"Draw a birthday card with a fox in a party hat.",
		"guide.entry.videos.name": "Videos",
		"guide.entry.videos.line":
			"Turn a still picture into a 5 or 10 second clip. Open the speedometer to change playback speed. Open the speaker to change the volume or mute the clip. Open More → History on its card to replay an earlier clip.",
		"guide.entry.videos.example":
			"Animate this photo: the waves roll in slowly.",
		"guide.entry.files.name": "Files",
		"guide.entry.files.line":
			"Open or download a file from its card. The File panel’s options include Rename, Add to project, What Alfy read, and Delete where available.",
		"guide.entry.files.example":
			"Make an Excel sheet for our monthly household budget.",
		"guide.entry.history.name": "History",
		"guide.entry.history.line":
			"Compare or restore earlier versions. In Documents and Boards, undo one of Alfy’s changes when its parts have stayed unchanged.",

		// ── It knows you ───────────────────────────────────────────────────
		"guide.entry.memory.name": "Memory",
		"guide.entry.memory.line":
			"Open Memory in the Knowledge Base to see what Alfy remembers, grouped by subject, and edit or remove any detail. What is no longer current folds away under Earlier. Open the overview for a short summary, written when you open it and never sent to chats. Project memories stay in their project. Eligible earlier chats can contribute while Memory is on. Earlier opt-outs and exclusions still apply. Ask directly to look up a past chat. If offered, review suggestions from earlier chats and choose which to keep.",
		"guide.entry.instructions.name": "Instructions",
		"guide.entry.instructions.line":
			"Rules Alfy follows in every chat, or in one project.",
		"guide.entry.styleAndModel.name": "Style and model",
		"guide.entry.styleAndModel.line":
			"How Alfy sounds, and which model answers by default.",
		"guide.entry.skills.name": "Skills",
		"guide.entry.skills.line":
			"Open Settings › Assistant › Skills to create and manage your skills or make your own version of a built-in helper. If you delete a skill, Undo brings it back for eight seconds.",
		"guide.entry.picturesAndVideos.name": "Pictures and videos",
		"guide.entry.picturesAndVideos.line":
			"Alfy makes them only when you ask, and you can switch them off.",
		"guide.entry.yourVoices.name": "Voices that read to you",
		"guide.entry.yourVoices.line":
			"Choose a voice for each language and the speed it starts at, or make a voice of your own.",

		// ── Your things ────────────────────────────────────────────────────
		"guide.entry.knowledgeBase.name": "Knowledge Base",
		"guide.entry.knowledgeBase.line":
			"Open Knowledge Base beside Guide in the sidebar. Search, filter or upload files in Documents. Open a row’s menu to select items. On desktop, switch to Table to sort by a column or dock an open file beside the list.",
		"guide.entry.useADocument.name": "Use a document in a chat",
		"guide.entry.useADocument.line":
			"Pick a file from your Library and ask about it.",
		"guide.connectedAccounts.plex":
			"For Plex, choose Connect with Plex, approve AlfyAI, then choose your media server if several appear. Open the connected server to switch Movies, TV Shows and Music on or off separately. Ask about artists, album tracklists, recent albums or playlists. You can also ask what you watched or listened to with the linked Plex account.",
		"guide.connectedAccounts.tasks":
			"Select Google Tasks in your Google connection to read lists and tasks. To make changes, request editing and turn on writes. You approve each change in chat.",
		"guide.connectedAccounts.drive":
			"Choose Google Drive in your Google connection to find and read files. Request management and turn on writes to make confirmed changes or share a file with anyone who has the link.",
		"guide.connectedAccounts.gmail":
			"Choose Gmail in the Google connection to search your mail and read threads. You can also request Gmail management, then turn on writes and confirm each change in chat.",
		"guide.entry.connectedAccounts.name": "Connected accounts",
		"guide.entry.connectedAccounts.line":
			"When you have no accounts yet, the Connections button below the composer takes you to setup. In Settings › Connections, connect email, files, photos and calendars for Alfy to read. Choose what Alfy can use from each Microsoft account. With work or school Teams, read chats, channel posts and replies, or find channel files. Sending, reacting and changing files each need your confirmation. Ask when you are free across calendars, find an Outlook contact by name or email, or confirm a file or event change. In Outlook you can create or edit drafts and choose when to send them. When available, request Google Calendar editing during connection or add it later. Found Nextcloud files come back under the reply: pictures open in the app, and every file opens in Nextcloud. Choose Apple to connect iCloud Mail, Calendar or Contacts. Select just the services you need. Set up your Bosch eBike Flow account in Connections and choose which bike data Alfy can read. After you allow a bike in Flow, it appears automatically in the connection details. Name it there, then ask Alfy about your bikes, rides and distance. With your separate permission, Alfy can also read a bike’s components, service records or battery tests, or a ride’s measurements and route. If the service is offline, Alfy gives the time of the saved data. Choose one of the devices under the OwnTracks recorder username your admin assigned to you. AlfyAI’s own model processes connected data on AlfyAI’s server when private processing is on. You can change this in Connections. When you disconnect, AlfyAI removes its saved access. The confirmation shows where to revoke access yourself when the provider requires it.",
		"guide.entry.yourOk.name": "Nothing changes without your OK",
		"guide.entry.yourOk.line":
			"Alfy asks before it changes anything in your accounts.",

		// ── Stay organized ─────────────────────────────────────────────────
		"guide.entry.projects.name": "Projects",
		"guide.entry.projects.line":
			"Choose New project at the end of Projects. Open the project to set its instructions, add files, or search its chats. When you delete a project, its chats move to Recent unless you choose to delete them too. You can undo either choice.",
		"guide.entry.search.name": "Search",
		"guide.entry.search.line":
			"Choose Search under New chat. Search shows your top match first. Narrow the results with the chips, or use a quick action before you type.",
		"guide.entry.tidySidebar.name": "Tidy the sidebar",
		"guide.entry.tidySidebar.line":
			"On larger screens, drag the edge of the sidebar or the chat’s side panel to resize it. Pin chats, drag them into folders, or select many at once. In Recent, choose Show more to see older chats. On a phone, tap the chat title for its options.",
		"guide.entry.incognito.name": "Incognito",
		"guide.entry.incognito.line":
			"A chat Alfy learns nothing from. Use the Incognito chip before your first message.",
		"guide.entry.home.name": "Home",
		"guide.entry.home.line": "What's running, your projects and your week.",

		// ── Your account ───────────────────────────────────────────────────
		"guide.entry.welcomeAndUpdates.name": "Welcome and release slides",
		"guide.entry.welcomeAndUpdates.line":
			"Choose your language, appearance and conversation style in the welcome slides. Select a slide picture to enlarge it, then use Fit or zoom and drag to explore it.",
		"guide.entry.languageAndLook.name": "Language and look",
		"guide.entry.languageAndLook.line":
			"In Preferences, choose your languages, time zone and appearance. On a phone, open Settings from the sidebar.",
		"guide.entry.sendWithEnter.name": "Send with Enter",
		"guide.entry.sendWithEnter.line":
			"On a computer, Enter sends your message and Shift+Enter starts a new line.",
		"guide.entry.twoStep.name": "Two-step sign-in",
		"guide.entry.twoStep.line":
			"In Account, turn on two-step sign-in, scan the code with an authenticator app and save your backup codes.",
		"guide.entry.yourData.name": "Your data",
		"guide.entry.yourData.line":
			"In Data & privacy, download your data, bring in your ChatGPT history, or delete your account. The download includes saved pictures and videos and your connected account list.",
		"guide.entry.yourActivity.name": "Your activity",
		"guide.entry.yourActivity.line":
			"In Settings, see your messages, tokens and estimated cost over time.",

		// ── Shortcuts and commands (the box at the end) ────────────────────
		"guide.shortcuts.title": "Shortcuts and commands",
		"guide.shortcuts.search": "Open Search",
		"guide.shortcuts.focus": "Go to the message box",
		"guide.shortcuts.send": "Send",
		"guide.shortcuts.newLine": "New line",
		"guide.shortcuts.close": "Close a menu or dialog",
		"guide.shortcuts.commandsLead": "Type / in the message box for these:",
	},
	hu: {
		// ── The page ───────────────────────────────────────────────────────
		"guide.title": "Amit az AlfyAI tud",
		"guide.subtitle":
			"Itt mindent megtalálsz egy helyen. A Kipróbálom gomb egy példával indít beszélgetést, amit elküldés előtt átírhatsz.",
		"guide.sectionsLabel": "Szakaszok",
		"guide.tryIt": "Kipróbálom",
		"guide.tryItA11y": "Kipróbálom: {name}",
		"guide.showMe": "Megnézem",
		"guide.showMeA11y": "Megnézem: {name}",
		"guide.new": "ÚJ",
		"guide.tryItDraftKept":
			"Az üzenetmezőben még ott van az el nem küldött üzeneted, ezért a példa nem került bele.",

		// ── The six sections ───────────────────────────────────────────────
		"guide.section.ask.name": "Kérdezz",
		"guide.section.ask.intro":
			"Kérdezz bármit, magyarul vagy angolul. Alfy eldönti, mikor keressen, számoljon vagy nézzen utána valaminek.",
		"guide.section.make.name": "Készíts",
		"guide.section.make.intro":
			"Kérj valamit, amit megtartasz. A beszélgetés mellett nyílik meg, és együtt alakíthatjátok.",
		"guide.section.knowsYou.name": "Ismer téged",
		"guide.section.knowsYou.intro":
			"Alfy megtanulja, mi fontos neked. Mindent megnézhetsz, kijavíthatsz vagy kikapcsolhatsz.",
		"guide.section.yourThings.name": "A dolgaid",
		"guide.section.yourThings.intro":
			"Hozd át, amid már van: dokumentumokat és fiókokat.",
		"guide.section.organized.name": "Tartsd rendben",
		"guide.section.organized.intro":
			"Találj meg mindent, és tartsd a beszélgetéseidet ott, ahol szeretnéd.",
		"guide.section.account.name": "A fiókod",
		"guide.section.account.intro": "Nyelv, bejelentkezés és az adataid.",

		// ── Ask ────────────────────────────────────────────────────────────
		"guide.entry.askAnything.name": "Kérdezz bármit",
		"guide.entry.askAnything.line":
			"Válassz modellt és stílust a mező alatt. A Gondolkodás be van kapcsolva; a + menüben kikapcsolhatod.",
		"guide.entry.chooseModel.name": "Modell kiválasztása",
		"guide.entry.chooseModel.line":
			"A + menü Modell pontjában összehasonlíthatod a modellek sebességét és árát. A modell neve melletti információs ikon megmutatja, hogy hozzáfér-e a memóriádhoz és a kapcsolt fiókjaidhoz.",
		"guide.entry.webAndLinks.name": "Web és linkek",
		"guide.entry.webAndLinks.line":
			"Alfy friss információkat keres a weben, megadja a forrásait, és fotókon is megmutathatja a különbségeket.",
		"guide.entry.webAndLinks.example":
			"Honnan ismerem fel ránézésre, hogy egy csatlakozó USB-C vagy Micro-USB?",
		"guide.entry.pictureOrFile.name": "Mutass képet vagy fájlt",
		"guide.entry.pictureOrFile.line":
			"Csatolj egy fájlt a Csatolás gombbal, vagy húzd a beszélgetésre, majd kérdezz róla.",
		"guide.entry.mapsAndTravel.name": "Térkép és utazás",
		"guide.entry.mapsAndTravel.line":
			"Útvonalak, utazási idők és tömegközlekedés, térképen.",
		"guide.entry.mapsAndTravel.example":
			"Hogyan jutok el tömegközlekedéssel a Keleti pályaudvarról a reptérre?",
		"guide.entry.atlasResearch.name": "Atlas-kutatás",
		"guide.entry.atlasResearch.line":
			"Mélyreható jelentés forrásokkal; csengő jelzi, ha elkészült.",
		"guide.entry.roomUsed.name": "Felhasznált hely",
		"guide.entry.roomUsed.line":
			"A gyűrű megmutatja, mi tölti ki a beszélgetés helyét, és mennyi a becsült költsége. Ha majdnem tele van, az összefoglalót átviheted egy új beszélgetésbe.",
		"guide.entry.steerAReply.name": "Irányítsd a választ",
		"guide.entry.steerAReply.line":
			"Szerkessz egy üzenetet, készíts új választ, ágaztasd el a beszélgetést, vagy adj hozzá egy következő üzenetet. A /clear törli a piszkozatot a csatolmányokkal együtt. A Visszavonás visszahozza őket.",
		"guide.entry.asksFirst.name": "Alfy előbb kérdez",
		"guide.entry.asksFirst.line":
			"Ha egy kérés félreérthető, Alfy kattintható válaszokkal kérdez vissza.",
		"guide.entry.asksFirst.example": "Segíts laptopot választani.",
		"guide.entry.listenToAReply.name":
			"Hallgasd meg a választ vagy a dokumentumot",
		"guide.entry.listenToAReply.line":
			"Nyomd meg a hangszórót a válasz alatt, vagy egy dokumentum vagy jelentés tetején, és kövesd a szavakat, ahogy elhangzanak.",
		"guide.entry.listenToAReply.example":
			"Mesélj egy rövid történetet egy világítótorony-őrről.",

		// ── Make ───────────────────────────────────────────────────────────
		"guide.entry.documents.name": "Dokumentumok",
		"guide.entry.documents.line":
			"Közös szerkesztés: jelölj ki szöveget, kérdezd Alfyt, és bármelyik módosítását visszavonhatod.",
		"guide.entry.documents.example":
			"Fogalmazz meg egy udvarias levelet a bérbeadómnak az elromlott fűtésről.",
		"guide.entry.apps.name": "Alkalmazások",
		"guide.entry.apps.line":
			"Apró, működő eszközök: kvíz, számológép, nyilvántartó.",
		"guide.entry.apps.example":
			"Készíts kvízt a szorzótáblából egy kilencévesnek.",
		"guide.entry.canvases.name": "Táblák",
		"guide.entry.canvases.line":
			"Rendezd a diagramokat, térképeket és fotókat a táblán, és tűzz jegyzeteket a blokkokhoz vagy a tábla pontjaihoz.",
		"guide.entry.canvases.example":
			"Tervezz meg egy bécsi hétvégét egy táblán.",
		"guide.entry.pictures.name": "Képek",
		"guide.entry.pictures.line":
			"Készíts képet szavakból, vagy alakíts át egyet. A kép előzményeiben az „Alfy utasítása” gombbal olvashatod el az adott változat utasítását.",
		"guide.entry.pictures.example":
			"Rajzolj születésnapi képeslapot egy partisapkás rókával.",
		"guide.entry.videos.name": "Videók",
		"guide.entry.videos.line":
			"Készíts 5 vagy 10 másodperces klipet egy állóképből. A sebességmérő ikonnal a lejátszási sebességet állíthatod be. A hangszóró ikonnal módosíthatod a hangerőt vagy elnémíthatod a klipet. A kártyán a Továbbiak → Előzmények menüpontból újra lejátszhatsz egy korábbi klipet.",
		"guide.entry.videos.example":
			"Keltesd életre ezt a fotót: lassan begördülnek a hullámok.",
		"guide.entry.files.name": "Fájlok",
		"guide.entry.files.line":
			"A fájlt a kártyájáról nyithatod meg vagy töltheted le. A fájlpanel menüjében az elérhető műveletek közül választhatsz: Átnevezés, Hozzáadás projekthez, Amit Alfy kiolvasott belőle és Törlés.",
		"guide.entry.files.example":
			"Készíts Excel-táblázatot a havi háztartási költségvetésünkhöz.",
		"guide.entry.history.name": "Előzmények",
		"guide.entry.history.line":
			"Hasonlítsd össze vagy állítsd vissza a korábbi változatokat. Dokumentumokon és táblákon Alfy egy módosítását visszavonhatod, ha az érintett részek azóta nem változtak.",

		// ── It knows you ───────────────────────────────────────────────────
		"guide.entry.memory.name": "Memória",
		"guide.entry.memory.line":
			"A Tudásbázis Memória szakaszában témák szerint láthatod, mire emlékszik Alfy, és szerkeszd vagy távolítsd el bármelyik részletet. Ami már nem aktuális, a Korábbiak közé kerül. Az áttekintés rövid összefoglalót ad: megnyitáskor készül, és sosem kerül a beszélgetésekbe. A projektek emlékei a projektben maradnak. Ha a Memória be van kapcsolva, a bevonható korábbi beszélgetésekből is megjegyezhet részleteket. A korábban kizárt beszélgetések és részletek továbbra is kimaradnak. Kérd meg Alfy-t, ha egy korábbi beszélgetésben szeretnél keresni. Ha elérhető, nézd át a korábbi beszélgetésekből származó javaslatokat, és válaszd ki, melyeket tartod meg.",
		"guide.entry.instructions.name": "Utasítások",
		"guide.entry.instructions.line":
			"Amit Alfy minden beszélgetésben betart, vagy csak egy projektben.",
		"guide.entry.styleAndModel.name": "Stílus és modell",
		"guide.entry.styleAndModel.line":
			"Hogyan beszél Alfy, és melyik modell válaszol alapból.",
		"guide.entry.skills.name": "Készségek",
		"guide.entry.skills.line":
			"A Beállítások › Asszisztens › Készségek oldalon kezelheted a készségeidet, vagy saját változatot készíthetsz a beépített segítőkből. A törlést nyolc másodpercig vonhatod vissza.",
		"guide.entry.picturesAndVideos.name": "Képek és videók",
		"guide.entry.picturesAndVideos.line":
			"Alfy csak kérésre készít ilyet, és ki is kapcsolhatod.",
		"guide.entry.yourVoices.name": "Felolvasó hangok",
		"guide.entry.yourVoices.line":
			"Válassz hangot minden nyelvhez és kezdősebességet, vagy készíts saját hangot.",

		// ── Your things ────────────────────────────────────────────────────
		"guide.entry.knowledgeBase.name": "Tudásbázis",
		"guide.entry.knowledgeBase.line":
			"Az oldalsávon, az Útmutató mellett nyisd meg a Tudásbázist. A Dokumentumok szakaszban kereshetsz, szűrhetsz és fájlokat tölthetsz fel. A sor menüjéből kijelölheted az elemeket. Asztali nézetben a Táblázat oszlopai szerint rendezhetsz, és a megnyitott fájlt a lista mellé dokkolhatod.",
		"guide.entry.useADocument.name": "Dokumentum a beszélgetésben",
		"guide.entry.useADocument.line":
			"Válassz egy fájlt a Könyvtáradból, és kérdezz róla.",
		"guide.connectedAccounts.plex":
			"A Plexnél válaszd a Csatlakozás Plexszel gombot, engedélyezd az AlfyAI hozzáférését, majd válassz médiaszervert, ha több is megjelenik. A csatlakoztatott szerver adatlapján külön kapcsolhatod be a filmeket, a sorozatokat és a zenét. Kérdezhetsz előadókról, az albumok számlistájáról, újonnan hozzáadott albumokról és lejátszási listákról. Azt is megkérdezheted, mit néztél vagy hallgattál a csatlakoztatott Plex-fiókkal.",
		"guide.connectedAccounts.tasks":
			"A Google-kapcsolatban a Google Tasks kiválasztásával elolvashatod a listáidat és feladataidat. Módosításhoz kérj szerkesztési engedélyt, és kapcsold be az írást. Minden változtatást a beszélgetésben hagysz jóvá.",
		"guide.connectedAccounts.drive":
			"A Google-kapcsolatban a Google Drive kiválasztásával fájlokat kereshetsz és olvashatsz. Kezelési engedéllyel és az írás bekapcsolásával jóváhagyhatod a módosításokat, vagy linkkel bárkivel megoszthatsz egy fájlt.",
		"guide.connectedAccounts.gmail":
			"A Google-kapcsolatban a Gmail kiválasztásával leveleket kereshetsz és levélváltásokat olvashatsz. Ha kezelési engedélyt is kérsz és bekapcsolod az írást, minden módosítást a beszélgetésben hagysz jóvá.",
		"guide.entry.connectedAccounts.name": "Csatlakoztatott fiókok",
		"guide.entry.connectedAccounts.line":
			"Ha még nem kapcsoltál fiókot, az üzenetmező alatti Kapcsolatok gombbal juthatsz el a beállításhoz. A Beállítások › Kapcsolatok szakaszában válaszd ki a leveleidből, fájljaidból, fotóidból és naptáraidból azt, amit Alfy elolvashat. Microsoft-fiókonként választhatod ki a szolgáltatásokat. A munkahelyi vagy iskolai Teamsben csevegéseket, csatornabejegyzéseket és válaszokat olvashatsz, vagy fájlokat kereshetsz. Az üzenetküldést, a reakciókat és a fájlmódosításokat jóvá kell hagynod. Kereshetsz szabad időpontot az összes naptáradban, Outlook-névjegyet név vagy e-mail-cím alapján, és jóváhagyhatod a fájlok vagy események módosítását. Az Outlookban piszkozatot hozhatsz létre vagy szerkeszthetsz, és te döntöd el, mikor küldöd el. Ha elérhető, a Google Naptár szerkesztési engedélyét csatlakozáskor vagy később is kérheted. A megtalált Nextcloud-fájlok a válasz alatt jelennek meg: a képek az alkalmazásban nyílnak meg, és minden fájl a Nextcloudban nyílik meg. Az Apple-kapcsolatban kiválaszthatod, hogy az iCloud Mailt, a Naptárat vagy a Névjegyeket szeretnéd használni. Állítsd be a Bosch eBike Flow-fiókodat a Kapcsolatok oldalon, és válaszd ki, milyen kerékpáros adatokat olvashat Alfy. A Flow-ban megosztott kerékpár automatikusan megjelenik a kapcsolat részleteinél. Itt elnevezheted, majd kérdezhetsz Alfytól a kerékpárjaidról, az útjaidról és a megtett távolságról. Külön engedélyeddel Alfy az alkatrészek, a szervizelések és az akkumulátortesztek adatait, valamint egy út mérési adatait és útvonalát is lekérheti. Ha a szolgáltatás nem érhető el, jelzi a mentett adatok időpontját. Az OwnTracks-eszközt az adminisztrátor által hozzád rendelt felhasználónév eszközei közül választhatod ki. Ha a privát feldolgozás be van kapcsolva, az AlfyAI saját modellje az AlfyAI szerverén dolgozza fel a csatolt adatokat. Ezt a Kapcsolatok beállításaiban módosíthatod. Leválasztáskor az AlfyAI törli a mentett hozzáférést. A megerősítésben megtalálod, hol vonhatod vissza a hozzáférést, ha ezt a szolgáltatónál kell elvégezned.",
		"guide.entry.yourOk.name": "Jóváhagyásod nélkül semmi sem változik",
		"guide.entry.yourOk.line":
			"Alfy megkérdezi, mielőtt bármit módosít a fiókjaidban.",

		// ── Stay organized ─────────────────────────────────────────────────
		"guide.entry.projects.name": "Projektek",
		"guide.entry.projects.line":
			"A Projektek végén válaszd az Új projektet. Nyisd meg a projektet az utasítások beállításához, a fájlok hozzáadásához vagy a beszélgetések kereséséhez. A projekt törlésekor a beszélgetések a Legutóbbiak közé kerülnek, hacsak nem törlöd őket is. Mindkét művelet visszavonható.",
		"guide.entry.search.name": "Keresés",
		"guide.entry.search.line":
			"Válaszd az Új beszélgetés alatti Keresést. A legjobb találat kerül előre. A szűrőkkel szűkítheted a találatokat, gépelés előtt pedig gyorsműveletet választhatsz.",
		"guide.entry.tidySidebar.name": "Rendezd az oldalsávot",
		"guide.entry.tidySidebar.line":
			"Nagyobb képernyőn húzd az oldalsáv vagy a beszélgetés elemeit mutató panel szélét a szélesség módosításához. Rögzíts beszélgetéseket, húzd őket mappákba, vagy jelölj ki egyszerre többet. A Legutóbbiak alatt a Továbbiak régebbi beszélgetéseket mutat. Telefonon a beszélgetés címére koppintva nyithatod meg a beállításait.",
		"guide.entry.incognito.name": "Inkognitó",
		"guide.entry.incognito.line":
			"Olyan beszélgetés, amiből Alfy semmit sem tanul. Az első üzenet előtt használd az Inkognitó kapcsolót.",
		"guide.entry.home.name": "Kezdőlap",
		"guide.entry.home.line": "Ami most fut, a projektjeid és a heted.",

		// ── Your account ───────────────────────────────────────────────────
		"guide.entry.welcomeAndUpdates.name": "Üdvözlő diák és újdonságok",
		"guide.entry.welcomeAndUpdates.line":
			"Az üdvözlő diákon kiválaszthatod a nyelvet, a megjelenést és a beszélgetési stílust. A diák képeit megnyithatod nagyban, a képernyőhöz igazíthatod, nagyíthatod és húzhatod.",
		"guide.entry.languageAndLook.name": "Nyelv és megjelenés",
		"guide.entry.languageAndLook.line":
			"A Preferenciákban állítsd be a nyelveket, az időzónát és a megjelenést. Telefonon az oldalsávról nyithatod meg a Beállításokat.",
		"guide.entry.sendWithEnter.name": "Küldés Enterrel",
		"guide.entry.sendWithEnter.line":
			"Számítógépen az Enter elküldi az üzenetet, a Shift+Enter új sort kezd.",
		"guide.entry.twoStep.name": "Kétlépcsős bejelentkezés",
		"guide.entry.twoStep.line":
			"A Fiók szakaszban kapcsold be a kétlépcsős bejelentkezést, olvasd be a kódot egy hitelesítő alkalmazással, majd mentsd el a tartalék kódokat.",
		"guide.entry.yourData.name": "Az adataid",
		"guide.entry.yourData.line":
			"Az Adatok és adatvédelem szakaszban letöltheted az adataidat, importálhatod a ChatGPT-beszélgetéseidet vagy törölheted a fiókodat. A letöltés a mentett képeket, videókat és a csatlakoztatott fiókok listáját is tartalmazza.",
		"guide.entry.yourActivity.name": "A tevékenységed",
		"guide.entry.yourActivity.line":
			"A Beállításokban megnézheted az üzenetek, a tokenek és a becsült költség alakulását.",

		// ── Shortcuts and commands (the box at the end) ────────────────────
		"guide.shortcuts.title": "Gyorsbillentyűk és parancsok",
		"guide.shortcuts.search": "Keresés megnyitása",
		"guide.shortcuts.focus": "Ugrás az üzenetmezőre",
		"guide.shortcuts.send": "Küldés",
		"guide.shortcuts.newLine": "Új sor",
		"guide.shortcuts.close": "Menü vagy ablak bezárása",
		"guide.shortcuts.commandsLead":
			"Az üzenetmezőben a / jel után ezek közül választhatsz:",
	},
} as const;

export default guideDict;
