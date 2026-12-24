# Architectuur

Dit is het overzicht; de contracten staan in [datamodel](datamodel.md), [api](api.md) en [agent-tools](agent-tools.md); sleutels als LZ-12 verwijzen naar de werklijst waaruit iets kwam. Wat hier "frozen" heet staat ook in `CLAUDE.md`.

## Waarom

Bestaande e-readers (Apple Books, Kindle, KOReader, Readwise Reader) laten een agent niet meelezen of schrijven. Lezer doet dat wel: lezen op Mac en iPhone met sync, een agent die markeringen met voetnoten voor je maakt, en zelf iets markeren en er een vraag bij stellen die een agentsessie start.

## Plaatje

```
iPhone / iPad / Mac (Safari of later native schil)
        │  https://lezer.example  (privénetwerk, reverse proxy met TLS)
        ▼
  lezer (SvelteKit, adapter-node, 127.0.0.1:8803)
   ├── webreader (renderer in de browser, offline cache)
   ├── HTTP-API (boeken, annotaties, bladwijzers, leespositie, vragen)
   └── SQLite + EPUB-bestanden in LEZER_DATA (~/.local/share/lezer)
        ▲
        │  HTTP, ook op de server zelf (127.0.0.1:8803): één schrijver, één auth
  lezer-CLI + MCP-server (src/cli.ts, zelfde checkout)
   ├── Claude Code / Codex-sessies van de gebruiker (user-scope MCP)
   └── vraag-agent: headless sessie per vraag, alleen deze MCP
```

## Onderdelen

1. **Bibliotheek**: EPUB importeren (upload in de webapp, `lezer import <bestand>`), bij meerdere bestanden een uitslag per boek en de bestandsnaam bij een fout (LZ-54), metadata en inhoudsopgave uitlezen, tekst per sectie opvraagbaar als platte tekst voor agents. Ontbreekt de inhoudsopgave of klopt hij niet, dan kan een agent een eigen zetten (LZ-70, `src/lib/server/inhoud.ts`); bij een nieuwe import beoordeelt de server dat zelf en start zo nodig een agent als `LEZER_INHOUD_MODEL` ingesteld is (LZ-72, `src/lib/server/inhoudtaak/`); de lezer toont die in plaats van die uit het bestand, ook offline. In het paneel Inhoud klappen de niveaus in en uit, met de tak waar je leest open; bij een eigen inhoudsopgave staan markeringen en bladwijzers onder hun eigen kop, anders per bestand (LZ-71, `src/lib/lezer/navigatie.ts`). Een boek verwijderen gaat vanaf de plank (LZ-79): Boek verwijderen (op een telefoon onder Meer) zet bij elke tegel een knop, en het venster noemt de volledige titel en hoeveel markeringen en bladwijzers erin staan. De prullenbak (LZ-97) staat bij de bibliotheekacties, ook bij een lege plank. Een gekoppeld apparaat of gewone MCP-agent kan een boek met alle opgeslagen gegevens naar de prullenbak verplaatsen en terugzetten. Beide acties vragen verbinding en gaan buiten de wachtrij om.
2. **Annotaties**: markering (bereik), kleur, noot (Markdown), auteur (`jaap` voor de gebruiker, vast in het datamodel; `agent:<naam>` voor een agent), en een draad van vraag en antwoorden. Elk anker bewaart CFI én citaatselector (exact, prefix, suffix). Verankeren doet de server bij een agentmarkering (foliate-parser in jsdom), de lezer bij een eigen selectie; beide met dezelfde module `anker.ts` en dus dezelfde CFI.
3. **Leespositie**: per boek de laatste positie (CFI) met apparaat en tijd; de lezer biedt "verder waar je was" aan, ook vanaf een ander apparaat. Dat aanbod en "Terug naar waar je was" (LZ-23) delen één melding (LZ-100): een sprong beantwoordt het staande aanbod, een nieuw aanbod komt bij de weg terug te staan, en elke knop beantwoordt de hele melding.
4. **Sync**: alles via de server. Wijzigingen met `updated_at` en tombstones; per annotatie wint de laatste schrijver. Eén gebruiker, dus conflicten zijn zeldzaam; offline schrijven gaat in een wachtrij die bij verbinding wordt afgespeeld. Offline lezen (LZ-7): een service worker bewaart de app en de boeken en pagina's die het apparaat opende, network first; de lezer houdt een lokale kopie en de wachtrij in IndexedDB. Details in [datamodel](datamodel.md) § Sync.
5. **Agentbediening (CLI + MCP)**: zoeken in de bibliotheek, sectie lezen, markeren op citaat met noot, annotaties lezen en beantwoorden. Live bediening (LZ-8): de lezer op een apparaat aansturen ("open boek X bij markering Y") via een server-push-kanaal (SSE, `GET /api/live`) naar open clients, dat ook elke wijziging meldt zodat een open lezer meteen synct.
6. **Leesinstellingen** (LZ-20): letter (zoals het boek, Literata of Atkinson Hyperlegible Next, lokaal via fontsource), lettergrootte, regelafstand, marges en kleurstelling (licht, sepia, donker voor app-schil en pagina samen). Per apparaat in `localStorage`, niet op de server: een telefoon en een groot scherm willen andere maten. De lezer geeft ze via foliate's `renderer.setStyles()` en het `gap`-attribuut door aan elke sectie; de lettertypen gaan met absolute URL's het blob:-iframe in, binnen `font-src 'self'`. `static/thema.js` zet de kleurstelling vóór de eerste paint. Code: `src/lib/lezer/leesinstellingen.ts`, `letters.ts`, `Weergave.svelte`.
7. **Links in het boek** (LZ-24): een voetnootverwijzing toont de noot in een blad zonder de pagina te verlaten. foliate's `FootnoteHandler` herkent de verwijzing (`epub:type`/`role` noteref, of een superscript-link) en legt de sectie van de noot uit in een verborgen tweede view; `voetnoot.ts` maakt daar platte tekst van (geen HTML; links alleen als ze binnen het boek blijven, de link terug naar de verwijzing wordt tekst). Lettergrootte, letter en regelafstand volgen de leesinstellingen. "Ga naar de noot", een link in de noot en elke andere interne link zijn een sprong met "Terug naar waar je was" (LZ-23). Code: `src/lib/lezer/voetnoot.ts`, `Voetnoot.svelte`.
8. **Zoeken in het boek** (LZ-25): Zoek in de bovenbalk of Cmd/Ctrl+F. foliate's `view.search()` doorzoekt het boekbestand dat de lezer al heeft (dus ook offline), hoofdletters en accenten tellen niet, en omlijnt elke treffer. De lijst toont per hoofdstuk de treffers met context, als tekst (max 500). Een tik is een sprong met "Terug naar waar je was" (LZ-23) en licht de treffer even op; de trefferbalk stapt naar vorige en volgende, rond het boek. Code: `src/lib/lezer/zoeken.ts`, `Zoeken.svelte`. **Zoeken in alle boeken** (LZ-34): het zoekveld op de bibliotheekpagina vraagt `GET /api/zoek` (FTS op de server, alle woorden in een sectie, max 20) en toont de treffers per boek met het fragment als tekst, de treffende woorden als nadruk. Een tik opent het boek met de sectie, zoekvraag en een numeriek tekstanker voor de getoonde passage (LZ-54). De lezer haalt die gegevens uit het adres en bewaart de terugsprong. Oudere links zonder anker blijven werken. Offline zegt het veld dat dit verbinding vraagt. Code: `src/lib/bibliotheekzoeken.ts`.
9. **Vraag bij een markering**: concepten voor de noot en het bericht blijven per boek en markering op het apparaat bewaard (LZ-54). De lezer zet een vraag op de annotatie; de server maakt een taak; een headless agentsessie op de server krijgt de markering, de omringende tekst en de vraag, en alleen de lezer-MCP. Het antwoord komt als `antwoord` in de draad van die markering; een push via `claude-notify` meldt dat het er is (LZ-6, [agent-tools](agent-tools.md) § Vraagflow).
10. **Opzoeken** (LZ-62): Opzoeken in de selectiebalk vraagt wat een woord, term of zin hier betekent, zonder markering. De lezer stuurt de selectie (max 300 tekens) en ongeveer 400 tekens tekst ervoor en erna (`src/lib/lezer/opzoeken.ts`) naar `POST /api/opzoeken`; de server start `claude -p` zonder tools en zonder MCP, op het abonnement, en geeft hooguit drie regels platte tekst terug in een kaartje op de balk. De selectiebalk ligt in de ondermarge van de pagina, waar geen tekst staat; zou hij met een kaartje de selectie bedekken, dan gaat hij naar boven. Zolang er tekst geselecteerd is, bladert een veeg niet (LZ-99). De server bewaart niets; de lezer onthoudt een antwoord alleen in het geheugen van de pagina, nooit in de wachtrij of IndexedDB. Offline zegt het kaartje dat opzoeken verbinding vraagt. Model in Instellingen (serverstandaard uit `LEZER_OPZOEK_MODEL`, of Sonnet of Haiku). Code: `src/lib/server/opzoeken/`, de spawn- en stopcode gedeeld met de vraagwerker in `src/lib/server/proces.ts`; contract in [api](api.md) § Opzoeken.
11. **Vegen** (LZ-101): laat je een veeg halverwege los, dan glijdt de pagina door naar haar plek (foliate's `animated`, alleen tijdens dat glijden; knoppen en pijltjestoetsen springen). foliate kan dat glijden niet onderbreken, dus een tweede veeg tijdens het glijden wacht tot de pagina ligt en telt dan alsnog (`src/lib/lezer/veeg.ts`). Bij verminderde beweging springt de pagina meteen.

## Interfacetaal

De lezer volgt bij het koppelen de browsertaal, met Engels als terugval. Bestaande gekoppelde apparaten behouden Nederlands. De taalkeuze op het koppelscherm en in Instellingen gaat direct in en wordt per apparaat bewaard, in een cookie voor server-rendering en localStorage voor offline heropenen. Nederlandse en Engelse woordenboeken hebben dezelfde sleutels. De browser stuurt zijn taal mee bij API-verzoeken, ook bij het afspelen van de wachtrij. Opzoeken antwoordt in die taal. De taal van een boekvraag blijft de taal van de vraag zelf. Boektekst, API-routes en codes blijven gelijk.

## Ingebouwde AI

Vragen, opzoeken en automatische inhoud zijn afzonderlijk opt-in via `LEZER_VRAAG_MODEL`, `LEZER_OPZOEK_MODEL` en `LEZER_INHOUD_MODEL`. Ontbrekende of lege waarden schakelen de functie uit. De webapp ontvangt beschikbaarheidsvlaggen en keuzelijsten uit `LEZER_VRAAG_MODELLEN` en `LEZER_OPZOEK_MODELLEN`. De server bewaakt ook de API-routes en wachtrijen en weigert een onbeschikbare opgeslagen modelkeuze. Vragen ondersteunen Claude en Codex, opzoeken en automatische inhoud ondersteunen Claude. Bestaande notities en antwoorden blijven leesbaar en de externe CLI/MCP-houder houdt zijn bestaande rechten.

## Renderer

**foliate-js**, bevroren na de spike van LZ-1: gevendord op een gepinde commit, draait in de browser én (parser en CFI) op de server in jsdom, zodat server en lezer citaten identiek verankeren. Afgewezen: Readium Swift Toolkit (native, alleen iOS, dan nog een tweede renderer voor de web- en Mac-kant), Apple Books / Kindle als basis (geen toegang voor agents), epub.js (geen release sinds 2023, geen voordeel). De CSP staat met uitleg in `vite.config.ts`.

## Beveiliging en privacy

- Bedoeld voor een privénetwerk (Tailscale, WireGuard), zonder publieke route. De dienst luistert op loopback; een reverse proxy doet TLS. `ORIGIN` is het adres van de apparaten, dus schrijven met de apparaatcookie kan alleen daar. Vier houders: apparaat (eenmalig gekoppeld met het koppeltoken, eigen intrekbaar geheim), agent (agenttoken voor CLI/MCP), taak (een token per vraag, alleen dat boek en die draad) en inhoudtaak (een token per boek met een slechte inhoudsopgave, alleen dat boek lezen en er één zetten). Zie [api](api.md) § Auth.
- De vraag-agent en de agent voor een inhoudsopgave draaien met alleen de lezer-MCP: geen shell, geen mail, geen andere connectors. Opzoeken draait zonder enige tool of MCP-server (LZ-62). Boektekst is onbetrouwbare invoer.
- Boeken verlaten de server niet, behalve naar de gekoppelde apparaten. Citaten in annotaties zijn kort. Uitzonderingen: de vraag-agent en opzoeken sturen een citaat met omringende tekst naar Anthropic, of voor een boekvraag met Astra of Sol naar OpenAI (opzoeken hooguit 300 tekens selectie plus 1.200 context, niets bewaard; LZ-62). De vraag-agent kan verder lezen in zijn boek, en de agent voor een inhoudsopgave (LZ-72) leest zoveel van het boek als hij voor de koppen nodig heeft.

## Wat bewust (nog) niet

- Geen native app in de eerste fasen (zie CLAUDE.md beslissing 4).
- Geen PDF, MOBI of DRM-boeken. foliate-js kan meer formaten, maar de scope is EPUB tot er reden is.
- Geen meerdere gebruikers. Eén server is één lezer; wie samen wil lezen, draait er twee.

## Publieke demo (LZ-91)

De publieke statische demo gebruikt dezelfde browserreader en renderer, in een aparte build met vaste EPUBs uit het publieke domein en vooraf geschreven annotaties. Eigen markeringen, bladwijzers, leesposities en leesinstellingen worden in de browser bewaard. De Node-dienst, de private API en de ingebouwde agent-workers vallen buiten de modulegraaf van de demo. Zie het [draaiboek](../../demo/README.md) voor de afzonderlijke build en publicatieroute.
