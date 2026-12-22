import type { copy as nl, fouten as nlFouten, vraagCopy as nlVraag } from './nl.ts';

const list = new Intl.ListFormat('en');

export const copy: typeof nl = {
  title: 'Lezer',
  procent: (fractie) => `${Math.round(fractie * 100)}%`,
  taal: { titel: 'Language', uitleg: 'Applies immediately on this device.' },
  bibliotheek: {
    titel: 'Library',
    meer: 'More',
    leeg: 'No books yet. Add an EPUB, or ask an agent to import one.',
    toevoegen: 'Add book',
    bezig: (naam) => `Adding ${naam}…`,
    toegevoegd: (titels) =>
      `${list.format(titels)} ${titels.length === 1 ? 'is' : 'are'} in the library.`,
    alAanwezig: (titels) =>
      `${list.format(titels)} ${titels.length === 1 ? 'was' : 'were'} already there.`,
    importMislukt: (aantal) => `Import failed for ${aantal} ${aantal === 1 ? 'file' : 'files'}.`,
    verversfout: 'Could not refresh the library. Reload the page.',
    apparaten: 'Devices',
    gelezen: (pct) => `${pct} read`,
    onbekendeAuteur: 'Unknown author',
    plank: {
      filters: 'Filter books',
      lijst: 'List',
      raster: 'Grid',
      taal: 'Language',
      genre: 'Genre',
      auteur: 'Author',
      status: 'Reading status',
      alle: 'All',
      onbekend: 'Unknown',
      fictie: 'Fiction',
      'non-fictie': 'Non-fiction',
      gelezen: 'Read',
      ongelezen: 'Unread',
      bezig: 'Reading',
      wis: 'Clear filters',
      geen: 'No books match these filters.',
      aantal: (zichtbaar, totaal) => `${zichtbaar} of ${totaal} books`,
    },
    prullenbak: {
      titel: 'Trash',
      sluit: 'Close',
      laden: 'Loading trash…',
      leeg: 'Trash is empty.',
      herstel: 'Restore',
      voor: (titel) => `Restore ${titel}`,
      gelukt: (titel) => `${titel} is back on the shelf.`,
      offline: 'You need a connection to the server to use Trash.',
    },
    verwijderen: {
      begin: 'Remove book',
      klaar: 'Done removing',
      knop: 'Remove',
      knopVoor: (titel) => `Remove ${titel}`,
      vraag: 'Remove book?',
      tellen: 'Checking for highlights and bookmarks…',
      inhoud: (markeringen, bladwijzers) => {
        const parts = [
          markeringen && `${markeringen} ${markeringen === 1 ? 'highlight' : 'highlights'}`,
          bladwijzers && `${bladwijzers} ${bladwijzers === 1 ? 'bookmark' : 'bookmarks'}`,
        ].filter(Boolean) as string[];
        return parts.length
          ? `This book has ${list.format(parts)}.`
          : 'There are no highlights or bookmarks.';
      },
      gevolg:
        'The book will move to Trash on all your devices. You can restore it with your notes and reading position.',
      ja: 'Yes, remove',
      nee: 'No, keep it',
      bezig: 'Removing…',
      offline:
        'Removing a book requires a connection to the server. The book is still here. Try again when connected.',
      gelukt: (titel) => `${titel} was removed.`,
    },
    zoeken: {
      titel: 'Search all books',
      veld: 'Search all books',
      zoek: 'Search',
      bezig: 'Searching…',
      geen: (vraag) => `No results for “${vraag}”.`,
      aantal: (n, boeken) =>
        `${n} ${n === 1 ? 'result' : 'results'} in ${boeken} ${boeken === 1 ? 'book' : 'books'}`,
      afgekapt: (n) => `First ${n} results. Refine your search to see the rest.`,
      sectie: (n) => `Section ${n}`,
      offline:
        'Searching all books requires a connection to the server. You can still search an open book offline.',
    },
  },
  koppel: {
    titel: 'Pair this device',
    uitleg:
      'Once per device: enter the server pairing token and give the device a name. It stays paired until you unpair it.',
    naam: 'Device name',
    token: 'Pairing token',
    knop: 'Pair',
    bezig: 'Pairing…',
  },
  instellingen: {
    titel: 'Settings',
    terug: 'Library',
    aiUit: 'No AI settings are available.',
    vraagmodel: 'Model for book questions',
    uitleg: 'Choose which model answers new book questions on all your devices.',
    modelOnbeschikbaar: (model) => `${model} is saved but unavailable. Choose an available model.`,
    standaard: (model) => `Follow server (currently ${model})`,
    modellen: { standaard: 'Automatic', astra: 'Astra', fable: 'Fable', opus: 'Opus', sol: 'Sol' },
    opzoekmodel: 'Lookup model',
    opzoekUitleg:
      'Choose which model looks up a word or sentence in the reader on all your devices.',
    opzoekmodellen: { standaard: 'Automatic', haiku: 'Haiku', sonnet: 'Sonnet' },
    bewaar: 'Save',
    bezig: 'Saving…',
    bewaard: 'Saved.',
    laadfout: 'Could not load settings. Reload the page.',
  },
  apparaten: {
    titel: 'Devices',
    terug: 'Library',
    dit: 'this device',
    gekoppeld: (wanneer) => `paired ${wanneer}`,
    gezien: (wanneer) => `last seen ${wanneer}`,
    ontkoppel: 'Unpair',
    zeker: (naam) => `Unpair ${naam}? It will need to be paired again.`,
    jaOntkoppel: 'Yes, unpair',
    nee: 'No',
  },
  lezer: {
    terug: 'Library',
    vorige: 'Previous',
    volgende: 'Next',
    laden: 'Loading book…',
    nietGeopend: 'Could not open this book.',
    verder: (naam, pct) => `You read further on ${naam}: ${pct}.`,
    gaDaarheen: 'Go there',
    blijfHier: 'Stay here',
    markeer: 'Highlight',
    noot: 'Note',
    vraag: 'Ask',
    selectieTeLang: 'The selection is too long for one highlight (max 1,000 characters).',
    selectieNietGevonden: 'Could not anchor this selection. Select a passage of running text.',
    markeerbalk: 'Highlighting',
    sprongNietGevonden: 'That location could not be found in this book.',
    inhoud: 'Contents',
    gesprongen: 'You moved away from your reading position.',
    terugNaarPlek: 'Back to where you were',
    zoek: 'Search',
    bladwijzer: 'Bookmark',
    opzoeken: {
      knop: 'Look up',
      bezig: 'Looking up…',
      teLang: 'Select at most a sentence or two to look up.',
      offline: 'Looking up requires a connection.',
      mislukt: 'Lookup failed. Try again.',
    },
  },
  zoeken: {
    titel: 'Search',
    sluit: 'Close',
    veld: 'Search terms',
    zoek: 'Search',
    bezig: (pct) => `Searching… ${pct}`,
    geen: (vraag) => `No results for “${vraag}”.`,
    aantal: (n) => `${n} ${n === 1 ? 'result' : 'results'}`,
    afgekapt: (n) => `More than ${n} results: only the first ${n} are shown. Refine your search.`,
    begin: 'Before the first chapter',
    balk: 'Search results',
    positie: (i, n) => `${i} of ${n}`,
    vorige: 'Previous',
    vorigeLang: 'Previous result',
    volgende: 'Next',
    volgendeLang: 'Next result',
    klaar: 'Done',
    klaarLang: 'Done searching',
  },
  navigatie: {
    titel: 'In this book',
    sluit: 'Close',
    tabs: 'Contents, highlights or bookmarks',
    inhoud: 'Contents',
    markeringen: 'Highlights',
    geenInhoud: 'This book has no table of contents. Turn pages or search the book.',
    geenMarkeringen: 'No highlights in this book yet. Select text to highlight it.',
    bladwijzers: 'Bookmarks',
    geenBladwijzers:
      'No bookmarks in this book yet. Add one with the Bookmark button below the book.',
    zonderTekst: 'Page without text',
    haalWeg: 'Remove',
    haalWegLang: (pct) => `Remove bookmark at ${pct}`,
    hier: 'you are here',
    koppen: (n) => `${n} ${n === 1 ? 'heading' : 'headings'}`,
    koppenLang: (n, label) => `${n} ${n === 1 ? 'heading' : 'headings'} under ${label}`,
    begin: 'Before the first chapter',
    noot: 'Note',
    kopieerPlek: 'Copy link to this location',
    plekUitleg: 'A link to the start of the current page, for a note or document.',
    berichten: (n) => `${n} ${n === 1 ? 'message' : 'messages'}`,
    wacht: 'not on the server yet',
    filter: {
      groep: 'Show highlights',
      alles: (n) => `All (${n})`,
      toonAlle: 'Show all',
      kleuren: 'Colour',
      wie: 'Highlighted by',
      jij: (n) => `You (${n})`,
      agent: (n) => `Agents (${n})`,
      kleur: (naam, n) => `${naam} (${n})`,
      stand: (wat, n, totaal) => `Only ${wat}: ${n} of ${totaal}`,
      wat: { jij: 'your highlights', agent: 'agent highlights' },
      erbij: {
        groep: 'Note or question',
        alles: (n) => `With and without (${n})`,
        noot: (n) => `With note (${n})`,
        vraag: (n) => `With agent question (${n})`,
        wat: { noot: 'with a note', vraag: 'with a question for an agent' },
        markeringen: 'highlights',
      },
    },
  },
  greep: { vol: 'Full screen', kleiner: 'Smaller' },
  voetnoot: {
    soort: {
      footnote: 'Footnote',
      endnote: 'Endnote',
      note: 'Note',
      biblioentry: 'Source',
      definition: 'Term',
    },
    sluit: 'Close',
    gaNaar: 'Go to note',
    leeg: 'This note has no text.',
  },
  weergave: {
    knop: 'Appearance',
    titel: 'Appearance',
    sluit: 'Close',
    letter: 'Font',
    letters: { boek: 'As in book', literata: 'Literata', atkinson: 'Atkinson' },
    grootte: 'Font size',
    kleiner: 'Smaller',
    groter: 'Larger',
    regelafstand: 'Line spacing',
    regelafstanden: { krap: 'Tight', normaal: 'Normal', ruim: 'Wide' },
    marges: 'Margins',
    margeOpties: { smal: 'Narrow', normaal: 'Normal', ruim: 'Wide' },
    kleur: 'Theme',
    kleuren: { licht: 'Light', sepia: 'Sepia', donker: 'Dark' },
    standaard: 'Reset to defaults',
    uitleg: 'Applies to all books on this device.',
    boek: {
      titel: 'This book',
      markeerGelezen: 'Mark as read',
      markeerOngelezen: 'Mark as unread',
      sprongmelding: 'Return after a jump',
      sprongmeldingUitleg:
        'After jumping to a chapter, highlight, search result or link, the reader offers a way back to where you were reading. Automatically turns off once the book is read.',
      sprongmeldingen: {
        vanzelf: (aan) => `Automatic (${aan ? 'on' : 'off'})`,
        aan: 'On',
        uit: 'Off',
      },
      fout: 'Could not update this book. Try again.',
    },
  },
  paneel: {
    titel: 'Highlight',
    sluit: 'Close',
    jij: 'You',
    agent: (naam) => `Agent ${naam}`,
    lezer: 'Reader',
    wacht: 'not on the server yet',
    kleur: 'Colour',
    kleurNaam: { geel: 'Yellow', groen: 'Green', blauw: 'Blue', roze: 'Pink', paars: 'Purple' },
    noot: 'Note',
    nootToevoegen: 'Add note',
    bewaarNoot: 'Save note',
    bewerkNoot: 'Edit note',
    annuleer: 'Cancel',
    wisConcept: 'Clear draft',
    kopieerLink: 'Copy link',
    opgeslagen: 'Saved.',
    bewaardHier: 'Saved on this device; will sync to the server when connected.',
    draad: 'Thread',
    soort: { vraag: 'Question', antwoord: 'Answer', reactie: 'Comment', fout: 'Error' },
    alleenNotitie: 'Comment',
    vraagAlsNotitie: 'Saved as a comment. Book questions are off.',
    bericht: 'Question or comment',
    berichtInDraad: 'Ask a follow-up or add a comment',
    berichtUitleg:
      'Ask the agent: an agent reads the book and replies in this thread. You will get a notification. A comment stays with the highlight and gets no reply.',
    vraagAgent: 'Ask the agent',
    notitie: 'Comment',
    versturen: 'Sending…',
    agentLeest: 'Agent is reading…',
    looptijd: (seconden) =>
      seconden < 60
        ? `${seconden} s`
        : `${Math.floor(seconden / 60)} min ${String(seconden % 60).padStart(2, '0')} s`,
    opnieuw: 'Ask again',
    opnieuwGestart: 'The question is ready for an agent again.',
    verwijder: 'Remove highlight',
    zekerVerwijder: 'Remove highlight and thread?',
    jaVerwijder: 'Yes, remove',
    nee: 'No',
  },
  sync: {
    wachtend: (n, offline) =>
      `${n} ${n === 1 ? 'change is' : 'changes are'} waiting for ${offline ? 'a connection' : 'the server'}.`,
    verworpen: (n) =>
      `${n} offline ${n === 1 ? 'change' : 'changes'} could not be saved (the text or highlight no longer exists).`,
  },
  kopieer: { gekopieerd: 'Copied', mislukt: 'Could not copy' },
  netwerk: 'The reader is unreachable. Are you connected to the server network?',
};

export const vraagCopy: typeof nlVraag = {
  fout: {
    timeout: 'No answer within 5 minutes.',
    geen_antwoord: 'The agent did not answer.',
    start_mislukt: 'Could not start the agent.',
    onderbroken: 'The reader restarted while the agent was working.',
    model_onbeschikbaar:
      'The saved model is unavailable. Choose a model in Settings and ask a new question.',
    uitgeschakeld: 'Book questions are disabled. The question was saved.',
  },
  meldingKlaar: 'Lezer: answer',
  meldingFout: 'Lezer: no answer',
};

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
export const fouten: typeof nlFouten = {
  modelOnbeschikbaar: 'The saved model is unavailable. Choose a model in Settings.',
  aiUit: 'This AI feature is disabled.',
  ongeldig: 'The request is invalid. See details.velden for the invalid fields.',
  ongeldigeJson: 'The body is not valid JSON.',
  jsonTeGroot: 'The body is too large for this request.',
  agentNaam:
    'X-Lezer-Agent must be 1 to 32 characters: lowercase letters, digits and hyphens (e.g. claude).',
  nietIngelogd:
    'No valid key. An agent sends LEZER_TOKEN as a Bearer token; pair a device at /koppel first.',
  nietToegestaan: 'This holder is not allowed to do that.',
  verkeerdeOrigin:
    'Writing with the cookie is only allowed from the reader itself (incorrect Origin).',
  nietGevonden: 'Not found.',
  nietInPrullenbak: 'This book is not in Trash.',
  boekNietGevonden: 'This book no longer exists. List the books and use the ID from that list.',
  sectieNietGevonden: (aantal) =>
    aantal === 0
      ? 'This book has no sections.'
      : `That section does not exist. This book has sections 0 to ${aantal - 1}; see boek for the contents.`,
  vanafVoorbijEinde: (tekens) =>
    `vanaf is past the end: this section has ${tekens} characters. Start at 0 or choose another section.`,
  zoekLeeg: 'Supply a search term in q.',
  uploadTeGroot: (max) => `The file is larger than ${mb(max)}. That is the limit.`,
  uitgepaktTeGroot: (max) => `This EPUB exceeds ${mb(max)} when unpacked. Lezer cannot import it.`,
  teVeelItems: (max) => `This EPUB contains more than ${max} files. Lezer cannot import it.`,
  tekstdocumentTeGroot: (max) =>
    `A text file in this EPUB (chapter, OPF or contents) exceeds ${mb(max)} when unpacked. Lezer cannot import it.`,
  tekstTotaalTeGroot: (max) =>
    `Together the chapters of this EPUB exceed ${mb(max)} when unpacked. Lezer cannot import it.`,
  teDiepGenest: (max) =>
    `A text file in this EPUB (chapter, OPF or contents) nests elements more than ${max} levels deep. Lezer cannot import it; export the book as EPUB again.`,
  teVeelElementen:
    'A text file in this EPUB (chapter, OPF or contents) would produce more elements than characters when read. Lezer cannot import it; export the book as EPUB again.',
  sectieOnleesbaar:
    'A chapter in this EPUB cannot be read (e.g. nested too deeply). Export the book as EPUB again.',
  liegendeGrootte: 'A file in this EPUB is larger than the ZIP reports. Lezer cannot import it.',
  geenEpub:
    'This is not a readable EPUB (missing ZIP, container or package document). Export the book as EPUB again.',
  geenSecties: 'This EPUB has no readable sections in the spine.',
  drm: 'This EPUB is protected by DRM. Lezer only reads DRM-free books (watermarks are allowed).',
  citaatNietGevonden: (gevondenTot) =>
    gevondenTot === 0
      ? 'The quote is not in the text, even the beginning. Copy it literally from lees again (and check sectie).'
      : `The quote is not in the text: the first ${gevondenTot} characters match, then it differs. Copy it literally from lees again.`,
  citaatDubbel: (aantal, afgekapt = false) =>
    afgekapt
      ? `The quote appears more than ${aantal} times. Use a longer passage, or provide voor or na (a few words before or after) or sectie.`
      : `The quote appears ${aantal} times. Provide voor or na (a few words before or after, see details.kandidaten), or sectie.`,
  citaatDubbelContext: (aantal, afgekapt = false) =>
    `The quote appears ${afgekapt ? `more than ${aantal}` : aantal} times and voor/na match none of those places. Copy voor or na literally from details.kandidaten.`,
  citaatOverSecties: 'The quote crosses a section boundary. Highlight each section separately.',
  citaatLeeg: 'citaat.exact contains no text.',
  inhoudGeweigerd: (fout, totaal) =>
    `Contents were not saved: ${fout} of ${totaal} headings are incorrect (see details.koppen). Correct them and send the whole list again.`,
  inhoudVolgorde:
    'This heading precedes the previous heading in the book. Put headings in reading order, or specify the correct location with sectie, voor or na (a title may also appear on the contents page).',
  inhoudAlGezet:
    'This book already received custom contents; they will remain. Stop, there is nothing more to do.',
  inhoudtaakGesloten:
    'This task has already closed; the contents were not saved. Stop, there is nothing more to do.',
  annotatieNietGevonden: 'This annotation no longer exists. Fetch the book annotations again.',
  annotatieNietInBoek:
    'This annotation belongs to a different book. Fetch the book annotations again.',
  nietJouwAnnotatie: 'An agent can only edit or remove its own annotations.',
  verouderd: 'There is a newer version on the server, in details.huidig.',
  bladwijzerNietGevonden: 'This bookmark no longer exists. Fetch the book bookmarks again.',
  soortNietToegestaan: (soort) => `This holder may not post a message of type ${soort}.`,
  taakBuitenBoek:
    'This task belongs to one book; you may not read other books. Work with the book in your task.',
  taakBuitenDraad:
    'This question belongs to one highlight; reply only in that thread (the annotation ID from the question).',
  taakTeVeelBerichten: (max) =>
    `You have already posted ${max} messages for this question. Finish without a new message.`,
  vraagtaakNietGevonden: 'This question no longer exists. Fetch the thread again.',
  vraagtaakAlBeantwoord:
    'This question has already been answered. Ask a new question to learn more.',
  idBezet: 'This ID is already in use for something else. Omit id or create a new UUID.',
  apparaatNietGevonden: 'This device does not exist or is already unpaired. Fetch the list again.',
  geenLezerOpen: (apparaat, open) =>
    `${apparaat ? `The reader is not open on ${apparaat}` : 'The reader is not open on any device'}${open.length ? ` (open on: ${open.join(', ')})` : ''}. Ask the user to open the reader, or give the location.`,
  koppelTokenFout: 'That pairing token is incorrect.',
  koppelNaam: 'Give the device a name of 1 to 64 characters, e.g. iPhone.',
  teVaak: 'Too many pairing attempts. Wait a minute and try again.',
  evenWachten: 'Two lookups are already running. Wait a moment and try again.',
  opzoekenMislukt: 'Lookup failed. Try again.',
  intern: 'Something went wrong in the reader. Try again later; the error is in the log.',
};
