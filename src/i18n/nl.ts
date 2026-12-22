const boekenlijst = new Intl.ListFormat('nl');

// All UI copy lives here (house style: never in components). The English dictionary has the same typed shape.
export const copy = {
  title: 'Lezer',
  taal: { titel: 'Taal', uitleg: 'Geldt direct op dit apparaat.' },
  procent: (fractie: number) => `${Math.round(fractie * 100)}%`,
  bibliotheek: {
    titel: 'Bibliotheek',
    meer: 'Meer',
    leeg: 'Nog geen boeken. Voeg een EPUB toe, of laat een agent er een importeren.',
    toevoegen: 'Boek toevoegen',
    bezig: (naam: string) => `${naam} wordt toegevoegd…`,
    toegevoegd: (titels: string[]) =>
      `${boekenlijst.format(titels)} ${titels.length === 1 ? 'staat' : 'staan'} in de bibliotheek.`,
    alAanwezig: (titels: string[]) =>
      `${boekenlijst.format(titels)} ${titels.length === 1 ? 'stond' : 'stonden'} er al.`,
    importMislukt: (aantal: number) =>
      `Import mislukt voor ${aantal} ${aantal === 1 ? 'bestand' : 'bestanden'}.`,
    verversfout: 'De bibliotheek kon niet worden ververst. Laad de pagina opnieuw.',
    apparaten: 'Apparaten',
    gelezen: (pct: string) => `${pct} gelezen`,
    onbekendeAuteur: 'Onbekende auteur',
    plank: {
      filters: 'Boeken filteren',
      lijst: 'Lijst',
      raster: 'Raster',
      taal: 'Taal',
      genre: 'Genre',
      auteur: 'Auteur',
      status: 'Leesstatus',
      alle: 'Alle',
      onbekend: 'Onbekend',
      fictie: 'Fictie',
      'non-fictie': 'Non-fictie',
      gelezen: 'Gelezen',
      ongelezen: 'Ongelezen',
      bezig: 'Aan het lezen',
      wis: 'Wis filters',
      geen: 'Geen boeken met deze filters.',
      aantal: (zichtbaar: number, totaal: number) => `${zichtbaar} van ${totaal} boeken`,
    },
    prullenbak: {
      titel: 'Prullenbak',
      sluit: 'Sluiten',
      laden: 'Prullenbak laden…',
      leeg: 'De prullenbak is leeg.',
      herstel: 'Zet terug',
      voor: (titel: string) => `Zet terug: ${titel}`,
      gelukt: (titel: string) => `${titel} staat weer op de plank.`,
      offline: 'Voor de prullenbak heb je verbinding met de server nodig.',
    },
    verwijderen: {
      begin: 'Boek verwijderen',
      klaar: 'Klaar met verwijderen',
      knop: 'Verwijder',
      knopVoor: (titel: string) => `Verwijder ${titel}`,
      vraag: 'Boek verwijderen?',
      tellen: 'Kijken of er markeringen of bladwijzers in staan…',
      inhoud: (markeringen: number, bladwijzers: number) => {
        const delen = [
          markeringen && (markeringen === 1 ? '1 markering' : `${markeringen} markeringen`),
          bladwijzers && (bladwijzers === 1 ? '1 bladwijzer' : `${bladwijzers} bladwijzers`),
        ].filter(Boolean);
        return delen.length
          ? `Er ${markeringen + bladwijzers === 1 ? 'staat' : 'staan'} ${delen.join(' en ')} in.`
          : 'Er staan geen markeringen of bladwijzers in.';
      },
      gevolg:
        'Het boek gaat op al je apparaten naar de prullenbak. Je kunt het met je aantekeningen en leespositie terugzetten.',
      ja: 'Ja, verwijder',
      nee: 'Nee, bewaar',
      bezig: 'Verwijderen…',
      offline:
        'Verwijderen kan alleen met verbinding met de server. Het boek staat er nog. Probeer het opnieuw als je verbinding hebt.',
      gelukt: (titel: string) => `${titel} is verwijderd.`,
    },
    zoeken: {
      titel: 'Zoek in alle boeken',
      veld: 'Zoek in alle boeken',
      zoek: 'Zoek',
      bezig: 'Zoeken…',
      geen: (vraag: string) => `Niets gevonden voor “${vraag}”.`,
      aantal: (n: number, boeken: number) =>
        `${n === 1 ? '1 treffer' : `${n} treffers`} in ${boeken === 1 ? '1 boek' : `${boeken} boeken`}`,
      afgekapt: (n: number) => `De eerste ${n} treffers. Zoek preciezer voor de rest.`,
      sectie: (n: number) => `Sectie ${n}`,
      offline:
        'Zoeken in alle boeken kan alleen met verbinding met de server. In een open boek zoeken werkt offline wel.',
    },
  },
  koppel: {
    titel: 'Koppel dit apparaat',
    uitleg:
      'Eén keer per apparaat: typ het koppeltoken van de server en geef het apparaat een naam. Daarna blijft het gekoppeld tot je het ontkoppelt.',
    naam: 'Naam van dit apparaat',
    token: 'Koppeltoken',
    knop: 'Koppel',
    bezig: 'Bezig met koppelen…',
  },
  instellingen: {
    titel: 'Instellingen',
    terug: 'Bibliotheek',
    aiUit: 'Er zijn geen AI-instellingen beschikbaar.',
    vraagmodel: 'Model voor boekvragen',
    uitleg: 'Kies welk model nieuwe boekvragen beantwoordt op al je apparaten.',
    modelOnbeschikbaar: (model: string) =>
      `${model} is opgeslagen maar niet beschikbaar. Kies een beschikbaar model.`,
    standaard: (model: string) => `Volgt de server (nu ${model})`,
    modellen: {
      standaard: 'Automatisch',
      astra: 'Astra',
      fable: 'Fable',
      opus: 'Opus',
      sol: 'Sol',
    },
    opzoekmodel: 'Model voor opzoeken',
    opzoekUitleg: 'Kies welk model in de lezer een woord of zin opzoekt, op al je apparaten.',
    opzoekmodellen: {
      standaard: 'Automatisch',
      haiku: 'Haiku',
      sonnet: 'Sonnet',
    },
    bewaar: 'Opslaan',
    bezig: 'Opslaan…',
    bewaard: 'Opgeslagen.',
    laadfout: 'De instellingen konden niet worden geladen. Laad de pagina opnieuw.',
  },
  apparaten: {
    titel: 'Apparaten',
    terug: 'Bibliotheek',
    dit: 'dit apparaat',
    gekoppeld: (wanneer: string) => `gekoppeld ${wanneer}`,
    gezien: (wanneer: string) => `laatst gezien ${wanneer}`,
    ontkoppel: 'Ontkoppel',
    zeker: (naam: string) => `${naam} ontkoppelen? Het moet daarna opnieuw gekoppeld worden.`,
    jaOntkoppel: 'Ja, ontkoppel',
    nee: 'Nee',
  },
  lezer: {
    terug: 'Bibliotheek',
    vorige: 'Vorige',
    volgende: 'Volgende',
    laden: 'Boek laden…',
    nietGeopend: 'Dit boek kon niet worden geopend.',
    verder: (naam: string, pct: string) => `Op ${naam} was je verder: ${pct}.`,
    gaDaarheen: 'Ga daarheen',
    blijfHier: 'Blijf hier',
    markeer: 'Markeer',
    noot: 'Noot',
    vraag: 'Vraag',
    selectieTeLang: 'Die selectie is te lang voor één markering (max 1.000 tekens).',
    selectieNietGevonden:
      'Deze selectie kon niet worden verankerd. Selecteer een stuk lopende tekst.',
    markeerbalk: 'Markeren',
    sprongNietGevonden: 'Die plek is niet (meer) in dit boek te vinden.',
    inhoud: 'Inhoud',
    gesprongen: 'Je bent weg van waar je las.',
    terugNaarPlek: 'Terug naar waar je was',
    zoek: 'Zoek',
    bladwijzer: 'Bladwijzer',
    opzoeken: {
      knop: 'Opzoeken',
      bezig: 'Opzoeken…',
      teLang: 'Selecteer hooguit een zin of twee om op te zoeken.',
      offline: 'Opzoeken vraagt verbinding.',
      mislukt: 'Opzoeken lukte niet. Probeer het nog eens.',
    },
  },
  zoeken: {
    titel: 'Zoeken',
    sluit: 'Sluit',
    veld: 'Zoekwoorden',
    zoek: 'Zoek',
    bezig: (pct: string) => `Zoeken… ${pct}`,
    geen: (vraag: string) => `Niets gevonden voor “${vraag}”.`,
    aantal: (n: number) => (n === 1 ? '1 treffer' : `${n} treffers`),
    afgekapt: (n: number) =>
      `Meer dan ${n} treffers: alleen de eerste ${n} staan hier. Zoek preciezer.`,
    begin: 'Voor het eerste hoofdstuk',
    balk: 'Zoektreffers',
    positie: (i: number, n: number) => `${i} van ${n}`,
    vorige: 'Vorige',
    vorigeLang: 'Vorige treffer',
    volgende: 'Volgende',
    volgendeLang: 'Volgende treffer',
    klaar: 'Klaar',
    klaarLang: 'Klaar met zoeken',
  },
  navigatie: {
    titel: 'In dit boek',
    sluit: 'Sluit',
    tabs: 'Inhoud, markeringen of bladwijzers',
    inhoud: 'Inhoud',
    /** Tab names; the count shows beside them as a small number (LZ-52). */
    markeringen: 'Markeringen',
    geenInhoud: 'Dit boek heeft geen inhoudsopgave. Blader of zoek in het boek.',
    geenMarkeringen: 'Nog geen markeringen in dit boek. Selecteer tekst om te markeren.',
    bladwijzers: 'Bladwijzers',
    geenBladwijzers:
      'Nog geen bladwijzers in dit boek. Zet er een met de knop Bladwijzer onder het boek.',
    zonderTekst: 'Pagina zonder tekst',
    haalWeg: 'Haal weg',
    haalWegLang: (pct: string) => `Haal weg: bladwijzer bij ${pct}`,
    hier: 'hier ben je',
    /** The button that folds a heading's subheadings out and in (LZ-71): their number. */
    koppen: (n: number) => (n === 1 ? '1 kop' : `${n} koppen`),
    koppenLang: (n: number, label: string) => `${n === 1 ? '1 kop' : `${n} koppen`} onder ${label}`,
    begin: 'Voor het eerste hoofdstuk',
    noot: 'Noot',
    kopieerPlek: 'Kopieer link naar deze plek',
    plekUitleg:
      'Een link naar het begin van de pagina waar je bent, voor een noot of een document.',
    berichten: (n: number) => (n === 1 ? '1 bericht' : `${n} berichten`),
    wacht: 'nog niet op de server',
    filter: {
      groep: 'Toon markeringen',
      alles: (n: number) => `Alle (${n})`,
      /** Beside the list while a filter is on: everything back in one tap. */
      toonAlle: 'Toon alle',
      kleuren: 'Kleur',
      wie: 'Wie markeerde',
      jij: (n: number) => `Jij (${n})`,
      agent: (n: number) => `Agents (${n})`,
      kleur: (naam: string, n: number) => `${naam} (${n})`,
      /** The line under the row while a filter is on: what it shows, how many of how many. */
      stand: (wat: string, n: number, totaal: number) => `Alleen ${wat}: ${n} van ${totaal}`,
      wat: { jij: 'jouw markeringen', agent: 'markeringen van agents' },
      /**
       * The second filter (LZ-64): what hangs on a mark. Its name is also the visible text while
       * it is off; in the picker that option reads `alles`.
       */
      erbij: {
        groep: 'Noot of vraag',
        alles: (n: number) => `Met en zonder (${n})`,
        noot: (n: number) => `Met noot (${n})`,
        vraag: (n: number) => `Met vraag aan agent (${n})`,
        /** In the line under the row: after a colour or who marked, or on its own. */
        wat: { noot: 'met noot', vraag: 'met een vraag aan een agent' },
        markeringen: 'markeringen',
      },
    },
  },
  /** The grip at the top of Markering and In dit boek on a phone (LZ-53): what a tap does. */
  greep: {
    vol: 'Volledig scherm',
    kleiner: 'Kleiner',
  },
  voetnoot: {
    soort: {
      footnote: 'Voetnoot',
      endnote: 'Eindnoot',
      note: 'Noot',
      biblioentry: 'Bron',
      definition: 'Begrip',
    } as Record<string, string>,
    sluit: 'Sluit',
    gaNaar: 'Ga naar de noot',
    leeg: 'Deze noot heeft geen tekst.',
  },
  weergave: {
    knop: 'Weergave',
    titel: 'Weergave',
    sluit: 'Sluit',
    letter: 'Letter',
    letters: { boek: 'Zoals het boek', literata: 'Literata', atkinson: 'Atkinson' },
    grootte: 'Lettergrootte',
    kleiner: 'Kleiner',
    groter: 'Groter',
    regelafstand: 'Regelafstand',
    regelafstanden: { krap: 'Krap', normaal: 'Normaal', ruim: 'Ruim' },
    marges: 'Marges',
    margeOpties: { smal: 'Smal', normaal: 'Normaal', ruim: 'Ruim' },
    kleur: 'Kleurstelling',
    kleuren: { licht: 'Licht', sepia: 'Sepia', donker: 'Donker' },
    standaard: 'Terug naar standaard',
    uitleg: 'Geldt voor alle boeken op dit apparaat.',
    boek: {
      titel: 'Dit boek',
      markeerGelezen: 'Markeer als gelezen',
      markeerOngelezen: 'Markeer als ongelezen',
      sprongmelding: 'Terug na een sprong',
      sprongmeldingUitleg:
        'Na een sprong naar een hoofdstuk, markering, zoektreffer of link biedt de lezer de weg terug naar waar je las. Vanzelf staat dat uit zodra het boek gelezen is.',
      sprongmeldingen: {
        vanzelf: (aan: boolean) => `Vanzelf (${aan ? 'aan' : 'uit'})`,
        aan: 'Aan',
        uit: 'Uit',
      },
      fout: 'Dit boek kon niet worden bijgewerkt. Probeer het opnieuw.',
    },
  },
  paneel: {
    titel: 'Markering',
    sluit: 'Sluit',
    jij: 'Jij',
    agent: (naam: string) => `Agent ${naam}`,
    lezer: 'Lezer',
    wacht: 'nog niet op de server',
    kleur: 'Kleur',
    kleurNaam: {
      geel: 'Geel',
      groen: 'Groen',
      blauw: 'Blauw',
      roze: 'Roze',
      paars: 'Paars',
    } as Record<string, string>,
    noot: 'Noot',
    nootToevoegen: 'Noot toevoegen',
    bewaarNoot: 'Bewaar noot',
    bewerkNoot: 'Bewerk noot',
    annuleer: 'Annuleer',
    wisConcept: 'Wis concept',
    kopieerLink: 'Kopieer link',
    opgeslagen: 'Opgeslagen.',
    bewaardHier: 'Bewaard op dit apparaat; gaat naar de server zodra er verbinding is.',
    draad: 'Draad',
    soort: {
      vraag: 'Vraag',
      antwoord: 'Antwoord',
      reactie: 'Notitie',
      fout: 'Fout',
    } as Record<string, string>,
    alleenNotitie: 'Notitie',
    vraagAlsNotitie: 'Als notitie bewaard. Boekvragen staan uit.',
    bericht: 'Vraag of notitie',
    berichtInDraad: 'Vraag door of noteer iets',
    berichtUitleg:
      'Vraag de agent: een agent leest het boek en antwoordt in deze draad, je krijgt een melding. Een notitie blijft bij de markering en krijgt geen antwoord.',
    vraagAgent: 'Vraag de agent',
    notitie: 'Notitie',
    versturen: 'Versturen…',
    agentLeest: 'Agent leest mee…',
    looptijd: (seconden: number) =>
      seconden < 60
        ? `${seconden} s`
        : `${Math.floor(seconden / 60)} min ${String(seconden % 60).padStart(2, '0')} s`,
    opnieuw: 'Opnieuw vragen',
    opnieuwGestart: 'De vraag staat weer klaar voor een agent.',
    verwijder: 'Verwijder markering',
    zekerVerwijder: 'Markering en draad verwijderen?',
    jaVerwijder: 'Ja, verwijder',
    nee: 'Nee',
  },
  sync: {
    wachtend: (n: number, offline: boolean) =>
      `${n === 1 ? '1 wijziging wacht' : `${n} wijzigingen wachten`} op ${offline ? 'verbinding' : 'de server'}.`,
    verworpen: (n: number) =>
      `${n === 1 ? '1 wijziging van zonder verbinding kon' : `${n} wijzigingen van zonder verbinding konden`} niet worden opgeslagen (de tekst of markering bestaat niet meer).`,
  },
  kopieer: {
    gekopieerd: 'Gekopieerd',
    mislukt: 'Kopiëren lukte niet',
  },
  netwerk: 'De lezer is niet bereikbaar. Heb je verbinding met het netwerk van de server?',
};

// What the reader writes in a thread when the agent of a question fails (LZ-6), and the push
// that says how it went. Plain words; stderr never goes into the thread.
export const vraagCopy = {
  fout: {
    timeout: 'Geen antwoord binnen 5 minuten.',
    geen_antwoord: 'De agent gaf geen antwoord.',
    start_mislukt: 'De agent kon niet starten.',
    onderbroken: 'De lezer werd herstart terwijl de agent bezig was.',
    model_onbeschikbaar:
      'Het opgeslagen model is niet beschikbaar. Kies een model in Instellingen en stel een nieuwe vraag.',
    uitgeschakeld: 'Boekvragen zijn uitgeschakeld. De vraag is bewaard.',
  } as Record<
    | 'timeout'
    | 'geen_antwoord'
    | 'start_mislukt'
    | 'onderbroken'
    | 'uitgeschakeld'
    | 'model_onbeschikbaar',
    string
  >,
  meldingKlaar: 'Lezer: antwoord',
  meldingFout: 'Lezer: geen antwoord',
};

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

// The `bericht` of the API's error shape (docs/reference/api.md § Foutvorm). An agent reads it
// literally, so every message says what to do next.
export const fouten = {
  modelOnbeschikbaar: 'Het opgeslagen model is niet beschikbaar. Kies een model in Instellingen.',
  aiUit: 'Deze AI-functie staat uit.',
  ongeldig: 'Het verzoek klopt niet. Kijk in details.velden welke velden niet deugen.',
  ongeldigeJson: 'De body is geen geldige JSON.',
  jsonTeGroot: 'De body is te groot voor dit verzoek.',
  agentNaam:
    'X-Lezer-Agent moet 1 tot 32 tekens zijn: kleine letters, cijfers en streepjes (bijvoorbeeld claude).',
  nietIngelogd:
    'Geen geldige sleutel. Een agent geeft LEZER_TOKEN mee als Bearer-token; een apparaat koppel je eerst op /koppel.',
  nietToegestaan: 'Dit mag deze houder niet.',
  verkeerdeOrigin: 'Schrijven met de cookie mag alleen vanaf de lezer zelf (Origin klopt niet).',
  nietGevonden: 'Niet gevonden.',
  nietInPrullenbak: 'Dit boek staat niet in de prullenbak.',
  boekNietGevonden:
    'Dit boek bestaat niet (meer). Vraag de lijst op met boeken en gebruik het id daaruit.',
  sectieNietGevonden: (aantal: number) =>
    aantal === 0
      ? 'Dit boek heeft geen secties.'
      : `Die sectie bestaat niet. Dit boek heeft secties 0 tot en met ${aantal - 1}; zie boek voor de inhoud.`,
  vanafVoorbijEinde: (tekens: number) =>
    `vanaf ligt voorbij het einde: deze sectie heeft ${tekens} tekens. Begin bij 0 of kies een andere sectie.`,
  zoekLeeg: 'Geef een zoekterm mee in q.',
  uploadTeGroot: (max: number) => `Het bestand is groter dan ${mb(max)}. Dat is de grens.`,
  uitgepaktTeGroot: (max: number) =>
    `Uitgepakt is dit EPUB groter dan ${mb(max)}. Zo'n bestand importeert Lezer niet.`,
  teVeelItems: (max: number) =>
    `Dit EPUB bevat meer dan ${max} bestanden. Zo'n bestand importeert Lezer niet.`,
  tekstdocumentTeGroot: (max: number) =>
    `Eén tekstbestand in dit EPUB (een hoofdstuk, de OPF of de inhoudsopgave) is uitgepakt groter dan ${mb(max)}. Zo'n bestand importeert Lezer niet.`,
  tekstTotaalTeGroot: (max: number) =>
    `De hoofdstukken van dit EPUB zijn samen uitgepakt groter dan ${mb(max)}. Zo'n boek importeert Lezer niet.`,
  teDiepGenest: (max: number) =>
    `Een tekstbestand in dit EPUB (een hoofdstuk, de OPF of de inhoudsopgave) nest elementen meer dan ${max} niveaus diep. Zo'n bestand importeert Lezer niet; exporteer het boek opnieuw als EPUB.`,
  teVeelElementen:
    "Een tekstbestand in dit EPUB (een hoofdstuk, de OPF of de inhoudsopgave) zou bij het inlezen meer elementen opleveren dan het tekens heeft. Zo'n bestand importeert Lezer niet; exporteer het boek opnieuw als EPUB.",
  sectieOnleesbaar:
    'Een hoofdstuk in dit EPUB is niet te lezen (bijvoorbeeld te diep genest). Exporteer het boek opnieuw als EPUB.',
  liegendeGrootte:
    'Een bestand in dit EPUB is groter dan de zip zelf opgeeft. Zo’n bestand importeert Lezer niet.',
  geenEpub:
    'Dit is geen leesbaar EPUB (geen zip, of geen container en package-document). Exporteer het boek opnieuw als EPUB.',
  geenSecties: 'Dit EPUB heeft geen leesbare secties in de spine.',
  drm: 'Dit EPUB is met DRM beveiligd. Lezer leest alleen DRM-vrije boeken (watermerken mogen wel).',
  citaatNietGevonden: (gevondenTot: number) =>
    gevondenTot === 0
      ? 'Het citaat staat niet in de tekst; zelfs het begin niet. Kopieer het opnieuw letterlijk uit lees (en kijk of sectie klopt).'
      : `Het citaat staat niet in de tekst: de eerste ${gevondenTot} tekens kloppen, daarna wijkt het af. Kopieer het opnieuw letterlijk uit lees.`,
  citaatDubbel: (aantal: number, afgekapt = false) =>
    afgekapt
      ? `Het citaat staat meer dan ${aantal} keer in de tekst; zo kort vindt Lezer het niet terug. Neem een langere passage, of geef voor of na mee (een paar woorden ervoor of erna) of sectie.`
      : `Het citaat staat ${aantal} keer in de tekst. Geef voor of na mee (een paar woorden ervoor of erna, zie details.kandidaten), of sectie.`,
  citaatDubbelContext: (aantal: number, afgekapt = false) =>
    `Het citaat staat ${afgekapt ? `meer dan ${aantal}` : aantal} keer in de tekst en voor/na passen op geen van die plekken. Neem voor of na letterlijk over uit details.kandidaten.`,
  citaatOverSecties:
    'Het citaat loopt over een sectiegrens. Markeer het deel in elke sectie apart.',
  citaatLeeg: 'citaat.exact bevat geen tekst.',
  inhoudGeweigerd: (fout: number, totaal: number) =>
    `De inhoudsopgave is niet opgeslagen: ${fout} van de ${totaal} koppen klopt niet (zie details.koppen). Verbeter die en stuur de hele lijst opnieuw.`,
  inhoudVolgorde:
    'Deze kop staat in het boek vóór de vorige kop in de lijst. Zet de koppen in leesvolgorde, of wijs met sectie, voor of na de juiste plek aan (een titel staat vaak ook op de inhoudspagina van het boek).',
  inhoudAlGezet:
    'Dit boek kreeg intussen al een eigen inhoudsopgave; die blijft staan. Stop, er is niets meer te doen.',
  inhoudtaakGesloten:
    'Deze taak is al afgesloten; de inhoudsopgave is niet opgeslagen. Stop, er is niets meer te doen.',
  annotatieNietGevonden:
    'Deze annotatie bestaat niet (meer). Vraag de annotaties van het boek opnieuw op.',
  annotatieNietInBoek:
    'Deze annotatie hoort bij een ander boek. Vraag de annotaties van het boek opnieuw op.',
  nietJouwAnnotatie: 'Een agent wijzigt of verwijdert alleen zijn eigen annotaties.',
  verouderd: 'Op de server staat een nieuwere versie; die staat in details.huidig.',
  bladwijzerNietGevonden:
    'Deze bladwijzer bestaat niet (meer). Vraag de bladwijzers van het boek opnieuw op.',
  soortNietToegestaan: (soort: string) =>
    `Een bericht van soort ${soort} mag deze houder niet plaatsen.`,
  taakBuitenBoek:
    'Deze taak hoort bij één boek; andere boeken mag je niet lezen. Werk met het boek uit je opdracht.',
  taakBuitenDraad:
    'Deze vraag hoort bij één markering; antwoord alleen in die draad (annotatie-id uit de vraag).',
  taakTeVeelBerichten: (max: number) =>
    `Je hebt al ${max} berichten bij deze vraag geplaatst; meer mag niet. Rond af zonder nieuw bericht.`,
  vraagtaakNietGevonden: 'Deze vraag bestaat niet (meer). Haal de draad opnieuw op.',
  vraagtaakAlBeantwoord:
    'Deze vraag is al beantwoord. Stel een nieuwe vraag als je meer wilt weten.',
  idBezet: 'Dit id is al in gebruik voor iets anders. Laat id weg of maak een nieuwe uuid.',
  apparaatNietGevonden: 'Dit apparaat bestaat niet of is al ontkoppeld. Vraag de lijst opnieuw op.',
  geenLezerOpen: (apparaat: string | undefined, open: string[]) =>
    `${apparaat ? `Op ${apparaat} staat de lezer niet open` : 'De lezer staat op geen enkel apparaat open'}${open.length ? ` (wel op: ${open.join(', ')})` : ''}. Vraag de gebruiker de lezer te openen, of noem de plek.`,
  koppelTokenFout: 'Dat koppeltoken klopt niet.',
  koppelNaam: 'Geef het apparaat een naam van 1 tot 64 tekens, bijvoorbeeld iPhone.',
  teVaak: 'Te veel koppelpogingen. Wacht een minuut en probeer het opnieuw.',
  evenWachten: 'Er lopen al twee opzoekacties. Wacht even en probeer het dan opnieuw.',
  opzoekenMislukt: 'Opzoeken lukte niet. Probeer het nog eens.',
  intern: 'Er ging iets mis in de lezer. Probeer het later opnieuw; de fout staat in het logboek.',
};
