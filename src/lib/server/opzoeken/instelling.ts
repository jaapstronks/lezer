// The lookup model (LZ-62): one row in opzoekinstelling, `standaard` follows the server.
import type { Opzoekmodel, OpzoekmodelInstelling } from '../../opzoekmodel.ts';
import { db } from '../db.ts';

/**
 * The server's default for lookups when LEZER_OPZOEK_MODEL is not set. Measured for LZ-62 on
 * the server: Haiku and Sonnet both answer in about 2 s, and
 * Sonnet keeps to the asked form (the NL · EN line for a third language) more closely.
 */
export const STANDAARD_OPZOEKMODEL = 'sonnet';

const namen = new Map([
  ['haiku', 'Haiku'],
  ['sonnet', 'Sonnet'],
]);

export function serverOpzoekmodel(env: Record<string, string | undefined> = process.env): string {
  return env.LEZER_OPZOEK_MODEL || STANDAARD_OPZOEKMODEL;
}

export function ingesteldOpzoekmodel(d = db()): Opzoekmodel {
  const rij = d.prepare('SELECT model FROM opzoekinstelling WHERE id = 1').get() as {
    model: Opzoekmodel;
  };
  return rij.model;
}

export function zetOpzoekmodel(model: Opzoekmodel): void {
  db().prepare('UPDATE opzoekinstelling SET model = ? WHERE id = 1').run(model);
}

export function opzoekmodelInstelling(): OpzoekmodelInstelling {
  const model = serverOpzoekmodel();
  return { model: ingesteldOpzoekmodel(), standaard: namen.get(model) ?? model };
}
