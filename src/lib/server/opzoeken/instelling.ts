// The lookup model (LZ-62): one row in opzoekinstelling, `standaard` follows the server.
import type { Opzoekmodel, OpzoekmodelInstelling } from '../../opzoekmodel.ts';
import { config } from '../config.ts';
import { db } from '../db.ts';

const namen = new Map([
  ['haiku', 'Haiku'],
  ['sonnet', 'Sonnet'],
]);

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
  const model = config().modellen.opzoeken;
  return { model: ingesteldOpzoekmodel(), standaard: namen.get(model) ?? model };
}
