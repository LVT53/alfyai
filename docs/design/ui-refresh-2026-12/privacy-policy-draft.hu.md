# Adatvédelmi irányelvek

Utolsó frissítés: (a nap, amikor ez a változat megjelenik)

Az AlfyAI („mi”) egy privát AI-asszisztens. Ez a dokumentum közérthetően leírja, mit tárol rólad az AlfyAI, mit küld el más szolgáltatásoknak és miért, ki láthatja, meddig marad meg, és mit tehetsz vele. Azt írja le, amit az alkalmazás valóban csinál. Adatvédelmi kérdéseiddel fordulj hozzánk bizalommal a levente@alfydesign.com címen.

## Erről a dokumentumról

- Az AlfyAI egy kis, meghívott körnek (családnak és barátoknak) működik. Nyilvános regisztráció nincs: minden fiókot egy admin hoz létre.
- Az AlfyAI nem cég, hanem egy független projekt, amelyet egyetlen ember üzemeltet; ő felel érte és az adataidért (ő az adatkezelő). Amikor ez a dokumentum „mi”-ről beszél, őt érti alatta.
- Az AlfyAI a saját szerverünkön fut, Magyarországon. A beszélgetéseid, a fájljaid, a memóriád és a beállításaid itt tárolódnak.
- Néhány funkció külső szolgáltatásnak is küld adatot: egy általad választott, felhőben futó AI-modellnek, a webes keresésnek, egy csatlakoztatott fióknak, illetve a hibajelentésekhez. Ez a dokumentum mindegyiket megnevezi, és leírja, mit kap. Csak annyit küldünk, amennyi az adott funkcióhoz kell: a memóriád és a csatlakoztatott fiókjaid csak akkor jutnak el egy felhőben futó modellhez, ha a szolgáltatója nem tárol adatot, a háttérfeladatok pedig sosem hagyják el a saját hardverünket.
- Ez a dokumentum az AlfyAI alkalmazásra és a nyilvános oldalaira vonatkozik (belépés, Az AlfyAI-ról és ez az oldal). Egy csatlakoztatott szolgáltatás vagy egy általad választott felhőszolgáltató a saját adatvédelmi szabályai szerint is kezeli, amit megkap.

## Röviden

- A beszélgetéseid, a fájljaid, a memóriád és a beállításaid a szerverünkön, csak a saját fiókodban tárolódnak. Más tagok nem látják őket.
- Minden beszélgetéshez te választod ki az AI-modellt. A saját hardverünkön futó modell nálunk tartja a kérést. A felhőben futó modell megkapja az üzeneteidet, amit csatolsz, és a megjelenített nevedet, de az e-mail-címedet soha.
- A memóriád és a csatlakoztatott fiókjaid csak akkor jutnak el egy felhőben futó modellhez, ha a szolgáltatója „Nem tárol adatot” jelölést kapott: a feltételei szerint nem tanít rajta, és nem őrzi meg, amit kap. A csatlakoztatott adatok ilyenkor is csak a saját modellünk összefoglalójaként mennek ki, hacsak ezt ki nem kapcsolod.
- A memória abból tanul, amit írsz, hogy a válaszok hozzád igazodjanak. Megnézheted, módosíthatod és törölheted, amit megjegyzett, kikapcsolhatod, vagy használhatsz inkognitó beszélgetést.
- A többi fiókod (Google, Microsoft, Apple és mások) csatlakoztatása választható. Az AlfyAI csak a beszélgetéseidhez olvassa őket, a kattintásod nélkül semmit nem módosít, és leválasztáskor visszavonja a hozzáférését, ahol a szolgáltatás ezt lehetővé teszi.
- A webes keresést a Parallel Web Systems végzi. A hibajelentések a Sentryhez kerülnek, csak a fiókazonosítóddal.
- Az adataidat nem adjuk el, nem mutatunk neked hirdetéseket, és a beszélgetéseidet nem használjuk AI-modellek tanítására.
- A Beállításokban magad töltheted le az összes adatodat, törölheted egy részüket, vagy a teljes fiókodat.

## A fiókod és a bejelentkezés

Amit a fiókodról tárolunk:

- A neved, az e-mail-címed és a szereped (tag vagy admin). A fiókodat egy admin hozza létre, és ő adja meg az első jelszavadat. A nevedet, az e-mail-címedet és a jelszavadat a Beállításokban módosíthatod.
- A jelszavadat, kizárólag bcrypt-hash formájában. Magát a jelszót soha nem tároljuk, és nem is tudjuk kiolvasni.
- A kétlépcsős bejelentkezést, ha bekapcsolod: a hitelesítő alkalmazásod titkos kulcsát titkosítva, a tartalékkódjaidat pedig csak kulcsos hash formájában. Minden tartalékkód egyszer használható.
- A munkameneteidet. Bejelentkezéskor egy véletlenszerű tokent hozunk létre. A böngésződ egy sütiben tartja, mi pedig csak a hash-ét tároljuk. Egy munkamenet 2,5 napig tart, vagy 17 napig, ha bejelölöd az „Emlékezz rám” lehetőséget. Kijelentkezéskor véget ér, a lejárt munkameneteket pedig percek alatt automatikusan töröljük.
- A beállításaidat: a nyelvet, a témát, az alapértelmezett modellt, a beszélgetéscímek nyelvét, az időzónádat (a böngésződ felismeri, és módosíthatod), a személyes utasításaidat (minden beszélgetésre érvényes szöveg, amelyet te írsz), a felolvasási hangjaidat és a felolvasás sebességét, valamint a memóriára, a képekre és videókra, a „Küldés Enterrel” lehetőségre és a csatlakoztatott adatokra vonatkozó választásaidat.
- Ha ez a telepítés OwnTrackset használ, a hozzád rendelt OwnTracks-felhasználót, amelyet az admin állít be.
- A profilképedet, ha feltöltesz egyet.
- Azt, hogy mikor voltál utoljára aktív (legfeljebb ötpercenként frissül).

Amit nem tárolunk:

- A sikertelen bejelentkezéseket csak a szerver memóriájában számoljuk, 15 percig, hogy lassítsuk a jelszótalálgatást. Túl sok hiba után minden új próbálkozás előtt néhány másodpercet várni kell, de soha nem zárunk ki. Ezeket a számokat nem mentjük el.
- Az alkalmazás nem tárolja a fiókodhoz kötve az IP-címedet és az eszközöd adatait. Az egyetlen kivétel a böngészős értesítés; erről a „Webes keresés, kutatás és térképek” szakaszban olvashatsz.

## Sütik és böngészőtárhely

Az AlfyAI három sütit használ. Egyik sem hirdetési, elemzési vagy követési célú, és harmadik féltől származó süti nincs.

- A `session` bejelentkezve tart. Az oldal szkriptjei nem olvashatják, csak HTTPS-en utazik, és más webhelyek nem használhatják a háttérben. 2,5 napig él, vagy 17 napig az „Emlékezz rám” beállítással.
- A `signin_attempt` csak a kétlépcsős bejelentkezés közben létezik, a jelszó és a kód között. Az oldal szkriptjei nem olvashatják, csak a bejelentkezési címekre kerül el, és öt percig él.
- Egy nyelvi süti ezen az eszközön megjegyzi a választott nyelvet (English vagy Magyar), így az oldalak kijelentkezve is ezen a nyelven jelennek meg. Bejelentkezés előtt az angol az alapértelmezett. A nyilvános oldalak English | Magyar váltója és az alkalmazás nyelvi beállítása is ezt írja, az alkalmazás pedig minden betöltéskor frissíti a fiókod nyelvével. Csak a nyelvet tartalmazza, és nem része a fiókodnak.

A böngésződ az eszközödön is megőriz néhány dolgot, hogy az oldalak már betöltéskor jól nézzenek ki. Ezek addig maradnak meg, amíg a böngészőben nem törlöd a webhely adatait:

- A helyi tárhelyen (local storage): a témád, a nyelved, a kiválasztott modell és gondolkodási szint, a böngésződ által felismert időzóna, az oldalsáv és a panelek elrendezése, hogy mely kapcsolatokat kapcsoltad ki egy beszélgetésben, és hogy láttál-e már egy tippet.
- A munkamenet-tárhelyen (session storage), csak amíg a lap nyitva van: a kezdőoldalon elkezdett szöveged, és hogy hol tartottál a görgetésben.

Az AlfyAI oldalai nem töltenek be szkriptet, betűtípust vagy képet más webhelyekről. A betűtípusainkat maga az AlfyAI szolgálja ki. Ha a hibajelentés be van kapcsolva, a böngésződ hibajelentéseket küld a Sentrynek (lásd: „Használati adatok, naplók és hibajelentések”).

## Beszélgetések és projektek

- Minden beszélgetés elmentődik a fiókodba: az üzeneteid, a válaszok, a modell gondolatmenete, ha megmutat ilyet, a használt eszközök az eredményeik rövid összefoglalójával (legfeljebb 1500 karakter), a hivatkozott források és a csatolt fájljaid.
- Minden beszélgetéshez a saját hardverünkön futó modell ír rövid címet az első üzenetváltás alapján. Hosszú beszélgetésekben a régebbi részeket is összefoglalhatja, hogy a beszélgetés elférjen. Ezek az összefoglalók a beszélgetéssel együtt mentődnek.
- Ha egy beszélgetésben írtál valamit, de nem küldted el, piszkozatként elmentjük a szerveren, hogy egy újratöltés után is meglegyen. Elküldéskor töröljük.
- A projektek beszélgetéseket és fájlokat fognak össze. Egy projekt memóriája a projekten belül marad.
- Az AlfyAI keresési indexet tart a beszélgetéseidről és a dokumentumaidról, hogy kereshess bennük. A sajátjaidban csak te kereshetsz.
- Ha az AlfyAI kérdez tőled valamit egy beszélgetésben, a kérdés és a válaszod a beszélgetéssel együtt mentődik.
- Az AlfyAI-ban nem lehet beszélgetést megosztani más tagokkal vagy nyilvánosan.
- Beszélgetéseket importálhatsz egy ChatGPT-exportból. Te választod ki, mely beszélgetéseket hozod át. Az AlfyAI a szerverünkön olvassa be az exportot, csak a kiválasztott beszélgetéseket tartja meg, a ZIP-fájlt pedig nem őrzi meg. Minden importált beszélgetésről a saját hardverünkön futó modell ír rövid összefoglalót.
- Egy beszélgetés törlése eltávolítja az üzeneteit, a benne készült, máshol nem használt fájlokat és más dolgokat, a kutatási jelentéseit, és azt, amit a memória belőle tanult. A használati adatok megmaradnak, de a beszélgetés címe nélkül (lásd: „Használati adatok, naplók és hibajelentések”).

## Inkognitó beszélgetések

- Az inkognitót a beszélgetés indításakor, az első üzenet előtt választod ki. Utána az egész beszélgetésre érvényes marad. Nem kapcsolható ki, így később sem tanulhat belőle semmi.
- A memória nem tanul az inkognitó beszélgetésből, és megjegyzett információ sem kerül bele. A „/remember” parancs itt nem működik.
- „Elmentve, de nem követve”: ugyanúgy elmentődik, mint bármely más beszélgetés, megjelenik a beszélgetéslistádban és a keresésben, benne van az adatletöltésedben, és törölheted. A válaszai viszont kimaradnak a használati és költségstatisztikákból, az eszközhasználati és a memóriatevékenységi nyilvántartásból, az alábbi néhány bejegyzés kivételével.
- Az általad választott modell ugyanúgy megkapja, mint bármely más beszélgetést, és ez lehet felhőben futó modell is. A webes keresés, a csatlakoztatott fiókok és a többi eszköz a szokásos módon működik, ugyanazokkal a korlátokkal arra nézve, hogy mi juthat el egy felhőben futó modellhez.
- Néhány bejegyzés így is készül, de egyik sem tartalmazza a beszélgetés címét: egy jegyzet arról, hogy a beszélgetés létezik (a havi beszélgetésszámhoz), a hozzá tartozó segédmodell-hívások és webes keresések költségadatai, valamint a minden válaszról készülő névtelen futási bejegyzés (lásd: „Használati adatok, naplók és hibajelentések”).

## Feltöltések és a Tudásbázis

- A beszélgetéshez vagy a Tudásbázisodhoz feltöltött fájlok a szerverünkön, a fiókodban tárolódnak, a belőlük kiolvasott szöveggel együtt. A szokásos méretkorlát fájlonként 100 MB.
- A szöveget a saját hardverünkön olvassuk ki, a képeken és a beszkennelt oldalakon lévő szöveget is. Külső szövegfelismerő (OCR) szolgáltatást nem használunk.
- Hogy megtalálja a megfelelő részeket, az AlfyAI keresési másolatokat (embeddingeket) készít a dokumentumaidról, és minden kérdésnél rangsorolja a szövegrészeket. Ez is a saját hardverünkön fut.
- Ha egy fájlt csatolsz egy üzenethez, vagy az AlfyAI a Tudásbázisodban vagy a projektedben relevánsnak találja, a szövege eljut a választ író modellhez, és ez lehet felhőben futó modell is.
- A csatolt képet csak olyan modell kapja meg képként, amelynél az admin bejelölte, hogy látja a képeket, és ez lehet felhőben futó modell is. Az AlfyAI előbb lekicsinyíti (a hosszabbik oldala legfeljebb 1600 pixel), az eredetit pedig változatlanul megőrzi. Ha a saját hardverünkön van olyan modell, amely látja a képeket, az ezután rövid leírást ír a képről; ezt elmentjük, és a későbbi üzenetekben a kép helyett ezt használjuk. Felhőben futó modell soha nem írja meg ezt a leírást. A képeket nem látó modell a képből kiolvasott szöveget kapja meg.
- Ha ugyanazt a fájlt kétszer töltöd fel, az AlfyAI egy példányt tart meg.
- Egy fájl törlése eltávolítja magát a fájlt, a szövegét és a szövegrészeit. A keresési másolatát később a rendszeres karbantartás törli. A félbemaradt feltöltéseket hat óra után töröljük.

## Amit az AlfyAI készít neked

- A dokumentumok, táblák, diasorok és alkalmazások a korábbi változataikkal együtt a fiókodban maradnak, amíg nem törlöd őket.
- Az AlfyAI által épített alkalmazások zárt keretben futnak. Nem érik el az internetet, a sütijeidet és az AlfyAI többi részét.
- Az AlfyAI által készített fájlok, például PDF-ek, dokumentumok és táblázatok, a szerverünkön, egy elszigetelt környezetben készülnek, hálózati hozzáférés nélkül.
- A képek és videók a saját hardverünkön készülnek. A képkészítő megkapja a leírásodat, és azokat a képeket, amelyekből kiindulhat. Az eredmények a fiókodba mentődnek. A képkészítő saját munkapéldányait nagyjából egy napon belül töröljük.
- A saját hardverünkön futó szűrő minden képet és minden videókockát ellenőriz, hogy nem szexuálisan explicit-e. Alapból be van kapcsolva, és az admin egy adott személynél kikapcsolhatja. A kiszűrt eredmények soha nem kerülnek a fiókodba.
- Videóhoz a saját hardverünkön futó modell előbb részletesebb leírássá alakíthatja az ötletedet.
- A képeket és videókat a Beállításokban kikapcsolhatod. Ami már elkészült, megmarad, amíg nem törlöd.
- A felolvasás a saját hardverünkön készít beszédet. Az AlfyAI mondatonként küldi el neki a felolvasandó szöveget, és csak olyan szavakat, amelyek tényleg szerepelnek a válaszban, a dokumentumban vagy a jelentésben. Sem a hang, sem a szöveg nem kerül mentésre vagy naplóba. A saját hangjaid csak beállítások: egy név, egy alaphang és öt csúszka. Hangfelvételt soha nem töltesz fel, és az AlfyAI soha nem használja a mikrofonodat.

## Memória

- A memória segít az AlfyAI-nak beszélgetéseken át megjegyezni rólad a hasznos dolgokat: a preferenciáidat, a terveidet, a korlátaidat és a projektjeidben hozott döntéseket. Személyes témák is lehetnek köztük, például egészség vagy család, ha írsz róluk. Kérdéseket, idézeteket, kitalált példákat és egyszeri kéréseket nem jegyez meg.
- Az általad írt üzenetekből tanul, nem az AlfyAI válaszaiból, a fájljaidból vagy a csatlakoztatott fiókjaidból. Te magad is hozzáadhatsz dolgokat a Memória oldalon, vagy a „/remember” paranccsal egy beszélgetésben. Ha beszélgetéseket importálsz, vagy amikor a fiókod átkerül az új memóriára, te döntöd el, hogy a korábbi beszélgetések is bekerüljenek-e.
- A tanulás a háttérben, a saját hardverünkön történik. A memóriaszolgáltatásunk a szerverünkön fut, és csak a saját hardverünkön futó AI-modelleket használja. Külső szolgáltatásra nem állítható át.
- Ha a memória be van kapcsolva, a releváns megjegyzett információk minden beszélgetésbeli kéréshez hozzáadódnak, ha a modell a saját hardverünkön fut, vagy a szolgáltatója „Nem tárol adatot” jelölést kapott. Az ilyen jelölés nélküli, felhőben futó modell a memóriád nélkül válaszol, és az AlfyAI ezt egyszer jelzi is neked. A modell szükség esetén rá is kereshet a memóriádra, ugyanezzel a szabállyal.
- A személyes memória minden beszélgetésedben használatos, a projektmemória csak a saját projektjén belül.
- A Memória oldalon kereshetsz a megjegyzett dolgok között, hozzáadhatsz, szerkeszthetsz és törölhetsz bejegyzéseket, és elolvashatsz egy áttekintést. Az áttekintést a saját hardverünkön futó modell írja, és soha nem kerül be beszélgetésbe.
- Ha törölsz egy bejegyzést, az AlfyAI azonnal nem mutatja és nem használja többé, és a szövegéből semmi nem marad meg.
- Ha törölsz egy beszélgetést, a memória visszavonja, amit belőle tanult.
- Ha a Beállításokban kikapcsolod a memóriát („Tanulás a beszélgetéseinkből”), az AlfyAI nem tanul többet, a válaszokban sem használja a memóriát, és elrejti a bejegyzéseidet. A még feldolgozásra váró üzeneteket elveti. A már megjegyzett dolgok megmaradnak, amíg nem törlöd őket, így ha újra bekapcsolod, visszakapod őket.
- A „Memória törlése” (Beállítások › Adatok és adatvédelem, a jelszavaddal) törli a memóriádat, a feltöltött dokumentumaidat, valamint az AlfyAI által neked készített dokumentumokat, táblákat, diasorokat és alkalmazásokat. A memóriaszolgáltatásunk ezután rögtön törli a saját másolatát, vagy amint újra elérhető. A beszélgetéseid, az AlfyAI által készített fájlok és a képeid megmaradnak.
- Az AlfyAI memóriatevékenységi naplót is vezet: mely dokumentumokat nyitottad meg vagy finomítottad, és hasonló eseményeket, nevekkel és időpontokkal, de az üzeneteid nélkül. A 90 napnál régebbi bejegyzéseket töröljük.
- Azokon a fiókokon, amelyek még a korábbi memóriarendszert használják, a memória az AlfyAI válaszait is olvassa (azzal az utasítással, hogy hagyjon ki mindent, ami csatlakoztatott fiókból származik), és az importált beszélgetésekből rákérdezés nélkül tanul. Ennek a modellje is csak a saját hardverünkön fut. A Memória oldal ilyenkor a bejegyzések helyett „Az új memória előkészítés alatt áll” üzenetet mutatja; a bejegyzéseket az adatletöltésedben olvashatod el. Egy beszélgetés törlése nem vonja vissza, amit ez a rendszer belőle tanult, és a „Munkaterület törlése” sem törli; a „Memória törlése” viszont teljesen eltávolítja, a jelentéseivel együtt.

## AI-modellek: helyi és felhőben futó

Minden beszélgetéshez a modellválasztóban választod ki a modellt. A mellette lévő Modellútmutató minden szolgáltatónál feltünteti, melyik országban dolgozza fel a kéréseket, és belinkeli az adatvédelmi tájékoztatóját, ha az admin megadta ezeket. Azt is jelzi, hogy az adott szolgáltató hozzáfér-e a memóriádhoz és a csatlakoztatott fiókjaidhoz.

- A helyi modellek a saját hardverünkön futnak (jelenleg egy Qwen modell). A modellnek küldött kérés az infrastruktúránkon belül marad. A webes keresés, a csatlakoztatott fiókok és a hibajelentések ilyenkor is elérhetnek külső szolgáltatásokat, ahogy ez a dokumentum leírja.
- A felhőben futó modelleket más cégek üzemeltetik. Az AlfyAI jelenleg a Fireworks AI által futtatott Kimi modellt és a DeepSeek modelljét kínálja, az utóbbit közvetlenül a DeepSeek API-ján keresztül. Ha a Fireworks modellje bizonyos hibák miatt nem tudja teljesíteni a kérést, az AlfyAI újrapróbálhatja a DeepSeekkel. Az általános tartalékmodell a saját infrastruktúránkon fut.
- Az admin csak akkor ad egy felhőszolgáltatónak „Nem tárol adatot” jelölést, ha a feltételei szerint nem tanít rajta, és nem őrzi meg, amit kap. A Modellútmutató minden szolgáltatónál mutatja az eredményt: „Hozzáfér a memóriádhoz és a fiókjaidhoz” vagy „Nem fér hozzá a memóriádhoz és a fiókjaidhoz”.

Ha külső szolgáltató felhőben futó modelljét választod, a szolgáltató minden válasznál megkapja, amire a modellnek szüksége van:

- az üzenetedet és az addigi beszélgetést (a régebbi részeket a saját modellünk összefoglalhatja);
- a megjelenített nevedet, hogy a modell megszólíthasson, de az e-mail-címedet soha;
- a személyes utasításaidat, valamint a helyi dátumot, időt és időzónádat;
- a csatolt fájljaid szövegét, illetve azokét, amelyeket az AlfyAI relevánsnak talál a Tudásbázisodban vagy a projektedben;
- a csatolt képeidet, ha a modellnél be van jelölve, hogy látja a képeket;
- a válaszhoz használt webes keresési találatokat;
- csak ha a szolgáltatója „Nem tárol adatot” jelölést kapott: a megjegyzett információkat (ha a memória be van kapcsolva, és a beszélgetés nem inkognitó), valamint a csatlakoztatott fiókjaid adatait, a Google-felhasználói adatokat is beleértve, a saját modellünk összefoglalójaként, amíg a privát feldolgozás be van kapcsolva (ez az alapbeállítás).

Ha egy felhőben futó modell a memóriád vagy a csatlakoztatott fiókjaid nélkül válaszol, az AlfyAI ezt egyszer jelzi a beszélgetésben. Ugyanez a szabály érvényes akkor is, ha egy kérés hiba miatt egy másik modellhez kerül: jelölés nélküli szolgáltató soha nem kapja meg a memóriádat vagy a csatlakoztatott adataidat.

A szolgáltató nem kapja meg a jelszavadat, a sütijeidet, az e-mail-címedet vagy a fiókazonosítódat. A megjelenített neveden kívül az AlfyAI semmilyen azonosítót nem küld rólad.

- Amit beírsz vagy csatolsz, azt te küldöd el, ezért az AlfyAI nem tartja vissza az általad választott modelltől. Minden felhőszolgáltató a saját feltételei szerint kezeli a kéréseket.
- A háttérben futó segédfeladatok csak a saját hardverünkön futó modelleken működnek: a beszélgetéscímek, a hosszú és az importált beszélgetések összefoglalói, a memória, a privát feldolgozás, valamint a képek és videók elmentett leírásai. Ha egy felhőben futó modell látott egy képet, akkor sem ő írja meg az elmentett leírását.
- Az admin dönti el, mely szolgáltatók és modellek érhetők el, mely szolgáltatók kapnak „Nem tárol adatot” jelölést, mely modellek látják a képeket, és melyik modell veszi át a kérést, ha egy másik hibára fut. A szolgáltatói kulcsokat titkosítva tároljuk.

## Webes keresés, kutatás és térképek

- A webes keresést, a weboldalak beolvasását és a képkeresést a Parallel Web Systems végzi. Megkapja a keresőkifejezéseket és egy rövid kutatási célt, amelyet a modell a beszélgetésedből ír, a beolvasandó oldalak címét és a képkeresési kifejezéseket. A nevedet, az e-mail-címedet vagy a teljes beszélgetésedet nem kapja meg, de a keresőkifejezések a beszélgetésedből származnak, így részleteket tartalmazhatnak belőle. A kérések a szerverünkről mennek ki, az AlfyAI saját kulcsával.
- Keresés akkor történik, ha a modell szükségesnek látja, ha megnyomod a webes keresés gombot, és ha egy Atlas jelentéshez vagy egy AlfyAI által épített alkalmazás ellenőrzéséhez tényekre van szükség. Ha a legújabb üzenetedben linkek vannak (legfeljebb öt), az AlfyAI a válasz előtt beolvassa ezeket az oldalakat. Ha egy táblán frissítesz egy webes blokkot, az is beolvassa az oldalát.
- Az Atlas több körben kutat egy kérdést, sok kereséssel és oldalbeolvasással a Parallelen keresztül. A jelentés, a forrásai és az összegyűjtött bizonyítékok a beszélgetéseddel együtt mentődnek, amíg nem törlöd.
- Egy webhely ikonjáért a szerverünk magát a webhelyet kérdezi meg. Ha ez nem sikerül, a DuckDuckGo ikonszolgáltatását kérdezi, amely csak a webhely nevét kapja meg. A keresési találatok képeit a szerverünk tölti le a közzétevőiktől, és kicsinyített másolatként mutatja meg neked. Ezek a webhelyek a szerverünket látják, nem téged.
- Az AlfyAI magától csak olyan címet tölt le, amely a saját üzeneteidből vagy egy eszköz eredményéből, például egy keresésből származik, olyat soha, amelyet egy modell írt.
- A jelentésekben használt képeket egyszer, a jelentés elkészítésekor töltjük le. Egy kész jelentés megnyitásakor senkivel nem lép kapcsolatba.
- Térképek és útvonalak: az AlfyAI a saját szervereinken keresi meg a helyeket és tervezi meg az útvonalakat, OpenStreetMap-adatok alapján. A térképképek az OpenStreetMap csempeszervereiről érkeznek a szerverünkön keresztül, így azok csak azt látják, hogy a térkép melyik része jelenik meg, azt nem, hogy ki kérte. A térképképeket legfeljebb 30 napig őrizzük a szerverünkön.
- A keresési találatokat 30 percig tartjuk a szerver memóriájában, hogy egy ismételt kérdés ne indítson új keresést. A webhelyek ikonjait legfeljebb 7 napig tartjuk a memóriában.
- Értesítések: az Atlas melletti csengővel kérheted, hogy szóljunk, amikor elkészül egy Atlas jelentés. A böngésződ ekkor ad az AlfyAI-nak egy értesítési címet, amelyet a böngésződ nevével és verziójával együtt tárolunk. Amikor a jelentés elkészül, az AlfyAI a böngésződ gyártójának értesítési szolgáltatásán keresztül (például a Google, a Mozilla vagy az Apple szolgáltatásán) elküldi „Az Atlas elkészült” üzenetet és a jelentés címét. Az üzenet titkosított, így az értesítési szolgáltatás nem tudja elolvasni. Ha le akarod állítani, tiltsd le az AlfyAI értesítéseit a böngésződben. Az AlfyAI ezután a következő küldési kísérletnél elfelejti az értesítési címet.

## Kapcsolatok a többi fiókodhoz

Hogyan működnek a kapcsolatok:

- A fiókok csatlakoztatása választható. Te döntöd el, mely fiókokat kapcsolod össze, és az AlfyAI mely részeiket használhatja.
- Az AlfyAI egy kapcsolatot csak a beszélgetéseidben használ: ha az adott beszélgetésben be van kapcsolva, vagy be van állítva rá a „Használhatja rákérdezés nélkül”, és az üzenetedhez szükség van rá. Nem másolja át a fiókjaidat a saját tárhelyére (a lent leírt Bosch-túraösszesítők kivételével), és nem szinkronizálja őket a háttérben. Mindig csak azt olvassa be, amire az adott kérdéshez szükség van, akkor, amikor a kérdés elhangzik. A kapcsolatok inkognitó beszélgetésekben is működnek.
- A csatlakoztatott adatok csak akkor jutnak el egy felhőben futó modellhez, ha a szolgáltatója „Nem tárol adatot” jelölést kapott. Minden más felhőben futó modellnél az AlfyAI a fiókjaid nélkül válaszol, és ezt egyszer jelzi.
- Ha egy beszélgetésben be van kapcsolva a naptárad vagy a leveleid, és az üzeneted a napodról vagy a leveleidről szól, az AlfyAI a következő 48 óra eseményeit (legfeljebb tízet) és legfeljebb öt olvasatlan levelet (feladó és tárgy) is megnéz, és ugyanezekkel a szabályokkal hozzáadja ahhoz az egy kéréshez. Ebből semmi nem mentődik el, kivéve azt, ami a beszélgetésbe bekerül.
- Az AlfyAI soha nem módosít egy csatlakoztatott fiókot magától. A módosítás minden kapcsolatnál ki van kapcsolva, amíg meg nem engeded. Az AlfyAI ilyenkor is csak javasol egy változtatást, például egy elküldendő e-mailt vagy egy létrehozandó eseményt, és semmi nem történik, amíg kifejezetten át nem nézed és jóvá nem hagyod az adott változtatást. A 30 percen belül jóvá nem hagyott javaslat lejár, és töröljük. A jóváhagyott vagy elvetett javaslat a beszélgetéssel együtt megmarad.
- A privát feldolgozás („A csatlakoztatott adatokat az AlfyAI saját modellje kezelje”, Beállítások › Kapcsolatok) be van kapcsolva, amíg ki nem kapcsolod. Amíg be van kapcsolva, és felhőben futó modellt használsz, az AlfyAI saját szerverén futó modell (nem az eszközödön futó) olvassa el, amit a fiókjaid visszaadnak, a felhőben futó modell pedig csak egy összefoglalót kap. Néhány részlet így is teljes egészében továbbmegy, például a fájlnevek, az események időpontjai, a helyszínek és a tárolók nevei. Ha nem készülhet összefoglaló, a felhőben futó modell semmit nem kap abból a fiókból.
- Ha kikapcsolod a privát feldolgozást, a „Nem tárol adatot” jelölésű, felhőben futó modell megkapja, amit a fiókjaid visszaadnak: például az események részleteit, a levelek szövegét, a fájlok tartalmát, a névjegyek adatait, a feladatokat, a helyadatokat és a túraadatokat, valamint a fotók bélyegképeit, ha látja a képeket. Mielőtt a csatlakoztatott adatok először eljutnának egy külső szolgáltató felhőben futó modelljéhez, az AlfyAI egyszeri figyelmeztetést jelenít meg, így folytathatod, vagy az AlfyAI saját modelljénél tarthatod őket.
- Minden kapcsolatnál tároljuk a fiók nevét vagy e-mail-címét, a megadott szervercímet, a kapott engedélyeket, a kapcsolatra vonatkozó beállításaidat, és azt, hogy mikor használtuk utoljára. A jelszavak, tokenek és kulcsok titkosítva tárolódnak (AES-GCM), és csak arra használjuk őket, hogy a nevedben bejelentkezzünk az adott szolgáltatásba. Amit egy kapcsolat visszaad, az a beszélgetésben jelenik meg: a válaszban és az egyes eredmények rövid összefoglalójában.
- Az admin csak azt látja, hány kapcsolat van az egyes fajtákból, a fiókjaidat és az adataikat nem.

Leválasztáskor:

- Az AlfyAI törli, amit az adott kapcsolatról tárolt, a jelszavakat és a tokeneket is, és ahol a szolgáltatás lehetővé teszi, ott is visszavonja a hozzáférését.
- Google: az AlfyAI a Google-nál is visszavonja a hozzáférését.
- GitHub: az AlfyAI visszavonja a tőled kapott tokent, a GitHub pedig értesít a visszavonásról. Egy másik GitHub-szerver (például a céged saját szervere) tokenjét ott magadnak kell törölnöd.
- Nextcloud: az AlfyAI törli a Nextcloudodon általa létrehozott alkalmazásjelszót.
- A Microsoft és az Apple ezt nem teszi lehetővé az alkalmazásoknak. A megerősítő ablak ezt jelzi, és megmutatja, hol tudod magad eltávolítani az AlfyAI hozzáférését: a Microsoft-fiókod alkalmazásengedélyeinél, illetve az Apple-fiókod alkalmazásspecifikus jelszavainál.
- A többi szolgáltatásnál az adott szolgáltatás saját beállításaiban távolíthatod el az AlfyAI hozzáférését, például az Immich-szervereden az „AlfyAI” nevű API-kulcsokat.
- Ha egy szolgáltatás nem erősíti meg a visszavonást, az AlfyAI akkor is törli a saját másolatát, és szól neked. A szolgáltatásnál ezen kívül semmi nem törlődik. A kapcsolatot használó beszélgetések és javaslatok megmaradnak, amíg nem törlöd őket.

Az egyes kapcsolatok:

- Google: lásd: „Google-felhasználói adatok”.
- Microsoft (Outlook, OneDrive, illetve munkahelyi vagy iskolai fióknál Teams): olvassa a leveleidet, a naptáradat, a névjegyeidet és a OneDrive-fájljaidat, valamint a Teams-csevegéseket, a csatornaüzeneteket és a csatornák fájljait. A módosításokhoz külön engedély kell: levelek küldése, piszkozatok írása, levelek törlése és megjelölése; események létrehozása és módosítása; fájlok feltöltése, áthelyezése és törlése, valamint megtekintési linkek készítése; Teams-üzenetek és reakciók küldése.
- Apple iCloud: olvassa a naptáradat, a névjegyeidet és az iCloud Mailt. A jóváhagyásod után eseményeket hozhat létre és módosíthat, valamint leveleket küldhet, törölhet és jelölhet meg. Egy alkalmazásspecifikus jelszót használ, amelyet te hozol létre az Apple-nél.
- Egyéb e-mail (bármely IMAP-postafiók): olvassa és keresi a leveleidet (üzenetenként legfeljebb 20 000 karakter szöveget, a mellékleteknek csak a nevét és a méretét). A jóváhagyásod után leveleket küldhet, kukába helyezhet és megjelölhet. A levelezési jelszavadat titkosítva tároljuk.
- CalDAV (egy általad megadott naptárszerver): olvassa a naptárakat, a feladatokat és a névjegyeket. Csak olvas.
- Nextcloud: olvassa és keresi a fájljaidat, és előnézeteket mutat. A jóváhagyásod után fájlokat tölthet fel, helyezhet át és törölhet, mappákat hozhat létre és megosztási linkeket készíthet. Az AlfyAI egy saját magának létrehozott alkalmazásjelszóval jelentkezik be.
- Immich: tartalom, dátum, hely és személy szerint keres a fotóid között, és megmutatja az albumokat és a bélyegképeket. Ha külön kulcsot adsz hozzá, fotókat adhat hozzá egy „AlfyAI” nevű albumhoz. A fotóidat soha nem módosítja és nem törli.
- Plex: olvassa a megtekintési előzményeidet, a könyvtáraidat, azt, amit éppen nézel, és a lejátszási listáidat. Csak olvas. A plex.tv-n keresztül jelentkezel be.
- OwnTracks: ha ez a telepítés helyadat-rögzítőt futtat, az admin a fiókodhoz rendeli az OwnTracks-felhasználódat. Csatlakoztatáskor csak a saját eszközeidet látod és választhatod ki, és egy eszköz csak egy fiókhoz tartozhat. Az AlfyAI ezután ennek az eszköznek az utolsó helyzetét, a közelmúltbeli előzményeit (alapból az elmúlt 7 napot), a helyeket és a távolságokat olvassa. A telefonod a rögzítőnek küldi a helyzetét, nem az AlfyAI-nak. Ha a távolságokhoz megadsz egy otthoni helyet, azt a kapcsolattal együtt tároljuk.
- Bosch eBike Flow: olvassa a kerékpárjaidat és a túráid összesítőit. A túrák részleteihez, a fitneszadatokhoz és a GPS-útvonalakhoz külön engedély kell. Csak olvas. A Boschnál jelentkezel be, vagy egy kis segédprogramot futtatsz a saját gépeden. A túraösszesítőidet titkosítva, a kapcsolattal együtt tároljuk, hogy az AlfyAI gyorsan tudjon válaszolni. Ennél a kapcsolatnál a „Használhatja rákérdezés nélkül” alapból be van kapcsolva; kikapcsolhatod.
- GitHub: olvassa a tárolókat, a fájlokat, a hibajegyeket (issue-kat), a pull requesteket, a commitokat és a buildek eredményeit. Csak olvas. A hozzáférési tokenedet titkosítva tároljuk.

Minden kapcsolat csak az adott szolgáltatás saját szervereivel vagy az általad megadott szervercímmel lép kapcsolatba.

## Google-felhasználói adatok

Google-fiók csatlakoztatásakor az általad megadott engedélyek határozzák meg, hogy az AlfyAI mely szolgáltatásokhoz férhet hozzá. A szolgáltatásokat a csatlakoztatáskor választod ki. A Naptár és a Névjegyek előre ki van jelölve, de bármelyiket kiveheted.

Amihez az AlfyAI hozzáfér:

- A Google-fiókod e-mail-címe (openid, userinfo.email), hogy lásd, melyik fiók van csatlakoztatva.
- Google Naptár (calendar.readonly): a naptáraid, az eseményeid (cím, időpont, helyszín, link), valamint a szabad és foglalt időpontjaid. Ahol a naptár szerkesztése elérhető, ahhoz külön engedély kell (calendar.events), és az AlfyAI csak akkor hoz létre, módosít vagy töröl egy eseményt, ha az adott változtatást jóváhagyod.
- Google Névjegyek (contacts.readonly): megkeresi az általad említett embereket, a nevükkel, az e-mail-címükkel, a telefonszámukkal és a szervezetükkel együtt. Csak olvas.
- Google Tasks (tasks.readonly, vagy tasks, ha engedélyezed a módosítást): a feladatlistáid és a nyitott feladataid. Ha engedélyezed a módosítást, a jóváhagyásod után feladatot hozhat létre, módosíthat, befejezettnek jelölhet vagy törölhet.
- Gmail (gmail.readonly, vagy gmail.modify, ha engedélyezed a módosítást), egy kisebb csoportnak, amíg teszteljük: a címkéid, az üzenetlisták (feladó, tárgy, dátum és egy rövid előnézet), az üzenetek (legfeljebb 10 000 karakter szöveg; a mellékleteknek csak a neve és a mérete, a tartalmuk soha) és a levélszálak. Ha engedélyezed a módosítást, leveleket küldhet, piszkozatot írhat, kukába helyezhet, megjelölhet és címkézhet, mindezt csak a jóváhagyásod után.
- Google Drive (drive.readonly, vagy drive, ha engedélyezed a módosítást), egy kisebb csoportnak, amíg teszteljük: listázza és keresi a fájljaidat, és szövegként olvassa a Docs- és Slides-fájlokat, valamint a táblázatok első lapját (legfeljebb 25 MB-ig). Ha engedélyezed a módosítást, fájlokat tölthet fel, helyezhet át, tehet a kukába, mappákat hozhat létre, és olyan megtekintési linket készíthet, amellyel bárki megnyithatja a fájlt, akinél a link megvan, mindezt csak a jóváhagyásod után.

Mire használja az AlfyAI:

- Csak arra, hogy a beszélgetéseidben megmutassa a naptáradat, a névjegyeidet, a feladataidat, a leveleidet és a fájljaidat, és válaszoljon a velük kapcsolatos kérdésekre (a közelgő események és az olvasatlan levelek „Kapcsolatok a többi fiókodhoz” szakaszban leírt megnézését is beleértve), valamint hogy végrehajtsa az általad jóváhagyott változtatásokat.
- A memóriához nem: a memória csak abból tanul, amit írsz, a korábbi memóriarendszer pedig azt az utasítást kapja, hogy hagyjon ki mindent, ami csatlakoztatott fiókból származik. Hirdetésre, profilalkotásra vagy bármi másra sem használjuk. A tevékenységi nyilvántartás csak azt rögzíti, hogy egy Google-eszköz lefutott, sikerült-e, mennyi ideig tartott, és melyik modellel.

Hogyan tároljuk:

- Tároljuk a Google-fiókod e-mail-címét, a kapott engedélyeket és a hozzáférési tokenjeidet. A tokenek titkosítva tárolódnak (AES-GCM).
- A leveleidről, a fájljaidról, az eseményeidről, a névjegyeidről és a feladataidról nem tárolunk másolatot. Az AlfyAI akkor olvassa be őket a Google-tól, amikor egy kérdéshez szükség van rájuk (a közelgő események és az olvasatlan levelek megnézésének eredményét 3 percig tartjuk a szerver memóriájában). Amire rákérdeztél, az magában a beszélgetésben jelenik meg: a válaszban, az egyes eredmények rövid összefoglalójában, és az AlfyAI által javasolt változtatásokban (például egy e-mailben vagy egy eseményben). A jóvá nem hagyott javaslat 30 perc után lejár, és töröljük. A többi addig marad meg, amíg nem törlöd a beszélgetést, a munkaterületedet vagy a fiókodat.

Ki kapja meg:

- A választ író AI-modell: a saját hardverünkön futó modell, vagy egy olyan felhőben futó modell, amelynek a szolgáltatója „Nem tárol adatot” jelölést kapott. Amíg a privát feldolgozás be van kapcsolva (ez az alapbeállítás), még ez a felhőben futó modell is csak a saját modellünk összefoglalóját kapja meg.
- Más felhőben futó modell soha nem kapja meg a Google-adataidat.
- A Google, az AlfyAI által a nevedben indított kérésekhez.
- Senki más. Az admin az AlfyAI-ban nem látja a Google-adataidat.

Korlátozott felhasználás:

A Google API-szolgáltatások felhasználói adatokra vonatkozó irányelvei és a korlátozott felhasználás követelményei a Google Workspace API-kból kapott adatokra és az azokból származó információkra egyaránt vonatkoznak. Az AlfyAI ezeket az adatokat az általad használt kapcsolati funkciókhoz használja fel. Az adatokat nem adjuk el, nem használjuk hirdetésre, és nem használjuk általános célú AI-modellek tanítására vagy továbbfejlesztésére. A modellekről és kapcsolatokról szóló szakaszok leírják, mikor kaphat egy szolgáltató adatot vagy összefoglalót.

Az AlfyAI a Google API-któl kapott információk felhasználása és bármely más alkalmazásnak történő továbbítása során betartja a Google API-szolgáltatások felhasználói adatokra vonatkozó irányelveit, a korlátozott felhasználás követelményeit is beleértve. Ez a gyakorlatban a következőket jelenti:

- A Google-adatokat csak arra használjuk, hogy nyújtsuk és fejlesszük az AlfyAI általad használt funkcióit.
- Csak annyiban adjuk tovább, amennyire ezekhez a funkciókhoz szükséges (például az általad választott AI-modellnek, hogy megírja a választ), amennyire az AlfyAI biztonsága megkívánja, vagy amennyire jogszabály előírja.
- Nem használjuk és nem adjuk tovább hirdetési célra, a személyre szabott vagy érdeklődésen alapuló hirdetéseket is beleértve.
- Nem adjuk el, és nem használjuk hitelképesség megítélésére vagy hitelezési célra.
- Nem használjuk általános célú AI- vagy gépi tanulási modellek tanítására vagy továbbfejlesztésére. Csak „Nem tárol adatot” jelölésű felhőszolgáltatóknak küldjük el, amelyek feltételei szerint nem tanítanak rajta, és nem őrzik meg, amit kapnak.
- Senki nem olvassa el a Google-adataidat, kivéve, ha egy konkrét elemmel kapcsolatban te kéred, ha biztonsági okból szükséges (például visszaélés kivizsgálásához), vagy ha jogszabály írja elő.

A hozzáférés megszüntetése:

- Távolítsd el a kapcsolatot a Beállítások › Kapcsolatok alatt. Az AlfyAI ekkor visszavonja a hozzáférését a Google-nál, és törli a tárolt tokeneket és beállításokat.
- Ha a Google nem erősíti meg a visszavonást, az AlfyAI akkor is törli a saját másolatát, és szól neked. A Google-fiókod biztonsági beállításaiban, a harmadik féltől származó alkalmazások és szolgáltatások között bármikor ellenőrizheted a hozzáférést, vagy magad is eltávolíthatod az AlfyAI-t.
- A mentett beszélgetésekbe már bekerült adatok a beszélgetés törléséig megmaradhatnak. A beszélgetés, a munkaterület vagy a fiók törlése eltávolítja őket.

## Használati adatok, naplók és hibajelentések

Használati és költségadatok:

- Minden válasznál és minden háttérben futó modellhívásnál az AlfyAI rögzíti, melyik modellt és szolgáltatót használta, hány tokennel, mennyi ideig tartott, mennyibe került, melyik beszélgetéshez tartozott (a címével együtt), és melyik hónapban történt. A webes és a képkereséseket ugyanígy számoljuk.
- Ha egy beszélgetés törlődik, akár önmagában, akár a munkaterület törlésével, a címét eltávolítjuk ezekből a bejegyzésekből. Az inkognitó beszélgetések nem hagynak bennük címet.
- Az AlfyAI tartalom nélküli tevékenységet is rögzít: mely eszközök futottak le és sikerültek-e, mely parancsokat és készségeket használtad, mikor kattintottál egy javasolt folytatásra vagy kértél új választ, és mely bejelentéseket és bemutatókat láttad már.
- A saját használatodat a Beállításokban látod. Az admin személyenkénti összesítéseket lát (üzenetek, beszélgetések, tokenek, költség, leggyakrabban használt modell), beszélgetéscímeket és tartalmat nem.
- Ezeket a bejegyzéseket a fiókod törlésekor töröljük.
- Az AlfyAI minden modellfutásról névtelen bejegyzést is tárol, amely nem kapcsolódik sem hozzád, sem a beszélgetéshez: melyik modell futott, mennyi ideig, hány tokennel, mennyibe került, és sikerült-e. Ez a fiókod törlése után is megmarad.

Szervernaplók:

- A szerverünk technikai naplókat ír: időpontokat, azonosítókat, hibákat és darabszámokat. A beszélgetések szövegét kihagyjuk belőlük, de néhány sor rövid előnézetet tartalmaz, például egy új beszélgetés címét. A webszerverünk saját naplói is tartalmazhatják az egyes kérések IP-címét és időpontját. Ezeket a naplókat legfeljebb 30 napig őrizzük.

Hibajelentések (Sentry):

- Ha valami elromlik, az AlfyAI hibajelentést küld a Sentrynek, egy hibafigyelő szolgáltatásnak. A jelentés csak a fiókazonosítódat tartalmazza, az e-mail-címedet és a nevedet soha, valamint technikai részleteket, például a hibát és az oldal címét. Munkamenet-visszajátszást nem rögzítünk.
- Az AlfyAI az oldalbetöltések egy részéről időzítési adatokat is küld a Sentrynek.
- A Sentry, Inc. amerikai cég, a hibajelentéseket az Egyesült Államokban is tárolhatja. A Sentry a saját adatvédelmi szabályai szerint, a megőrzési idő végén törli őket.

## Ki láthatja még az adataidat

Emberek:

- Más tagok nem látják a beszélgetéseidet, a fájljaidat, a memóriádat, a beállításaidat és a csatlakoztatott fiókjaidat.
- Az AlfyAI-t az adminok üzemeltetik. Az alkalmazásban fiókokat hozhatnak létre és törölhetnek, szerepeket módosíthatnak, megszüntethetik a munkameneteidet, alaphelyzetbe állíthatják a kétlépcsős bejelentkezésedet, kikapcsolhatják nálad a képszűrőt, hozzád rendelhetik az OwnTracks-felhasználódat, és beállíthatják a modelleket és a szolgáltatókat (azt is, melyik szolgáltató nem tárol adatot), a készségeket és a bejelentéseket. Látják a nevedet, az e-mail-címedet, a szerepedet, hogy mikor voltál utoljára aktív, hány munkameneted van, be van-e kapcsolva a kétlépcsős bejelentkezésed, és a fenti használati összesítéseket. Az alkalmazásban nincs módjuk elolvasni a beszélgetéseidet, a fájljaidat, a memóriádat vagy a csatlakoztatott adataidat.
- A szervert üzemeltető emberek technikailag mindenhez hozzáférnek, ami rajta tárolódik. A tárolt adatokba csak akkor nézünk bele, ha az AlfyAI működéséhez vagy biztonságához szükséges, ha te kéred, vagy ha jogszabály írja elő.

Külső szolgáltatások:

- Az általad választott, felhőben futó AI-modellek szolgáltatói (jelenleg a Fireworks AI és a DeepSeek): amire egy válaszhoz szükség van; a memóriádat és a csatlakoztatott fiókjaidat csak akkor, ha a szolgáltató „Nem tárol adatot” jelölést kapott (lásd: „AI-modellek: helyi és felhőben futó”).
- Parallel Web Systems: keresőkifejezések, kutatási célok, oldalcímek és képkeresési kifejezések.
- Webhelyek és képek közzétevői: a szerverünk kérései a találataidban szereplő oldalakért, ikonokért és képekért.
- DuckDuckGo: annak a webhelynek a neve, amelynek az ikonját magától a webhelytől nem tudtuk megszerezni.
- Az OpenStreetMap csempeszerverei: hogy a térkép melyik része jelenik meg.
- A böngésződ gyártójának értesítési szolgáltatása: egy titkosított Atlas-értesítés, ha bekapcsoltad az értesítéseket.
- Sentry: hibajelentések, csak a fiókazonosítóddal.
- A csatlakoztatott fiókjaid: azok a kérések, amelyekkel beolvassuk, amire rákérdezel, végrehajtjuk az általad jóváhagyott változtatásokat, és leválasztáskor visszavonjuk az AlfyAI hozzáférését. Ez helyi és felhőben futó modell használatakor egyaránt így van.

Az adataidat nem adjuk el, hirdetés céljából nem osztjuk meg, és adatkereskedőknek sem adjuk át. A beszélgetéseidet nem használjuk AI-modellek tanítására.

## Meddig őrizzük az adataidat

A mentett beszélgetések, fájlok és megjegyzett információk elérhetők maradnak, amíg a fiókod aktív. Semmi, amit létrehozol, nem jár le magától; addig marad meg, amíg nem törlöd:

- Fiókadatok és beállítások: a fiókod törléséig.
- Beszélgetések (az inkognitók is), projektek, fájlok, dokumentumok, képek, videók és jelentések: amíg nem törlöd őket, a munkaterületedet vagy a fiókodat.
- Piszkozatok: amíg el nem küldöd vagy ki nem törlöd a szöveget.
- Memória: amíg nem törölsz egy bejegyzést, a memóriádat vagy a fiókodat. A törölt bejegyzésből semmilyen szöveg nem marad meg. A memóriatevékenységi napló 90 napig őrzi a bejegyzéseket.
- Kapcsolatok: amíg le nem választod őket. A jóvá nem hagyott javaslat 30 perc után lejár, és töröljük; a jóváhagyott vagy elvetett javaslatok a beszélgetésükkel együtt megmaradnak.
- Munkamenetek: 2,5 vagy 17 nap. A kétlépcsős bejelentkezés sütije: öt perc.
- Használati és költségadatok: a fiókod törléséig, a törölt beszélgetések címe nélkül. Névtelen futási bejegyzések: megmaradnak.
- Szervernaplók és hibajelentések: lásd: „Használati adatok, naplók és hibajelentések”.
- Rövid életű másolatok: a keresési találatok 30 percig, a naptár- és levélmegnézések eredménye 3 percig a szerver memóriájában; a webhelyek ikonjai legfeljebb 7 napig; a térképképek legfeljebb 30 napig; a félbemaradt feltöltések 6 óráig; a képkészítő munkapéldányai nagyjából egy napig.
- Biztonsági mentések: lásd: „Biztonsági mentések és visszaállítás”.
- A törölt szavak a keresési index következő rendbetételekor tűnnek el belőle, ez pedig az AlfyAI minden frissítésekor megtörténik. A törölt fájlok keresési másolatait a rendszeres karbantartás törli.
- Egy felhőszolgáltató vagy csatlakoztatott szolgáltatás a saját feltételei szerint kezeli a hozzá elküldött kéréseket.

## Biztonsági mentések és visszaállítás

- Az AlfyAI minden frissítése előtt másolatot készítünk az adatbázisról, amely a beszélgetéseidet, a beállításaidat és a titkosított hitelesítő adatokat tartalmazza. A másolat ugyanazon a szerveren marad, és csak az AlfyAI saját szerverfiókja olvashatja. A hét legújabb másolatot tartjuk meg.
- Amit törölsz, az egy biztonsági mentésben addig megmaradhat, amíg azt a mentést le nem cseréljük.
- Biztonsági mentést csak hiba utáni helyreállításhoz állítunk vissza. Visszaállítás után a memória addig nem érhető el, amíg a mentés óta történt eltávolításokat és törléseket újra végre nem hajtjuk.

## Az adataid feletti irányítás és a jogaid

Ezeket az eszközöket a Beállításokban találod, és senkit nem kell megkérned hozzájuk. Mindenkinek felajánljuk őket, függetlenül attól, hol élsz.

- „Adataim letöltése”, azaz a Fiókadat-archívum (Beállítások › Adatok és adatvédelem, a jelszavaddal): egy kérésedre azonnal elkészülő ZIP-fájl, egy böngészőben megnyitható kezdőoldallal. Benne van a profilod és a beállításaid, a projektjeid, az összes beszélgetésed (az inkognitók is), a memóriád, a készségeid és a jegyzeteid, a felolvasási hangjaid, egy használati összesítő, a feltöltött fájljaid, az AlfyAI által készített fájlok, a dokumentumaid olvasható másolata, az AlfyAI által neked készített képek, valamint a kapcsolataid listája (a jelszavak, tokenek és kulcsok nélkül). Nincs benne a jelszó, a munkamenetek, a kétlépcsős bejelentkezés titkos adatai, a szervernaplók, a modelleknek küldött rejtett utasítások, a modell gondolatmenete, a nyers eszközadatok, a keresési másolatok és a javasolt változtatások. Olvasásra készül, nem arra, hogy máshová importáld.
- Egyes elemek törlése: beszélgetések, fájlok, dokumentumok, memóriabejegyzések, kapcsolatok.
- „Memória törlése” (a jelszavaddal): törli a memóriádat, a feltöltött dokumentumaidat, valamint az AlfyAI által készített dokumentumokat, táblákat, diasorokat és alkalmazásokat. A beszélgetéseid, az elkészített fájlok, a képeid és a fiókod megmaradnak.
- „Munkaterület törlése” (a jelszavaddal): törli a beszélgetéseidet, a fájljaidat, a tudásodat, a memóriádat, az AlfyAI által készített dolgokat és a piszkozataidat, kikapcsolja az értesítéseket, és mindenhol kijelentkeztet. A bejelentkezési adataid, a beállításaid, a profilképed, a kapcsolataid és a használati adataid megmaradnak, a törölt beszélgetések címe nélkül.
- „Fiók törlése”, azaz a fiók végleges törlése (a jelszavaddal): leállítja a még futó munkáidat, majd törli a fiókodat és mindent, ami benne van, a használati adatokat is. Csak névtelen bejegyzések maradnak: modellfutásonként egy, amely nem kapcsolódik sem hozzád, sem a beszélgetéseidhez, és amelyeket névtelen, összesített használati és költségadatokhoz használunk. Ha admin vagy, az általad beállított bejelentések, közös készségek és modellbeállítások a többiek számára megmaradnak, a neved nélkül. Az utolsó admin nem törölheti a saját fiókját. Egy admin is törölhet fiókot, ugyanezzel az eredménnyel.
- Mindennapi lehetőségek: kapcsold ki a memóriát, használj inkognitó beszélgetést, válassz a saját hardverünkön futó modellt, hagyd bekapcsolva a privát feldolgozást, kapcsold ki a képeket és videókat, és tiltsd le az értesítéseket a böngésződben.
- Javítás: a nevedet, az e-mail-címedet és a jelszavadat a Beállításokban módosíthatod. Minden más ügyben, vagy ha tudni szeretnéd, mit tárolunk rólad, írj a levente@alfydesign.com címre.
- Ha az adatvédelmi jog jogokat biztosít neked (például az EU-ban a GDPR, vagy az Egyesült Királyságban), kérheted az adataidhoz való hozzáférést, a helyesbítésüket, a törlésüket, a kezelésük korlátozását és a hordozhatóságukat, és tiltakozhatsz a kezelésük ellen. Panaszt is tehetsz a felügyeleti hatóságnál, a Nemzeti Adatvédelmi és Információszabadság Hatóságnál (NAIH, naih.hu). Az adataidat a következő jogalapokon kezeljük: a szolgáltatás nyújtása, amelyet használsz (a fiókod, a beszélgetéseid és amit az AlfyAI-tól kérsz); a hozzájárulásod a választható kapcsolatokhoz és funkciókhoz, amelyeket bekapcsolsz; és a jogos érdekünk abban, hogy az AlfyAI biztonságos és működőképes maradjon (biztonsági nyilvántartások, naplók és hibajelentések).

## Biztonság

- A jelszavakat bcrypt-hash formájában tároljuk. A munkamenetek véletlenszerű tokeneket használnak, amelyeket csak hash formájában tárolunk, olyan sütikben, amelyeket az oldal szkriptjei nem olvashatnak, és amelyek csak HTTPS-en utaznak.
- Hitelesítő alkalmazással működő kétlépcsős bejelentkezést is bekapcsolhatsz, egyszer használható tartalékkódokkal.
- A jelszótalálgatást egyre hosszabb várakozással lassítjuk, de soha nem zárunk ki.
- Az e-mail-címed vagy a jelszavad módosításához, az adataid letöltéséhez, az adatok törléséhez és a fiókod törléséhez újra meg kell adnod a jelszavadat, és ezek közösen számolják a hibás próbálkozásokat.
- A csatlakoztatott fiókok jelszavai, tokenjei és kulcsai, a kétlépcsős bejelentkezés titkos kulcsa és a modellszolgáltatók kulcsai AES-GCM titkosítással tárolódnak, 256 bites kulcsokkal, amelyek egy csak a szerveren tárolt titokból készülnek.
- Minden kérésnél ellenőrizzük a fiókodat, így csak a saját adataidhoz férsz hozzá.
- Az AlfyAI által készített fájlok és épített alkalmazások hálózati hozzáférés nélkül futnak.
- Ha a szerverünk képet vagy webhelyikont tölt le neked, csak nyilvános címeket ér el, HTTPS-en, és soha nem küldi el a sütijeidet.
- A beszélgetéseid, a fájljaid és a memóriád a szerveren lévő adatbázisainkban külön titkosítási réteg nélkül tárolódnak.
- Egyetlen online szolgáltatás sem garantálhat teljes biztonságot. Használj erős, egyedi jelszót, és kapcsold be a kétlépcsős bejelentkezést.

## Gyermekek

Az AlfyAI nem gyermekeknek szól, és tudatosan nem gyűjtünk tőlük személyes adatokat. Fiókot csak admin hozhat létre. Ha úgy gondolod, hogy egy gyermek használta az AlfyAI-t, vedd fel velünk a kapcsolatot, és töröljük a fiókot az adataival együtt.

## Az irányelvek változásai

Az AlfyAI funkcióinak fejlődésével frissíthetjük ezt a dokumentumot. A változásokat a fenti „Utolsó frissítés” dátum jelzi, és az aktuális változat mindig elérhető ezen az oldalon. Ha egy változás érdemben csökkentené az adataid védelmét, még a hatálybalépése előtt bejelentjük az alkalmazásban.

## Kapcsolatfelvétel

Az AlfyAI egy kicsi, függetlenül működtetett szolgáltatás, amelyet az „Erről a dokumentumról” szakaszban megnevezett személy vagy vállalkozás üzemeltet. Ez a dokumentum arra törekszik, hogy egyszerűen és pontosan leírja, mi történik valójában az adataiddal, és nem formális jogi sablonszöveg. Az irányelvekkel vagy az adataiddal kapcsolatos kérdéseidet, kéréseidet vagy panaszaidat a levente@alfydesign.com címre küldheted. Minden üzenetet ember olvas el és válaszol meg.
