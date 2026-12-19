import type { Vraagmodel, VraagmodelInstelling } from '../../vraagmodel.ts';
import { config, modelnaam } from '../config.ts';
import { db } from '../db.ts';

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
  const modellen = config().modellen;
  return {
    model: ingesteldVraagmodel(),
    standaard: modelnaam(modellen.vraag),
    modellen: modellen.vraagKeuzes,
  };
}
