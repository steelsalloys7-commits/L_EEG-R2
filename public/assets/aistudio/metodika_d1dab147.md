# Tři OFSM: společná bariéra, obnova a referenční funkční krok

## Výsledek a meze tvrzení

**Společná bariéra se správnou obnovou zachovala výstup ve všech šesti pořadích přípravy.** U lokálního startu se správnou obnovou nesouhlasilo pět pořadí; pořadí CAB náhodně dosáhlo správného společného počátečního stavu. Chybná obnova vedla k neshodě ve všech dvanácti příslušných scénářích. Celkem bylo porovnáno **24 scénářů**, vždy již od první společné aktivace včetně jejího výstupu.

Jde výhradně o **funkční správnost nového syntetického modelu**. Nejde o fyzickou implementaci ProtectIP, ověření autentizace, hledání klíče ani měření bezpečnosti. Všechna K/X jsou známé abstraktní výsledky, nikoli autentizační algoritmus nebo klíčové bity. Model má jediný společný hodinový signál; různé takty dokončení přípravy nejsou různé hodinové domény. Metastabilita, CDC, zpoždění hradel, plocha a příkon jsou mimo rozsah.

## 1. Návaznost na dva OFSM

Přečtené podklady:

- `../ProtectIP dva OFSM/code/model.py` — přechodová funkce, fáze A/P/E/D, povely W/K/X/G, obnova, bariéra, lokální politika, reference od první společné aktivace;
- `../ProtectIP dva OFSM/popis.md` — původní metodika a její omezení.

Původní soubory zůstaly beze změny. Nový skript je samostatný a nepouští žádné jiné benchmarky. Zachovává obě původní funkční rovnice pro a,b, jejich nefunkční kroky, reset i význam fáze P. Přidává třetí OFSM a **jednobitový registr c**. Nová rovnice c čte a,b, ale a,b na c nezávisí: jde o úmyslně jednoduchou jednosměrně vázanou konstrukci, ne o obecnou síť tří vzájemně závislých bloků.

V tomto rozšíření jsou pouze režimy `correct` a `wrong`. Varianta vynechané obnovy `missing` z předchozího modelu se nezkoumá. Bibliografické výroky z původní metodiky zde nebyly znovu ověřovány; výsledky níže pocházejí z explicitních rovnic a výpočtu, nikoli z nového tvrzení o původním zařízení.

## 2. Úplná definice modelu

Stav je `S=(c_A,c_B,c_C,a,b,c)` s řídicími fázemi z `{A,P,E,D}`, registry `a,b ∈ {0,1,2,3}` a `c ∈ {0,1}`. Formální prostor má **4³ × 4 × 4 × 2 = 2 048 stavů**. Politika a režim obnovy jsou pevné parametry běhu, nikoli další registry.

Na jedné hraně přijde `(cmd_A,cmd_B,cmd_C,u)`, kde každý povel patří do `{W,K,X,G}` a společný datový vstup je `u ∈ {0,1}`. Existuje také jediný prioritní společný reset RST.

| Fáze před hranou | Řídicí přechod | Zápis příslušného registru na hraně |
|---|---|---|
| A: čekání na výsledek autentizace | K → P; X → D; W/G → A | nefunkční krok H |
| P: příprava a obnova | povolený start → E; jinak P | příslušná obnovovací konstanta |
| E: funkční režim | vždy E do resetu | příslušná složka společného F |
| D: zamítnutí | vždy D do resetu | nefunkční krok H |

Ve fázích P/E/D nemají K ani X řídicí účinek. Označení A je zároveň název jednoho řadiče; ve sloupci fáze vždy znamená autentizační fázi.

Reset nastaví `AAA:010`, tj. registry **I=(0,1,0)**. Hodnota y je tehdy 4, ale není platným funkčním výstupem.

### Společné funkční a nefunkční rovnice

Všechny pravé strany používají **stav před hranou**; při výpočtu další složky se nepoužívá právě vypočtená nová složka:

```text
F_A(a,b,c,u) = (a + b + 1 + u) mod 4
F_B(a,b,c,u) = (b + 2a + 1 + u) mod 4
F_C(a,b,c,u) = (c + a + b + u) mod 2

H_A(a,b,c,u) = (a + 1 + u) mod 4
H_B(a,b,c,u) = (b + 2 + u) mod 4
H_C(a,b,c,u) = (c + 1 + u) mod 2
```

V `correct` je obnovovací vektor **I=(0,1,0)**. V `wrong` je **J=(1,0,1)**: úmyslně se přepne nejnižší bit každé konstanty. Jde o zvolenou negativní kontrolu, nikoli model fyzické poruchy či tvrzení o mechanismu původního ProtectIP.

Při A→P se registr ještě pohybuje podle H. Teprve hrana, která čte staré P, zapisuje obnovovací konstantu; platí to i při P→E. Řadič tedy stráví v P nejméně celý jeden hodinový cyklus. P při čekání konstantu zapisuje znovu na každé hraně; údaj `ready` neznamená, že registr byl obnoven již na vstupní hraně A→P.

### Dvě politiky spuštění

- **`barrier`:** P→E je povoleno pouze ze **starého PPP** a při **GGG**. Všechny tři řadiče vstoupí do E na stejné hraně. K posledního řadiče nelze na téže hraně považovat za již hotové P.
- **`local`:** pro každý řadič stačí jeho vlastní staré P a jeho vlastní G. Dříve spuštěný registr už vykonává F, i když ostatní ještě provádějí H nebo obnovu. Jde o negativní kontrolu integrace, nikoli o tvrzení, že původní ProtectIP používá tuto politiku.

### Výstup a reference

Pozorujeme `y=a+4b+16c`, tedy všech 32 kombinací registrů bez kolizí. Výstup je platný právě při **EEE**. XLSX navíc vypisuje jednotlivé registry, fáze, `ready_i=(P nebo E)` a `active_i=(E)`.

Reference se **při prvním EEE po resetu** nastaví na I, takže na této hraně má být `y_ref=4`. Neprovádí se ještě F. Každá další hrana reference i aktivního modelu používá stejné u a stejný společný krok F. Startovní u se v referenci funkčně nespotřebuje. Hodnoty před EEE nejsou hodnoceny jako funkční výstup.

Tato konvence ověřuje správný společný funkční počátek; neověřuje přenos uživatelských transakcí před společným startem. Lokálně aktivní bloky před EEE přesto provádějí F, a mohou tak porušit počáteční stav celku. Příznak `neshoda_nekdy` se po první neshodě již nemaže, i kdyby později došlo k náhodné shodě. Při novém resetu začíná nový segment ověřování.

## 3. Stejný plán vstupů pro obě politiky

Pro každou permutaci ABC, ACB, BAC, BCA, CAB, CBA přijmou řadiče K v taktech 1, 2, 3 podle svého místa v permutaci. V ostatních taktech 1–4 dostávají G. Před startem je vždy `u=0`. Nejde o šest různých algoritmů autentizace, pouze o šest předepsaných pořadí známých výsledků.

Například pořadí ABC používá:

| Hrana | Povely A,B,C | u | Řízení po hraně: bariéra | Řízení po hraně: local |
|---|---|---:|---|---|
| reset | RST | — | AAA | AAA |
| t1 | KGG | 0 | PAA | PAA |
| t2 | GKG | 0 | PPA | EPA |
| t3 | GGK | 0 | PPP | EEP |
| t4 | GGG | 0 | EEE | EEE |

Bariéra tedy odmítá předčasné pokusy, zatímco lokální politika spouští první, druhý a třetí řadič v t2, t3, t4. U bariéry všechny začínají v t4. Obě politiky mají **zcela stejné vnější povely**. Chybná obnova řídicí časování nemění.

Následuje šest společných datových taktů t5–t10 s `u=0,1,0,1,1,0` a WWW. Celá explicitně exportovaná stopa má 11 vzorků včetně resetu, tedy 10 ne-resetových přechodů. V každém scénáři se porovnává sedm platných vzorků: t4 až t10.

## 4. Všechna pořadí: výstup již v t4

Ve všech buňkách je referenční hodnota při startu **4**. Značka ✓ znamená shodu i ve všech šesti následujících datových taktech, nikoli pouze kontrolu na konci stopy.

| Pořadí přípravy | Bariéra / correct | Bariéra / wrong | Local / correct | Local / wrong |
|---|---:|---:|---:|---:|
| ABC | 4 ✓ | 17 ≠ | 8 ≠ | 28 ≠ |
| ACB | 4 ✓ | 17 ≠ | 22 ≠ | 19 ≠ |
| BAC | 4 ✓ | 17 ≠ | 15 ≠ | 19 ≠ |
| BCA | 4 ✓ | 17 ≠ | 20 ≠ | 17 ≠ |
| CAB | 4 ✓ | 17 ≠ | 4 ✓ | 1 ≠ |
| CBA | 4 ✓ | 17 ≠ | 16 ≠ | 29 ≠ |

Všechny neshodné scénáře mají první neshodu již v t4. Pořadí CAB u `local/correct` dosáhne v t4 náhodou stavu `EEE:010`, proto od té chvíle souhlasí i všechna datová pokračování. Není správné tvrdit, že lokální start musí selhat v každé stopě. Správné tvrzení je, že **obecnou shodu negarantuje**; například ABC je explicitním protipříkladem funkční správnosti této varianty protokolu.

Referenční výstupy v t4–t10 jsou `4, 26, 2, 7, 22, 29, 25`.

## 5. Úplná dosažitelnost — bez omezení délky stopy

Pro každou ze čtyř konfigurací se provede BFS od resetu nad **všemi 128 vstupy** `(W/K/X/G)³ × u=0/1` a jedním RST z každého dosažitelného uzlu. Neexistuje omezení na šest pořadí ani na 10 taktů; zahrnují se také současné K, libovolná čekání, neúčinné povely a známá zamítnutí X. Procházení skončí uzávěrem konečného stavového prostoru.

| Politika | Obnova | Dosažitelné stavy | Označené hrany včetně RST | Největší minimální vzdálenost od resetu |
|---|---|---:|---:|---:|
| barrier | correct | 572 | 73 788 | 10 |
| barrier | wrong | 572 | 73 788 | 8 |
| local | correct | 1 616 | 208 464 | 7 |
| local | wrong | 1 616 | 208 464 | 7 |

Celkem je **4 376 dvojic (konfigurace, stav)** a **564 504 označených hran**. Nejde o počet různých stavů po sloučení všech konfigurací. Počet hran je `počet_uzlů × 129`: rozdílné vstupy vedoucí do stejného cíle se počítají zvlášť, včetně smyček a resetu. Maximální minimální vzdálenost není maximální délka běhu; běhy mohou být nekonečné.

V každé konfiguraci je dosažitelných všech 32 registrových stavů EEE. Stejný počet neznamená stejnou správnost vůči časově zarovnané referenci.

### Hrany první společné aktivace v úplném grafu

Počítají se pouze hrany z ne-EEE do EEE, podle hodnoty registrů **po hraně**:

| Politika / obnova | Cíl má I=(0,1,0) | Cíl nemá I |
|---|---:|---:|
| barrier / correct | 56 | 0 |
| barrier / wrong | 0 | 56 |
| local / correct | 624 | 3 240 |
| local / wrong | 0 | 3 864 |

Jsou to počty označených hran, **nikoli počty stop ani pravděpodobnosti**. U bariéry se za běhu kontroluje invariant, že v dosažitelném stavu jsou buď všechny tři fáze E, nebo žádná. Každý vstup do EEE musí být z PPP a zapisuje I nebo J. V režimu correct je proto na první společné aktivaci přesně I. Poté všechny registry i reference používají tutéž deterministickou F: indukcí zůstává shoda pro **libovolně dlouhé** pokračování s libovolnými datovými vstupy. Toto tvrzení vychází ze struktury modelu a úplné kontroly startovních hran, nikoli jen z šesti zobrazených taktů.

Bariéra sama nezaručuje liveness: pokud nepřijde potřebné K nebo G, případně přijde X, EEE nemusí nikdy nastat. Taková stopa není neshodou funkčního výstupu. Se správnou obnovou se zde prokazuje podmíněná vlastnost „pokud nastane společná aktivace, výstup od ní souhlasí“.

## 6. Kontroly a přesný rozsah

Provedeno:

1. **1 056 768 porovnání přechodu/resetu**: všech 2 048 formálních stavů včetně nedosažitelných × čtyři konfigurace × (128 vstupů + RST). Implementace se porovnává se samostatně rozepsanou skalární specifikací, která nevolá její F/H. Reset se kontroluje proti pevné konstantě.
2. **1 536 šestitaktových datových pokračování**: všechna binární slova délky 6 pro šest pořadí a čtyři konfigurace. Příprava vždy probíhá v t1–t3 podle výše uvedeného plánu s u=0. Je-li celý stav při první aktivaci správný, kontroluje se shoda v celém pokračování. Toto není enumerace všech autentizačních plánů ani všech délek vstupních slov.
3. **12 kontrol známého zamítnutí**: X samostatně u každého ze tří řadičů ve čtyřech konfiguracích, poté čtyři pokusy GGG. Zamítnutý řadič zůstává v D a EEE nenastane.
4. Ve čtyřech konfiguracích kontrola neúčinného G v AAA a postupu KKK → PPP → EEE; poslední hrana zapisuje I/J a nespotřebuje funkčně své u.
5. Úplné BFS výše, včetně kontrol bariérového invariantu, vstupních hran EEE a resetu z každého uzlu.
6. XLSX znovu otevřen: správné počty řádků všech listů, žádné vzorce ani excelové chybové hodnoty. Dodatečně bylo všech **240 exportovaných ne-resetových přechodů** nezávisle přepočteno přímo z buněk, včetně řídicích fází, registrů, výstupu a souladu s uloženou referencí. Jde o statický export výsledků simulace. Pro přepočet změněných rovnic nebo plánů je třeba znovu spustit skript.

Shoda se skalární specifikací je kontrola implementace zvolené matematiky, nikoli nezávislé potvrzení fyzické relevance. Vyčíslené případy nejsou statistický vzorek čipů. Správnost původního ProtectIP ani jeho bezpečnost se z výsledků neodvozuje.

## 7. Dodané soubory a obsah XLSX

- `code/model.py` — samostatně spustitelná definice modelu, testy, úplné BFS a export.
- `prechody_scenare.xlsx` — 24 souhrnů scénářů, 264 vzorků explicitních stop, 240 ne-resetových scénářových přechodů, všechny dosažitelné uzly čtyř konfigurací a přesné počty úplného grafu.
- `casovani.png` — šest řádků pořadí × čtyři sloupce variant, fáze všech tří řadičů, první společná aktivace a shoda po jednotlivých taktech.
- `metodika.md` — tento dokument.

Listy workbooku:

| List | Počet datových řádků | Obsah |
|---|---:|---|
| Scenare | 24 | pořadí, příprava, lokální starty, společná aktivace, výsledek |
| Stopy | 264 | stav před/po hraně včetně resetu, ready/active, reference, shoda |
| Prechody_scenaru | 240 | stejné explicitní hrany bez počátečních resetových vzorků |
| Velikost_grafu | 4 | úplné BFS: uzly, hrany, hloubka, vstupy do EEE |
| Dosazitelne_stavy | 4 376 | úplný seznam uzlů včetně nejkratší vzdálenosti |
| Pravidla | 5 | úplná pravidla jedné hrany v kompaktní podobě |
| Testy | 4 | rozsah a výsledek základních testovacích skupin |
| Vyznam | 21 | konvence a omezení interpretace |

**List Prechody_scenaru není export všech 564 504 hran úplného grafu.** Ty byly všechny vypočteny, ale do XLSX se ukládají jejich přesné souhrny a úplný seznam uzlů. Každou hranu lze reprodukovat funkcí `tick()` pro exportovaný uzel a jeden ze 129 vstupů. XLSX proto kombinuje úplnou dosažitelnost s přehlednými vybranými přechody, nikoli s neoznačeným či skrytě zkráceným „úplným“ seznamem hran.

## 8. Reprodukce

Ze složky `co-scientist-outputs/ProtectIP tri OFSM/`:

```bash
python3 code/model.py --test
python3 code/model.py --out .
```

Python 3.10+; samotné testy vyžadují jen standardní knihovnu, export navíc `openpyxl` a `matplotlib`. Spouštět běžným Pythonem, nikoli s `-O`, protože kontroly používají `assert`. Druhý příkaz testy zopakuje, provede úplné BFS a přepíše pouze XLSX a graf; metodiku negeneruje. Zdrojový kód má vlastní git historii ve složce `code/`; původní dvouřadičový model zůstává nedotčen.
