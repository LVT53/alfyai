// Legal copy (Redesign R6 — ADR 0044 Decision 5). ONE content source for the
// privacy policy: rendered by PrivacyPolicy.svelte at the public /privacy
// route, the single surface for the policy (no in-app modal).
//
// This is an accurate, product-grounded policy written from AlfyAI's actual
// data handling: accounts/sessions (auth service), conversations and files,
// local vs third-party cloud models (available-models/providers, per-model
// privacyPolicyUrl in the picker), memory + incognito (memory-controls,
// "saved-but-untracked"), connections with vault encryption and Data
// Locality (connections/locality, ADR 0044), usage/cost telemetry, Sentry
// error reports, and the Settings privacy controls (privacy-controls
// service: Account Data Archive, account erasure, Clear Memory and
// Knowledge, Clear Workspace Data — see ADR 0029-0032). It is NOT legal
// advice; it deliberately states no governing jurisdiction or statutory
// legal basis — counsel should confirm those before this is relied on for
// compliance.
//
// The renderer treats lines prefixed with "• " as list items.

const legalDict = {
	en: {
		"legal.privacy.title": "Privacy Policy",
		"legal.privacy.indexLabel": "Privacy policy sections",
		"legal.privacy.lastUpdatedLabel": "Last updated",
		"legal.privacy.lastUpdatedDate": "November 30, 2026",
		"legal.privacy.intro":
			'AlfyAI ("we", "us") is a personal AI assistant. This policy explains, in plain language, what data AlfyAI collects across the whole app — your account, conversations, files, memory, connected accounts, and usage telemetry — how that data is used, when it leaves our infrastructure, and the controls you have over it. It applies whenever you use AlfyAI. Privacy questions are welcome at levente@alfydesign.com.',

		"legal.privacy.section.dataCollected.title": "Information we collect",
		"legal.privacy.section.dataCollected.body":
			"Everything below is stored in your own account and kept isolated from every other user's data.\n" +
			"• Account details — your name, email address, and password. The password is stored only as a secure hash; we never store or see the password itself.\n" +
			"• Sessions and cookies — when you sign in, we set a session cookie so you stay signed in. We use no advertising or third-party tracking cookies.\n" +
			"• Conversations and files — your chats with the assistant, files you upload, and files the assistant generates for you.\n" +
			"• Memory — durable facts AlfyAI has learned about you to personalize replies (see “Memory and incognito conversations” below).\n" +
			"• Connected-account data — if you link external accounts, the data read from them while answering your requests, plus the encrypted credentials for those connections (see “Connections to your other accounts” below).\n" +
			"• Usage and cost telemetry — which model handled a request and how many tokens or dollars it cost, so we can operate the service and keep its costs honest.\n" +
			"• Error reports — if something breaks, limited technical reports (which can include your account identifier) go to our error-monitoring tooling so we can diagnose and fix the problem.",

		"legal.privacy.section.howWeUse.title": "How we use your information",
		"legal.privacy.section.howWeUse.body":
			"We use your data for four purposes:\n" +
			"• To provide the service — answering your messages, running the tools you ask for, and keeping your conversations, files, and connections available to you.\n" +
			"• To personalize — the memory feature uses what it has learned to make replies more relevant to you. You can turn this off at any time.\n" +
			"• To operate and improve AlfyAI — usage and cost telemetry shows which models are used and what they cost; error reports help us find and fix bugs.\n" +
			"• To keep your account secure — session and sign-in data protects access to your account.\n" +
			"We do not sell your data, show you advertising, or use your conversations to train AI models. Memory keeps information for your own account and uses it to personalize your replies.",

		"legal.privacy.section.aiProcessing.title":
			"AI models: local and cloud processing",
		"legal.privacy.section.aiProcessing.body":
			"You can choose a local or cloud model for a conversation.\n" +
			"• Local models — When you select a self-hosted Qwen model, it generates replies on AlfyAI hardware. The local inference request stays on our infrastructure. Connected services, web tools, and error monitoring can still make external requests as described below.\n" +
			"• Cloud models — If you choose a third-party cloud model, the provider can receive your message, relevant chat history, and connected-account results or summaries needed to answer. AlfyAI currently offers a Fireworks-hosted Kimi model and a direct DeepSeek API model. If the Fireworks model cannot complete an eligible request, AlfyAI can retry it with DeepSeek. The global fallback is self-hosted.\n" +
			"Each cloud provider processes requests under its own terms. Where available, the model picker links to the provider’s privacy policy.",

		"legal.privacy.section.connections.title":
			"Connections to your other accounts",
		"legal.privacy.section.connections.body":
			"You can connect your own external accounts — calendar, files, email, photos, tasks, media (for example Plex), location (for example OwnTracks), and contacts — so the assistant can work with them for you. Connections are entirely optional, and you choose which accounts to connect and which capabilities each connection may use.\n" +
			"• Reading — the assistant reads from a connection only to answer your requests.\n" +
			"• Writing — AlfyAI never changes a connected account on its own. Any write, such as creating a calendar event or sending an email, happens only after you explicitly review and confirm that specific action.\n" +
			"• Private processing for connections — when enabled, a local model summarizes supported connector results for cloud replies. AlfyAI can send the summary to the cloud model. If private processing is off, AlfyAI shows a one-time warning before first using connected data with a cloud model. You can continue or turn private processing on.\n" +
			"• Isolation and encryption — connection credentials and access tokens are encrypted at rest (AES-GCM), scoped to your account alone, and used to authenticate with the relevant connected service.",

		"legal.privacy.section.googleData.title": "Google user data",
		"legal.privacy.section.googleData.body":
			"When you connect a Google account, the permissions you grant determine which services AlfyAI can access. For Calendar and Contacts, AlfyAI uses that access to show calendars, events, availability, and matching contacts in chat. Depending on the services you enable, AlfyAI can also work with Gmail messages, Drive files, and Google Tasks. Calendar changes require separate editing permission and your confirmation of the individual change.\n" +
			"Google’s API Services User Data Policy and its Limited Use requirements apply to both data received from Google Workspace APIs and information derived from it. AlfyAI uses that data to provide the connected features you use. We do not sell it, use it for advertising, or use it ourselves to train or improve generalized AI models. The sections on AI models and connections explain when a provider can receive data or a summary.\n" +
			"You can remove the connection in Settings, revoke AlfyAI’s access in your Google Account, and delete saved chats or clear workspace data in AlfyAI. Removing the connection removes its stored credentials and stops future access through it. Details already included in saved chats can remain until you delete them.",

		"legal.privacy.section.memory.title": "Memory and incognito conversations",
		"legal.privacy.section.memory.body":
			"To personalize replies, AlfyAI can learn durable facts about you across chats — your preferences, recurring context, ongoing projects. Memory lives in your account and is used only to make your own replies better. You have two controls:\n" +
			"• Turn memory off — in Settings, at any time. This pauses new learning while keeping what is already remembered; you can separately erase remembered content (see “Your controls and rights”).\n" +
			"• Incognito conversations — an incognito chat works fully normally, but nothing from it is learned into memory or recorded in usage analytics. It is saved to your account so you can revisit it, but it is never tracked or used to personalize future replies (“saved-but-untracked”).",

		"legal.privacy.section.sharing.title": "When your data leaves AlfyAI",
		"legal.privacy.section.sharing.body":
			"We do not sell your data or share it for advertising. These services can receive data when you use AlfyAI.\n" +
			"• Cloud model providers receive requests for the cloud models you choose, including eligible retries through a fallback provider.\n" +
			"• Web tools use Parallel Web Systems for search, page extraction, and image search. These requests can include search terms, a search objective derived from your request, or addresses to fetch. Other public sites can receive requests when AlfyAI loads a page or resource. External map tile services can receive tile coordinates for the area being displayed.\n" +
			"• Sentry receives limited technical error reports to help diagnose problems. Reports can include your AlfyAI account identifier.\n" +
			"• Connected services receive authorization and API requests required to read the data you ask for or carry out changes you confirm. This applies with both local and cloud models.",

		"legal.privacy.section.retention.title": "How long we keep your data",
		"legal.privacy.section.retention.body":
			"Saved chats, files, and remembered information can remain available while your account is active. You can delete individual chats and use Settings to clear memory, knowledge, or workspace data, or erase your account. Disconnecting an account stops access through that connection. Use the relevant deletion controls for information already saved in your workspace.\n" +
			"Restricted operational backups can retain older copies until they rotate out. After account erasure, anonymous aggregate usage and cost totals can remain. A cloud provider’s handling of requests it received is governed by its own terms.",

		"legal.privacy.section.security.title": "Security",
		"legal.privacy.section.security.body":
			"Your password is stored only as a secure hash, and sessions use HTTP-only cookies. Connected-account credentials and tokens are encrypted at rest using AES-GCM. Every user's data — conversations, files, memory, connections — is strictly scoped to their own account. Sensitive actions such as exporting your data, clearing data, or erasing your account require you to re-confirm your password. We apply reasonable technical and organizational measures to protect your data, but no online service can guarantee absolute security — please use a strong, unique password.",

		"legal.privacy.section.rights.title": "Your controls and rights",
		"legal.privacy.section.rights.body":
			"Settings gives you direct, self-serve controls — no support request needed — and we offer them to everyone, regardless of where you live:\n" +
			"• Export — download an Account Data Archive at any time: a password-confirmed ZIP containing your chat messages, app-controlled memory, uploaded and generated files, analytics, and related workspace records. It is designed for personal review in human-readable form, not as a machine-importable backup.\n" +
			"• Erase your account — account erasure permanently deletes your account and personal workspace data after any of your running work is safely stopped. See the retention section for backups and anonymous aggregate totals.\n" +
			"• Clear narrower slices — Clear Memory and Knowledge erases what the assistant has learned about you along with your uploaded knowledge; Clear Workspace Data resets your workspace. Both work without deleting your account.\n" +
			"• Day-to-day controls — turn memory off, use incognito conversations, choose locally run models, and turn on private, on-device processing for connections.\n" +
			"To correct your account details, or for any other request about your data, email levente@alfydesign.com.",

		"legal.privacy.section.children.title": "Children",
		"legal.privacy.section.children.body":
			"AlfyAI is not directed to children, and we do not knowingly collect personal data from them. If you believe a child has been using AlfyAI, contact us and we will delete the account and its data.",

		"legal.privacy.section.changes.title": "Changes to this policy",
		"legal.privacy.section.changes.body":
			'We may update this policy as AlfyAI\'s features evolve. Changes are reflected in the "Last updated" date above, and the current version is always available at this page. If a change meaningfully reduces your privacy, we will announce it in the app before it takes effect.',

		"legal.privacy.section.contact.title": "Contact us",
		"legal.privacy.section.contact.body":
			"Entity: AlfyAI, a small, independently operated service. This policy is written to describe plainly and accurately what actually happens to your data, rather than as formal legal boilerplate. Questions, requests, or complaints about this policy or your data can be sent to levente@alfydesign.com — a person reads and answers every message.",
	},
	hu: {
		"legal.privacy.title": "Adatvédelmi irányelvek",
		"legal.privacy.indexLabel": "Az adatvédelmi irányelvek szakaszai",
		"legal.privacy.lastUpdatedLabel": "Utolsó frissítés",
		"legal.privacy.lastUpdatedDate": "2026. november 30.",
		"legal.privacy.intro":
			'Az AlfyAI ("mi") egy személyes AI-asszisztens. Ez a dokumentum közérthetően leírja, milyen adatokat gyűjt az AlfyAI az alkalmazás egészében — a fiókod, a beszélgetéseid, a fájljaid, a memória, a csatlakoztatott fiókjaid és a használati adatok —, hogyan használjuk fel ezeket, mikor hagyják el az infrastruktúránkat, és milyen eszközeid vannak felettük. Az irányelvek az AlfyAI minden használatára vonatkoznak. Adatvédelmi kérdéseiddel fordulj hozzánk bizalommal a levente@alfydesign.com címen.',

		"legal.privacy.section.dataCollected.title": "Milyen adatokat gyűjtünk",
		"legal.privacy.section.dataCollected.body":
			"Az alábbiak mind a saját fiókodban tárolódnak, minden más felhasználó adataitól elkülönítve.\n" +
			"• Fiókadatok — a neved, az e-mail-címed és a jelszavad. A jelszót kizárólag biztonságos hash formájában tároljuk; magát a jelszót soha nem tároljuk és nem látjuk.\n" +
			"• Munkamenetek és sütik — bejelentkezéskor munkamenet-sütit állítunk be, hogy bejelentkezve maradj. Hirdetési vagy harmadik féltől származó követő sütiket nem használunk.\n" +
			"• Beszélgetések és fájlok — az asszisztenssel folytatott csevegéseid, a feltöltött fájljaid és az asszisztens által neked generált fájlok.\n" +
			"• Memória — tartós tények, amelyeket az AlfyAI rólad tanult meg a válaszok személyre szabásához (lásd lentebb: „Memória és inkognitó beszélgetések”).\n" +
			"• Csatlakoztatott fiókok adatai — ha külső fiókokat kapcsolsz össze, a kéréseid megválaszolása közben belőlük kiolvasott adatok, valamint a kapcsolatok titkosított hitelesítő adatai (lásd lentebb: „Kapcsolatok a többi fiókodhoz”).\n" +
			"• Használati és költségadatok — melyik modell dolgozta fel a kérést, és az mennyi tokenbe vagy dollárba került, hogy üzemeltetni tudjuk a szolgáltatást, és átláthatóak maradjanak a költségei.\n" +
			"• Hibajelentések — ha valami elromlik, korlátozott terjedelmű technikai jelentések (amelyek tartalmazhatják a fiókazonosítódat) kerülnek a hibafigyelő eszközünkbe, hogy diagnosztizálni és javítani tudjuk a problémát.",

		"legal.privacy.section.howWeUse.title":
			"Hogyan használjuk fel az adataidat",
		"legal.privacy.section.howWeUse.body":
			"Az adataidat négy célra használjuk:\n" +
			"• A szolgáltatás nyújtásához — az üzeneteid megválaszolásához, az általad kért eszközök futtatásához, és hogy a beszélgetéseid, fájljaid és kapcsolataid elérhetőek legyenek számodra.\n" +
			"• Személyre szabáshoz — a memória funkció a megtanult dolgok alapján teszi relevánsabbá a válaszokat. Ezt bármikor kikapcsolhatod.\n" +
			"• Az AlfyAI üzemeltetéséhez és fejlesztéséhez — a használati és költségadatokból látjuk, mely modellek futnak és mennyibe kerülnek; a hibajelentések segítenek megtalálni és kijavítani a hibákat.\n" +
			"• A fiókod biztonságához — a munkamenet- és bejelentkezési adatok védik a fiókodhoz való hozzáférést.\n" +
			"Az adataidat nem adjuk el, nem mutatunk neked hirdetéseket, és a beszélgetéseidet nem használjuk AI-modellek tanítására. A memória a saját fiókodban tárolja a megjegyzett információkat, és ezekkel szabja személyre a válaszaidat.",

		"legal.privacy.section.aiProcessing.title":
			"AI-modellek: helyi és felhőalapú feldolgozás",
		"legal.privacy.section.aiProcessing.body":
			"A beszélgetéshez helyi vagy felhőben futó modellt választhatsz.\n" +
			"• Helyi modellek — Ha az AlfyAI által üzemeltetett Qwen modellt választod, az a saját hardverünkön készíti el a válaszokat. A modellnek küldött kérés az infrastruktúránkon belül marad. A csatlakoztatott szolgáltatások, a webes eszközök és a hibafigyelés továbbra is indíthatnak külső kéréseket az alább leírtak szerint.\n" +
			"• Felhőben futó modellek — Ha külső szolgáltató modelljét választod, a szolgáltató megkaphatja az üzenetedet, a beszélgetés releváns előzményeit, valamint a válaszhoz szükséges adatokat vagy összefoglalókat a csatlakoztatott fiókokból. Az AlfyAI jelenleg a Fireworks által futtatott Kimi modellt és a DeepSeek közvetlen API-ját kínálja. Ha a Fireworks modellje bizonyos hibák miatt nem tudja teljesíteni a kérést, az AlfyAI újrapróbálhatja a DeepSeekkel. Az általános tartalékmodell saját infrastruktúrán fut.\n" +
			"A felhőszolgáltatók a saját feltételeik szerint kezelik a kéréseket. Ha elérhető, a modellválasztóban megtalálod a szolgáltató adatvédelmi tájékoztatóját.",

		"legal.privacy.section.connections.title": "Kapcsolatok a többi fiókodhoz",
		"legal.privacy.section.connections.body":
			"Csatlakoztathatod a saját külső fiókjaidat — naptár, fájlok, e-mail, fényképek, feladatok, média (például Plex), helymeghatározás (például OwnTracks) és névjegyek —, hogy az asszisztens dolgozhasson velük a nevedben. A kapcsolatok teljesen opcionálisak: te döntöd el, mely fiókokat csatlakoztatod, és az egyes kapcsolatok mely képességeit engedélyezed.\n" +
			"• Olvasás — az asszisztens csak a kéréseid megválaszolásához olvas egy kapcsolatból.\n" +
			"• Írás — az AlfyAI soha nem módosít egy csatlakoztatott fiókot magától. Minden írás — például egy naptáresemény létrehozása vagy egy e-mail elküldése — csak azután történik meg, hogy kifejezetten átnézted és jóváhagytad az adott műveletet.\n" +
			"• A kapcsolatok privát feldolgozása — ha bekapcsolod, egy helyi modell összefoglalja a támogatott kapcsolatokból beolvasott adatokat a felhőben készülő válaszhoz. Az AlfyAI elküldheti ezt az összefoglalót a felhőben futó modellnek. Ha a privát feldolgozás ki van kapcsolva, az AlfyAI egyszeri figyelmeztetést jelenít meg, mielőtt először használna kapcsolati adatokat egy felhőben futó modellhez. Folytathatod a műveletet, vagy bekapcsolhatod a privát feldolgozást.\n" +
			"• Elkülönítés és titkosítás — a kapcsolatok hitelesítő adatai és hozzáférési tokenjei titkosítva tárolódnak (AES-GCM), kizárólag a te fiókodhoz kötődnek, és a csatlakoztatott szolgáltatásnál történő hitelesítésre használjuk őket.",

		"legal.privacy.section.googleData.title": "Google-felhasználói adatok",
		"legal.privacy.section.googleData.body":
			"Google-fiók csatlakoztatásakor az általad megadott engedélyek határozzák meg, hogy az AlfyAI mely szolgáltatásokhoz férhet hozzá. A Naptár és a Névjegyek adataiból az AlfyAI megjelenítheti a beszélgetésben a naptárakat, eseményeket, a szabad időpontokat és a keresésnek megfelelő névjegyeket. Az engedélyezett szolgáltatásoktól függően az AlfyAI Gmail-üzenetekkel, Drive-fájlokkal és Google Tasks-feladatokkal is dolgozhat. A naptár módosításához külön szerkesztési engedély és az adott változtatás jóváhagyása szükséges.\n" +
			"A Google API-szolgáltatások felhasználói adatokra vonatkozó irányelvei és a korlátozott felhasználás követelményei a Google Workspace API-kból kapott adatokra és az azokból származó információkra egyaránt vonatkoznak. Az AlfyAI ezeket az adatokat az általad használt kapcsolati funkciókhoz használja fel. Az adatokat nem adjuk el, nem használjuk hirdetésre, és nem használjuk általános célú AI-modellek tanítására vagy továbbfejlesztésére. A modellekről és kapcsolatokról szóló szakaszok leírják, mikor kaphat egy szolgáltató adatot vagy összefoglalót.\n" +
			"A Beállításokban eltávolíthatod a kapcsolatot, a Google-fiókodban visszavonhatod az AlfyAI hozzáférését, az AlfyAI-ban pedig törölheted a mentett beszélgetéseket vagy a munkaterület adatait. A kapcsolat eltávolítása törli a tárolt hitelesítő adatokat, és megszünteti a további hozzáférést ezen a kapcsolaton keresztül. A mentett beszélgetésekbe már bekerült adatok a beszélgetés törléséig megmaradhatnak.",

		"legal.privacy.section.memory.title": "Memória és inkognitó beszélgetések",
		"legal.privacy.section.memory.body":
			"A válaszok személyre szabásához az AlfyAI a beszélgetéseken átívelően tartós tényeket tanulhat meg rólad — a preferenciáidat, visszatérő kontextust, futó projektjeidet. A memória a fiókodban él, és kizárólag arra szolgál, hogy a saját válaszaid jobbak legyenek. Két eszközöd van:\n" +
			"• A memória kikapcsolása — a Beállításokban, bármikor. Ez szünetelteti az új tanulást, de megtartja a már megjegyzett dolgokat; a megjegyzett tartalmat külön is törölheted (lásd: „Az adataid feletti irányítás és a jogaid”).\n" +
			"• Inkognitó beszélgetések — az inkognitó beszélgetés teljesen normálisan működik, de semmi nem kerül belőle a memóriába, és a használati statisztikákba sem. Elmentődik a fiókodba, hogy később visszanézhesd, de soha nem követjük, és nem használjuk a jövőbeli válaszaid személyre szabásához („elmentve, de nem követve”).",

		"legal.privacy.section.sharing.title":
			"Mikor hagyják el az adataid az AlfyAI-t",
		"legal.privacy.section.sharing.body":
			"Az adataidat nem adjuk el, és hirdetés céljából nem osztjuk meg. Az AlfyAI használata közben az alábbi szolgáltatások kaphatnak adatokat.\n" +
			"• A felhőben futó modellek szolgáltatói megkapják a választott modellekhez küldött kéréseket. Ha egy kérés tartalékmodellre kerül, annak szolgáltatója is megkaphatja.\n" +
			"• A webes eszközök a Parallel Web Systems szolgáltatásait használják kereséshez, oldalak tartalmának lekéréséhez és képkereséshez. A kérések tartalmazhatnak keresőkifejezéseket, az üzeneted alapján meghatározott keresési célt vagy lekérendő címeket. Más nyilvános webhelyek is kaphatnak kérést, amikor az AlfyAI betölt egy oldalt vagy más erőforrást. A külső térképszolgáltatók megkaphatják a megjelenített területhez tartozó térképcsempék koordinátáit.\n" +
			"• A Sentry korlátozott terjedelmű technikai jelentéseket kap a hibák kivizsgálásához. A jelentések tartalmazhatják az AlfyAI-fiókod azonosítóját.\n" +
			"• A csatlakoztatott szolgáltatások megkapják a hozzáférés engedélyezéséhez, a kért adatok olvasásához vagy az általad jóváhagyott változtatásokhoz szükséges kéréseket. Ez helyi és felhőben futó modell használatakor egyaránt érvényes.",

		"legal.privacy.section.retention.title": "Meddig őrizzük az adataidat",
		"legal.privacy.section.retention.body":
			"A mentett beszélgetések, fájlok és megjegyzett információk elérhetők maradhatnak, amíg a fiókod aktív. Törölheted az egyes beszélgetéseket, a Beállításokban pedig törölheted a memóriát, a tudást, a munkaterület adatait vagy a teljes fiókot. A kapcsolat eltávolítása megszünteti a hozzáférést azon a kapcsolaton keresztül. A munkaterületen már mentett információkat a hozzájuk tartozó törlési lehetőséggel távolíthatod el.\n" +
			"A korlátozott hozzáférésű üzemeltetési mentések a lecserélésükig régebbi másolatokat tartalmazhatnak. A fiók törlése után névtelen, összesített használati és költségadatok maradhatnak meg. A felhőszolgáltatók saját feltételeik szerint kezelik a hozzájuk elküldött kéréseket.",

		"legal.privacy.section.security.title": "Biztonság",
		"legal.privacy.section.security.body":
			"A jelszavadat kizárólag biztonságos hash formájában tároljuk, a munkamenetek pedig csak HTTP-n keresztül elérhető (HTTP-only) sütiket használnak. A csatlakoztatott fiókjaid hitelesítő adatai és tokenjei AES-GCM titkosítással tárolódnak. Minden felhasználó adatai — beszélgetések, fájlok, memória, kapcsolatok — szigorúan a saját fiókjához kötődnek. Az érzékeny műveletekhez, mint az adataid exportálása, az adatok törlése vagy a fiók törlése, újra meg kell erősítened a jelszavadat. Ésszerű technikai és szervezeti intézkedéseket alkalmazunk az adataid védelmére, de egyetlen online szolgáltatás sem garantálhat teljes biztonságot — kérjük, használj erős, egyedi jelszót.",

		"legal.privacy.section.rights.title":
			"Az adataid feletti irányítás és a jogaid",
		"legal.privacy.section.rights.body":
			"A Beállításokban közvetlen, önkiszolgáló eszközök állnak rendelkezésedre — nem kell hozzájuk ügyfélszolgálati kérés —, és mindenkinek felajánljuk őket, függetlenül attól, hol élsz:\n" +
			"• Exportálás — bármikor letölthetsz egy Fiókadat-archívumot: egy jelszóval megerősített ZIP-fájlt, amely tartalmazza a csevegéseidet, az alkalmazás által kezelt memóriádat, a feltöltött és generált fájljaidat, az analitikai adataidat és a kapcsolódó munkaterületi rekordokat. Személyes áttekintésre készül, ember által olvasható formában — nem gépi importálásra alkalmas biztonsági mentésként.\n" +
			"• A fiókod törlése — a fiók törlése véglegesen eltávolítja a fiókodat és a személyes munkaterületi adataidat, miután a hozzád tartozó futó munkák biztonságosan leálltak. A biztonsági mentésekről és a névtelen összesítésekről az adatmegőrzési szakaszban olvashatsz.\n" +
			"• Szűkebb adatkörök törlése — a Memória és tudás törlése eltávolítja, amit az asszisztens rólad tanult, a feltöltött tudásoddal együtt; a Munkaterületi adatok törlése visszaállítja a munkaterületedet. Mindkettő a fiókod törlése nélkül működik.\n" +
			"• Mindennapi eszközök — kapcsold ki a memóriát, használj inkognitó beszélgetéseket, válassz helyben futó modelleket, és kapcsold be a privát, helyi feldolgozást a kapcsolatokhoz.\n" +
			"A fiókadataid javításához vagy bármilyen más, az adataiddal kapcsolatos kéréshez írj a levente@alfydesign.com címre.",

		"legal.privacy.section.children.title": "Gyermekek",
		"legal.privacy.section.children.body":
			"Az AlfyAI nem gyermekeknek szól, és tudatosan nem gyűjtünk tőlük személyes adatokat. Ha úgy gondolod, hogy egy gyermek használta az AlfyAI-t, vedd fel velünk a kapcsolatot, és töröljük a fiókot az adataival együtt.",

		"legal.privacy.section.changes.title": "Az irányelvek változásai",
		"legal.privacy.section.changes.body":
			"Az AlfyAI funkcióinak fejlődésével frissíthetjük ezt a dokumentumot. A változásokat a fenti „Utolsó frissítés” dátum jelzi, és az aktuális változat mindig elérhető ezen az oldalon. Ha egy változás érdemben csökkentené az adataid védelmét, még a hatálybalépése előtt bejelentjük az alkalmazásban.",

		"legal.privacy.section.contact.title": "Kapcsolatfelvétel",
		"legal.privacy.section.contact.body":
			"Üzemeltető: AlfyAI, egy kicsi, függetlenül működtetett szolgáltatás. Ez a dokumentum arra törekszik, hogy egyszerűen és pontosan leírja, mi történik valójában az adataiddal — nem formális jogi sablonszöveg. Az irányelvekkel vagy az adataiddal kapcsolatos kérdéseidet, kéréseidet vagy panaszaidat a levente@alfydesign.com címre küldheted — minden üzenetet ember olvas és válaszol meg.",
	},
} as const;

export default legalDict;

// Stable render order for PrivacyPolicy.svelte — keeps the single content
// source authoritative over section ordering (not left to object key order).
// Order: collection → use → AI processing → connections → Google data → memory → sharing →
// retention → security → rights → children → changes → contact.
export const PRIVACY_POLICY_SECTIONS = [
	"dataCollected",
	"howWeUse",
	"aiProcessing",
	"connections",
	"googleData",
	"memory",
	"sharing",
	"retention",
	"security",
	"rights",
	"children",
	"changes",
	"contact",
] as const;
