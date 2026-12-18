# API-contract

Eén kern, drie ingangen: de HTTP-routes hieronder, de CLI en de MCP-server ([agent-tools](agent-tools.md)). CLI en MCP zijn dunne HTTP-clients van deze API, ook op de server zelf (via `http://127.0.0.1:8803`). Reden: het serverproces is de enige schrijver van SQLite, de auth geldt voor elke afnemer gelijk, en live bediening (LZ-8) ziet elke wijziging omdat alles langs de server komt.

JSON in en uit, behalve upload (`application/epub+zip`) en het EPUB-bestand zelf. Alle routes onder `/api`; `/health` is open (zegt alleen dat de dienst draait), al het andere vraagt auth.

## Auth: vier soorten houders

| houder | hoe | mag |
| --- | --- | --- |
| **apparaat** (webapp, later native schil) | cookie `lezer_apparaat` (HttpOnly, Secure, SameSite=Strict, 400 dagen) of `Authorization: Bearer <apparaatgeheim>` | alles: importeren, verwijderen, markeren, vragen, opzoeken, bladwijzers, leespositie, apparaten beheren |
| **agent** (Claude Code- en Codex-sessies via CLI/MCP) | `Authorization: Bearer $LEZER_AGENT_TOKEN` plus `X-Lezer-Agent: <naam>` (`[a-z0-9-]{1,32}`, standaard `claude`) | lezen en zoeken in alles; importeren; eigen annotaties maken, wijzigen en verwijderen; berichten (`antwoord`, `reactie`) in elke draad; bladwijzers lezen. Niet: boeken verwijderen, bladwijzers zetten of weghalen, annotaties of berichten van een ander wijzigen, leespositie, apparaten |
| **taak** (de vraag-agent van één vraag, LZ-6) | `Authorization: Bearer <taaktoken>` | alleen het boek van die vraag lezen en doorzoeken, annotaties en bladwijzers van dat boek lezen, en hooguit 3 berichten (altijd `antwoord`, met `vraag_id`) in die ene draad. Het token geldt alleen zolang de taak `bezig` is; klaar, fout of een herstart van de server maakt het ongeldig (401). Buiten zijn boek of draad: 403, ook voor een boek-id dat niet bestaat |
| **inhoudtaak** (de agent die een geïmporteerd boek een inhoudsopgave geeft, LZ-72) | `Authorization: Bearer <taaktoken>` | alleen dat ene boek lezen en doorzoeken, en er één keer een inhoudsopgave voor zetten (`PUT …/inhoud`, niet wissen). Geen annotaties, bladwijzers, berichten of andere boeken, ook niet om te lezen: 403. Een eigen soort houder, dus een route die een vraagtaak toelaat, laat deze niet vanzelf toe. Het token geldt alleen zolang de taak `bezig` is; met het opslaan van de inhoudsopgave is de taak `klaar` en het token meteen ongeldig (401) |

- **Koppelen**: `LEZER_PAIR_TOKEN` (uit de omgeving van de server) typ je één keer per apparaat op `/koppel`, met een apparaatnaam. De server maakt een apparaat met een eigen willekeurig geheim (32 bytes), zet de cookie en vergeet het geheim (alleen de hash blijft). Intrekken per apparaat op `/apparaten`. Het koppeltoken zelf geeft verder nergens toegang.
- Tokens vergelijken met `timingSafeEqual` op sha256-digests. Een server zonder `LEZER_AGENT_TOKEN` of `LEZER_PAIR_TOKEN`, met twee gelijke, of met een token korter dan 32 tekens start niet.
- Een bearer-token wordt eerst als agenttoken geprobeerd, dan als taaktoken (vraag, dan inhoudsopgave) en als apparaatgeheim (alle drie opzoeken op sha256). Het koppeltoken als bearer geeft 401. `X-Lezer-Agent` buiten `[a-z0-9-]{1,32}` geeft 400.
- **CSRF**: schrijfacties met de cookie eisen `Origin` gelijk aan de eigen origin, op elke route: onder `/api` en sinds LZ-17 ook daarbuiten (pagina, endpoint, remote-functie), met dezelfde check in de hook. Een vreemde of ontbrekende `Origin` → 403 `niet_toegestaan`. SvelteKit controleert zelf alleen formulier-inhoud en remote-aanroepen (niet in dev); een JSON-write op een endpoint buiten `/api` zou verder alleen op de preflight van de browser leunen, en `SameSite=Strict` houdt een pagina van een andere dienst op dezelfde hostnaam (andere poort, zelfde site) niet tegen. Bearer-verzoeken zijn niet CSRF-baar.
- **Pagina's** (LZ-5): `/koppel` en `/health` zijn open; elke andere pagina vraagt de apparaatcookie (nooit een bearer-token, dus een agent opent geen lezerpagina's) en stuurt zonder geldige cookie door naar `/koppel?terug=<pad en query>` (LZ-6; zonder `terug` voor `/`). Sinds LZ-11 dwingt de hook dit af voor elke route buiten `/api` (op route-id; `OPEN_PAGINAS` in `src/lib/server/pagina.ts`), dus ook een nieuwe pagina, layout-load, form action of endpoint zonder eigen check, en een onbekend of misvormd pad. Een remote-functieaanroep (`/_app/remote`) is nooit open en nooit `/api`, ook niet met een bearer-token: SvelteKit leidt zijn route-id af uit de header `x-sveltekit-pathname`, die de client zelf schrijft. De hook zet `locals.houder` uit de cookie en page-loads die het apparaat gebruiken halen het getypeerd op met `vereisApparaat`. Statische bestanden (manifest, offline-pagina, service worker, `/_app`) serveert adapter-node vóór de hook. `/koppel` gaat terug naar `terug` zodra het apparaat gekoppeld blijkt (server-side met de cookie, anders na `GET /api/wie` = 200 in de browser, of na koppelen); alleen een pad op de eigen origin, nooit `/koppel` zelf (`src/lib/terug.ts`). Zo komt de link uit een push, die zonder de `SameSite=Strict`-cookie binnenkomt, toch bij de markering.
- **Ontkoppelen van het eigen apparaat** met de cookie (`DELETE /api/apparaten/:id` met het eigen id) wist ook de cookie (LZ-6).
- **Elk antwoord** dat een pagina of API-route geeft draagt `X-Content-Type-Options: nosniff` (LZ-5): `script-src 'self'` omvat ook het EPUB-bestand op deze origin, en zo telt dat nooit als script. Wat SvelteKit buiten de hook om beantwoordt draagt hem niet en bevat niets uit een boek: de doorverwijzing naar `/koppel` zonder apparaat (303, of de JSON-vorm bij een dataverzoek), de 308 voor een slash aan het eind en de 403 bij een vreemde `Origin`.
- **De lezer schrijft online op de klok van de server** (LZ-5): annotaties, wijzigingen en posities gaan zonder `bijgewerkt_op`, zodat een apparaat met een achterlopende klok na een schrijfactie van een agent geen 409 krijgt. Alleen de offline wachtrij (LZ-7) stuurt een eigen klok mee.
- `GET /api/wie` geeft `{houder: 'apparaat'|'agent'|'taak'|'inhoudtaak', naam, boek_id?, annotatie_id?}`; de MCP-server gebruikt dat om alleen de tools aan te bieden die mogen.

## Routes

| methode en pad | houder | wat |
| --- | --- | --- |
| `GET /api/boeken` | apparaat, agent | `{boeken: [{id, titel, auteur, secties, bijgewerkt_op}]}` (`secties` = aantal) |
| `POST /api/boeken` | apparaat, agent | body = EPUB-bytes. `{boek, nieuw}`: 201 met het boek, 200 als dezelfde sha256 er al is. Een verwijderd boek komt terug met zijn oude id (201). Is automatische inhoud ingesteld en de inhoudsopgave uit het EPUB onbruikbaar, dan start bij een 201 een inhoudtaak (LZ-72, [agent-tools](agent-tools.md) § Inhoudsopgave bij import); het antwoord wacht daar niet op |
| `GET /api/boeken/:id` | alle (taak, inhoudtaak: eigen boek) | `{boek}`: metadata plus `inhoud` (toc als boom `[{titel, sectie_idx, cfi?, kinderen}]`; `cfi` alleen bij een eigen inhoudsopgave), `inhoud_bron` (`epub` of `eigen`, LZ-70) en `secties: [{idx, titel, tekens, lineair}]` |
| `GET /api/boeken/:id/bestand` | apparaat | de EPUB-bytes; `Cache-Control: private, max-age=31536000, immutable` (sha256 als ETag) |
| `GET /api/boeken/:id/omslag` | apparaat | WebP-miniatuur of 404 als het boek geen bruikbaar omslag heeft |
| `PATCH /api/boeken/:id` | apparaat | Eén veld per verzoek. `genre` accepteert `fictie`, `non-fictie` en `onbekend`. `status` accepteert `gelezen` en `ongelezen`. `sprongmelding` accepteert `vanzelf`, `aan` en `uit` (LZ-63; `vanzelf` maakt de kolom weer leeg). Geeft `{id}` terug en ververst open bibliotheken. |
| `DELETE /api/boeken/:id` | apparaat | tombstone; markeringen en bladwijzers blijven bewaard en komen terug als hetzelfde bestand opnieuw binnenkomt. De knop staat op de plank (LZ-79) |
| `PUT /api/boeken/:id/inhoud` | apparaat, agent, inhoudtaak (eigen boek, één keer) | eigen inhoudsopgave (LZ-70), vervangt een vorige. `{koppen: [{titel, niveau?, citaat?, voor?, na?, sectie?}]}` in leesvolgorde: `niveau` 1 tot en met 6 (standaard 1, geen niveau overslaan), `citaat` de woorden op de plek van de kop (standaard de titel), `voor`/`na`/`sectie` zoals bij een annotatie. Alles of niets: klopt één kop niet, dan 422 `inhoud_geweigerd` en verandert er niets. Een inhoudtaak mag na een 422 opnieuw; kreeg het boek intussen van een ander al een eigen inhoudsopgave, dan 409 `verouderd` en blijft die staan; is de taak intussen gesloten, dan 401 en is er niets opgeslagen. → `{boek}` |
| `DELETE /api/boeken/:id/inhoud` | apparaat, agent | de eigen inhoudsopgave weg, die uit het EPUB geldt weer → `{boek}` |
| `GET /api/boeken/:id/secties/:idx/tekst?vanaf=0&lengte=8000` | alle (taak, inhoudtaak: eigen boek) | `{tekst, vanaf, tot, tekens, volgende}`; `lengte` max 20.000; knipt op een woordgrens; `volgende` is `null` aan het eind |
| `GET /api/zoek?q=…&boek=…` | alle (taak, inhoudtaak: verplicht eigen boek) | `{treffers: [{boek_id, boek_titel, sectie_idx, sectie_titel, fragment, anker}]}`, max 20. Elk woord van `q` gaat tussen aanhalingstekens naar FTS5 (alle woorden moeten voorkomen; geen FTS-syntaxis van de afnemer); het treffende woord staat in `fragment` tussen `**`. `anker` is het halfopen UTF-16-bereik `{vanaf, tot}` in de leesbare sectietekst zonder witruimte (zonder verdere normalisatie), of `null` als de passage niet kon worden verankerd. `q` max 200 tekens |
| `GET /api/boeken/:id/annotaties?sectie=` | apparaat, agent, taak (eigen boek) | `{annotaties}` in leesvolgorde, elk met zijn draad (`berichten`, op `volgnr`) en `open_vraag` (een `vraag` in de draad heeft nog geen `antwoord`: het antwoord van een vraagtaak sluit zijn eigen vraag via `vraag_id`, een antwoord zonder `vraag_id` alle vragen ervoor; een `fout` sluit niet) en `link` (zie onder de tabel), zonder tombstones |
| `POST /api/annotaties` | apparaat, agent | maken, zie hieronder; `{annotatie, nieuw}`, de annotatie met `link` |
| `PATCH /api/annotaties/:id` | apparaat, agent (eigen) | `{kleur?, noot?, bijgewerkt_op?}`; `noot: null` wist de noot; zonder `bijgewerkt_op` geldt de klok van de server (voor een agent altijd, zie Wie wat mag) → `{annotatie}` met `link` |
| `DELETE /api/annotaties/:id?bijgewerkt_op=` | apparaat, agent (eigen) | tombstone, draad mee |
| `POST /api/annotaties/:id/berichten` | apparaat, agent, taak (eigen draad) | `{id?, soort?, tekst}` → `{bericht, nieuw}`; een bericht heeft `vraag_id` (zie datamodel). Het apparaat: `vraag` of `reactie` (standaard); een vraag schrijft in dezelfde transactie een vraagtaak (LZ-6) als boekvragen aanstaan. Staan ze uit, dan bewaart de server het bericht als `reactie` met dezelfde id en tekst, ook bij afspelen van een oude offline wachtrij. Een agent: zonder `soort` of met `antwoord` wordt het een `antwoord` als de draad een open vraag heeft, anders een `reactie`; `vraag` mag een agent niet (403). Een taak: altijd `antwoord` met `vraag_id` = de taak, hooguit 3 (het vierde is 403; dezelfde `id` nog eens telt niet). `fout` schrijft alleen de server. Een `id` dat al bij een andere annotatie hoort, is 400 (`id` bezet) |
| `PUT /api/boeken/:id/positie` | apparaat | `{cfi, fractie, bijgewerkt_op?}` voor dit apparaat → `{positie}`; `cfi` is `epubcfi(...)` (max 2.000 tekens), `fractie` 0 tot en met 1. Klok zoals bij annotaties: zonder `bijgewerkt_op` die van de server, nooit voor de server uit, ouder dan de opgeslagen positie is 409 `verouderd` |
| `GET /api/boeken/:id/posities` | apparaat | `{posities: [{boek_id, apparaat_id, apparaat_naam, cfi, fractie, bijgewerkt_op, seq}]}`, nieuwste eerst; ook van een ontkoppeld apparaat |
| `GET /api/boeken/:id/bladwijzers` | apparaat, agent, taak (eigen boek) | `{bladwijzers: [{id, boek_id, sectie_idx, cfi, fractie, fragment, gemaakt_op, bijgewerkt_op, verwijderd_op, seq}]}` in leesvolgorde, zonder tombstones (LZ-26) |
| `POST /api/bladwijzers` | apparaat | `{id?, boek, sectie, cfi, fractie, fragment?, bijgewerkt_op?}` → `{bladwijzer, nieuw}`, 201 nieuw, 200 als dit `id` of een levende bladwijzer op dezelfde `cfi` al bestond (die komt terug, ongewijzigd). `cfi` is `epubcfi(...)` (max 2.000 tekens), de eerste tekst van de pagina, of het begin ervan; `fractie` 0 tot en met 1; `fragment` de eerste woorden van de pagina, max 200 tekens. Een `id` uit een ander boek: 400 (`id` bezet); een sectie buiten het boek: 404. Klok zoals bij annotaties. Een agent: 403 |
| `DELETE /api/bladwijzers/:id?bijgewerkt_op=` | apparaat | tombstone; ouder dan de opgeslagen `bijgewerkt_op`: 409 `verouderd` met `details.huidig`; al weg of onbekend: 404. Een agent: 403 |
| `GET /api/sync?sinds=<seq>&limiet=500` | apparaat | `{seq, meer, reset?, boeken, annotaties, berichten, posities, bladwijzers}` ([datamodel](datamodel.md) § Sync); `limiet` max 1.000; `posities` zoals bij `GET …/posities` |
| `POST /api/koppel` | geen (koppeltoken in de body) | `{token, naam}` → 201 `{apparaat: {id, naam}}` plus cookie; het geheim staat alleen in de cookie. 5 pogingen per minuut voor alle afnemers samen (achter de proxy, Caddy of Tailscale Serve, komt alles van loopback); een vreemde `Origin` → 403 |
| `GET /api/apparaten` | apparaat | `{apparaten: [{id, naam, gekoppeld_op, laatst_gezien}], dit_apparaat}`, alleen niet-ingetrokken, nooit een hash |
| `DELETE /api/apparaten/:id` | apparaat | intrekken, ook het eigen apparaat; het geheim werkt meteen niet meer, de rij en zijn posities blijven. Al ingetrokken of onbekend: 404 |
| `GET /api/plank` | apparaat | `{boeken}` met de bibliotheektegels, genre, status, omslag en leesvoortgang voor dit apparaat. De bibliotheek ververst ze na live-wijzigingen en import of verwijderen. |
| `GET /api/ai` | apparaat | `{vraag, opzoeken, inhoud}`: booleans voor de beschikbaarheid van de ingebouwde AI-functies. De webapp ververst ze bij een nieuwe live-verbinding. |
| `GET /api/instellingen/vraagmodel` | apparaat | `{model, standaard}`, de gedeelde instelling en het bijschrift bij de standaardkeuze. `standaard` toont het expliciet geconfigureerde Claude-model. Uitgeschakeld: 403. |
| `PUT /api/instellingen/vraagmodel` | apparaat | `{model}` → `{model, standaard}`. Accepteert `standaard`, `astra`, `fable`, `opus` en `sol`, anders 400. De server legt de keuze vast bij het aanmaken van elke nieuwe vraagtaak. Uitgeschakeld: 403. |
| `GET /api/instellingen/opzoekmodel` | apparaat | `{model, standaard}` voor opzoeken (LZ-62); `standaard` is de naam van `LEZER_OPZOEK_MODEL`. Uitgeschakeld: 403. |
| `PUT /api/instellingen/opzoekmodel` | apparaat | `{model}` → `{model, standaard}`. Accepteert `standaard`, `haiku` en `sonnet`, anders 400. Geldt vanaf de volgende opzoekactie, op alle apparaten. Uitgeschakeld: 403. |
| `POST /api/opzoeken` | apparaat | wat een selectie hier betekent (LZ-62), zie onder de tabel. `{boek, sectie, selectie, voor?, na?}` → `{tekst}`. Uitgeschakeld: 403. |
| `POST /api/vraagtaken/:id/opnieuw` | apparaat | een mislukte vraag opnieuw starten (LZ-6); `:id` is de vraag (`vraag_id` van de `fout`). `fout` → `wachtend`, en de `fout`-berichten van die vraag krijgen een tombstone. `wachtend` of `bezig`: niets verandert (200). `klaar`: 409 `verouderd` met `details.huidig {id, status}`. Onbekend of de annotatie weg: 404. Uitgeschakeld: 403. → `{vraagtaak: {id, status}}` |
| `GET /api/live` | apparaat | SSE (LZ-8): `wijziging {seq}` na elke schrijfactie, `open {boek, annotatie?, cfi?}`, elke 25 s een commentaarregel als hartslag ([agent-tools](agent-tools.md) § Live bediening) |
| `POST /api/live/open` | apparaat, agent | `{boek, annotatie?, cfi?, apparaat?}` → `{apparaat: {id, naam}}` (LZ-8). `apparaat` is een naam (hoofdletters maken niet uit) of id; zonder: het apparaat met de nieuwste verbinding. Bij `annotatie` vult de server `cfi` in; een annotatie uit een ander boek is 404. Geen lezer open: 409 `geen_lezer_open` |

**`link`** (LZ-44): een annotatie in het antwoord van `POST /api/annotaties`, `PATCH /api/annotaties/:id` en `GET /api/boeken/:id/annotaties` heeft het adres dat het boek op die markering opent, met het paneel en de noot open: `<basis>/boek/<boek>?annotatie=<id>`. `<basis>` is `LEZER_PUBLIEKE_URL`, anders de origin van het verzoek, en die neemt adapter-node uit `ORIGIN` (het adres van de dienst); dezelfde regel als de push van een beantwoorde vraag. Zo krijgt ook een agent op loopback een link die op elk apparaat werkt. Stabiel, want het id van een markering verandert nooit. `GET /api/sync` en de boekpagina dragen het veld niet: de lezer bouwt het zelf (`src/lib/links.ts`).

**Opzoeken** (LZ-62): `POST /api/opzoeken` start `claude -p --restricted --tools "" --strict-mcp-config --no-session-persistence --disable-slash-commands --output-format json --model <model>`, zonder `--mcp-config` en zonder `--allowedTools`: geen enkele tool en geen MCP-server. Het proces draait als de user van de dienst in een eigen lege map (`$XDG_RUNTIME_DIR/lezer-opzoeken/<uuid>`, 0700, daarna weg) met alleen `PATH` en `HOME`, de prompt op stdin. `selectie` 1 tot 300 tekens (witruimte samengevouwen), `voor` en `na` elk hooguit 600, `sectie` een sectie van het boek; anders 400. Onbekend boek of sectie: 404. Agent en taak: 403 (een agent zoekt zelf op). Hooguit 2 tegelijk, een derde krijgt 429 `even_wachten`. Na 20 s SIGTERM, 2 s later SIGKILL. Mislukt, `is_error`, leeg of time-out: 502 `opzoeken_mislukt` met `details.reden` `timeout` of `mislukt`. `tekst` is platte tekst van hooguit 600 tekens (`**`, `__` en backticks eruit). De route schrijft niets: geen annotatie, bericht, `seq`, sync of push. Per aanroep één journalregel (`bron: opzoeken`) met model, uitkomst, duur, exit, signaal en lengtes, nooit selectie, context of antwoord. Proef tegen de echte `claude`: `scripts/opzoeken-proef.ts`.

### Annotatie maken

```json
{
  "id": "optioneel, uuid van de client",
  "boek": "uuid",
  "sectie": 4,
  "citaat": { "exact": "…", "voor": "optioneel", "na": "optioneel" },
  "cfi": "optioneel, alleen van de lezer",
  "kleur": "geel",
  "noot": "optioneel, Markdown",
  "bijgewerkt_op": "optioneel, klok van het apparaat"
}
```

- `kleur`: `geel` (standaard), `groen`, `blauw`, `roze` of `paars` (`src/lib/kleuren.ts`). `noot`: Markdown, max 20.000 tekens.
- **Verankeren** (LZ-4): de server vouwt de opgeslagen tekst van sectie `sectie`, of zonder `sectie` van alle lineaire secties, en zoekt het gevouwen citaat ([datamodel](datamodel.md) § Leesbare tekst en verankering). Meer dan één treffer → filter op `voor`/`na`. Pas bij precies één treffer opent hij het sectiedocument uit het EPUB en rekent daar met `anker.ts` en foliate's `epubcfi.js` de CFI uit. 201 met de annotatie: `cfi`, `sectie_idx`, en `citaat.exact` zoals het boek het heeft (typografische tekens, witruimte samengevouwen), `citaat.voor`/`citaat.na` 40 tekens context uit de leesbare tekst.
- **Van de lezer** (met `cfi` en het citaat uit de selectie): één treffer → de berekende CFI wint (de spike bewees dat ze gelijk zijn); meer treffers → de CFI van de lezer wint als hij gelijk is aan de CFI van één van de treffers (de lezer rekent hem met dezelfde `anker.ts` uit; vergeleken tot 200 treffers), anders 422 `citaat_dubbel`. Een CFI die nergens op past, wordt nooit opgeslagen.
- **Fouten**: `citaat_niet_gevonden` met `details.gevonden_tot` (zoveel tekens van het citaat zoals verstuurd kloppen ergens); `citaat_dubbel` met `details.aantal` en tot 5 `kandidaten` `{sectie, voor, na}` (40 tekens), ook als `voor`/`na` op geen van de treffers past (dan zegt het `bericht` dat). De server telt hooguit 1.000 treffers, over het hele boek en opnieuw met `voor`/`na` (die smallen over alle treffers, ook voorbij het plafond); staat het citaat vaker, dan is `details.aantal` 1.000, `details.afgekapt` `true` en zegt het `bericht` "meer dan 1.000 keer" (LZ-10); `citaat_over_secties` met `details.secties` als het citaat alleen over de grens van twee opeenvolgende secties te vinden is. Een citaat van alleen witruimte is 400.
- Bestaat (`boek`, `cfi`, `auteur`) al, of hetzelfde `id` in hetzelfde boek: 200 met de bestaande, niets overschreven. Hetzelfde `id` in een ander boek is 400 (`id` bezet, LZ-6): een id haalt nooit een rij uit een ander boek op. Na een tombstone is de plek weer vrij.
- **Wie wat mag**: een agent wijzigt en verwijdert alleen annotaties met zijn eigen `auteur` (`agent:<X-Lezer-Agent>`), anders 403; het apparaat alles. Een wijziging of verwijdering met een `bijgewerkt_op` ouder dan die op de server: 409 `verouderd` met `details.huidig`. Alleen het apparaat brengt een eigen klok mee, en nooit een die voorloopt op de server (een latere tijd wordt de servertijd); een `bijgewerkt_op` van een agent wordt genegeerd, hij schrijft op de klok van de server. Zo kan een klok in de toekomst geen rij op slot zetten voor wie daarna met een eerlijke klok schrijft.

## Foutvorm

```json
{
  "fout": {
    "code": "citaat_dubbel",
    "bericht": "Het citaat staat 3 keer in sectie 4. Geef 'voor' of 'na' mee.",
    "details": { "kandidaten": [{ "sectie": 4, "voor": "…", "na": "…" }] }
  }
}
```

| status | codes |
| --- | --- |
| 400 | `ongeldig` (schema; `details.velden`) |
| 401 | `niet_ingelogd` |
| 403 | `niet_toegestaan` (houder mag dit niet, ook taak buiten zijn boek of draad) |
| 404 | `niet_gevonden` |
| 409 | `verouderd` (`details.huidig` = de rij op de server; zonder details bij een inhoudtaak die te laat is), `geen_lezer_open` (`POST /api/live/open` zonder open lezer op dat apparaat; het bericht noemt waar hij wel open staat) |
| 413 | `te_groot` (upload > 100 MB, uitgepakt > 500 MB, > 10.000 bestanden in het EPUB, één tekstdocument (hoofdstuk, OPF, nav, NCX) uitgepakt > 16 MB, alle hoofdstukken samen uitgepakt > 64 MB, een item groter dan de zip opgeeft, tekst te lang; `details.max_bytes` of `details.max_items`) |
| 415 | `geen_epub` (geen zip, geen OPF, een tekstdocument dat elementen dieper dan 256 niveaus nest (`details.max_diepte`) of waaruit de parser meer elementen zou bouwen dan het tekens heeft plus 10.000 (`details.max_elementen`), of een hoofdstuk dat de parser niet kan lezen), `drm` (`META-INF/rights.xml`, of `encryption.xml` met een ander algoritme dan font-obfuscatie: `http://www.idpf.org/2008/embedding` en `http://ns.adobe.com/pdf/enc#RC` zijn géén DRM en mogen) |
| 422 | `citaat_niet_gevonden` (`details.gevonden_tot`: hoeveel tekens van het begin van het citaat wel klopten), `citaat_dubbel` (`details.aantal`, max 1.000 met `details.afgekapt`; `details.kandidaten`, max 5), `citaat_over_secties`, `inhoud_geweigerd` (LZ-70: `details.aantal`, `details.koppen` max 25 `{nr, titel, code, bericht, details?}`; `nr` telt vanaf 1, `code` is een citaatcode, `niet_gevonden` voor een sectie buiten het boek, of `volgorde` als de kop eerder begint dan de vorige; hetzelfde begin mag) |
| 429 | `te_vaak` (alleen `/api/koppel`), `even_wachten` (`/api/opzoeken`: al 2 opzoekacties bezig) |
| 500 | `intern` (geen stacktrace, geen paden) |
| 502 | `opzoeken_mislukt` (`/api/opzoeken`: `claude` gaf geen bruikbaar antwoord; `details.reden` `timeout` of `mislukt`) |

`bericht` zegt wat de afnemer nu moet doen; een agent leest hem letterlijk. De browser stuurt `X-Lezer-Taal: nl|en` mee voor de taal van de melding en Opzoeken. Zonder deze header blijft de API Nederlands. Codes, velden en routes veranderen niet.

## Grenzen

Een onbekend pad onder `/api` geeft met geldige sleutel 404 in de foutvorm, zonder sleutel 401.

Copy en limieten op één plek: `src/lib/grenzen.ts`. Upload 100 MB; uitgepakt 500 MB; 10.000 zip-items, geteld tijdens het lezen van de zip-directory (die stopt bij item 10.001); één tekstdocument uitgepakt 16 MB, gecontroleerd op de opgegeven grootte vóór het uitpakken; de hoofdstukken (spine-items) samen uitgepakt 64 MB, net zo gecontroleerd, een item dat de spine twee keer noemt telt twee keer; elementen in één tekstdocument hooguit 256 niveaus diep en hooguit één per teken plus 10.000, gemeten met dezelfde parsers vóór jsdom de boom bouwt; titel en auteur 500 tekens, taal 35, inhoudsopgave 5.000 items, 8 niveaus diep en 500 tekens per titel (de rest valt weg of wordt afgekapt met …); een eigen inhoudsopgave 2.000 koppen, 6 niveaus en een body van 1 MB; een inhoudtaak bij import pas vanaf 20.000 tekens boektekst, bij stukken van meer dan 70.000 tekens zonder kop, en hooguit 15 minuten; citaat 1.000 tekens; treffers per citaat geteld tot 1.000; `voor`/`na` 64; noot en bericht 20.000; fragment van een bladwijzer 200; `lees` max 20.000 per pagina; `wijzig`/`verwijder` van CLI en MCP 100 annotatie-id's per aanroep (één verzoek per id, [agent-tools](agent-tools.md) § Wijzigen en verwijderen). adapter-node weigert standaard bodies boven 512 kB: de dienst draait met `BODY_SIZE_LIMIT=101M`, net boven de uploadgrens, zodat de API een te grote upload zelf in de foutvorm weigert.
