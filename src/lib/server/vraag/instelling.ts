import type { Vraagmodel, VraagmodelInstelling } from '../../vraagmodel.ts';
import { config } from '../config.ts';
import { db } from '../db.ts';

const claudeNamen = new Map([
  ['opus', 'Opus'],
  ['fable', 'Fable'],
  ['sonnet', 'Sonnet'],
  ['haiku', 'Haiku'],
]);

export function ingesteldVraagmodel(d = db()): Vraagmodel {
  const rij = d.prepare('SELECT model FROM vraaginstelling WHERE id = 1').get() as {
    model: Vraagmodel;
  };
  return rij.model;
}

export function zetVraagmodel(model: Vraagmodel): void {
  db().prepare('UPDATE vraaginstelling SET model = ? WHERE id = 1').run(model);
}

export function vraagmodelInstelling(): VraagmodelInstelling {
  const model = config().modellen.vraag;
  return { model: ingesteldVraagmodel(), standaard: claudeNamen.get(model) ?? model };
}
