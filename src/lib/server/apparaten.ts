// Paired devices (docs/reference/api.md § Auth): list them and revoke one. Revoking keeps the
// row (and its reading positions), so the name still shows next to an old position.
import { fouten } from '../../i18n/nl.ts';
import { db, nu } from './db.ts';
import { ApiFout } from './http.ts';

export interface Apparaat {
  id: string;
  naam: string;
  gekoppeld_op: string;
  laatst_gezien: string | null;
}

export function apparatenLijst(): Apparaat[] {
  return db()
    .prepare(
      `SELECT id, naam, gekoppeld_op, laatst_gezien FROM apparaten
       WHERE ingetrokken_op IS NULL ORDER BY gekoppeld_op`,
    )
    .all() as unknown as Apparaat[];
}

/** Revokes a device: its secret stops working at once, including on the device itself. */
export function trekIn(id: string): void {
  const uit = db()
    .prepare('UPDATE apparaten SET ingetrokken_op = ? WHERE id = ? AND ingetrokken_op IS NULL')
    .run(nu(), id);
  if (Number(uit.changes) === 0) throw new ApiFout('niet_gevonden', fouten.apparaatNietGevonden);
}
