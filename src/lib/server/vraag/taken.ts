// The table side of the question flow (docs/reference/agent-tools.md § Vraagflow, datamodel.md
// § vraagtaken). A task is made with its question (annotaties.ts plaatsBericht); the worker takes
// the oldest waiting one, gives it a token that is valid while it runs, and closes it: `klaar`
// when an answer to it stands in the thread, otherwise `fout` with a message in the thread that
// says so in plain words. Synchronous on purpose, like every write here: nothing interleaves.
import { randomBytes, randomUUID } from 'node:crypto';
import { actueleTaal, fouten } from '../taal.ts';
import { teksten, type Taal } from '../../../i18n/taal.ts';
import { posities, vouw, vouwMetKaart } from '../../anker.ts';
import { GRENZEN } from '../../grenzen.ts';
import type { Vraagmodel } from '../../vraagmodel.ts';
import { levendeAnnotatie, voegBerichtIn, type Bericht } from '../annotaties.ts';
import { hex } from '../auth.ts';
import { config } from '../config.ts';
import { db, nu, transactie, volgendeSeq } from '../db.ts';
import { ApiFout } from '../http.ts';

export type Status = 'wachtend' | 'bezig' | 'klaar' | 'fout';
export type Reden =
  | 'timeout'
  | 'geen_antwoord'
  | 'start_mislukt'
  | 'onderbroken'
  | 'verwijderd'
  | 'uitgeschakeld'
  | 'model_onbeschikbaar';

export interface Taak {
  id: string;
  annotatie_id: string;
  boek_id: string;
  status: Status;
  model: Vraagmodel;
  taal: Taal;
  pogingen: number;
  antwoorden: number;
  reden: Reden | null;
  gemaakt_op: string;
  gestart_op: string | null;
  klaar_op: string | null;
}

const KOLOMMEN = `id, annotatie_id, boek_id, status, model, taal, pogingen, antwoorden, reden, gemaakt_op,
  gestart_op, klaar_op`;

export function taak(id: string): Taak | undefined {
  return db().prepare(`SELECT ${KOLOMMEN} FROM vraagtaken WHERE id = ?`).get(id) as
    Taak | undefined;
}

const levend = (annotatieId: string): boolean =>
  db()
    .prepare('SELECT 1 FROM annotaties WHERE id = ? AND verwijderd_op IS NULL')
    .get(annotatieId) !== undefined;

/**
 * At start-up: a task that was running when the server stopped goes back to waiting once
 * (pogingen + 1); a second time it fails as `onderbroken`. Its token is gone either way. One
 * that already has its answer in the thread is simply done: asking again would answer twice.
 */
export function herstel(actief = !!config().modellen.vraag): void {
  if (!actief) {
    const open = db()
      .prepare("SELECT id FROM vraagtaken WHERE status IN ('wachtend', 'bezig')")
      .all() as { id: string }[];
    for (const { id } of open) sluit(id, 'uitgeschakeld');
    return;
  }
  const rijen = db()
    .prepare("SELECT id, annotatie_id, pogingen FROM vraagtaken WHERE status = 'bezig'")
    .all() as { id: string; annotatie_id: string; pogingen: number }[];
  for (const r of rijen) {
    if (antwoordenVan(r.id).length) sluit(r.id, 'onderbroken');
    else if (r.pogingen < 1) {
      db()
        .prepare(
          "UPDATE vraagtaken SET status = 'wachtend', pogingen = pogingen + 1, token_hash = NULL WHERE id = ?",
        )
        .run(r.id);
    } else sluit(r.id, 'onderbroken');
  }
}

/**
 * The waiting task that was asked first (by volgnr, not by time: two questions can share a
 * millisecond), now running, with a fresh token (32 bytes; only its hash is stored).
 * A task whose mark was deleted in the meantime closes as `verwijderd` and is skipped.
 */
export function pakVolgende(): { taak: Taak; token: string } | null {
  for (;;) {
    const rij = db()
      .prepare(
        "SELECT id, annotatie_id FROM vraagtaken WHERE status = 'wachtend' ORDER BY volgnr LIMIT 1",
      )
      .get() as { id: string; annotatie_id: string } | undefined;
    if (!rij) return null;
    if (!levend(rij.annotatie_id)) {
      sluit(rij.id, 'verwijderd');
      continue;
    }
    const token = randomBytes(32).toString('base64url');
    db()
      .prepare(
        "UPDATE vraagtaken SET status = 'bezig', token_hash = ?, antwoorden = 0, gestart_op = ?, reden = NULL WHERE id = ?",
      )
      .run(hex(token), nu(), rij.id);
    return { taak: taak(rij.id)!, token };
  }
}

/** The answers this task placed in its thread, oldest first. */
function antwoordenVan(taakId: string): Pick<Bericht, 'tekst'>[] {
  return db()
    .prepare(
      "SELECT tekst FROM berichten WHERE vraag_id = ? AND soort = 'antwoord' AND verwijderd_op IS NULL ORDER BY volgnr",
    )
    .all(taakId) as Pick<Bericht, 'tekst'>[];
}

/**
 * Closes a running task and drops its token. An answer in the thread makes it `klaar`, whatever
 * happened to the process afterwards; otherwise `fout` with `reden` and a message in the thread
 * (none when the mark is gone). Returns the outcome, for the notification.
 */
export function sluit(
  taakId: string,
  reden: Reden,
): { status: 'klaar'; antwoord: string } | { status: 'fout'; reden: Reden } {
  return transactie((d) => {
    const antwoorden = antwoordenVan(taakId);
    if (antwoorden.length) {
      d.prepare(
        "UPDATE vraagtaken SET status = 'klaar', token_hash = NULL, reden = NULL, klaar_op = ? WHERE id = ?",
      ).run(nu(), taakId);
      return { status: 'klaar' as const, antwoord: antwoorden[0]!.tekst };
    }
    const t = taak(taakId);
    const echt: Reden = t && levend(t.annotatie_id) ? reden : 'verwijderd';
    d.prepare(
      "UPDATE vraagtaken SET status = 'fout', token_hash = NULL, reden = ?, klaar_op = ? WHERE id = ?",
    ).run(echt, nu(), taakId);
    // The message in the thread, by the reader itself (`lezer`), tied to the question.
    if (t && echt !== 'verwijderd')
      voegBerichtIn(d, {
        id: randomUUID(),
        annotatie_id: t.annotatie_id,
        soort: 'fout',
        auteur: 'lezer',
        tekst: teksten[t.taal].vraagCopy.fout[echt],
        vraag_id: taakId,
      });
    return { status: 'fout' as const, reden: echt };
  });
}

/**
 * "Opnieuw vragen" (POST /api/vraagtaken/:id/opnieuw, a paired device): a failed task waits
 * again, and its `fout` messages leave the thread (tombstones, so every device sees it). A task
 * that waits or runs stays as it is (a double tap); one that was answered is 409.
 */
export function opnieuw(taakId: string): Taak {
  if (!config().modellen.vraag) throw new ApiFout('niet_toegestaan', fouten.aiUit);
  transactie((d) => {
    const t = d.prepare(`SELECT ${KOLOMMEN} FROM vraagtaken WHERE id = ?`).get(taakId) as
      Taak | undefined;
    if (!t) throw new ApiFout('niet_gevonden', fouten.vraagtaakNietGevonden);
    levendeAnnotatie(t.annotatie_id, d);
    if (t.status === 'klaar')
      throw new ApiFout('verouderd', fouten.vraagtaakAlBeantwoord, {
        huidig: { id: t.id, status: t.status },
      });
    if (t.status !== 'fout') return;
    d.prepare(
      "UPDATE vraagtaken SET status = 'wachtend', pogingen = 0, reden = NULL, gestart_op = NULL, klaar_op = NULL, taal = ? WHERE id = ?",
    ).run(actueleTaal(), taakId);
    const tijd = nu();
    const weg = d
      .prepare(
        "SELECT id FROM berichten WHERE vraag_id = ? AND soort = 'fout' AND verwijderd_op IS NULL",
      )
      .all(taakId) as { id: string }[];
    const zet = d.prepare(
      'UPDATE berichten SET verwijderd_op = ?, bijgewerkt_op = ?, seq = ? WHERE id = ?',
    );
    for (const b of weg) zet.run(tijd, tijd, volgendeSeq(d), b.id);
  });
  return taak(taakId)!;
}

// ---------------------------------------------------------------------------------------------
// What the agent of a question gets to see (prompt.ts turns it into the prompt).

export interface Vraagcontext {
  boek: { id: string; titel: string; auteur: string };
  sectie: { idx: number; titel: string | null };
  annotatie: { id: string; citaat: string; noot: string | null };
  /** The thread up to the question, without earlier `fout` messages. */
  draad: { soort: string; auteur: string; tekst: string }[];
  vraag: string;
  /** About GRENZEN.taakContextTekens of section text around the quote, or empty. */
  omgeving: string;
}

/** Around the quote in the stored section text, cut on word boundaries. */
export function omgevingVan(
  tekst: string,
  citaat: { exact: string; voor: string; na: string },
  lengte: number = GRENZEN.taakContextTekens,
): string {
  const kaart = vouwMetKaart(tekst);
  const exact = vouw(citaat.exact);
  let plek = posities(kaart.sleutel, exact, 2);
  if (plek.length > 1) {
    const voor = vouw(citaat.voor);
    const smal = posities(kaart.sleutel, voor + exact + vouw(citaat.na), 2);
    if (smal.length === 1) plek = [smal[0]! + voor.length];
  }
  if (plek.length !== 1 || !exact) return '';
  const begin = kaart.begin[plek[0]!]!;
  const eind = kaart.eind[plek[0]! + exact.length - 1]!;
  const rest = Math.max(0, lengte - (eind - begin));
  let van = Math.max(0, begin - Math.floor(rest / 2));
  let tot = Math.min(tekst.length, eind + Math.ceil(rest / 2));
  if (van > 0) van = tekst.indexOf(' ', van) + 1 || van;
  if (tot < tekst.length) tot = Math.max(eind, tekst.lastIndexOf(' ', tot));
  return `${van > 0 ? '…' : ''}${tekst.slice(van, tot).trim()}${tot < tekst.length ? '…' : ''}`;
}

export function vraagcontext(t: Taak): Vraagcontext {
  const a = levendeAnnotatie(t.annotatie_id);
  const boek = db()
    .prepare('SELECT id, titel, auteur FROM boeken WHERE id = ?')
    .get(t.boek_id) as Vraagcontext['boek'];
  const sectie = db()
    .prepare('SELECT idx, titel, tekst FROM secties WHERE boek_id = ? AND idx = ?')
    .get(t.boek_id, a.sectie_idx) as { idx: number; titel: string | null; tekst: string };
  const berichten = db()
    .prepare(
      'SELECT id, soort, auteur, tekst, volgnr FROM berichten WHERE annotatie_id = ? AND verwijderd_op IS NULL ORDER BY volgnr',
    )
    .all(t.annotatie_id) as { id: string; soort: string; auteur: string; tekst: string }[];
  const tot = berichten.findIndex((b) => b.id === t.id);
  const vraag = berichten[tot]?.tekst ?? '';
  return {
    boek,
    sectie: { idx: sectie.idx, titel: sectie.titel },
    annotatie: { id: a.id, citaat: a.citaat_exact, noot: a.noot },
    draad: berichten
      .slice(0, Math.max(0, tot))
      .filter((b) => b.soort !== 'fout')
      .map(({ soort, auteur, tekst }) => ({ soort, auteur, tekst })),
    vraag,
    omgeving: omgevingVan(sectie.tekst, {
      exact: a.citaat_exact,
      voor: a.citaat_voor,
      na: a.citaat_na,
    }),
  };
}
