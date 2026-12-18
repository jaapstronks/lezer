// Annotations and their threads (docs/reference/datamodel.md § annotaties, berichten; api.md
// § Annotatie maken). An agent marks on a quote: the server finds it in the stored section text,
// then in the section document of the EPUB itself, and computes the CFI there with the same
// code the reader uses (anker.ts, foliate's epubcfi.js).
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { actueleTaal, fouten } from './taal.ts';
import {
  documentSleutel,
  gevondenTot,
  posities,
  vouw,
  vouwMetKaart,
  type Citaat,
  type Gevouwen,
} from '../anker.ts';
import { heeftOpenVraag } from '../draad.ts';
import { GRENZEN } from '../grenzen.ts';
import { isKleur, STANDAARD_KLEUR, type Kleur } from '../kleuren.ts';
import { compare, fromRange, joinIndir } from '../vendor/foliate-js/epubcfi.js';
import type { Houder } from './auth.ts';
import { boekBestand, vereisBoek } from './boeken.ts';
import { config } from './config.ts';
import { db, nu, transactie, volgendeSeq } from './db.ts';
import { sectieDocument } from './epub.ts';
import { ApiFout, ongeldig } from './http.ts';
import { ingesteldVraagmodel } from './vraag/instelling.ts';
import { wekWerker } from './vraag/wekker.ts';

export type Soort = 'vraag' | 'antwoord' | 'reactie' | 'fout';

export interface Bericht {
  id: string;
  annotatie_id: string;
  soort: Soort;
  auteur: string;
  tekst: string;
  /** Order in the thread. */
  volgnr: number;
  /** For an `antwoord` of a task and a `fout`: the question (and its task) it is about. */
  vraag_id: string | null;
  gemaakt_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

export interface Annotatie {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  citaat: { exact: string; voor: string; na: string };
  kleur: Kleur;
  noot: string | null;
  auteur: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

export interface AnnotatieMetDraad extends Annotatie {
  berichten: Bericht[];
  /** A `vraag` in the thread still has no `antwoord` (`draad.ts`, LZ-15). */
  open_vraag: boolean;
}

interface AnnotatieRij {
  id: string;
  boek_id: string;
  sectie_idx: number;
  cfi: string;
  citaat_exact: string;
  citaat_voor: string;
  citaat_na: string;
  kleur: Kleur;
  noot: string | null;
  auteur: string;
  gemaakt_op: string;
  bijgewerkt_op: string;
  verwijderd_op: string | null;
  seq: number;
}

const KOLOMMEN = `id, boek_id, sectie_idx, cfi, citaat_exact, citaat_voor, citaat_na, kleur, noot,
  auteur, gemaakt_op, bijgewerkt_op, verwijderd_op, seq`;
/** Every column of a message, as the API and sync give it. */
export const BERICHT_KOLOMMEN = `id, annotatie_id, soort, auteur, tekst, volgnr, vraag_id, gemaakt_op,
  bijgewerkt_op, verwijderd_op, seq`;

const naarApi = (r: AnnotatieRij): Annotatie => ({
  id: r.id,
  boek_id: r.boek_id,
  sectie_idx: r.sectie_idx,
  cfi: r.cfi,
  citaat: { exact: r.citaat_exact, voor: r.citaat_voor, na: r.citaat_na },
  kleur: r.kleur,
  noot: r.noot,
  auteur: r.auteur,
  gemaakt_op: r.gemaakt_op,
  bijgewerkt_op: r.bijgewerkt_op,
  verwijderd_op: r.verwijderd_op,
  seq: r.seq,
});

const bericht = (r: Bericht): Bericht => ({ ...r });

/** `jaap` for a paired device, `agent:<naam>` for an agent, `agent:vraag` for a task. */
export function auteurVan(houder: Houder): string {
  return houder.soort === 'apparaat' ? 'jaap' : `agent:${houder.naam}`;
}

/**
 * The clock a write is judged and stored with. Only a paired device brings its own (its offline
 * queue replays writes made earlier), and never one ahead of the server: a stored clock in the
 * future refuses every later write that carries an honest one (409 verouderd), which on an
 * agent's annotation would take it out of the reader's hands. An agent always writes on the
 * server's clock; a `bijgewerkt_op` it sends is ignored.
 */
export function klokVan(houder: Houder, bijgewerkt: string | undefined): string | undefined {
  if (houder.soort !== 'apparaat' || !bijgewerkt) return undefined;
  const tijd = nu();
  return Date.parse(bijgewerkt) > Date.parse(tijd) ? tijd : bijgewerkt;
}

// ---------------------------------------------------------------------------------------------
// Input

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIJD = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

type Object_ = Record<string, unknown>;

function isObject(waarde: unknown): waarde is Object_ {
  return typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);
}

function tekstVeld(
  bron: Object_,
  veld: string,
  max: number,
  fout: Record<string, string>,
  naam = veld,
): string | undefined {
  const waarde = bron[veld];
  if (waarde === undefined) return undefined;
  if (typeof waarde !== 'string') fout[naam] = 'tekst';
  else if (waarde.length > max) fout[naam] = `max ${max} tekens`;
  else return waarde;
  return undefined;
}

function idVeld(bron: Object_, fout: Record<string, string>): string | undefined {
  const id = bron.id;
  if (id === undefined) return undefined;
  if (typeof id !== 'string' || !UUID.test(id)) {
    fout.id = 'uuid in kleine letters';
    return undefined;
  }
  return id;
}

/** An ISO 8601 UTC time as the API writes it; normalised to milliseconds. */
export function tijdVeld(
  waarde: unknown,
  veld: string,
  fout: Record<string, string>,
): string | undefined {
  if (waarde === undefined || waarde === null || waarde === '') return undefined;
  if (typeof waarde !== 'string' || !TIJD.test(waarde) || Number.isNaN(Date.parse(waarde))) {
    fout[veld] = 'ISO 8601 in UTC, bijvoorbeeld 2026-11-30T20:15:00.000Z';
    return undefined;
  }
  return new Date(waarde).toISOString();
}

export interface NieuweAnnotatie {
  id?: string | undefined;
  boek: string;
  sectie?: number | undefined;
  citaat: Citaat;
  cfi?: string | undefined;
  kleur: Kleur;
  noot: string | null;
  bijgewerkt_op?: string | undefined;
}

export function leesNieuweAnnotatie(body: unknown): NieuweAnnotatie {
  if (!isObject(body)) throw ongeldig({ body: 'JSON-object' });
  const fout: Record<string, string> = {};
  const id = idVeld(body, fout);
  const boek = body.boek;
  if (typeof boek !== 'string' || !UUID.test(boek)) fout.boek = 'uuid van een boek';
  let sectie: number | undefined;
  if (body.sectie !== undefined && body.sectie !== null) {
    if (!Number.isSafeInteger(body.sectie) || (body.sectie as number) < 0)
      fout.sectie = 'geheel getal van 0 of meer';
    else sectie = body.sectie as number;
  }
  let citaat: Citaat = { exact: '' };
  if (!isObject(body.citaat)) fout.citaat = 'object met exact (en optioneel voor, na)';
  else {
    const exact = tekstVeld(body.citaat, 'exact', GRENZEN.citaatTekens, fout, 'citaat.exact');
    if (exact === undefined && !fout['citaat.exact']) fout['citaat.exact'] = 'verplicht';
    const voor = tekstVeld(body.citaat, 'voor', GRENZEN.contextTekens, fout, 'citaat.voor');
    const na = tekstVeld(body.citaat, 'na', GRENZEN.contextTekens, fout, 'citaat.na');
    citaat = { exact: exact ?? '', voor, na };
  }
  const cfi = tekstVeld(body, 'cfi', GRENZEN.cfiTekens, fout);
  const kleur = body.kleur ?? STANDAARD_KLEUR;
  if (!isKleur(kleur)) fout.kleur = 'een van geel, groen, blauw, roze, paars';
  const noot =
    body.noot === null ? undefined : tekstVeld(body, 'noot', GRENZEN.notitieTekens, fout);
  const bijgewerkt = tijdVeld(body.bijgewerkt_op, 'bijgewerkt_op', fout);
  if (Object.keys(fout).length) throw ongeldig(fout);
  if (!vouw(citaat.exact))
    throw new ApiFout('ongeldig', fouten.citaatLeeg, { velden: { 'citaat.exact': 'leeg' } });
  return {
    id,
    boek: boek as string,
    sectie,
    citaat,
    cfi,
    kleur: kleur as Kleur,
    noot: noot?.trim() ? noot : null,
    bijgewerkt_op: bijgewerkt,
  };
}

// ---------------------------------------------------------------------------------------------
// Anchoring

interface Treffer {
  idx: number;
  /** Position of the quote's key in the section key. */
  plek: number;
  tekst: string;
  /** The section's position map, built only when a hit needs it. */
  kaart: () => Gevouwen;
}

const plat = (tekst: string) => tekst.replace(/\s+/g, ' ');

/** Up to `n` characters of readable text before and after a hit, whitespace collapsed. */
function contextVan(
  t: Treffer,
  lengte: number,
  n: number,
): { exact: string; voor: string; na: string } {
  const kaart = t.kaart();
  const begin = kaart.begin[t.plek]!;
  const eind = kaart.eind[t.plek + lengte - 1]!;
  return {
    exact: plat(t.tekst.slice(begin, eind)),
    voor: plat(t.tekst.slice(Math.max(0, begin - n * 2), begin))
      .slice(-n)
      .trimStart(),
    na: plat(t.tekst.slice(eind, eind + n * 2))
      .slice(0, n)
      .trimEnd(),
  };
}

// The last section documents opened, with their key: an agent usually marks several quotes in
// one chapter, and the reader's CFI among several hits is compared hit by hit.
type Sectiedocument = { doc: Document; d: ReturnType<typeof documentSleutel> };
const documenten = new Map<string, Promise<Sectiedocument>>();
const DOCUMENTEN_MAX = 2;

function documentVan(boekId: string, idx: number): Promise<Sectiedocument> {
  const sleutel = `${boekId}:${idx}`;
  let uit = documenten.get(sleutel);
  if (!uit) {
    uit = readFile(boekBestand(boekId).pad)
      .then((bytes) => sectieDocument(bytes, idx))
      .then((doc) => ({ doc, d: documentSleutel(doc) }));
    uit.catch(() => documenten.delete(sleutel));
    documenten.set(sleutel, uit);
    while (documenten.size > DOCUMENTEN_MAX) documenten.delete(documenten.keys().next().value!);
  }
  return uit;
}

/** The CFI of a hit, computed in the section document itself. */
async function cfiVan(
  boekId: string,
  cfiBasis: string,
  t: Treffer,
  citaat: Citaat,
): Promise<string> {
  const { doc, d } = await documentVan(boekId, t.idx);
  const exact = vouw(citaat.exact);
  let plek = t.plek;
  // The stored text and the document give the same key by construction (one parse, one fold).
  // Should a combining mark straddle two text nodes, find the hit again in the document's own key.
  if (d.sleutel.slice(plek, plek + exact.length) !== exact) {
    const hier = posities(d.sleutel, exact, 2);
    const voor = vouw(citaat.voor ?? '');
    const na = vouw(citaat.na ?? '');
    const smal =
      hier.length > 1
        ? posities(d.sleutel, voor + exact + na, 2).map((p) => p + voor.length)
        : hier;
    if (smal.length !== 1) throw new Error('quote key differs between stored text and document');
    plek = smal[0]!;
  }
  const laatste = plek + exact.length - 1;
  const range = doc.createRange();
  range.setStart(d.knoop[plek]!, d.begin[plek]!);
  range.setEnd(d.knoop[laatste]!, d.eind[laatste]!);
  return joinIndir(cfiBasis, fromRange(range));
}

interface Verankerd {
  idx: number;
  cfi: string;
  /** The quote as the book has it (typographic quotes and all), whitespace collapsed. */
  exact: string;
  voor: string;
  na: string;
}

/** A section's stored text with its key, and the position map when a hit asks for it. */
interface Sectietekst {
  idx: number;
  cfi_basis: string;
  lineair: number;
  tekst: string;
  sleutel: string;
  kaart: () => Gevouwen;
}

/**
 * The folded text of a book, or of one section: what veranker searches. Folding the whole book
 * is cheap; the position map (per character) is built only for sections with a hit, once. A
 * caller with many quotes (LZ-70) folds once and passes it along.
 */
export function boektekst(boekId: string, sectie?: number): Sectietekst[] {
  const rijen = db()
    .prepare(
      `SELECT idx, cfi_basis, lineair, tekst FROM secties
       WHERE boek_id = ? AND (? IS NULL OR idx = ?) ORDER BY idx`,
    )
    .all(boekId, sectie ?? null, sectie ?? null) as Pick<
    Sectietekst,
    'idx' | 'cfi_basis' | 'lineair' | 'tekst'
  >[];
  return rijen.map((r) => {
    let kaart: Gevouwen | undefined;
    return { ...r, sleutel: vouw(r.tekst), kaart: () => (kaart ??= vouwMetKaart(r.tekst)) };
  });
}

/**
 * Finds the quote: in section `sectie`, or in every linear section. One hit, or the reader's
 * CFI among several, anchors; otherwise citaat_dubbel, citaat_niet_gevonden or
 * citaat_over_secties. The server never guesses.
 */
export async function veranker(
  invoer: Pick<NieuweAnnotatie, 'boek' | 'sectie' | 'citaat' | 'cfi'>,
  tekst?: Sectietekst[],
): Promise<Verankerd> {
  const boek = vereisBoek(invoer.boek);
  if (invoer.sectie !== undefined && invoer.sectie >= boek.secties)
    throw new ApiFout('niet_gevonden', fouten.sectieNietGevonden(boek.secties));
  const gevouwen = (tekst ?? boektekst(boek.id, invoer.sectie)).filter((r) =>
    invoer.sectie === undefined ? r.lineair === 1 : r.idx === invoer.sectie,
  );
  const exact = vouw(invoer.citaat.exact);
  const voor = vouw(invoer.citaat.voor ?? '');
  const na = vouw(invoer.citaat.na ?? '');
  // Hits of `naald` in book order, counted to one past the ceiling (LZ-10); the quote starts
  // `verschuif` key characters into each.
  const zoek = (naald: string, verschuif: number): Treffer[] => {
    const uit: Treffer[] = [];
    for (const r of gevouwen) {
      if (uit.length > GRENZEN.trefferPlafond) break;
      for (const plek of posities(r.sleutel, naald, GRENZEN.trefferPlafond + 1 - uit.length))
        uit.push({
          idx: r.idx,
          plek: plek + verschuif,
          tekst: r.tekst,
          kaart: r.kaart,
        });
    }
    return uit;
  };
  let treffers = zoek(exact, 0);

  if (!treffers.length) {
    const sleutels = gevouwen.map((r) => r.sleutel);
    for (let i = 0; i + 1 < gevouwen.length; i++) {
      if (gevouwen[i + 1]!.idx !== gevouwen[i]!.idx + 1) continue;
      if ((sleutels[i]! + sleutels[i + 1]!).includes(exact))
        throw new ApiFout('citaat_over_secties', fouten.citaatOverSecties, {
          secties: [gevouwen[i]!.idx, gevouwen[i + 1]!.idx],
        });
    }
    const tot = gevondenTot(sleutels, invoer.citaat.exact);
    throw new ApiFout('citaat_niet_gevonden', fouten.citaatNietGevonden(tot), {
      gevonden_tot: tot,
    });
  }

  // voor/na narrow over the whole book, not only the hits counted so far: a hit fits its context
  // exactly when voor, the quote and na stand there in a row (pastContext), so that is one search.
  let contextPastNergens = false;
  if (treffers.length > 1 && (voor || na)) {
    const smal = zoek(voor + exact + na, voor.length);
    if (smal.length) treffers = smal;
    else contextPastNergens = true;
  }

  const basis = new Map(gevouwen.map((r) => [r.idx, r.cfi_basis]));
  const uit = async (t: Treffer, cfi?: string): Promise<Verankerd> => ({
    idx: t.idx,
    cfi: cfi ?? (await cfiVan(boek.id, basis.get(t.idx)!, t, invoer.citaat)),
    ...contextVan(t, exact.length, GRENZEN.contextOpslagTekens),
  });

  if (treffers.length === 1) return uit(treffers[0]!);

  // Several: the reader knows which one it was, if its CFI is one of them. Computed in the
  // same way, so equal strings; a CFI that matches none is never stored.
  if (invoer.cfi && treffers.length <= GRENZEN.dubbelMetCfi) {
    for (const t of treffers) {
      const cfi = await cfiVan(boek.id, basis.get(t.idx)!, t, invoer.citaat);
      if (cfi === invoer.cfi) return uit(t, cfi);
    }
  }
  const afgekapt = treffers.length > GRENZEN.trefferPlafond;
  const aantal = Math.min(treffers.length, GRENZEN.trefferPlafond);
  throw new ApiFout(
    'citaat_dubbel',
    contextPastNergens
      ? fouten.citaatDubbelContext(aantal, afgekapt)
      : fouten.citaatDubbel(aantal, afgekapt),
    {
      aantal,
      ...(afgekapt && { afgekapt }),
      kandidaten: treffers.slice(0, GRENZEN.kandidaten).map((t) => {
        const { voor, na } = contextVan(t, exact.length, GRENZEN.contextOpslagTekens);
        return { sectie: t.idx, voor, na };
      }),
    },
  );
}

// ---------------------------------------------------------------------------------------------
// Reading

function annotatieRij(id: string, d: DatabaseSync = db()): AnnotatieRij | undefined {
  return d.prepare(`SELECT ${KOLOMMEN} FROM annotaties WHERE id = ?`).get(id) as
    AnnotatieRij | undefined;
}

export function levendeAnnotatie(id: string, d: DatabaseSync = db()): AnnotatieRij {
  const rij = annotatieRij(id, d);
  if (!rij || rij.verwijderd_op !== null)
    throw new ApiFout('niet_gevonden', fouten.annotatieNietGevonden);
  return rij;
}

function draadVan(annotatieIds: string[]): Map<string, Bericht[]> {
  const uit = new Map<string, Bericht[]>(annotatieIds.map((id) => [id, []]));
  if (!annotatieIds.length) return uit;
  const rijen = db()
    .prepare(
      `SELECT ${BERICHT_KOLOMMEN} FROM berichten
       WHERE annotatie_id IN (SELECT value FROM json_each(?)) AND verwijderd_op IS NULL
       ORDER BY volgnr`,
    )
    .all(JSON.stringify(annotatieIds)) as unknown as Bericht[];
  for (const r of rijen) uit.get(r.annotatie_id)?.push(bericht(r));
  return uit;
}

const metDraad = (a: Annotatie, berichten: Bericht[]): AnnotatieMetDraad => ({
  ...a,
  berichten,
  open_vraag: heeftOpenVraag(berichten),
});

/** The live annotations of a book, in reading order, each with its thread. */
export function annotatiesVan(boekId: string, sectie?: number): AnnotatieMetDraad[] {
  vereisBoek(boekId);
  const rijen = db()
    .prepare(
      `SELECT ${KOLOMMEN} FROM annotaties
       WHERE boek_id = ? AND verwijderd_op IS NULL AND (? IS NULL OR sectie_idx = ?)`,
    )
    .all(boekId, sectie ?? null, sectie ?? null) as unknown as AnnotatieRij[];
  rijen.sort(
    (a, b) => a.sectie_idx - b.sectie_idx || compare(a.cfi, b.cfi) || a.id.localeCompare(b.id),
  );
  const draden = draadVan(rijen.map((r) => r.id));
  return rijen.map((r) => metDraad(naarApi(r), draden.get(r.id)!));
}

export function annotatieMetDraad(id: string): AnnotatieMetDraad {
  const rij = annotatieRij(id);
  if (!rij) throw new ApiFout('niet_gevonden', fouten.annotatieNietGevonden);
  return metDraad(naarApi(rij), draadVan([id]).get(id)!);
}

// ---------------------------------------------------------------------------------------------
// Writing

export async function maakAnnotatie(
  houder: Houder,
  invoer: NieuweAnnotatie,
): Promise<{ annotatie: AnnotatieMetDraad; nieuw: boolean }> {
  // The same id again (a retry after a timeout, the offline queue): the existing one, untouched.
  // Only in the same book: an id is no way to fetch an annotation from another one.
  const zelfde = (d?: DatabaseSync): boolean => {
    const rij = invoer.id ? annotatieRij(invoer.id, d) : undefined;
    if (rij && rij.boek_id !== invoer.boek)
      throw new ApiFout('ongeldig', fouten.idBezet, { velden: { id: 'bezet' } });
    return rij !== undefined;
  };
  if (zelfde()) return { annotatie: annotatieMetDraad(invoer.id!), nieuw: false };
  const plek = await veranker(invoer);
  const auteur = auteurVan(houder);
  const klok = klokVan(houder, invoer.bijgewerkt_op);
  const [id, nieuw] = transactie((d): [string, boolean] => {
    if (zelfde(d)) return [invoer.id!, false];
    const bestaand = d
      .prepare(
        'SELECT id FROM annotaties WHERE boek_id = ? AND cfi = ? AND auteur = ? AND verwijderd_op IS NULL',
      )
      .get(invoer.boek, plek.cfi, auteur) as { id: string } | undefined;
    if (bestaand) return [bestaand.id, false];
    const id = invoer.id ?? randomUUID();
    const tijd = nu();
    d.prepare(
      `INSERT INTO annotaties (${KOLOMMEN}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    ).run(
      id,
      invoer.boek,
      plek.idx,
      plek.cfi,
      plek.exact,
      plek.voor,
      plek.na,
      invoer.kleur,
      invoer.noot,
      auteur,
      tijd,
      klok ?? tijd,
      volgendeSeq(d),
    );
    return [id, true];
  });
  return { annotatie: annotatieMetDraad(id), nieuw };
}

/** Last writer wins per row: a write with an older clock than the stored one is refused. */
function controleerKlok(rij: AnnotatieRij, bijgewerkt: string | undefined): void {
  if (bijgewerkt && Date.parse(bijgewerkt) < Date.parse(rij.bijgewerkt_op))
    throw new ApiFout('verouderd', fouten.verouderd, { huidig: annotatieMetDraad(rij.id) });
}

function controleerEigenaar(houder: Houder, rij: AnnotatieRij): void {
  if (houder.soort !== 'apparaat' && rij.auteur !== auteurVan(houder))
    throw new ApiFout('niet_toegestaan', fouten.nietJouwAnnotatie);
}

export function leesWijziging(body: unknown): {
  kleur?: Kleur;
  noot?: string | null;
  bijgewerkt_op?: string;
} {
  if (!isObject(body)) throw ongeldig({ body: 'JSON-object' });
  const fout: Record<string, string> = {};
  const uit: { kleur?: Kleur; noot?: string | null; bijgewerkt_op?: string } = {};
  if (body.kleur !== undefined) {
    if (isKleur(body.kleur)) uit.kleur = body.kleur;
    else fout.kleur = 'een van geel, groen, blauw, roze, paars';
  }
  if (body.noot === null) uit.noot = null;
  else {
    const noot = tekstVeld(body, 'noot', GRENZEN.notitieTekens, fout);
    if (noot !== undefined) uit.noot = noot.trim() ? noot : null;
  }
  const tijd = tijdVeld(body.bijgewerkt_op, 'bijgewerkt_op', fout);
  if (tijd) uit.bijgewerkt_op = tijd;
  if (uit.kleur === undefined && uit.noot === undefined && !fout.kleur && !fout.noot)
    fout.body = 'kleur of noot';
  if (Object.keys(fout).length) throw ongeldig(fout);
  return uit;
}

export function wijzigAnnotatie(
  houder: Houder,
  id: string,
  wijziging: ReturnType<typeof leesWijziging>,
): AnnotatieMetDraad {
  transactie((d) => {
    const rij = levendeAnnotatie(id, d);
    controleerEigenaar(houder, rij);
    const klok = klokVan(houder, wijziging.bijgewerkt_op);
    controleerKlok(rij, klok);
    d.prepare(
      'UPDATE annotaties SET kleur = ?, noot = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?',
    ).run(
      wijziging.kleur ?? rij.kleur,
      wijziging.noot === undefined ? rij.noot : wijziging.noot,
      klok ?? nu(),
      volgendeSeq(d),
      id,
    );
  });
  return annotatieMetDraad(id);
}

/** A tombstone for the annotation and every message in its thread, each with its own seq. */
export function verwijderAnnotatie(houder: Houder, id: string, bijgewerkt?: string): void {
  transactie((d) => {
    const rij = levendeAnnotatie(id, d);
    controleerEigenaar(houder, rij);
    const klok = klokVan(houder, bijgewerkt);
    controleerKlok(rij, klok);
    const tijd = nu();
    d.prepare(
      'UPDATE annotaties SET verwijderd_op = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?',
    ).run(tijd, klok ?? tijd, volgendeSeq(d), id);
    const draad = d
      .prepare('SELECT id FROM berichten WHERE annotatie_id = ? AND verwijderd_op IS NULL')
      .all(id) as { id: string }[];
    const zet = d.prepare(
      'UPDATE berichten SET verwijderd_op = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?',
    );
    for (const b of draad) zet.run(tijd, tijd, volgendeSeq(d), b.id);
  });
}

export interface NieuwBericht {
  id?: string | undefined;
  soort?: Soort | undefined;
  tekst: string;
}

export function leesNieuwBericht(body: unknown): NieuwBericht {
  if (!isObject(body)) throw ongeldig({ body: 'JSON-object' });
  const fout: Record<string, string> = {};
  const id = idVeld(body, fout);
  const soort = body.soort;
  if (soort !== undefined && soort !== 'vraag' && soort !== 'antwoord' && soort !== 'reactie')
    fout.soort = 'vraag, antwoord of reactie';
  const tekst = tekstVeld(body, 'tekst', GRENZEN.notitieTekens, fout);
  if (tekst === undefined && !fout.tekst) fout.tekst = 'verplicht';
  else if (tekst !== undefined && !tekst.trim()) fout.tekst = 'leeg';
  if (Object.keys(fout).length) throw ongeldig(fout);
  return { id, soort: soort as Soort | undefined, tekst: tekst! };
}

/**
 * Which kind this message becomes. The reader asks (`vraag`, which starts a task, LZ-6) and
 * reacts; an agent answers when the thread has an open question and reacts otherwise; the task
 * of a question only answers.
 */
function soortVoor(houder: Houder, gevraagd: Soort | undefined, open: boolean): Soort {
  if (houder.soort === 'taak') {
    if (gevraagd === 'vraag')
      throw new ApiFout('niet_toegestaan', fouten.soortNietToegestaan('vraag'));
    return 'antwoord';
  }
  if (houder.soort === 'apparaat') {
    if (gevraagd === 'antwoord')
      throw new ApiFout('niet_toegestaan', fouten.soortNietToegestaan('antwoord'));
    return gevraagd ?? 'reactie';
  }
  if (gevraagd === 'vraag')
    throw new ApiFout('niet_toegestaan', fouten.soortNietToegestaan('vraag'));
  if (gevraagd === 'reactie') return 'reactie';
  return open ? 'antwoord' : 'reactie';
}

/** One message row; the caller holds the transaction and has checked who may write it. */
export function voegBerichtIn(
  d: DatabaseSync,
  b: Pick<Bericht, 'id' | 'annotatie_id' | 'soort' | 'auteur' | 'tekst' | 'vraag_id'>,
): void {
  const tijd = nu();
  const seq = volgendeSeq(d);
  d.prepare(
    `INSERT INTO berichten (${BERICHT_KOLOMMEN}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(b.id, b.annotatie_id, b.soort, b.auteur, b.tekst, seq, b.vraag_id, tijd, tijd, seq);
}

export function plaatsBericht(
  houder: Houder,
  annotatieId: string,
  invoer: NieuwBericht,
): { bericht: Bericht; nieuw: boolean } {
  let vraag = false;
  const [id, nieuw] = transactie((d): [string, boolean] => {
    if (invoer.id) {
      const bestaand = d
        .prepare('SELECT annotatie_id FROM berichten WHERE id = ?')
        .get(invoer.id) as { annotatie_id: string } | undefined;
      if (bestaand) {
        if (bestaand.annotatie_id !== annotatieId)
          throw new ApiFout('ongeldig', fouten.idBezet, { velden: { id: 'bezet' } });
        return [invoer.id, false];
      }
    }
    const annotatie = levendeAnnotatie(annotatieId, d);
    const draad = d
      .prepare(
        'SELECT id, soort, vraag_id FROM berichten WHERE annotatie_id = ? AND verwijderd_op IS NULL ORDER BY volgnr',
      )
      .all(annotatieId) as Pick<Bericht, 'id' | 'soort' | 'vraag_id'>[];
    const gevraagd = soortVoor(houder, invoer.soort, heeftOpenVraag(draad));
    // Older (possibly offline) clients can still send a question. Save its text as a note
    // without making a task; the canonical response replaces the client's queued message.
    const soort = gevraagd === 'vraag' && !config().modellen.vraag ? 'reactie' : gevraagd;
    // A task answers its own question, at most GRENZEN.taakBerichten times (agent-tools.md
    // § Vraagflow); a retry with the same id came back above and does not count.
    if (houder.soort === 'taak') {
      const telling = d
        .prepare(
          "UPDATE vraagtaken SET antwoorden = antwoorden + 1 WHERE id = ? AND status = 'bezig' AND antwoorden < ? RETURNING antwoorden",
        )
        .get(houder.id, GRENZEN.taakBerichten);
      if (!telling)
        throw new ApiFout('niet_toegestaan', fouten.taakTeVeelBerichten(GRENZEN.taakBerichten));
    }
    const id = invoer.id ?? randomUUID();
    voegBerichtIn(d, {
      id,
      annotatie_id: annotatieId,
      soort,
      auteur: auteurVan(houder),
      tekst: invoer.tekst,
      vraag_id: houder.soort === 'taak' ? houder.id : null,
    });
    // A question starts a task in the same transaction: no question without its task.
    if (soort === 'vraag') {
      d.prepare(
        `INSERT INTO vraagtaken (id, annotatie_id, boek_id, status, gemaakt_op, model, taal, volgnr)
         VALUES (?, ?, ?, 'wachtend', ?, ?, ?, (SELECT COALESCE(MAX(volgnr), 0) + 1 FROM vraagtaken))`,
      ).run(id, annotatieId, annotatie.boek_id, nu(), ingesteldVraagmodel(d), actueleTaal());
      vraag = true;
    }
    return [id, true];
  });
  if (vraag) wekWerker();
  const rij = db()
    .prepare(`SELECT ${BERICHT_KOLOMMEN} FROM berichten WHERE id = ?`)
    .get(id) as unknown as Bericht;
  return { bericht: bericht(rij), nieuw };
}
