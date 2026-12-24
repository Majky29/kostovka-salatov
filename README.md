# 🥗 Koštovka šalátov

Webová aplikácia na vianočnú koštovku šalátov. Hráči naskenujú QR kód, vyberú svoje meno
a hodnotia šaláty známkou 1–10. Organizátor vidí priebeh, uzavrie hodnotenie a postupne
odhaľuje poradie od posledného miesta až po víťaza.

## Pravidlá zabudované v aplikácii
- Organizátor zadá hráčov (tých, čo priniesli šalát) a číslo ich šalátu.
- Divákov (hodnotia, ale šalát nepriniesli) zadáva organizátor v admine. Ich hlas má rovnakú váhu.
- Hráča alebo diváka možno v admine označiť ako **organizátora** (nepovinné). Je to ten, kto šaláty pripravuje a čísluje, preto vie, čí je ktorý: hodnotí normálne, ale netipuje autorov a v tabuľke tipovania nie je. V admine má pri mene 🎩.
- Hodnotí sa aj vlastný šalát a známka sa počíta. Každému šalátu sa potom škrtne jedna najvyššia a jedna najnižšia známka, takže každý šalát má rovnaký počet započítaných známok. V celkovom prehľade sú škrtnuté známky prečiarknuté.
- 🚫 **Nekoštuje** (voľba pri hráčovi v admine): priniesol šalát, ale nehodnotí ani netipuje. Nie je v zozname na prihlásenie, jeho šalát sa hodnotí normálne.
- Hráč ohodnotí všetky šaláty a hodnotenie **odošle** (s potvrdením). Odoslané hodnotenie platí a nedá sa zmeniť.
- Poradie mien na úvodnej stránke je pri každom načítaní náhodné.
- Stav každého mena ukazuje **semafor** (rovnako na úvodnej stránke aj na televízore): 🟢 môže sa pripojiť, 🟠 práve hodnotí, 🔴 odoslal. Televízor počas hodnotenia ukazuje mená v týchto troch skupinách.
- Organizátor môže súťaž **reštartovať**: známky aj prihlásenia sa zmažú, hráči ostanú a všetci hodnotia odznova.
- Známky sú tajné až do uzavretia súťaže.
- Poradie podľa **súčtu bodov**; pri zhode rozhoduje viac desiatok, potom deviatok atď.
- Výsledky sa odhaľujú na **televízore** od posledného miesta po víťaza (Šalát č. X – Meno, body, najvyššia a najnižšia známka). Stupne víťazov majú medaily 🥇🥈🥉.
- Ovládanie televízora je **hore** a nehýbe sa: najnovšie odhalené miesto je vždy hneď pod tlačidlami, horšie miesta sa posúvajú nadol. Šípky na diaľkovom ovládači presúvajú výber medzi tlačidlami a OK/Enter ho stlačí (ak to prehliadač televízora podporuje, inak funguje kurzor). Je tu aj tlačidlo **Celá obrazovka**.
- Dva spôsoby vyhodnotenia (nastavuje sa v admine): **po jednom** až po víťaza, alebo **stupeň víťazov**, kde sa po jednom odhaľuje po 4. miesto a potom celá top 3 naraz.
- Po odhalení víťaza je k dispozícii **celkový prehľad bodovania** (tabuľka: kto dal ktorému šalátu koľko) na televízore, telefónoch aj v admine.
- Po odhalení víťaza sú (ak sú zapnuté) aj **štatistiky**: najprísnejší a najštedrejší hodnotiteľ, najspornejší a najjednotnejší šalát, najväčší sebakritik a sebavedomec.
- Meno sa po výbere zamkne na danom telefóne. Organizátor môže človeka **vyhodiť** (odhlási telefón, uvoľní meno) a **zmazať jeho známky** (môže hodnotiť znova) alebo ho **odstrániť z hry** (aj s jeho šalátom).

## Hádanie autorov (zapína sa v admine)
- Pri každom šaláte je pod známkou výber „Kto ho priniesol?“. Tipy sa odosielajú spolu so známkami a nedajú sa zmeniť.
- Tipuje sa každý šalát vrátane vlastného (aby sa nič neprezradilo), tip na vlastný šalát sa však do skóre nepočíta. Kto nespozná svoj šalát, skončí na **Tabuli hanby**.
- Každé meno môže byť vybrané len raz. Použité meno je v ostatných ponukách zakázané a server to tiež kontroluje.
- V štatistikách je rebríček **Najlepší detektív** (podľa podielu správnych tipov, rovnaký výsledok = rovnaké miesto) tabuľka **Kto koho tipoval** (✅ / ❌) a dlaždice **Najviac / najmenej uhádnutý šalát** a **Tabuľa hanby**.

## Oslava víťaza (nastavenia v admine, bez nového nasadenia)
- Konfety, ohňostroj so zvukom výbuchov, potlesk a hudba, každé sa dá vypnúť.
- Vlastná skladba (MP3, najviac 4,5 MB) s nastaviteľným začiatkom a dĺžkou, a voliteľne vlastný potlesk. Bez neho hrá zabudovaný.
- Skladba a potlesk sa na televízore načítajú vopred a spustia sa naraz. Konfety a ohňostroj trvajú tak dlho ako nastavená skladba.
- Celú oslavu hrá televízor, telefóny ukážu len konfety. Tlačidlo „▶️ Vyskúšať“ v admine ju prehrá hneď.
- Prehliadač pustí zvuk až po prvom kliknutí alebo stlačení klávesu na stránke, preto treba na televízore pred vyhodnotením raz kliknúť.

## História výsledkov
- Stránka `/#historia` (odkaz na úvodnej stránke): ročníky od najnovšieho, top 3 s medailami a rozbaľovacie celé poradie.
- Na začiatku je tabuľka **Medailisti všetkých čias** (počty 🥇 🥈 🥉 z uloženej histórie, roky víťazstiev a zoznam ročníkov s neúplnými výsledkami). Mená treba v každom ročníku písať rovnako.
- Organizátor ju upravuje v admine (riadok = miesto, `Meno; body`, body nepovinné). Po uzavretí súťaže ide tohtoročné poradie uložiť jedným tlačidlom.
- Ku každému ročníku (aj minulým) sa dajú v admine nahrať **fotky**. Prehliadač ich pred nahratím zmenší a v histórii sa dajú prezerať na celú obrazovku (šípky, potiahnutie prstom).
- Reset ani reštart súťaže históriu, fotky, nastavenia ani nahraté zvuky nemažú.

## Adresy
- `/` – hráči a diváci; televízor sa zapína tlačidlom „📺 Televízor“ v pravom hornom rohu (vidno ho, kým zariadenie nie je prihlásené)
- `/#tv` – prepne zariadenie rovno na televízor (dá sa uložiť ako záložka)
- `/#historia` – história výsledkov
- `/#admin` – organizátor (pri prvom otvorení si nastavíš PIN)

## Screenshoty

| Úvod: výber mena | Hodnotenie a tipovanie autorov | Odoslané |
|---|---|---|
| ![Úvod](docs/screenshots/01-uvod-vyber-mena.png) | ![Hodnotenie](docs/screenshots/02-hodnotenie-a-tipovanie.png) | ![Odoslané](docs/screenshots/03-odoslane.png) |

**Televízor – čakanie na hodnotenie (QR kód)**
![Televízor čaká](docs/screenshots/04-televizor-cakanie.png)

**Televízor – odhaľovanie výsledkov**
![Odhaľovanie](docs/screenshots/05-televizor-odhalovanie.png)

**Televízor – stupeň víťazov**
![Stupeň víťazov](docs/screenshots/06-televizor-stupen-vitazov.png)

**Televízor – celkový prehľad bodovania**
![Celkový prehľad](docs/screenshots/07-televizor-celkovy-prehlad.png)

**Televízor – štatistiky a hádanie autorov**
![Štatistiky](docs/screenshots/08-televizor-statistiky.png)

**Admin (organizátor)**
![Admin](docs/screenshots/09-admin.png)

**História výsledkov a galéria**
<img src="docs/screenshots/10-historia-a-galeria.png" alt="História a galéria" width="390">

## Zverejnenie na Netlify
Aplikácia používa Netlify Functions a Netlify Blobs (úložisko), obe sú v bezplatnom pláne
a nič ďalšie netreba nastavovať.

**Cez GitHub (bez inštalácie čohokoľvek):**
1. Nahraj tento priečinok do repozitára na GitHube.
2. Na https://app.netlify.com zvoľ *Add new project → Import an existing project → GitHub*
   a vyber repozitár. Nastavenia nechaj tak, ako ich Netlify načíta z `netlify.toml`.
3. Po nasadení otvor `https://<tvoja-stránka>.netlify.app/#admin` a nastav PIN.

**Cez Netlify CLI (potrebuješ Node.js):**
```
npm install
npx netlify-cli deploy --prod
```

## Netlify kredity
Každé nasadenie (každý push do `main`) míňa kredity. Zmeny preto spájaj do jedného pushu a najprv ich vyskúšaj lokálne.
Ak zmena nemá spustiť nasadenie (napr. len README), pridaj do správy commitu `[skip netlify]`.

## Lokálne skúšanie
```
node dev-server.mjs        # http://localhost:8888 (dáta len v pamäti)
npm test                   # testy hernej logiky
```
