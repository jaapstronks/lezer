<script lang="ts">
  import { AI_CONTEXT, type AiBeschikbaarheid } from '../ai.ts';
  // The reader (LZ-5): foliate-js renders the book (frozen renderer, architecture.md),
  // this page draws the highlights, turns a selection into an annotation with the same anker()
  // the server uses, and keeps this device's reading position. Writes go through the offline
  // queue (LZ-7): what it shows is the page data, the local copy and the queue together. A
  // bookmark (LZ-26) marks the page itself: one button under the book sets or removes it.
  import { getContext, onMount, tick, type Snippet } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import { rangeVoorZoekanker } from '../anker.ts';
  import { collapse } from '../vendor/foliate-js/epubcfi.js';
  import { LezerFout } from '../lezer-fout.ts';
  import { eersteInSectie, zoekUitAdres, type ZoekOpdracht } from '../bibliotheekzoeken.ts';
  import type { OpenOpdracht } from '../live.ts';
  import { GRENZEN } from '../grenzen.ts';
  import type { Annotatie } from '../klant.ts';
  import { KLEUREN, STANDAARD_KLEUR } from '../kleuren.ts';
  import { bladwijzerPlek, eersteTekst, fragmentVan, opDezePagina } from './bladwijzers.ts';
  import { zetDashHost } from '../links.ts';
  import { gaNaar } from './ganaar.ts';
  import {
    BALK,
    boekCss,
    leesUit,
    MARGES,
    STANDAARD,
    type Leesinstellingen,
  } from './leesinstellingen.ts';
  import { leesplekCfi, sprongdoel, type Sprongdoel } from './leesplek.ts';
  import { letterCss } from './letters.ts';
  import Navigatie from './Navigatie.svelte';
  import {
    eigenInhoud,
    huidig,
    huidigOpPlek,
    inhoud,
    plat,
    type Erbij,
    type Filter,
    type InhoudItem,
  } from './navigatie.ts';
  import Voetnoot from './Voetnoot.svelte';
  import { heeftInhoud, tekenMarkering } from './markering.ts';
  import { nootAlineas, type NootAlinea, type NootSoort } from './voetnoot.ts';
  import { opzoekInvoer, opzoekSleutel } from './opzoeken.ts';
  import { maakVeegAf } from './veeg.ts';
  import Weergave from './Weergave.svelte';
  import Zoeken from './Zoeken.svelte';
  import { nieuweZoekstand, stap, vanafHier, verwerk, type Zoekstand } from './zoeken.ts';
  import { citaatUitSelectie } from '../markeren.ts';
  import type { Syncstand } from '../offline/lokaal.ts';
  import { syncTekst } from './sync-tekst.ts';
  import type { ReaderBackend, ReaderData } from './reader-backend.ts';
  import {
    bouw,
    bouwBladwijzers,
    type LokaleAnnotatie,
    type LokaleBladwijzer,
  } from '../offline/spiegel.ts';
  import { meldingNaSprong, type Boekwijziging } from '../plank.ts';
  import { linkNaarBuiten } from '../uitgang.ts';
  import { aanbodSleutel, verderAanbod, zelfdeBegin } from '../verder.ts';
  import type { VoetnootRender } from '../vendor/foliate-js/footnotes.js';
  import type { Overlayer } from '../vendor/foliate-js/overlayer.js';
  import type { Locatie, View } from '../vendor/foliate-js/view.js';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    data,
    backend,
    toonPaneel,
  }: {
    data: ReaderData;
    backend: ReaderBackend;
    toonPaneel: Snippet<
      [LokaleAnnotatie[], 'kop' | 'noot' | 'bericht', () => void, () => Promise<void>]
    >;
  } = $props();
  const klok = () => new Date().toISOString();
  const ai = getContext<() => AiBeschikbaarheid>(AI_CONTEXT);
  // svelte-ignore state_referenced_locally
  zetDashHost(data.dashHost); // a server setting: the same for every book

  // svelte-ignore state_referenced_locally
  let annotaties = $state<LokaleAnnotatie[]>(structuredClone(data.annotaties));
  // svelte-ignore state_referenced_locally
  let bladwijzers = $state<LokaleBladwijzer[]>(structuredClone(data.bladwijzers));
  let sync = $state<Syncstand>({ wachtend: 0, offline: false, verworpen: [] });
  let laden = $state(true);
  let fout = $state('');
  let melding = $state('');
  let fractie = $state<number | null>(null);
  let balk = $state(false);
  let paneel = $state<{ cfi: string; focus: 'kop' | 'noot' | 'bericht' } | null>(null);
  // svelte-ignore state_referenced_locally
  let posities = $state(structuredClone(data.posities));
  let hierCfi = $state<string | null>(null);
  // The offer Jaap answered (Blijf hier, Ga daarheen, a jump): a later move is a new offer.
  let afgewezen = $state<string | null>(null);
  // "Op iPhone was je verder" (LZ-19): only while it holds, recomputed on every move here and
  // every change of the positions, so it disappears once passed and follows the other device.
  const verder = $derived.by(() => {
    if (laden || fout) return null;
    const aanbod = verderAanbod(posities, data.apparaat, { cfi: hierCfi, fractie });
    return aanbod && aanbodSleutel(aanbod) !== afgewezen ? aanbod : null;
  });
  const wijsAf = () => {
    if (verder) afgewezen = aanbodSleutel(verder);
  };

  let vlak: HTMLDivElement | undefined = $state();
  let view: View | undefined;
  // foliate's overlayer class, loaded with the view: its draw functions for highlights and hits.
  let tekenaar: typeof Overlayer | undefined;

  // ---------------------------------------------------------------------------------------------
  // Reading settings (LZ-20), per device: the page gets them through foliate's renderer styles
  // (every section, also the ones loaded later) and its gap attribute, the app shell through
  // data-thema. Opening the menu closes the panel and the other way round: both are a sheet at
  // the bottom of a phone.

  let instellingen = $state<Leesinstellingen>({ ...STANDAARD });
  let weergave = $state(false);
  let weergaveKnop: HTMLButtonElement | undefined = $state();

  let boekBijwerken = $state(false);
  let boekfout = $state('');

  async function wijzigBoek(wijziging: Boekwijziging) {
    boekBijwerken = true;
    boekfout = '';
    try {
      await backend.wijzigBoek(data.boek.id, wijziging);
    } catch (e) {
      boekfout = e instanceof LezerFout ? e.message : copy.weergave.boek.fout;
    } finally {
      boekBijwerken = false;
    }
  }

  function pasToe(i: Leesinstellingen) {
    if (i.kleur === 'licht') delete document.documentElement.dataset.thema;
    else document.documentElement.dataset.thema = i.kleur;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BALK[i.kleur]);
    if (!view) return;
    view.renderer.setStyles(boekCss(i, letterCss(i.letter)));
    view.renderer.setAttribute('gap', MARGES[i.marges]);
  }

  function wijzigWeergave(nieuw: Leesinstellingen) {
    instellingen = nieuw;
    try {
      localStorage.setItem(backend.instellingSleutel, JSON.stringify(nieuw));
    } catch {
      // Private mode or full: it applies now, only not after a reload.
    }
    pasToe(nieuw);
  }

  $effect(() => {
    if (paneel) {
      weergave = false;
      navigatie = false;
      voetnoot = null;
      zoeken = false;
    }
  });

  function openWeergave() {
    paneel = null;
    navigatie = false;
    voetnoot = null;
    zoeken = false;
    weergave = !weergave;
  }

  async function sluitWeergave() {
    weergave = false;
    await tick();
    weergaveKnop?.focus();
  }
  // ---------------------------------------------------------------------------------------------
  // The bars and the page on a phone (LZ-39): every line of book counts there. Below BREED the
  // bars float over the book and step aside while reading, so showing them never re-lays the
  // book out. A tap in the middle of the page shows or hides them, a tap at the edge turns the
  // page (swiping already did): no Vorige and Volgende buttons there. Wide, the bars stay where
  // they were, with the buttons. A tap on a link, a mark or a selection is theirs, not a tap.

  /** Same width as `.lezer`'s grid switch and Paneel.svelte's breakpoint. */
  const BREED = '(min-width: 60rem)';
  /** Share of the page's width at either edge where a tap turns the page. */
  const RAND = 0.3;
  let smal = $state(false);
  // The bars' heights: on a phone they float over the book, so the page's top and bottom margin
  // is at least that high and no line lies under a bar (LZ-51).
  let bovenHoogte = $state(0);
  let onderHoogte = $state(0);
  // Wide, the bars have rows of their own and the margin is fixed. The hit bar lies in its
  // bottom part, so it holds the bar's 44 px buttons with room above and below them (the
  // bar's padding) and does not change while the bar comes and goes, which would re-lay the
  // book out under Klaar (LZ-61).
  const MARGE_BREED = 60;
  $effect(() => {
    const marge = smal
      ? Math.max(48, Math.ceil(Math.max(bovenHoogte, onderHoogte)) + 8)
      : MARGE_BREED;
    if (!laden) view?.renderer.setAttribute('margin', `${marge}px`);
  });
  // Taps foliate took for a tap on a mark (show-annotation): those open the panel instead.
  let markTikken = 0;
  // Shown when the book opens; the first page turn, or a tap in the middle, puts them away.
  let balken = $state(true);

  function toonBalken(toon: boolean) {
    balken = toon;
    if (toon) return;
    // A bar holding keyboard focus stays in view while it does: let go of it.
    const actief = document.activeElement;
    if (actief instanceof HTMLElement && actief.closest('.boven, .onder')) actief.blur();
  }

  /** A tap on the page at `x` (this window's coordinates), once foliate has handled it. */
  function tik(x: number) {
    if (!smal || !vlak || !view || laden || fout || balk || selectie) return;
    // A sheet over the book; the panel of a mark leaves part of the book free to tap.
    if (navigatie || weergave || zoeken || voetnoot) return;
    const r = vlak.getBoundingClientRect();
    const deel = (x - r.left) / r.width;
    if (deel < RAND) {
      toonBalken(false);
      void view.goLeft();
    } else if (deel > 1 - RAND) {
      toonBalken(false);
      void view.goRight();
    } else toonBalken(!balken);
  }

  /** How long a mouse click on the page waits for a second click before it counts as a tap. */
  const DUBBELKLIK = 400;
  // The last press in the book was a mouse's (not a finger's or a pen's), and the click counter
  // that lets a later click cancel a waiting one.
  let muis = false;
  let klikNr = 0;

  /**
   * A click in a section of the book. foliate handles links and marks in its own click
   * listeners, which may run after this one: decide in the next task, when a link has been
   * prevented and a tap on a mark has been counted.
   */
  function opKlikInBoek(e: MouseEvent, doc: Document) {
    if (e.button !== 0) return;
    // Beside the selection while its bar is open: the bar goes, with a lookup card on it. The DOM
    // selection may be gone already (a tap on the bar can clear it), so no selectionchange.
    if (balk && (doc.getSelection()?.isCollapsed ?? true)) {
      sluitSelectie();
      return;
    }
    // The second click of a double click selects a word: the first one must not turn the page.
    if (e.detail > 1) {
      klikNr++;
      return;
    }
    if ((e.target as Element | null)?.closest?.('a[href]')) return;
    if (!(doc.getSelection()?.isCollapsed ?? true)) return;
    const frame = doc.defaultView?.frameElement;
    const x = (frame?.getBoundingClientRect().left ?? 0) + e.clientX;
    const marks = markTikken;
    const nr = ++klikNr;
    // A mouse click waits out a double click (LZ-49); a finger turns the page at once, since a
    // double tap does not select on iOS.
    setTimeout(
      () => {
        if (nr !== klikNr || !(doc.getSelection()?.isCollapsed ?? true)) return;
        if (!e.defaultPrevented && markTikken === marks) tik(x);
      },
      muis ? DUBBELKLIK : 0,
    );
  }

  /** A click on the book's margins, outside the section's frame. */
  function opKlikInVlak(e: MouseEvent) {
    if (e.button !== 0 || e.defaultPrevented) return;
    const x = e.clientX;
    setTimeout(() => tik(x));
  }

  // A DOM selection is not state: kept as is, outside Svelte's proxies.
  let selectie: { doc: Document; index: number; range: Range } | null = null;
  let verbergen: ReturnType<typeof setTimeout> | undefined;
  // The selection bar lies in the page's bottom margin, where no text is (LZ-99). Grown past
  // that margin (a lookup card, 200% text) it goes to the top if it would cover the selection
  // and there is more room above: how much there is on either side of the selection.
  let ruimte = $state<{ boven: number; onder: number } | null>(null);
  let balkHoogte = $state(0);
  const bovenaan = $derived(!!ruimte && balkHoogte > ruimte.onder && ruimte.boven > ruimte.onder);

  function meetRuimte(doc: Document, range: Range) {
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
    const v = vlak?.getBoundingClientRect();
    if (!frame || !v) return null;
    const r = range.getBoundingClientRect();
    return { boven: frame.top + r.top - v.top, onder: v.bottom - (frame.top + r.bottom) };
  }

  /**
   * While text is selected a moving finger extends the selection: foliate, which would drag the
   * page along (LZ-99), does not get to see it. Capturing, so it runs before foliate's own
   * listeners. The touchend does go through: it only puts the page straight.
   */
  function opVeeg(e: TouchEvent) {
    const kiest = view?.renderer
      .getContents()
      .some(({ doc }) => !(doc.getSelection()?.isCollapsed ?? true));
    if (kiest) e.stopPropagation();
  }
  /** A finger that lets go: the page glides on to where it belongs (LZ-101). */
  let opLos: ((e: Event) => void) | null = null;

  const opCfi = (cfi: string) => annotaties.filter((a) => a.cfi === cfi);
  const verf = (cfi: string) =>
    KLEUREN[(opCfi(cfi)[0]?.kleur ?? STANDAARD_KLEUR) as keyof typeof KLEUREN] ?? KLEUREN.geel;
  /** A note or a thread under the mark (LZ-49): drawn apart from the colour. */
  const metInhoud = (cfi: string) => heeftInhoud(opCfi(cfi));
  const teken = (cfi: string) =>
    opCfi(cfi).length
      ? view?.addAnnotation({ value: cfi })
      : view?.deleteAnnotation({ value: cfi });

  /**
   * What the reader shows: the page data (fresh from the server, or the copy the service worker
   * stored when offline), the local copy and the queued writes. Redraws every place that
   * changed, and closes the panel when nothing is left at its place.
   */
  let bouwNr = 0;
  async function herbouw() {
    // Two rebuilds can overlap (a write and the sync it triggers): only the last one draws.
    const nr = ++bouwNr;
    const s = await backend.stand(data.boek.id);
    if (nr !== bouwNr) return;
    const nieuw = bouw(data.annotaties as Annotatie[], s.spiegel, s.acties, data.boek.id);
    // Cfi first: a changed colour or content (note, thread) redraws that place.
    const merk = (a: Annotatie) => `${a.cfi}|${a.kleur}|${heeftInhoud([a])}`;
    const voor = new Map(annotaties.map((a) => [a.id, merk(a)]));
    const na = new Map(nieuw.map((a) => [a.id, merk(a)]));
    const anders = new Set<string>();
    for (const [id, sleutel] of voor)
      if (na.get(id) !== sleutel) anders.add(sleutel.split('|')[0]!);
    for (const [id, sleutel] of na)
      if (voor.get(id) !== sleutel) anders.add(sleutel.split('|')[0]!);
    annotaties = nieuw;
    bladwijzers = bouwBladwijzers(data.bladwijzers, s.spiegel.bladwijzers, s.acties, data.boek.id);
    for (const cfi of anders) teken(cfi);
    if (paneel && !opCfi(paneel.cfi).length) paneel = null;
  }

  // ---------------------------------------------------------------------------------------------
  // Reading position: this device's, on the server's clock (no bijgewerkt_op online, LZ-5).

  let teBewaren: { cfi: string; fractie: number } | null = null;
  // Where the last jump went: saved instead of the page's beginning while it is in view (LZ-73).
  let gesprongenNaar: Sprongdoel | null = null;
  // Whether the last relocate went somewhere: read by the paginator's own relocate (LZ-39).
  let verschoven = false;
  let bewaarTimer: ReturnType<typeof setTimeout> | undefined;

  function onthoud(plek: Locatie | null | undefined) {
    teBewaren =
      view && plek?.cfi
        ? {
            cfi: leesplekCfi(view, plek, gesprongenNaar),
            fractie: Math.min(1, Math.max(0, plek.fraction ?? 0)),
          }
        : null;
  }

  function bewaarStraks(plek: Locatie | null | undefined) {
    onthoud(plek);
    clearTimeout(bewaarTimer);
    bewaarTimer = setTimeout(bewaar, 1500);
  }

  /**
   * gaNaar, and the place it landed at becomes the reading position: also when the page in view
   * begins where it did (a second heading on the same page).
   */
  async function springNaar(v: View, doel: string | number, vervangen: () => boolean) {
    const uit = await gaNaar(v, doel, { vervangen });
    if (uit === 'geland' && !vervangen()) {
      gesprongenNaar = sprongdoel(v, doel);
      bewaarStraks(v.lastLocation);
    }
    return uit;
  }

  function bewaar(keepalive = false) {
    clearTimeout(bewaarTimer);
    const plek = teBewaren;
    teBewaren = null;
    if (!plek) return;
    const actie = {
      soort: 'positie' as const,
      boek: data.boek.id,
      ...plek,
      bijgewerkt_op: klok(),
    };
    if (!keepalive) {
      backend.schrijf(actie).catch(() => {});
      return;
    }
    backend.bewaarPositieBijVertrek(actie);
  }

  function opVerplaatst(plek: Locatie) {
    const vorige = hierCfi;
    fractie = plek.fraction ?? null;
    hierCfi = plek.cfi ?? null;
    hoofdstuk = plek.tocItem ? { id: plek.tocItem.id, href: plek.tocItem.href } : null;
    // The position the reader opened at is not news; only where Jaap goes from there. A
    // relayout that keeps the page's beginning is not going anywhere (zelfdeBegin), so that
    // compares with the previous location: coming back to where the book opened (Terug, LZ-23)
    // is a move, and must replace the place Jaap jumped to.
    verschoven = false;
    if (laden || zelfdeBegin(plek.cfi, vorige)) return;
    verschoven = true;
    bewaarStraks(plek);
  }

  let posNr = 0;
  async function verversPosities() {
    const nr = ++posNr;
    try {
      const nieuw = await backend.posities(data.boek.id);
      if (nr === posNr && Array.isArray(nieuw)) posities = nieuw;
    } catch {
      // Offline or gone: the offer stays as it was.
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Bookmarks (LZ-26): the button is pressed while a bookmark lies on this page; a tap removes
  // those, or sets one at the first text of the page. Through the queue like every write.

  const hierBladwijzers = $derived(opDezePagina(bladwijzers, hierCfi));

  /** Kopieer link naar deze plek (LZ-44): the start of the page. */
  const plekHier = $derived.by(() => {
    if (!hierCfi) return null;
    try {
      return backend.plekLink(data.boek.id, bladwijzerPlek(hierCfi));
    } catch {
      return null;
    }
  });

  async function wisselBladwijzer() {
    const plek = view?.lastLocation;
    if (!view || !plek?.cfi) return;
    try {
      if (hierBladwijzers.length) {
        for (const b of hierBladwijzers)
          await backend.schrijf({ soort: 'bladwijzer_weg', id: b.id, bijgewerkt_op: klok() });
      } else {
        const begin = bladwijzerPlek(plek.cfi);
        const sectie = view.resolveNavigation(begin)?.index;
        if (sectie === undefined) return;
        const tekst = plek.range && eersteTekst(plek.range);
        const cfi = tekst ? view.getCFI(sectie, tekst) : begin;
        await backend.schrijf({
          soort: 'bladwijzer',
          id: crypto.randomUUID(),
          boek: data.boek.id,
          sectie,
          cfi,
          fractie: Math.min(1, Math.max(0, plek.fraction ?? 0)),
          fragment: fragmentVan(tekstVanaf(cfi)),
          bijgewerkt_op: klok(),
        });
      }
    } catch (e) {
      melding = e instanceof LezerFout ? e.message : copy.netwerk;
    }
    await herbouw();
  }

  /**
   * The section's text from `cfi` on, for a bookmark's opening words. Not foliate's visible
   * range: on the first page of a section that can be empty.
   */
  function tekstVanaf(cfi: string): string {
    if (!view) return '';
    const doel = view.resolveNavigation(cfi);
    const plek = view.renderer.getContents().find((c) => c.index === doel?.index);
    const anker = plek && doel?.anchor?.(plek.doc);
    // A Range of the book's iframe, so not an instanceof this window's Range.
    if (!plek?.doc.body || !anker || !('startContainer' in anker)) return '';
    const range = plek.doc.createRange();
    range.setStart(anker.startContainer, anker.startOffset);
    range.setEnd(plek.doc.body, plek.doc.body.childNodes.length);
    return range.toString().slice(0, 2_000);
  }

  async function haalBladwijzerWeg(id: string) {
    try {
      await backend.schrijf({ soort: 'bladwijzer_weg', id, bijgewerkt_op: klok() });
    } catch (e) {
      melding = e instanceof LezerFout ? e.message : copy.netwerk;
    }
    await herbouw();
  }

  // ---------------------------------------------------------------------------------------------
  // Selection and marking.

  function opSelectie(doc: Document, index: number) {
    const sel = doc.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      clearTimeout(verbergen);
      const range = sel.getRangeAt(0).cloneRange();
      // Another selection: the card of the previous lookup goes (LZ-62).
      if (!selectie || !zelfdeRange(selectie.range, range)) vergeetOpzoeken();
      selectie = { doc, index, range };
      ruimte = meetRuimte(doc, range);
      balk = true;
      melding = '';
    } else {
      // A tap on the bar can clear the selection first; give the tap time to land.
      clearTimeout(verbergen);
      verbergen = setTimeout(sluitSelectie, 400);
    }
  }

  const zelfdeRange = (a: Range, b: Range) =>
    a.startContainer === b.startContainer &&
    a.startOffset === b.startOffset &&
    a.endContainer === b.endContainer &&
    a.endOffset === b.endOffset;

  /** The selection is gone: its bar and a lookup card on it go too. */
  function sluitSelectie() {
    clearTimeout(verbergen);
    balk = false;
    selectie = null;
    ruimte = null;
    vergeetOpzoeken();
  }

  /** Marks the selection; Noot and Vraag then open its panel at the note or the message field. */
  async function markeer(daarna: 'kop' | 'noot' | 'bericht' | null) {
    if (daarna === 'bericht' && !ai().vraag) return;
    const s = selectie;
    if (!s || !view) return;
    clearTimeout(verbergen);
    const keuze = citaatUitSelectie(s.doc, s.range, GRENZEN.citaatTekens);
    if (keuze.status !== 'ok') {
      melding =
        keuze.status === 'te_lang'
          ? copy.lezer.selectieTeLang
          : keuze.status === 'niet_gevonden'
            ? copy.lezer.selectieNietGevonden
            : '';
      return;
    }
    try {
      const cfi = view.getCFI(s.index, keuze.range);
      const uit = await backend.schrijf<{ annotatie: Annotatie }>({
        soort: 'maak',
        id: crypto.randomUUID(),
        boek: data.boek.id,
        sectie: s.index,
        citaat: { exact: keuze.exact },
        cfi,
        kleur: STANDAARD_KLEUR,
        bijgewerkt_op: klok(),
      });
      await herbouw();
      const annotatie = 'data' in uit ? uit.data.annotatie : { cfi };
      view.deselect();
      sluitSelectie();
      melding = '';
      if (daarna) paneel = { cfi: annotatie.cfi, focus: daarna };
    } catch (e) {
      melding = e instanceof LezerFout ? e.message : copy.netwerk;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Looking up (LZ-62): what the selection means here, from Claude, in a card on the selection
  // bar. Nothing is stored: not on the server, not in the queue or IndexedDB; an answer stays in
  // this page's memory only, for the same selection at the same place.

  type Opzoekstand =
    { status: 'bezig' } | { status: 'ok'; regels: string[] } | { status: 'fout'; tekst: string };
  let opzoek = $state<Opzoekstand | null>(null);
  const opgezocht = new Map<string, string>();
  // A lookup answers only the selection it was asked for.
  let opzoekNr = 0;
  const toon = (tekst: string): Opzoekstand => ({ status: 'ok', regels: tekst.split('\n') });

  function vergeetOpzoeken() {
    opzoekNr++;
    opzoek = null;
  }

  async function zoekOp() {
    if (!ai().opzoeken) return;
    const s = selectie;
    if (!s) return;
    clearTimeout(verbergen);
    melding = '';
    const invoer = opzoekInvoer(s.doc, s.range);
    if (invoer.status === 'leeg') return;
    const nr = ++opzoekNr;
    if (invoer.status === 'te_lang') {
      opzoek = { status: 'fout', tekst: copy.lezer.opzoeken.teLang };
      return;
    }
    const { selectie: tekst, voor, na } = invoer;
    const sleutel = opzoekSleutel(data.boek.id, s.index, invoer);
    const bekend = opgezocht.get(sleutel);
    if (bekend !== undefined) {
      opzoek = toon(bekend);
      return;
    }
    if (!navigator.onLine) {
      opzoek = { status: 'fout', tekst: copy.lezer.opzoeken.offline };
      return;
    }
    opzoek = { status: 'bezig' };
    try {
      // Straight to the server, never through the write queue (LZ-7): offline is just "no".
      const uit = await backend.opzoeken({
        boek: data.boek.id,
        sectie: s.index,
        selectie: tekst,
        voor,
        na,
      });
      opgezocht.set(sleutel, uit.tekst);
      if (nr === opzoekNr) opzoek = toon(uit.tekst);
    } catch (e) {
      if (nr !== opzoekNr) return;
      const tekst =
        !(e instanceof LezerFout) || e.status === 0
          ? copy.lezer.opzoeken.offline
          : e.code === 'even_wachten' || e.code === 'model_onbeschikbaar'
            ? e.message
            : copy.lezer.opzoeken.mislukt;
      opzoek = { status: 'fout', tekst };
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Jumping to a mark or place (LZ-8): an `open` from the live channel, or ?annotatie= / ?cfi=
  // in the address (a page loaded for an `open`, later the link in a push). With a mark the
  // panel opens, so its note is in view; a mark an agent just made may not be in the local copy
  // yet, so sync first. The server sends the mark's CFI along, so the jump never waits for that.

  let sprongNr = 0;
  let teSpringen: OpenOpdracht | null = null;
  async function spring(o: Omit<OpenOpdracht, 'boek'>) {
    if (!view) return;
    const nr = ++sprongNr;
    let doel = o.annotatie ? annotaties.find((a) => a.id === o.annotatie) : undefined;
    if (o.annotatie && !doel) {
      await backend.synchroniseer();
      await herbouw();
      if (nr !== sprongNr) return;
      doel = annotaties.find((a) => a.id === o.annotatie);
    }
    const cfi = doel?.cfi ?? o.cfi;
    if (!cfi) {
      melding = copy.lezer.sprongNietGevonden;
      return;
    }
    wijsAf();
    paneel = null;
    let uit: Awaited<ReturnType<typeof gaNaar>>;
    try {
      // A page turn in progress makes foliate drop the jump without an error: gaNaar retries.
      uit = await springNaar(view, cfi, () => nr !== sprongNr);
    } catch {
      uit = 'niet';
    }
    if (uit === 'niet') {
      melding = copy.lezer.sprongNietGevonden;
      return;
    }
    if (uit === 'geland' && doel) paneel = { cfi: doel.cfi, focus: 'kop' };
  }

  /**
   * The jump or search (LZ-34) in the address, once the book is open; then the address loses it
   * again, so a reload opens the book where it was read.
   */
  function uitAdres(): { sprong: Omit<OpenOpdracht, 'boek'> | null; zoek: ZoekOpdracht | null } {
    const params = backend.adres();
    const annotatie = params.get('annotatie') ?? undefined;
    const cfi = params.get('cfi') ?? undefined;
    const zoek = zoekUitAdres(params);
    const sprong =
      annotatie || cfi ? { ...(annotatie ? { annotatie } : {}), ...(cfi ? { cfi } : {}) } : null;
    return { sprong, zoek };
  }

  // ---------------------------------------------------------------------------------------------
  // The panel next to the book (LZ-22). The panel takes its own part of the screen (a column on
  // a wide screen, a sheet at the bottom on a narrow one) and the book is laid out in what is
  // left, so a mark in the right column of a spread no longer disappears under it. foliate
  // re-lays out on the resize and keeps its anchor in view; going to the mark makes the mark
  // that anchor. Closing gives the space back, and the anchor brings the same spread back.

  let ankerNr = 0;
  $effect(() => {
    const cfi = paneel?.cfi;
    if (!cfi) return;
    const nr = ++ankerNr;
    void (async () => {
      await tick();
      if (!view || nr !== ankerNr) return;
      await gaNaar(view, cfi, { vervangen: () => nr !== ankerNr }).catch(() => {});
    })();
  });

  // ---------------------------------------------------------------------------------------------
  // The navigation panel (LZ-23): contents and marks. A tap jumps there with gaNaar and keeps
  // the place Jaap was reading, so one button brings him back; jumping on from there keeps the
  // first place, since that is where the reading was. Blijf hier forgets it. Per book the way
  // back can be off (LZ-63), by itself once the book is read: then a jump is just a jump.

  let navigatie = $state(false);
  let navigatieTab = $state<'inhoud' | 'markeringen' | 'bladwijzers'>('inhoud');
  let navigatieFilter = $state<Filter>('alles');
  let navigatieErbij = $state<Erbij>('alles');
  let navigatieKnop: HTMLButtonElement | undefined = $state();
  // The contents: our own (LZ-70) when the book has one, otherwise the file's, once it is open.
  let boekInhoud = $state<InhoudItem[]>([]);
  const eigenItems = $derived(data.eigenInhoud && eigenInhoud(data.eigenInhoud));
  const inhoudItems = $derived(eigenItems ?? boekInhoud);
  let hoofdstuk = $state<{ id?: number; href?: string | null } | null>(null);
  let terugCfi = $state<string | null>(null);
  let terugKnop: HTMLButtonElement | undefined = $state();
  const metTerug = $derived(meldingNaSprong(data.boekgegevens));
  // Switched off (or the book marked read) while the way back shows: it goes with it.
  $effect(() => {
    if (!metTerug) terugCfi = null;
  });
  const huidigHoofdstuk = $derived(
    eigenItems ? huidigOpPlek(eigenItems, hierCfi) : huidig(boekInhoud, hoofdstuk),
  );
  /** The heading the button Inhoud shows (LZ-71); null before the first or without a contents. */
  const hierKop = $derived(
    (huidigHoofdstuk && plat(inhoudItems).find((i) => i.sleutel === huidigHoofdstuk)?.label) ||
      null,
  );
  const sectieVan = (href: string) => view?.resolveNavigation(href)?.index;

  function openNavigatie() {
    paneel = null;
    weergave = false;
    voetnoot = null;
    zoeken = false;
    navigatie = !navigatie;
  }

  async function sluitNavigatie() {
    navigatie = false;
    await tick();
    navigatieKnop?.focus();
  }

  /**
   * Jumps to `doel` (a href or CFI) and offers the way back. Focus lands on the way back, or on
   * what `focus` returns (LZ-25: the hit bar). Tells whether the jump landed.
   */
  async function navigeer(
    doel: string | number,
    focus?: () => HTMLElement | undefined,
  ): Promise<Awaited<ReturnType<typeof gaNaar>> | undefined> {
    if (!view) return;
    const nr = ++sprongNr;
    const vanaf = view.lastLocation?.cfi ?? null;
    const eerste = terugCfi === null;
    if (eerste && metTerug) terugCfi = vanaf;
    // Going elsewhere answers the other device's offer; a jump that fails does not.
    const eerderAfgewezen = afgewezen;
    wijsAf();
    navigatie = false;
    let uit: Awaited<ReturnType<typeof gaNaar>>;
    try {
      uit = await springNaar(view, doel, () => nr !== sprongNr);
    } catch {
      uit = 'niet';
    }
    if (uit === 'niet') {
      if (eerste) terugCfi = null;
      afgewezen = eerderAfgewezen;
      melding = copy.lezer.sprongNietGevonden;
    }
    await tick();
    (focus?.() ?? (terugCfi ? terugKnop : navigatieKnop))?.focus();
    return uit;
  }

  async function gaTerug() {
    const cfi = terugCfi;
    wijsAf();
    terugCfi = null;
    if (!view || !cfi) return;
    const nr = ++sprongNr;
    await springNaar(view, cfi, () => nr !== sprongNr).catch(() => {});
    navigatieKnop?.focus();
  }

  // ---------------------------------------------------------------------------------------------
  // Links inside the book (LZ-24). A footnote reference shows its note in a sheet, without
  // leaving the page: foliate's FootnoteHandler recognises the reference (epub:type, role, or a
  // superscript link) and opens the note's section in a hidden second view, cut down to the
  // note; voetnoot.ts turns that into plain text. Every other link inside the book, and a note
  // that cannot be shown, is a jump like one from the navigation panel, with the way back.

  let voetnoot = $state<{ soort: NootSoort; alineas: NootAlinea[]; href: string } | null>(null);
  let voetnootBron: HTMLDivElement | undefined = $state();
  // The reference that was tapped, for the focus when the note closes: DOM, not state.
  let voetnootLink: HTMLAnchorElement | null = null;
  let nootNr = 0;

  /** The ids the reference itself carries: a link in the note back to one of them is no link. */
  function verwijzingen(a: HTMLAnchorElement): Set<string> {
    if (!view) return new Set();
    const index = view.renderer.getContents().find((c) => c.doc === a.ownerDocument)?.index;
    const sectie = index === undefined ? undefined : view.book.sections[index];
    const ids = [a.id, a.parentElement?.id].filter(Boolean) as string[];
    return new Set(ids.map((id) => sectie?.resolveHref?.(`#${id}`) ?? `#${id}`));
  }

  function toonVoetnoot(d: VoetnootRender, nr: number, terug: Set<string>) {
    const doel = d.target;
    const doc =
      doel && 'ownerDocument' in doel
        ? doel.ownerDocument
        : (doel as Range | null)?.startContainer.ownerDocument;
    // Without the note itself the hidden view holds its whole section: not something to show.
    if (!view || !doc?.body) throw new Error('no note');
    const book = view.book;
    const sectie = book.sections[book.resolveHref(d.href)?.index ?? -1];
    const alineas = nootAlineas(doc.body, {
      intern: (ruw) => {
        const href = sectie?.resolveHref?.(ruw) ?? ruw;
        if (book.isExternal?.(href) ?? /^[a-z][\w+.-]*:/i.test(href)) return null;
        try {
          return (book.resolveHref(href)?.index ?? -1) >= 0 ? href : null;
        } catch {
          return null;
        }
      },
      isTerug: (href) => terug.has(href),
    });
    if (nr !== nootNr) return;
    paneel = null;
    weergave = false;
    navigatie = false;
    zoeken = false;
    voetnoot = { soort: d.type, alineas, href: d.href };
  }

  async function laadVoetnoten(v: View) {
    const { FootnoteHandler } = await import('../vendor/foliate-js/footnotes.js');
    const handler = new FootnoteHandler();
    // The latest tap. A render answers it only for its own href: after a quick second tap, the
    // first note may still arrive, later than the second.
    let bezig: { nr: number; href: string; terug: Set<string> } | null = null;
    // Hidden views not yet closed, and how many taps are still loading one.
    const verborgen = new Set<View>();
    let lopend = 0;
    // Close a hidden view outside its own load handler, and after the next frame: on load the
    // paginator calls setStyles, which reads its view's document in a requestAnimationFrame;
    // closed before that, the view is null there and the page throws.
    const ruimOp = (bron: View) => {
      if (!verborgen.delete(bron)) return;
      requestAnimationFrame(() =>
        setTimeout(() => {
          bron.close();
          bron.remove();
        }),
      );
    };
    handler.addEventListener('before-render', (e) => {
      verborgen.add(e.detail.view);
      voetnootBron?.append(e.detail.view);
    });
    handler.addEventListener('render', (e) => {
      const hier = bezig;
      try {
        if (hier?.href === e.detail.href) toonVoetnoot(e.detail, hier.nr, hier.terug);
      } catch {
        // No note to cut out (a reference to an id that is not there): a throw here never
        // reaches handle's promise, so the jump happens here.
        if (hier?.nr === nootNr) void navigeer(hier.href);
      } finally {
        ruimOp(e.detail.view);
      }
    });
    v.addEventListener('link', (e) => {
      const { a, href } = e.detail;
      const nr = ++nootNr;
      bezig = { nr, href, terug: verwijzingen(a) };
      let geladen: Promise<void> | undefined;
      try {
        geladen = handler.handle(v.book, e);
      } catch {
        geladen = undefined;
      }
      if (geladen) {
        voetnootLink = a;
        lopend++;
        geladen
          .catch(() => {
            if (nr === nootNr) void navigeer(href);
          })
          .finally(() => {
            // A load that failed after before-render never rendered: its view is still there.
            // Once no tap is loading, no hidden view has work left.
            if (--lopend === 0) for (const bron of [...verborgen]) ruimOp(bron);
          });
        return;
      }
      e.preventDefault();
      void navigeer(href);
    });
  }

  function sluitVoetnoot() {
    voetnoot = null;
    nootNr++;
    // Back on the reference, without scrolling: a scroll inside the page would turn it.
    voetnootLink?.focus({ preventScroll: true });
    voetnootLink = null;
  }

  function vanVoetnoot(href: string | null) {
    const doel = href ?? voetnoot?.href;
    voetnoot = null;
    voetnootLink = null;
    nootNr++;
    if (doel) void navigeer(doel);
  }

  // ---------------------------------------------------------------------------------------------
  // Searching the book (LZ-25). foliate searches the book file this page already holds, section
  // by section, so a stored book is searchable offline; it outlines every hit, also in sections
  // that load later, until the search is cleared. The hits stay after the sheet closes: the hit
  // bar steps through them. A tap or a step is the navigation jump (navigeer, LZ-23), with the
  // way back, and lights the hit up for a moment.

  // Readable on white, sepia and dark paper.
  const ZOEKKLEUR = '#d9822b';
  let zoeken = $state(false);
  let zoekKnop: HTMLButtonElement | undefined = $state();
  let volgendeKnop: HTMLButtonElement | undefined = $state();
  let zoekstand = $state<Zoekstand | null>(null);
  let actief = $state<number | null>(null);
  const toonTrefferbalk = $derived(!!zoekstand?.treffers.length && !zoeken && !paneel);
  let zoekNr = 0;
  let zoekLoop: AsyncGenerator<unknown, void, undefined> | null = null;
  // Settles once the last stopped search has really stopped (see stopZoeken).
  let zoekGestopt: Promise<unknown> = Promise.resolve();

  function openZoeken() {
    paneel = null;
    weergave = false;
    navigatie = false;
    voetnoot = null;
    zoeken = true;
  }

  async function sluitZoeken() {
    zoeken = false;
    await tick();
    zoekKnop?.focus();
  }

  /**
   * Ends a running search and takes its outlines away. foliate's search keeps going until it
   * reaches its next yield, and draws that section's hits first: wait for that, then clear.
   * A stop that comes while an earlier one still waits waits for the same search (foliate keeps
   * one set of hits, so two searches at once draw into each other), and only the newest clears.
   * Returns this stop's number: a search may start only while it is still zoekNr.
   */
  async function stopZoeken(): Promise<number> {
    const nr = ++zoekNr;
    const loop = zoekLoop;
    zoekLoop = null;
    if (loop) zoekGestopt = loop.return().catch(() => {});
    await zoekGestopt;
    if (nr === zoekNr) view?.clearSearch();
    return nr;
  }

  /**
   * A library hit (LZ-34) first goes to its snippet, with the way back to where Jaap was
   * reading. Legacy links and unreadable anchors use the in-book search and section fallback.
   * The in-book search runs with the original query so its results stay available.
   */
  async function zoek(vraag: string, opdracht?: ZoekOpdracht) {
    const nr = await stopZoeken();
    // A newer search or Klaar came while this one waited.
    if (nr !== zoekNr) return;
    const v = view;
    const tekenen = tekenaar;
    if (!v || !tekenen) return;
    let sectie = opdracht?.sectie;
    let doelCfi: string | null = null;
    if (opdracht?.anker) {
      const { sectie: index, anker } = opdracht;
      const sprong = sprongNr;
      try {
        const doc = await v.book.sections[index]?.createDocument?.();
        if (nr !== zoekNr || view !== v) return;
        if (sprong !== sprongNr) sectie = undefined;
        const range =
          doc && sectie !== undefined && rangeVoorZoekanker(doc, anker.vanaf, anker.tot);
        if (range) {
          const cfi = v.getCFI(index, range);
          const uit = await navigeer(cfi);
          if (nr !== zoekNr || view !== v) return;
          if (uit === 'vervangen') sectie = undefined;
          if (uit === 'geland') {
            doelCfi = collapse(cfi);
            sectie = undefined;
            flits(cfi);
          }
        }
      } catch {
        // The text anchor could not be resolved. Continue with the normal section fallback.
      }
      if (nr !== zoekNr || view !== v) return;
    }
    let stand = nieuweZoekstand(vraag.trim());
    zoekstand = stand;
    actief = null;
    const loop = v.search({
      query: stand.vraag,
      draw: tekenen.outline,
      drawOptions: { color: ZOEKKLEUR, width: 2 },
    });
    zoekLoop = loop;
    try {
      for await (const item of loop) {
        if (nr !== zoekNr) return;
        const eerder = stand.treffers.length;
        stand = verwerk(stand, item);
        zoekstand = stand;
        if (doelCfi) {
          const i = stand.treffers.findIndex((t, i) => i >= eerder && collapse(t.cfi) === doelCfi);
          if (i !== -1) {
            actief = i;
            doelCfi = null;
          }
        }
        if (sectie !== undefined) {
          const i = eersteInSectie(
            stand.treffers,
            sectie,
            (cfi) => v.resolveNavigation(cfi)?.index,
          );
          if (i !== -1) {
            sectie = undefined;
            void gaNaarTreffer(i);
          }
        }
        // A full list: the rest of the book is not searched (and not outlined) either.
        if (stand.afgekapt) break;
      }
    } catch {
      // A section that cannot be read: what was found so far stands.
    }
    if (nr === zoekNr) {
      zoekLoop = null;
      zoekstand = { ...stand, klaar: true };
      if (sectie !== undefined && v.book.sections[sectie]) await navigeer(sectie);
    }
  }

  async function gaNaarTreffer(i: number) {
    const treffer = zoekstand?.treffers[i];
    if (!treffer) return;
    actief = i;
    zoeken = false;
    const uit = await navigeer(treffer.cfi, () => volgendeKnop);
    if (uit === 'geland' && actief === i) flits(treffer.cfi);
  }

  function stapTreffer(richting: 1 | -1) {
    const treffers = zoekstand?.treffers ?? [];
    const i =
      actief === null
        ? vanafHier(treffers, view?.lastLocation?.cfi ?? null, richting)
        : stap(actief, treffers.length, richting);
    if (i !== null) void gaNaarTreffer(i);
  }

  async function klaarMetZoeken() {
    flitsWeg?.();
    // A new search started while this waited: that one stands.
    if ((await stopZoeken()) !== zoekNr) return;
    zoekstand = null;
    actief = null;
    await tick();
    zoekKnop?.focus();
  }

  // The hit lit up for a moment: a highlight over its outline, gone after 1.5 s. Its key has
  // foliate's search prefix, so a tap on it is not taken for a tap on a mark.
  const FLITS = 'foliate-search:lezer-flits';
  let flitsWeg: (() => void) | null = null;

  function flits(cfi: string) {
    flitsWeg?.();
    if (!view || !tekenaar) return;
    const doel = view.resolveNavigation(cfi);
    const plek = view.renderer.getContents().find((c) => c.index === doel?.index);
    const anker = plek && doel?.anchor?.(plek.doc);
    const overlayer = plek?.overlayer;
    // A Range of the book's iframe, so not an instanceof this window's Range.
    if (!overlayer || !anker || !('startContainer' in anker)) return;
    const range = anker;
    overlayer.add(FLITS, range, tekenaar.highlight, { color: ZOEKKLEUR });
    const timer = setTimeout(() => weg(), 1_500);
    const weg = () => {
      clearTimeout(timer);
      overlayer.remove(FLITS);
      flitsWeg = null;
    };
    flitsWeg = weg;
  }

  // The bars put away (LZ-39): never while loading, failed, or with a sheet of theirs open.
  const verstopt = $derived(
    smal && !balken && !laden && !fout && !navigatie && !weergave && !zoeken,
  );

  // ---------------------------------------------------------------------------------------------
  // Keys: arrows turn the page, also while focus is inside the book's iframe. Cmd/Ctrl+F opens
  // the search: the browser's own find does not look inside the book.

  function toets(event: KeyboardEvent) {
    if (
      event.key.toLowerCase() === 'f' &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !laden &&
      !fout
    ) {
      event.preventDefault();
      if (!zoeken) openZoeken();
      return;
    }
    if (paneel || navigatie || voetnoot || zoeken || !view) return;
    const doel = event.target as HTMLElement | null;
    if (doel?.closest?.('input, textarea, select, [contenteditable]')) return;
    if (event.key === 'ArrowLeft') view.goLeft();
    else if (event.key === 'ArrowRight') view.goRight();
  }

  // ---------------------------------------------------------------------------------------------

  onMount(() => {
    let weg = false;
    try {
      instellingen = leesUit(localStorage.getItem(backend.instellingSleutel));
    } catch {
      // No storage: the defaults.
    }
    // The letters for the buttons of the menu, which show each letter in itself.
    const letters = document.createElement('style');
    letters.textContent = letterCss('alle');
    document.head.append(letters);
    (async () => {
      try {
        await import('../vendor/foliate-js/view.js');
        const { Overlayer } = await import('../vendor/foliate-js/overlayer.js');
        tekenaar = Overlayer;
        const bestand = new File([await backend.bestand(data.boek.id)], 'boek.epub', {
          type: 'application/epub+zip',
        });
        if (weg) return;
        const v = document.createElement('foliate-view') as View;
        view = v;
        v.addEventListener('draw-annotation', (e) =>
          e.detail.draw(
            (rects: DOMRect[], opties: { color: string; inhoud: boolean }) =>
              tekenMarkering(Overlayer.highlight, rects, opties),
            {
              color: verf(e.detail.annotation.value),
              inhoud: metInhoud(e.detail.annotation.value),
            },
          ),
        );
        v.addEventListener('create-overlay', (e) => {
          for (const a of annotaties)
            if (a.sectie_idx === e.detail.index) v.addAnnotation({ value: a.cfi });
        });
        v.addEventListener('show-annotation', (e) => {
          markTikken++;
          paneel = { cfi: e.detail.value, focus: 'kop' };
        });
        v.addEventListener('load', (e) => {
          const { doc, index } = e.detail;
          doc.addEventListener('selectionchange', () => opSelectie(doc, index));
          doc.defaultView?.addEventListener('touchmove', opVeeg, { capture: true });
          doc.defaultView?.addEventListener('touchend', (e) => opLos?.(e), { capture: true });
          doc.addEventListener('keydown', toets);
          doc.addEventListener('pointerdown', (e) => (muis = e.pointerType === 'mouse'));
          doc.addEventListener('click', (e) => opKlikInBoek(e, doc));
        });
        v.addEventListener('relocate', (e) => opVerplaatst(e.detail));
        // A link out of the book. Left alone, foliate opens it itself with window.open(href,
        // '_blank'): any scheme, and the opened site gets window.opener, with which it can send
        // this tab somewhere else. The href is the book's (data): only http(s), in a tab without
        // opener and referrer. Synchronous in foliate's click handler, so it counts as a tap.
        v.addEventListener('external-link', (e) => {
          e.preventDefault();
          const url = linkNaarBuiten(e.detail.href_);
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
        });
        await laadVoetnoten(v);
        // The page's margins, outside the section's frame; a handle can lie there.
        vlak!.addEventListener('touchmove', opVeeg, { capture: true });
        vlak!.addEventListener('touchend', (e) => opLos?.(e), { capture: true });
        vlak!.append(v);
        await v.open(bestand);
        // Reading on, a page turn or a swipe, puts the bars away (LZ-39); a jump, a re-layout or
        // a tap that snaps back to the same page does not. Only the paginator's own relocate
        // says why; it comes right after the view's, so opVerplaatst has judged the move.
        v.renderer.addEventListener('relocate', (e) => {
          const reden = (e as CustomEvent<{ reason?: string }>).detail?.reason;
          if (verschoven && (reden === 'page' || reden === 'snap')) toonBalken(false);
        });
        opLos = maakVeegAf(v.renderer, {
          rustig: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
          ingezoomd: () => (window.visualViewport?.scale ?? 1) !== 1,
        });
        boekInhoud = inhoud(v.book.toc);
        v.renderer.setAttribute('max-inline-size', '720px');
        pasToe(instellingen);

        const eigen = data.posities.find((p) => p.apparaat_id === data.apparaat);
        await v.init({ lastLocation: eigen?.cfi ?? null, showTextStart: true });
        // Where the book opened is the location the first move is measured from.
        hierCfi = v.lastLocation?.cfi ?? null;
      } catch {
        fout = copy.lezer.nietGeopend;
      } finally {
        laden = false;
      }
      // After loading, so the jump moves this device's reading position like any other step.
      const adres = uitAdres();
      const sprong = adres.sprong ?? teSpringen;
      teSpringen = null;
      if (sprong && !weg) await spring(sprong);
      else if (adres.zoek && !weg && view) void zoek(adres.zoek.vraag, adres.zoek);
    })();
    // An `open` for this book while it is still loading waits for the book.
    const stopOpen = backend.bijOpen((o) => {
      if (o.boek !== data.boek.id) return false;
      if (laden) teSpringen = o;
      else void spring(o);
      return true;
    });
    const breed = matchMedia(BREED);
    const meet = () => (smal = !breed.matches);
    meet();
    breed.addEventListener('change', meet);
    const verborgen = () => {
      if (document.visibilityState === 'hidden') bewaar(true);
    };
    document.addEventListener('visibilitychange', verborgen);
    // Offline the page data may be an old stored copy: the local copy and the queue overrule it.
    herbouw().catch(() => {});
    const stop = backend.opWijziging((nieuw) => {
      sync = nieuw;
      herbouw().catch(() => {});
      // Not in the offline copy: online, the server's list says where the other devices are.
      if (!nieuw.offline) void verversPosities();
    });
    return () => {
      weg = true;
      stop();
      stopOpen();
      document.removeEventListener('visibilitychange', verborgen);
      breed.removeEventListener('change', meet);
      letters.remove();
      bewaar(true);
      flitsWeg?.();
      void zoekLoop?.return();
      view?.close();
    };
  });

  // The offer and the way back are one message (LZ-100), so each button answers all of it.
  // Staying here is a choice: store this place now, so the offer does not come back next time.
  function blijfHier() {
    if (verder) {
      wijsAf();
      onthoud(view?.lastLocation);
      bewaar();
    }
    if (terugCfi) {
      terugCfi = null;
      navigatieKnop?.focus();
    }
  }

  async function gaVerder() {
    const doel = verder;
    wijsAf();
    terugCfi = null;
    if (doel) await view?.goTo(doel.cfi);
  }
</script>

<svelte:head>
  <title>{data.boek.titel} · {copy.title}</title>
</svelte:head>

<svelte:window onkeydown={toets} />

<div class="lezer" class:met-paneel={paneel} class:verstopt>
  <header class="boven" bind:clientHeight={bovenHoogte}>
    <a class="knop" href={backend.bibliotheek}>← {backend.demo ? 'Demo' : copy.lezer.terug}</a>
    <span class="titel">{data.boek.titel}</span>
    <button
      class="knop"
      aria-expanded={zoeken}
      disabled={laden || !!fout}
      bind:this={zoekKnop}
      onclick={() => (zoeken ? sluitZoeken() : openZoeken())}
    >
      {copy.lezer.zoek}
    </button>
    <button class="knop" aria-expanded={weergave} bind:this={weergaveKnop} onclick={openWeergave}>
      {copy.weergave.knop}
    </button>
  </header>

  {#if syncTekst(sync, copy)}
    <p class="sync subtle" role="status">{syncTekst(sync, copy)}</p>
  {/if}

  <!-- One message about the place (LZ-100): another device's offer and the way back share it. -->
  {#if verder || terugCfi}
    <div class="melding leesplek" class:verder class:terug={terugCfi} role="status">
      <p>
        {verder
          ? copy.lezer.verder(verder.apparaat_naam, copy.procent(verder.fractie))
          : copy.lezer.gesprongen}
      </p>
      <div class="acties">
        {#if verder}
          <button class="knop knop-primair" onclick={gaVerder}>{copy.lezer.gaDaarheen}</button>
        {/if}
        {#if terugCfi}
          <button class="knop" class:knop-primair={!verder} bind:this={terugKnop} onclick={gaTerug}>
            {copy.lezer.terugNaarPlek}
          </button>
        {/if}
        <button class="knop" onclick={blijfHier}>{copy.lezer.blijfHier}</button>
      </div>
    </div>
  {/if}

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="boekvlak" bind:this={vlak} onclick={opKlikInVlak}>
    <!-- Small, in the page's own bottom margin: the bars may be away (LZ-39). -->
    <span class="voortgang subtle" aria-live="off">
      {fractie === null ? '' : copy.procent(fractie)}
    </span>
    {#if laden}<p class="subtle midden">{copy.lezer.laden}</p>{/if}
    {#if fout}<p class="melding melding-fout midden" role="alert">{fout}</p>{/if}
  </div>

  {#if toonTrefferbalk && zoekstand}
    <div class="trefferbalk" role="group" aria-label={copy.zoeken.balk}>
      <span class="positie" aria-live="polite">
        {actief === null
          ? copy.zoeken.aantal(zoekstand.treffers.length)
          : copy.zoeken.positie(actief + 1, zoekstand.treffers.length)}
      </span>
      <div class="acties">
        <button class="knop" aria-label={copy.zoeken.vorigeLang} onclick={() => stapTreffer(-1)}>
          {copy.zoeken.vorige}
        </button>
        <button
          class="knop knop-primair"
          aria-label={copy.zoeken.volgendeLang}
          bind:this={volgendeKnop}
          onclick={() => stapTreffer(1)}
        >
          {copy.zoeken.volgende}
        </button>
        <button class="knop" aria-label={copy.zoeken.klaarLang} onclick={klaarMetZoeken}>
          {copy.zoeken.klaar}
        </button>
      </div>
    </div>
  {/if}

  {#if balk || melding}
    <div
      class="markeerbalk"
      class:bovenaan
      class:los={!balk}
      bind:offsetHeight={balkHoogte}
      role="group"
      aria-label={copy.lezer.markeerbalk}
      onpointerdown={() => clearTimeout(verbergen)}
    >
      {#if melding}<p class="melding melding-fout" role="alert">{melding}</p>{/if}
      {#if balk}
        <!-- Plain text only: a model's text never becomes markup in the reader (LZ-5). -->
        {#if ai().opzoeken}
          <div class="opzoek" class:gevuld={opzoek !== null} aria-live="polite">
            {#if opzoek?.status === 'bezig'}
              <p class="opzoek-bezig">{copy.lezer.opzoeken.bezig}</p>
            {:else if opzoek?.status === 'ok'}
              {#each opzoek.regels as regel, i (i)}
                <p class:eerste={i === 0}>{regel}</p>
              {/each}
            {:else if opzoek?.status === 'fout'}
              <p class="melding melding-fout">{opzoek.tekst}</p>
            {/if}
          </div>
        {/if}
        <div class="acties">
          <button class="knop knop-primair" onclick={() => markeer(null)}>
            {copy.lezer.markeer}
          </button>
          {#if !backend.demo}
            <button class="knop" onclick={() => markeer('noot')}>{copy.lezer.noot}</button>
          {/if}
          {#if ai().vraag}
            <button class="knop" onclick={() => markeer('bericht')}>{copy.lezer.vraag}</button>
          {/if}
          {#if ai().opzoeken}
            <button class="knop" disabled={opzoek?.status === 'bezig'} onclick={zoekOp}>
              {copy.lezer.opzoeken.knop}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  <footer
    class="onder acties"
    class:onbereikbaar={smal && (toonTrefferbalk || balk)}
    inert={smal && (toonTrefferbalk || balk)}
    bind:clientHeight={onderHoogte}
  >
    <!-- Vorige and Volgende only on a wide screen: on a phone a tap at the edge turns (LZ-39). -->
    <button class="knop blader" onclick={() => view?.goLeft()}>{copy.lezer.vorige}</button>
    <!-- Inhoud in the bottom bar, not the top bar: there it pushed Weergave to a second line on
         an iPhone, at the cost of the book (LZ-23). Behind the word the heading you are in
         (LZ-71), cut off where it does not fit and left out where only a letter would (LZ-78);
         for a screen reader the name stays Inhoud and the heading is its description, also when
         it is left out: aria-describedby reads a hidden element it points at. -->
    <div class="acties midden-onder">
      <button
        class="knop inhoudknop"
        aria-label={copy.lezer.inhoud}
        aria-describedby={hierKop ? 'hier-kop' : undefined}
        aria-expanded={navigatie}
        disabled={laden || !!fout}
        bind:this={navigatieKnop}
        onclick={openNavigatie}
      >
        <span>{copy.lezer.inhoud}</span>
        {#if hierKop}<span class="hier-ruimte">
            <span class="hier-kop" id="hier-kop">{hierKop}</span>
          </span>{/if}
      </button>
      <button
        class="knop bladwijzer"
        aria-pressed={hierBladwijzers.length > 0}
        disabled={laden || !!fout}
        onclick={wisselBladwijzer}
      >
        {copy.lezer.bladwijzer}
      </button>
    </div>
    <button class="knop blader" onclick={() => view?.goRight()}>{copy.lezer.volgende}</button>
  </footer>

  {#if weergave}
    <Weergave
      {instellingen}
      boek={backend.demo ? undefined : data.boekgegevens}
      boekBezig={boekBijwerken}
      {boekfout}
      onwijzig={wijzigWeergave}
      onwijzigBoek={wijzigBoek}
      onsluit={sluitWeergave}
    />
  {/if}

  {#if navigatie}
    <Navigatie
      items={inhoudItems}
      eigen={!!eigenItems}
      huidig={huidigHoofdstuk}
      {annotaties}
      {bladwijzers}
      {sectieVan}
      bind:tab={navigatieTab}
      bind:filter={navigatieFilter}
      bind:erbij={navigatieErbij}
      plek={plekHier}
      onga={navigeer}
      onweg={haalBladwijzerWeg}
      onsluit={sluitNavigatie}
    />
  {/if}

  {#if zoeken}
    <Zoeken stand={zoekstand} {actief} onzoek={zoek} onga={gaNaarTreffer} onsluit={sluitZoeken} />
  {/if}

  {#if voetnoot}
    <Voetnoot
      soort={voetnoot.soort}
      alineas={voetnoot.alineas}
      {instellingen}
      onga={vanVoetnoot}
      onsluit={sluitVoetnoot}
    />
  {/if}
  <!-- Where foliate's footnote handler lays out a note's section, out of sight (LZ-24). -->
  <div class="voetnoot-bron" aria-hidden="true" inert bind:this={voetnootBron}></div>

  {#if paneel}
    {@render toonPaneel(opCfi(paneel.cfi), paneel.focus, () => (paneel = null), herbouw)}
  {/if}
</div>

<style>
  .lezer {
    /* The panel's share of the screen (LZ-22), read by Paneel.svelte too. */
    --paneel-breedte: 26rem;
    --paneel-hoogte: 55dvh;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto auto minmax(0, 1fr) auto;
    grid-template-areas: 'boven' 'sync' 'leesplek' 'boek' 'onder';
    block-size: 100dvh;
    box-sizing: border-box;
    overflow: hidden;
  }
  .boven {
    grid-area: boven;
  }
  .sync {
    grid-area: sync;
  }
  .leesplek {
    grid-area: leesplek;
  }
  .boekvlak {
    grid-area: boek;
  }
  .onder {
    grid-area: onder;
  }
  /* On a phone (LZ-39) the bars lie over the top and bottom of the book, in its own grid area,
     so showing them does not re-lay the book out. The messages keep a row of their own. Put away, a bar slides off the page and takes no
     taps, but stays in the accessibility tree: keyboard focus on one of its buttons brings it
     back (focus-visible: not the focus a closing sheet hands back after a tap).
     Same breakpoint as BREED in the script. */
  @media not (min-width: 60rem) {
    .lezer {
      grid-template-rows: auto auto minmax(0, 1fr);
      grid-template-areas: 'sync' 'leesplek' 'boek';
    }
    .boven,
    .onder {
      grid-area: boek;
      z-index: 5;
      background: var(--color-bg);
      transition:
        transform 0.15s ease-out,
        opacity 0.15s ease-out;
    }
    .boven {
      align-self: start;
    }
    .onder {
      align-self: end;
    }
    /* With the book squeezed small (320 px, 200% text, a message and the hit bar), a bar can
       stick out of the book's area: the rows with their own actions stay on top of it. */
    .sync,
    .leesplek {
      z-index: 6;
    }
    .sync {
      background: var(--color-bg);
    }
    .verstopt .boven {
      transform: translateY(-100%);
    }
    .verstopt .onder {
      transform: translateY(100%);
    }
    .verstopt :is(.boven, .onder) {
      opacity: 0;
      pointer-events: none;
    }
    .verstopt :is(.boven, .onder):has(:focus-visible) {
      transform: none;
      opacity: 1;
      pointer-events: auto;
    }
    .onder .blader {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .boven,
    .onder {
      transition: none;
    }
  }
  /* With the panel open the book gets the rest of the screen: left of the column on a wide
     screen, above the sheet on a narrow one (there without the page buttons: swiping turns the
     page, and every line of book counts on a phone). Same breakpoint as Paneel.svelte. */
  @media (min-width: 60rem) {
    .lezer.met-paneel {
      padding-inline-end: var(--paneel-breedte);
    }
  }
  @media not (min-width: 60rem) {
    .lezer.met-paneel {
      block-size: calc(100dvh - var(--paneel-hoogte));
    }
    .lezer.met-paneel .onder {
      display: none;
    }
  }
  .boven {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    padding: 0.5rem clamp(0.5rem, 3vw, 1.5rem);
    border-bottom: 1px solid var(--color-line);
  }
  /* One line, cut off with an ellipsis: the title is not an action label, and a wrapped title
     at 200% text would take the book's space on a small phone. The back button keeps its
     width; the title gets what is left. */
  .boven .knop {
    flex: none;
    white-space: nowrap;
  }
  .titel {
    font-family: var(--font-display);
    min-inline-size: 0;
    flex: 1 1 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* On a phone Zoek and Weergave leave the title a letter or two (LZ-25): there it is only for
     screen readers (it is in the tab title too), and the two buttons go to the right. */
  @media not (min-width: 30rem) {
    .titel {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .boven .knop:not(:first-child) {
      margin-inline-start: auto;
    }
    .boven .knop:not(:first-child) ~ .knop {
      margin-inline-start: 0;
    }
  }
  .sync {
    margin: 0;
    font-size: 0.875rem;
    padding: 0.25rem clamp(0.5rem, 3vw, 1.5rem);
    border-bottom: 1px solid var(--color-line);
  }
  /* The text and its buttons on one line where they fit, otherwise the buttons below it. */
  .leesplek {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    margin: 0.5rem clamp(0.5rem, 3vw, 1.5rem);
  }
  .leesplek p {
    margin: 0;
  }
  .boekvlak {
    position: relative;
    flex: 1 1 auto;
    min-block-size: 0;
    background: var(--color-pagina);
  }
  .boekvlak :global(foliate-view) {
    position: absolute;
    inset: 0;
    --overlayer-highlight-opacity: 0.45;
    --overlayer-highlight-blend-mode: multiply;
    /* The dotted line and dot of a mark with a note or thread (LZ-49): the theme's ink. */
    --lezer-inhoud: var(--color-ink);
  }
  /* Multiply makes a highlight vanish on dark paper: there the colour lies over the text. */
  :global([data-thema='donker']) .boekvlak :global(foliate-view) {
    --overlayer-highlight-opacity: 0.35;
    --overlayer-highlight-blend-mode: normal;
  }
  /* In the paginator's bottom margin (48 px), under the column, and never in the way of a tap. */
  .voortgang {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 1;
    block-size: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.75rem;
    pointer-events: none;
  }
  .midden {
    position: absolute;
    inset: 40% 1rem auto;
    text-align: center;
  }
  /* In the paginator's bottom margin, like the hit bar: one row of buttons covers no text
     (LZ-99). MARGE_BREED holds it on a wide screen, the toolbars' reserved space on a phone. */
  .markeerbalk {
    grid-area: boek;
    align-self: end;
    justify-self: center;
    max-inline-size: calc(100% - 1rem);
    box-sizing: border-box;
    padding: 0.375rem;
    background: var(--color-surface);
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    box-shadow: 0 4px 16px var(--color-schaduw);
    z-index: 10;
    /* Scroll the whole bar if it exceeds the book's area. A second scroll area
       inside the bar can clip even a short lookup message at large text sizes (LZ-67). */
    display: flex;
    flex-direction: column;
    max-block-size: 100%;
    overflow-y: auto;
  }
  .markeerbalk.bovenaan {
    align-self: start;
  }
  /* On a phone a band across the page in the footer's place; a message without a selection
     stays above the footer, whose buttons are in use then. */
  @media not (min-width: 60rem) {
    .markeerbalk {
      justify-self: stretch;
      max-inline-size: none;
      border-width: 1px 0 0;
      border-radius: 0;
    }
    .markeerbalk.bovenaan {
      border-width: 0 0 1px;
    }
    .markeerbalk.los {
      margin-block-end: 4.5rem;
      max-block-size: calc(100% - 4.5rem);
    }
    .markeerbalk .acties {
      justify-content: center;
      gap: 0.375rem;
    }
    .markeerbalk .knop {
      padding-inline: 0.6rem;
    }
  }
  .markeerbalk > * {
    flex: none;
  }
  .markeerbalk .melding {
    margin: 0 0 0.5rem;
  }
  @media (max-width: 20rem) {
    .markeerbalk .acties {
      gap: 0.25rem;
    }
    .markeerbalk .knop {
      padding: 0.125rem 0.25rem;
    }
    .opzoek .melding {
      padding: 0.5rem;
    }
  }
  .markeerbalk > .opzoek {
    max-inline-size: 30rem;
  }
  .markeerbalk > .opzoek.gevuld {
    margin-block-end: 0.5rem;
  }
  .opzoek p {
    margin: 0 0 0.25rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .opzoek p:last-child {
    margin-block-end: 0;
  }
  .opzoek .eerste {
    font-weight: 600;
  }
  .opzoek-bezig {
    color: var(--color-ink-soft);
  }
  /* Laid out (an iframe must be, to load) but never seen or reached. */
  .voetnoot-bron {
    position: fixed;
    inset-block-start: 0;
    inset-inline-start: -200vw;
    inline-size: 30rem;
    block-size: 30rem;
    visibility: hidden;
    pointer-events: none;
    overflow: hidden;
  }
  .midden-onder {
    flex: 1 1 auto;
    justify-content: center;
    gap: 0.5rem 0.75rem;
  }
  /* The heading counts for nothing in the button's own width (inline-size 0, then grows into
     what is left). So the bar wraps the same on every page: if a long heading made it higher,
     the margins of the book would change and turning a page would lay the book out again. The
     space before the heading is an indent within it: a gap would make the button wider on pages
     with a heading, and push Bladwijzer to a second line (LZ-76). */
  .inhoudknop {
    flex: 1 1 auto;
    max-inline-size: 24rem;
  }
  .hier-ruimte {
    container-type: inline-size;
    flex: 1 1 0;
    inline-size: 0;
    min-inline-size: 0;
  }
  .hier-kop {
    display: block;
    text-indent: 0.6rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: start;
    color: var(--color-ink-soft);
  }
  /* Less than the indent, three letters (two of the widest) and the whole ellipsis: only Inhoud
     (LZ-78). */
  @container (inline-size < 3.5rem) {
    .hier-kop {
      display: none;
    }
  }
  /* Pressed: a bookmark lies on this page. Filled, so it reads without colour too. */
  .bladwijzer[aria-pressed='true'] {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-op-primair);
  }
  /* The hit bar uses the paginator's existing bottom margin. It shares the phone's footer
     slot and wraps compactly within the space reserved for the phone toolbars. */
  .trefferbalk {
    grid-area: boek;
    align-self: end;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    /* Room above and below the buttons; wide, MARGE_BREED holds the bar with this padding. */
    padding: 0.375rem clamp(0.5rem, 3vw, 1.5rem);
    background: var(--color-bg);
    border-top: 1px solid var(--color-line);
    z-index: 5;
  }
  .onder.onbereikbaar {
    visibility: hidden;
  }
  .positie {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .trefferbalk .knop {
    padding: 0.125em 0.4em;
  }
  @media not (min-width: 60rem) {
    .trefferbalk,
    .trefferbalk .acties {
      gap: 0.125rem 0.25rem;
    }
  }
  .onder {
    justify-content: space-between;
    padding: 0.5rem clamp(0.5rem, 3vw, 1.5rem);
    border-top: 1px solid var(--color-line);
  }
  /* On a phone only Inhoud and Bladwijzer are left: one line, in the middle. Whole buttons wrap
     at 200% text. */
  @media not (min-width: 60rem) {
    .onder {
      justify-content: center;
    }
  }
</style>
