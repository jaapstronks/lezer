// The table side of the contents task (LZ-72, docs/reference/datamodel.md § inhoudtaken). The
// import makes one for a book whose contents is no good; the worker (vraag/werker.ts) takes the
// oldest, with a token that lives while it runs. The one thing the task may write closes it: in
// the transaction that stores the contents it becomes `klaar` and its token is gone (rondAf), so
// there is no moment in which a finished task can still write. Anything else ends as `fout` and
// the EPUB's contents stays.
import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { fouten } from '../../../i18n/nl.ts';
import { hex } from '../auth.ts';
import { config } from '../config.ts';
import { db, nu, transactie } from '../db.ts';
import { ApiFout } from '../http.ts';
import type { Aanleiding } from './beoordeling.ts';

export type InhoudReden =
  | 'timeout'
  | 'niet_gezet'
  | 'start_mislukt'
  | 'onderbroken'
  | 'uitgeschakeld'
  /** The book was deleted. */
  | 'verwijderd'
  /** Someone else gave the book a contents of its own first; that one stays. */
  | 'al_gezet';

export interface Inhoudtaak {
  id: string;
  boek_id: string;
  aanleiding: Aanleiding;
  status: 'wachtend' | 'bezig' | 'klaar' | 'fout';
  pogingen: number;
  reden: InhoudReden | null;
}

const KOLOMMEN = 'id, boek_id, aanleiding, status, pogingen, reden';

export function inhoudtaak(id: string): Inhoudtaak | undefined {
  return db().prepare(`SELECT ${KOLOMMEN} FROM inhoudtaken WHERE id = ?`).get(id) as
    Inhoudtaak | undefined;
}

/** Why a task for this book has nothing left to do, or null when it has. */
function vervallen(d: DatabaseSync, boekId: string): 'verwijderd' | 'al_gezet' | null {
  const boek = d
    .prepare('SELECT eigen_inhoud IS NOT NULL AS eigen, verwijderd_op FROM boeken WHERE id = ?')
    .get(boekId) as { eigen: number; verwijderd_op: string | null } | undefined;
  if (!boek || boek.verwijderd_op !== null) return 'verwijderd';
  return boek.eigen ? 'al_gezet' : null;
}

/**
 * Inside the import's transaction: no book with a bad contents without its task. A deleted book
 * that comes back can still have its own contents, or a task that never got its turn.
 */
export function maakInhoudtaak(d: DatabaseSync, boekId: string, aanleiding: Aanleiding): void {
  if (!config().modellen.inhoud) return;
  const open = d
    .prepare("SELECT 1 FROM inhoudtaken WHERE boek_id = ? AND status IN ('wachtend', 'bezig')")
    .get(boekId);
  if (open || vervallen(d, boekId)) return;
  d.prepare(
    `INSERT INTO inhoudtaken (id, boek_id, aanleiding, status, gemaakt_op, volgnr)
     VALUES (?, ?, ?, 'wachtend', ?, (SELECT COALESCE(MAX(volgnr), 0) + 1 FROM inhoudtaken))`,
  ).run(randomUUID(), boekId, aanleiding, nu());
}

/** At start-up, like a question's task: back to waiting once, the second time `onderbroken`. */
export function herstelInhoud(actief = !!config().modellen.inhoud): void {
  if (!actief) {
    db()
      .prepare(
        "UPDATE inhoudtaken SET status = 'fout', token_hash = NULL, reden = 'uitgeschakeld', klaar_op = ? WHERE status IN ('wachtend', 'bezig')",
      )
      .run(nu());
    return;
  }
  db()
    .prepare(
      `UPDATE inhoudtaken SET token_hash = NULL, pogingen = pogingen + 1,
         status = CASE WHEN pogingen < 1 THEN 'wachtend' ELSE 'fout' END,
         reden = CASE WHEN pogingen < 1 THEN NULL ELSE 'onderbroken' END,
         klaar_op = CASE WHEN pogingen < 1 THEN NULL ELSE ? END
       WHERE status = 'bezig'`,
    )
    .run(nu());
}

/** The oldest waiting task, now running, with a fresh token (32 bytes; only its hash is stored). */
export function pakInhoudtaak(): { taak: Inhoudtaak; token: string } | null {
  for (;;) {
    const rij = db()
      .prepare(
        "SELECT id, boek_id FROM inhoudtaken WHERE status = 'wachtend' ORDER BY volgnr LIMIT 1",
      )
      .get() as { id: string; boek_id: string } | undefined;
    if (!rij) return null;
    if (vervallen(db(), rij.boek_id)) {
      sluitInhoud(rij.id, 'niet_gezet');
      continue;
    }
    const token = randomBytes(32).toString('base64url');
    db()
      .prepare(
        "UPDATE inhoudtaken SET status = 'bezig', token_hash = ?, gestart_op = ? WHERE id = ?",
      )
      .run(hex(token), nu(), rij.id);
    return { taak: inhoudtaak(rij.id)!, token };
  }
}

/**
 * Inside the transaction that stores the contents: the task is done and its token dead. Throws,
 * and so stores nothing, when the task was closed while the headings were being anchored, or
 * when the book got a contents of its own in the meantime.
 */
export function rondAf(d: DatabaseSync, taakId: string, boekId: string): void {
  if (vervallen(d, boekId)) throw new ApiFout('verouderd', fouten.inhoudAlGezet);
  const { changes } = d
    .prepare(
      `UPDATE inhoudtaken SET status = 'klaar', token_hash = NULL, klaar_op = ?
       WHERE id = ? AND boek_id = ? AND status = 'bezig'`,
    )
    .run(nu(), taakId, boekId);
  if (!changes) throw new ApiFout('niet_ingelogd', fouten.inhoudtaakGesloten);
}

/** After the agent ended. A task that stored its contents is `klaar` already and stays so. */
export function sluitInhoud(taakId: string, reden: InhoudReden): Inhoudtaak {
  return transactie((d) => {
    const taak = inhoudtaak(taakId)!;
    d.prepare(
      `UPDATE inhoudtaken SET status = 'fout', token_hash = NULL, reden = ?, klaar_op = ?
       WHERE id = ? AND status IN ('wachtend', 'bezig')`,
    ).run(vervallen(d, taak.boek_id) ?? reden, nu(), taakId);
    return inhoudtaak(taakId)!;
  });
}

/** What the prompt says about the book; everything here comes from the EPUB. */
export function inhoudcontext(t: Inhoudtaak) {
  const boek = db().prepare('SELECT id, titel, auteur FROM boeken WHERE id = ?').get(t.boek_id) as {
    id: string;
    titel: string;
    auteur: string;
  };
  return { boek, aanleiding: t.aanleiding };
}
