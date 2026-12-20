# 🥗 Koštovka šalátov

Webová aplikácia na vianočnú koštovku šalátov. Hráči naskenujú QR kód, vyberú svoje meno
a hodnotia šaláty známkou 1–10. Organizátor vidí priebeh, uzavrie hodnotenie a postupne
odhaľuje poradie od posledného miesta až po víťaza.

## Pravidlá zabudované v aplikácii
- Organizátor zadá hráčov (tých, čo priniesli šalát) a číslo ich šalátu.
- Divákov (hodnotia, ale šalát nepriniesli) zadáva organizátor v admine. Ich hlas má rovnakú váhu.
- Hodnotí sa aj vlastný šalát (pre zábavu), do bodov sa však nepočíta. V celkovom prehľade je farebne zvýraznený.
- Hráč ohodnotí všetky šaláty a hodnotenie **odošle** (s potvrdením). Odoslané hodnotenie platí a nedá sa zmeniť.
- Poradie mien na úvodnej stránke je pri každom načítaní náhodné.
- Organizátor môže súťaž **reštartovať**: známky aj prihlásenia sa zmažú, hráči ostanú a všetci hodnotia odznova.
- Známky sú tajné až do uzavretia súťaže.
- Poradie podľa **súčtu bodov**; pri zhode rozhoduje viac desiatok, potom deviatok atď.
- Výsledky sa odhaľujú na **televízore** od posledného miesta po víťaza (Šalát č. X – Meno, body, najvyššia a najnižšia známka).
- Po odhalení víťaza je k dispozícii **celkový prehľad bodovania** (tabuľka: kto dal ktorému šalátu koľko) na televízore, telefónoch aj v admine.
- Meno sa po výbere zamkne na danom telefóne. Organizátor môže človeka **vyhodiť** (odhlási telefón, uvoľní meno) a **zmazať jeho známky** (môže hodnotiť znova) alebo ho **odstrániť z hry** (aj s jeho šalátom).

## História výsledkov
- Stránka `/#historia` (odkaz na úvodnej stránke): ročníky od najnovšieho, top 3 s medailami a rozbaľovacie celé poradie.
- Organizátor ju upravuje v admine (riadok = miesto, `Meno; body`, body nepovinné). Po uzavretí súťaže ide tohtoročné poradie uložiť jedným tlačidlom.
- Reset ani reštart súťaže históriu nemažú.

## Adresy
- `/` – hráči, diváci a televízor (voľba „Toto je televízor“)
- `/#historia` – história výsledkov
- `/#admin` – organizátor (pri prvom otvorení si nastavíš PIN)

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

## Lokálne skúšanie
```
node dev-server.mjs        # http://localhost:8888 (dáta len v pamäti)
npm test                   # testy hernej logiky
```
