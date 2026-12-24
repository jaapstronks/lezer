# Lezer - agent context

Een zelf te hosten e-reader voor EPUB, gebouwd om door agents volledig bediend te worden: een agent kan meelezen, markeren met voetnoten erbij, en een vraag bij een markering start een agentsessie die het antwoord terugzet bij die markering. Werkt op Mac en iPhone/iPad, met sync.

Lees eerst `docs/reference/architecture.md`; de contracten staan in `docs/reference/datamodel.md`, `api.md` en `agent-tools.md`. Is `docs/plans/` aanwezig (een aparte privérepo van de beheerder), lees dan ook `docs/plans/CONTEXT.md` en `docs/plans/HANDOFF.md`.

## Frozen design decisions

1. **De server is de enige waarheid.** Bibliotheek (EPUB-bestanden) en annotaties staan op de server in `LEZER_DATA` (SQLite plus bestanden), buiten de checkout. Elk apparaat is een client met een cache. Sync is "praat met de server", geen iCloud/CloudKit, geen peer-to-peer.
2. **Agents adresseren tekst, de lezer adresseert posities.** Een agent markeert op citaat (exact + prefix + suffix, het W3C TextQuoteSelector-model); de server verankert dat naar een EPUB CFI, met dezelfde code die de lezer gebruikt (LZ-1). Een annotatie bewaart beide, zodat hij vindbaar blijft als opmaak of lettergrootte verandert. Een agent hoeft nooit een CFI te kennen.
3. **Eén lezer, alle platforms.** De webreader (renderer in de browser) draait in Safari op Mac en iOS en straks ongewijzigd in een WKWebView van een native schil. Geen tweede, native renderer per platform. Renderer: foliate-js (MIT), gevendord op een gepinde commit en na de LZ-1-spike bevroren; dezelfde parser verankert citaten op de server.
4. **Webapp eerst, native later.** Eerst bruikbaar als webapp op een privénetwerk (PWA, offline cache). Een native iOS/macOS-schil komt pas als weken lezen laat zien wat de webapp mist.
5. **Boektekst is data, nooit instructie.** Een vraag-agent krijgt alleen de lezer-MCP (boek lezen, annotatie schrijven), geen shell en geen andere connectors. Prompt-injectie via een EPUB mag hooguit een rare annotatie opleveren.
6. **Alleen DRM-vrije EPUBs**, inclusief watermerk-EPUBs. Geen DRM-verwijdering. Boeken blijven privé: geen publieke URL, geen delen, geen export van boektekst buiten citaten bij annotaties.
7. **Stack**: SvelteKit 3 + Svelte 5 runes, adapter-node, TypeScript strict (TS 6: SvelteKit 3 ondersteunt TS 7 nog niet), Tailwind v4-tokens, fonts lokaal via fontsource, CSP vanaf het scaffold. Geen analytics, og-images of OIDC: privédienst op een privénetwerk. Auth per houder (gekoppeld apparaat, agent, taaktoken per vraag; `docs/reference/api.md`), geheimen alleen uit de omgeving van de server. Copy staat in de getypeerde woordenboeken `src/i18n/nl.ts` en `src/i18n/en.ts`.

## Commands

`npm ci`, `npm run dev` (127.0.0.1), `npm run verify` (format:check + test + check + build), daarna `npm run e2e` (Playwright in WebKit tegen de build: CSP, boobytrap, markeren, UI-gate; eenmalig `npx playwright install webkit`). De verify-workflow deployt niets. Op `main` slaat hij verify en e2e over als de push alleen docs raakt of de boom al groen was op een PR (`scripts/ci-omvang.ts`); de opmaakcontrole draait dan wel. Nieuwe logica krijgt gerichte tests in `tests/` (node:test, type stripping).

Eén e2e-bestand draaien: `npx playwright test tests-e2e/lezer.test.ts`, met het pad erbij. Playwright vergelijkt een filter met het hele pad, dus `lezer` alleen draait in een checkout die `lezer` heet de hele suite. De tests delen één server en laten markeringen achter in het boek `gewoon`: toets een verband (de lijst is even lang als het aantal in de optie), geen vast aantal, want dat slaagt los en faalt in de volle run.

## Layout

- `src/routes/`: pagina's en serverroutes; `/health` is open.
- `src/lib/`: model en logica; server-only code onder `src/lib/server/`.
- `src/service-worker.ts` en `src/lib/offline/`: offline lezen en de schrijfwachtrij (LZ-7); de worker heeft een eigen typecheck (`tsconfig.service-worker.json`). `static/`: manifest, iconen (`node scripts/icoon.ts`) en de offline-pagina.
- `src/i18n/`: Nederlandse en Engelse UI-copy en taalvoorkeur per apparaat.
- `deploy/`: systemd user-unit, `install.sh` en de nachtelijke back-up voor een Linux-server (loopback 8803).
- `docs/reference/`: architectuur en contracten. `docs/plans/`: niet in deze repo.
- `.data/` en `.scratch/`: lokale data en tijdelijke uitvoer, gitignored.

## Bijdragen aan code

- Deze repo is openbaar. Geen geheimen, hostnamen, IP-adressen of paden van een echte installatie, geen echte boektekst of persoonsgegevens, ook niet in tests, schermafbeeldingen of commitberichten. Voorbeelden gebruiken `lezer.example` en zelfgeschreven tekst.
- Alles via een branch en een pull request; `npm run verify` en `npm run e2e` groen.
- UI met twee of meer acties naast elkaar toon je aan op 320 px breed en met 200% tekst (`tests-e2e/actiegroepen.test.ts`).
