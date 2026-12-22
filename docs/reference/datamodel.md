# Datamodel

Contract voor opslag en sync. Wie hiervan afwijkt, past eerst dit document aan in dezelfde PR.

## Opslag

- `LEZER_DATA` (met `deploy/install.sh` `~/.local/share/lezer`, lokaal `.data/`) bevat `lezer.sqlite` (WAL) en `boeken/<sha256>.epub`. Niets daarvan staat in de checkout.
- SQLite via `node:sqlite` (`DatabaseSync`). Geen ORM. Migraties als genummerde SQL-stappen in `src/lib/server/schema.ts` met `PRAGMA user_version`. Een migratie die data weggooit krijgt extra review.
- Eén schrijver: alleen het serverproces opent de database. CLI, MCP en vraag-agent praten HTTP (zie [api](api.md)), ook op de server zelf.
- Tijden: ISO 8601 UTC-strings (`2026-11-30T20:15:00.000Z`). Ids: UUID's (`crypto.randomUUID()`), voor annotaties en berichten mag de client ze maken (offline wachtrij, idempotent opnieuw sturen).

## Tabellen

### `meta`

| kolom     | type    |                                               |
| --------- | ------- | --------------------------------------------- |
| `sleutel` | text pk | `seq` (de sync-teller) en `opgeruimd_tot_seq` |
| `waarde`  | integer |                                               |

### `boeken`

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | uuid |
| `sha256` | text unique | van het EPUB-bestand; zelfde bestand opnieuw importeren geeft het bestaande boek terug |
| `titel`, `auteur`, `taal` | text | uit de OPF; `auteur` kan leeg zijn; afgekapt op de grenzen in `src/lib/grenzen.ts` |
| `bytes` | integer |  |
| `secties` | integer | aantal spine-items |
| `genre` | text null | Expliciet genre uit het EPUB-onderwerp of de correctie van de lezer. Ontbrekende en tegenstrijdige genres verschijnen als Onbekend. |
| `leesstatus` | text null | Handmatig gelezen of ongelezen, gedeeld tussen apparaten. Zonder keuze betekent een leespositie op enig apparaat ‘Aan het lezen’. De leesplek per apparaat blijft bewaard. |
| `sprongmelding` | text null | migratie 10 (LZ-63): of een sprong de weg terug naar de leesplek aanbiedt, gedeeld tussen apparaten. Leeg (‘Vanzelf’) volgt de leesstatus: uit bij `gelezen`, anders aan. `aan` of `uit` is een eigen keuze voor dit boek en blijft gelden als de status verandert. |
| `omslag`, `omslag_verwerkt` | blob null, integer | WebP-miniatuur van het rasteromslag. De vlag onthoudt ook dat er geen bruikbaar omslag was. Oude boeken worden bij het eerste bibliotheekbezoek verwerkt. |
| `inhoud` | text | inhoudsopgave als JSON-boom `[{titel, sectie_idx, kinderen}]`, bij import uit nav of ncx gehaald en begrensd in aantal, diepte en titellengte (LZ-2: zo hoeft `GET /api/boeken/:id` het EPUB niet opnieuw te openen) |
| `eigen_inhoud` | text null | migratie 11 (LZ-70): een eigen inhoudsopgave, gezet door een agent, apparaat of inhoudtaak (LZ-72), met per kop ook de `cfi`: `[{titel, sectie_idx, cfi, kinderen}]`. Gaat overal voor `inhoud`; leeg betekent dat die uit het EPUB geldt. `secties.titel` volgt de inhoudsopgave die geldt (een sectie die de eigen niet noemt, houdt de titel uit het EPUB). |
| `geimporteerd_op`, `bijgewerkt_op` | text |  |
| `verwijderd_op` | text null | Tijdstip van verplaatsing naar de prullenbak. Herstel maakt dit veld weer leeg. Beide wijzigingen krijgen een nieuwe `seq`. Het EPUB-bestand, boek-id en alle bijbehorende rijen blijven behouden. |
| `seq` | integer | zie Sync |

### `secties`

Eén rij per spine-item, gevuld bij import (de server parset het EPUB met de gevendorde foliate-js-parser in jsdom).

| kolom | type |  |
| --- | --- | --- |
| `nr` | integer pk | vaste rowid voor `secties_fts` (LZ-2: een impliciete rowid mag `VACUUM INTO` hernummeren, en dan wijst de zoekindex van een teruggezette back-up naar de verkeerde secties) |
| `boek_id`, `idx` | unique | de eigenlijke sleutel; `idx` = spine-index, 0-based, zoals foliate hem gebruikt |
| `href` | text | pad in het EPUB |
| `cfi_basis` | text | spine-stap, bv. `/6/10` |
| `titel` | text null | uit de inhoudsopgave (nav/ncx); leeg als de sectie er niet in staat |
| `lineair` | integer | 0 als `linear="no"` |
| `tekst` | text | leesbare tekst (zie Leesbare tekst), dezelfde die `lees` teruggeeft |
| `tekens` | integer | lengte van `tekst` |

Plus FTS5-tabel `secties_fts(tekst)` met `content='secties'`, `content_rowid='nr'` en tokenizer `unicode61 remove_diacritics 2` voor `zoek`. Secties worden nooit verwijderd (een boek krijgt een tombstone), dus de index hoeft alleen bij import bij te werken.

### `annotaties`

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | uuid, mag van de client komen |
| `boek_id`, `sectie_idx` |  |  |
| `cfi` | text | altijd gevuld; bij markeren op citaat rekent de server hem uit |
| `citaat_exact` | text | het citaat zoals het boek het heeft (typografische tekens, witruimte samengevouwen), niet de rechtgetrokken versie van de agent; max 1.000 tekens (citaten blijven kort, CLAUDE.md beslissing 6) |
| `citaat_voor`, `citaat_na` | text | W3C TextQuoteSelector `prefix`/`suffix`: de server bewaart 40 tekens uit de leesbare tekst; een afnemer stuurt er max 64 mee |
| `kleur` | text | `geel` (standaard), `groen`, `blauw`, `roze`, `paars`; namen en verfwaarden in `src/lib/kleuren.ts` |
| `noot` | text null | Markdown, max 20.000 tekens; de voetnoot bij de markering |
| `auteur` | text | `jaap` of `agent:<naam>` (`[a-z0-9-]{1,32}`) |
| `gemaakt_op`, `bijgewerkt_op` | text | `bijgewerkt_op` is de klok van de schrijver, zie Sync |
| `verwijderd_op` | text null | tombstone |
| `seq` | integer |  |

Uniek: (`boek_id`, `cfi`, `auteur`) zolang niet verwijderd; dezelfde markering nog eens zetten geeft de bestaande terug.

### `berichten` (de draad bij een annotatie)

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | uuid, mag van de client komen |
| `annotatie_id` | text |  |
| `soort` | text | `vraag` (de gebruiker, start een vraagtaak), `antwoord` (agent), `reactie` (iedereen), `fout` (de server zelf, als een vraagtaak mislukt) |
| `auteur` | text | `jaap`, `agent:<naam>` of `lezer` |
| `tekst` | text | Markdown, max 20.000 tekens. De lezer toont een subset (LZ-21, `src/lib/markdown.ts`): alinea's, nadruk, citaat, lijsten, code, kopjes als vette regel en links alleen naar http(s); ruwe HTML blijft tekst en een afbeelding wordt haar alt-tekst. Een `fout` blijft platte tekst |
| `volgnr` | integer | volgorde in de draad: de `seq` bij het aanmaken. `seq` zelf verschuift bij een tombstone, en twee berichten kunnen dezelfde milliseconde hebben |
| `vraag_id` | text null | migratie 4 (LZ-6): bij een `antwoord` van een vraag-agent en bij een `fout` de vraag (= de vraagtaak) waar het over gaat, anders leeg. Zo weet "Opnieuw vragen" welke taak, ook als er meer vragen in één draad openstaan |
| `gemaakt_op`, `bijgewerkt_op`, `verwijderd_op`, `seq` |  |  |

### `posities` (leespositie per apparaat)

Migratie 3 (LZ-5). Een ontkoppeld apparaat houdt zijn rijen, zodat "op iPhone was je bij 47%" blijft kloppen tot de positie wordt overschreven.

| kolom | type |  |
| --- | --- | --- |
| `boek_id`, `apparaat_id` | pk |  |
| `cfi` | text | begin van de pagina; na een sprong het sprongdoel zolang dat in beeld is (LZ-73) |
| `fractie` | real | 0..1, voor "47%" en de voortgangsbalk |
| `bijgewerkt_op`, `seq` |  |  |

### `bladwijzers`

Migratie 6 (LZ-26). Een plek in het boek zonder citaat, door de gebruiker gezet op de pagina die open staat (knop Bladwijzer onder het boek), zichtbaar in de tab Bladwijzers van het navigatiepaneel.

**Besluit: een eigen soort, geen annotatie zonder citaat.** Een annotatie heeft `citaat_exact NOT NULL`, en dat losmaken betekent de tabel herbouwen (rijen herschrijven, met risico op dataverlies); een eigen tabel is alleen toevoegen. Een bladwijzer heeft ook niets van een annotatie nodig: geen kleur, noot of draad, en een agent kan hem niet verankeren (hij adresseert tekst, geen posities). Zo blijven `annotaties`, de vraagflow en de MCP-tool `markeer` ongewijzigd. Agents lezen bladwijzers (`GET /api/boeken/:id/bladwijzers`, CLI en MCP `bladwijzers`) en zetten ze niet.

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | uuid, mag van de client komen (offline wachtrij) |
| `boek_id`, `sectie_idx` |  |  |
| `cfi` | text | de eerste zichtbare tekst van de pagina (LZ-77): een punt, zodat een andere opmaak of lettergrootte er geen andere plek van maakt, en voorbij lege elementen, zodat hij onder de kop valt waarmee de pagina begint. Teken 0 betekent dat de pagina met het begin van die tekst opent, ook met witruimte ervoor. Opent de pagina met beeld of met een element midden in een alinea, of staat er geen tekst op, dan het begin van foliate's zichtbare bereik (`collapse`); dat hebben ook bladwijzers van vóór LZ-77 |
| `fractie` | real | 0..1, voor "47%" in de lijst |
| `fragment` | text | de eerste woorden van de pagina vanaf `cfi`, max 200 tekens (de lezer stuurt er ~120); leeg mag. Een kort stuk boektekst zoals een citaat, voor de lijst en om bij een eigen inhoudsopgave te zien of de pagina met een kop begint (LZ-75), als `cfi` een element aanwijst |
| `gemaakt_op`, `bijgewerkt_op`, `verwijderd_op`, `seq` |  | zoals bij annotaties |

Geen `auteur`: alleen een gekoppeld apparaat zet bladwijzers. Uniek: (`boek_id`, `cfi`) zolang niet verwijderd; dezelfde plek nog eens geeft de bestaande terug. De knop staat ingedrukt zolang een bladwijzer op de getoonde pagina ligt (van het begin tot het eind van het zichtbare bereik, met het laatste element er helemaal bij, `src/lib/lezer/bladwijzers.ts`); nog eens tikken haalt die weg.

### `apparaten`

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk |  |
| `naam` | text | door de gebruiker gekozen bij koppelen ("iPhone", "MacBook") |
| `geheim_hash` | text | sha256 van het apparaatgeheim; het geheim zelf staat alleen in de cookie of de native keychain |
| `gekoppeld_op`, `laatst_gezien` | text |  |
| `ingetrokken_op` | text null |  |

### `vraagtaken`

Migratie 4 (LZ-6). Eén taak per vraag, gemaakt in dezelfde transactie als het `vraag`-bericht.

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | het id van de `vraag` in `berichten`; daaraan hangen ook `berichten.vraag_id` en `POST /api/vraagtaken/:id/opnieuw` |
| `annotatie_id`, `boek_id` | text | afgeleid, voor de scope van het taaktoken |
| `status` | text | `wachtend`, `bezig`, `klaar`, `fout` |
| `pogingen` | integer | hoe vaak een herstart van de server de taak onderbrak; na één keer `fout` met `onderbroken`. "Opnieuw vragen" zet hem op 0 |
| `antwoorden` | integer | berichten van de agent in deze run, hooguit 3; telt in dezelfde transactie als het bericht |
| `token_hash` | text null unique | sha256 van het taaktoken; alleen gevuld zolang de taak `bezig` is |
| `reden` | text null | korte code bij `fout`: `timeout`, `geen_antwoord`, `start_mislukt`, `onderbroken`, `uitgeschakeld` (model ontbreekt bij herstart), `model_onbeschikbaar` (opgeslagen keuze ontbreekt in de configuratie), `verwijderd` (de markering is weg; dan geen bericht en geen push) |
| `gemaakt_op`, `gestart_op`, `klaar_op` | text |  |
| `volgnr` | integer unique | migratie 5 (LZ-16): volgorde van stellen, `MAX + 1` in dezelfde transactie; de wachtrij pakt de laagste `wachtend`. Niet `gemaakt_op` (twee vragen in één milliseconde) en niet de impliciete `rowid` (die mag `VACUUM INTO` hernummeren) |
| `model` | text | migratie 8: de vraagmodelkeuze bij het opslaan van het vraagbericht. Bestaande taken krijgen `standaard`. Bij hervatten of opnieuw vragen blijft de eerder opgeslagen keuze gelden. |
| `taal` | text | migratie 13: de interfacetaal bij de vraag of het opnieuw vragen, voor de foutmelding en push. Bestaande taken krijgen Nederlands. |

Vraagtaken zijn serverintern en gaan niet mee in sync; de client ziet de stand aan de draad (een `antwoord` of een `fout`).

### `inhoudtaken`

Migratie 12 (LZ-72), alleen toevoegend. Als automatische inhoud aanstaat: één taak voor een boek dat bij import een onbruikbare inhoudsopgave heeft, geschreven in dezelfde transactie als het boek. Een eigen tabel: een rij in `vraagtaken` hoort bij een vraag in een draad. Boeken van vóór de migratie krijgen er geen.

| kolom | type |  |
| --- | --- | --- |
| `id` | text pk | uuid |
| `boek_id` | text | afgeleid, voor de scope van het taaktoken; hooguit één taak per boek tegelijk `wachtend` of `bezig` |
| `aanleiding` | text | `leeg`, `alleen_voorwerk` of `lange_stukken` ([agent-tools](agent-tools.md) § Inhoudsopgave bij import) |
| `status`, `pogingen`, `gemaakt_op`, `gestart_op`, `klaar_op`, `volgnr` |  | zoals bij `vraagtaken` |
| `token_hash` | text null unique | sha256 van het taaktoken; alleen gevuld zolang de taak `bezig` is. Het opslaan van de inhoudsopgave maakt de taak in dezelfde transactie `klaar` en dit veld leeg |
| `reden` | text null | bij `fout`: `timeout`, `niet_gezet`, `start_mislukt`, `onderbroken`, `uitgeschakeld`, `verwijderd` (het boek is weg) of `al_gezet` (een ander zette intussen een eigen inhoudsopgave) |

Serverintern, niet in sync: de client ziet alleen het boek veranderen (`eigen_inhoud`).

### `vraaginstelling`

Migratie 8. Eén rij met `id = 1` en een `model` uit `standaard`, `astra`, `fable`, `opus` en `sol`. De rij begint op `standaard` en wordt gedeeld door alle gekoppelde apparaten via `/api/instellingen/vraagmodel`. Een offline gestelde vraag krijgt bij het afspelen van de wachtrij de keuze die op dat moment op de server geldt. Staat de functie uit, dan wordt het bericht een notitie zonder taak. Bij herstart met uitgeschakelde AI sluiten open taken en vervalt het taaktoken. Een opgeslagen model buiten de geconfigureerde keuzelijst blijft bewaard maar de taak sluit met `model_onbeschikbaar`.

### `opzoekinstelling`

Migratie 9 (LZ-62), alleen additief. Eén rij met `id = 1` en een `model` uit `standaard`, `haiku` en `sonnet`, begint op `standaard` (= `LEZER_OPZOEK_MODEL`, bij lege waarde is de functie uit) en wordt gedeeld via `/api/instellingen/opzoekmodel`. Een opgeslagen onbeschikbaar model blijft bewaard en opzoeken geeft een foutmelding tot een beschikbare keuze is opgeslagen. Een opzoekactie zelf schrijft niets in de database en gaat niet mee in sync.

## Leesbare tekst en verankering

Eén module, `src/lib/anker.ts`, draait ongewijzigd op de server (jsdom) en in de browser (het sectiedocument in foliate's iframe). De spike in LZ-1 bewees dat beide kanten dezelfde CFI geven (drie boeken, Chromium, WebKit desktop en WebKit iPhone-emulatie).

- **Tekstknopen**: alle tekst- en CDATA-knopen onder `body` in documentvolgorde, behalve onder `script`, `style`, `noscript`, `template`.
- **Leesbare tekst** (`secties.tekst`, wat `lees` geeft): witruimte samengevouwen tot één spatie, een lege regel tussen blokelementen (`p`, `h1`-`h6`, `li`, `blockquote`, `div`, `section`, …).
- **Sleutel voor citaten**: tekst na vouwen. Vouwen = NFC, typografische aanhalingstekens naar `'` en `"`, `–`/`—` naar `-`, `…` naar `...`, zachte afbreekstreepjes weg, en **alle** witruimte weg. Een agent die "slimme" quotes recht maakt of regels anders afbreekt, vindt het citaat dus nog. Hoofdletters tellen wel.
- **Verankeren in een document** (`anker(doc, {exact, voor, na})`, de lezer): zoek de gevouwen `exact` in de sleutel; meer dan één treffer → filter op gevouwen `voor`/`na`; precies één → Range → CFI via `epubcfi.js` (`joinIndir(cfi_basis, fromRange(range))`). Uitkomst `ok`, `dubbel` (aantal plus kandidaten) of `niet_gevonden`.
- **Op de server** (LZ-4) eerst op de opgeslagen `secties.tekst`: gevouwen geeft die dezelfde sleutel als het document, dus aantal treffers, `gevonden_tot` en context komen zonder het EPUB te openen. Alleen bij één treffer (of de CFI van de lezer tussen meer) wordt het sectiedocument geparset voor de Range en de CFI; de laatste twee geopende sectiedocumenten blijven in het geheugen. Gemeten op een boek met 21 MB tekst in 41 secties: 0,2-0,3 s per markering zonder `sectie`. Treffers worden geteld tot `GRENZEN.trefferPlafond` (1.000, LZ-10); `voor`/`na` smallen in één zoekslag naar `voor` + citaat + `na` over het hele boek, zodat ook een treffer voorbij het plafond te vinden is.
- Vouwen gebeurt per tekencluster (basisteken plus combinerende tekens), zodat een `é` als `e` + accent in het boek het citaat met een samengestelde `é` vindt en de Range de hele cluster pakt.
- Een citaat over een sectiegrens heen bestaat niet (`citaat_over_secties`); over alinea's binnen een sectie wel.

## Sync

- **Volgnummer**: één teller in tabel `meta`; elke schrijfactie in `boeken`, `annotaties`, `berichten`, `posities` of `bladwijzers` krijgt in dezelfde transactie `seq = ++teller`. Tombstones ook.
- **Ophalen**: een client onthoudt de hoogste `seq` die hij zag en vraagt `GET /api/sync?sinds=<seq>`; hij krijgt alle rijen met een hogere `seq`, ook verwijderde. Begint bij 0.
- **Laatste schrijver wint per rij**: een schrijfactie stuurt `bijgewerkt_op` mee (klok van het apparaat). Is die ouder dan wat de server heeft, dan weigert de server met 409 en de huidige rij; de client neemt die over en gooit zijn wijziging weg. Online stuurt de lezer géén klok mee en schrijft hij op die van de server (LZ-5); alleen de offline wachtrij (LZ-7) brengt een eigen klok mee. De server bewaart nooit een klok die voorloopt op de zijne (een latere `bijgewerkt_op` wordt de servertijd) en negeert de klok van een agent: anders zet één toekomstige tijd een rij op slot voor elke latere schrijver. Eén gebruiker, dus dit is zeldzaam; klokverschil tussen eigen toestellen is verwaarloosbaar.
- **Offline wachtrij** (LZ-7): schrijfacties met client-id's in IndexedDB, in volgorde afgespeeld bij verbinding. Sinds LZ-26 ook `bladwijzer` (zetten) en `bladwijzer_weg`; een `bladwijzer` die een bestaande op dezelfde plek teruggeeft verlegt een latere `bladwijzer_weg` naar dat id, en een 409 op `bladwijzer_weg` zet de bladwijzer van de server in de kopie. Opnieuw sturen van een create met hetzelfde id is idempotent (200 met de bestaande rij). Alleen als het moet: online met een lege wachtrij schrijft de lezer direct zonder klok; bij een netwerkfout of een niet-lege wachtrij gaat de actie (`maak`, `wijzig`, `verwijder`, `bericht`, `positie`) erin met de apparaatklok van dat moment. Per rij: 2xx → weg (een `maak` die een bestaande annotatie teruggeeft, verlegt latere rijen naar dat id); 409 `verouderd` → `details.huidig` in de lokale kopie, rij weg; 400/403/404/422 → weg, één keer gemeld; geen verbinding, 5xx, 429 en 401 → afspelen stopt, rij blijft. Code en tests: `src/lib/offline/wachtrij.ts`, `tests/wachtrij.test.ts`.
- **Lokale kopie** (LZ-7): IndexedDB-database `lezer` met de wachtrij (`rij`), annotaties, berichten en (versie 2, LZ-26) bladwijzers uit `GET /api/sync` (per id wint de hoogste `seq`) en de `seq` tot waar het apparaat bijgewerkt is. Boeken en posities neemt de kopie niet over. Wel haalt een apparaat bij de tombstone van een boek de bewaarde pagina en het EPUB uit de cache van de service worker en ververst het de bewaarde bibliotheek (LZ-79, `wisBoeken` in `src/lib/offline/cachebeleid.ts`); de markeringen blijven in de kopie, want hetzelfde bestand opnieuw toevoegen brengt het boek terug onder zijn oude id. De lezer toont pagina-data, kopie en wachtrij samen (`bouw` en `bouwBladwijzers` in `src/lib/offline/spiegel.ts`). De upgrade naar versie 2 zet de opgeslagen `seq` op 0: een oudere kopie liep al voorbij bladwijzers die ze niet kon bewaren, dus haalt ze één keer alles opnieuw op. `/koppel` wist de database en de cache van de service worker zodra de server bevestigt dat het apparaat niet gekoppeld is (401 op `GET /api/wie`).
- **Opruimen**: tombstones ouder dan 180 dagen mogen weg. Vraagt een client `sinds` van vóór de opruimgrens (`meta.opgeruimd_tot_seq`), dan antwoordt de server met `reset: true` en begint de client opnieuw bij 0.

## Back-up

`LEZER_DATA` gaat mee in de back-up-timer (`deploy/backup.sh`): een `VACUUM INTO`-snapshot van de database plus de map `boeken/`. Herstel is: dienst stoppen, beide terugzetten, starten.
