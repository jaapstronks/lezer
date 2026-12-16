import { annotatiesVan } from '../../../lib/server/annotaties.ts';
import { bladwijzersVan } from '../../../lib/server/bladwijzers.ts';
import { vereisBoek } from '../../../lib/server/boeken.ts';
import { ApiFout } from '../../../lib/server/http.ts';
import { vereisApparaat } from '../../../lib/server/pagina.ts';
import { boekgegevens } from '../../../lib/server/plank.ts';
import { positiesVan } from '../../../lib/server/posities.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ depends, locals, params, url }) => {
  depends('lezer:boekgegevens');
  const apparaat = vereisApparaat(locals, url);
  try {
    const boek = vereisBoek(params.id);
    return {
      boek: { id: boek.id, titel: boek.titel, auteur: boek.auteur },
      // Only a contents of our own (LZ-70); the EPUB's the reader takes from the file itself.
      eigenInhoud: boek.inhoud_bron === 'eigen' ? boek.inhoud : null,
      boekgegevens: await boekgegevens(boek.id),
      annotaties: annotatiesVan(boek.id),
      bladwijzers: bladwijzersVan(boek.id),
      posities: positiesVan(boek.id),
      apparaat: apparaat.id,
      dashHost: process.env.LEZER_DASH_HOST || null,
    };
  } catch (fout) {
    if (fout instanceof ApiFout && fout.code === 'niet_gevonden') error(404, fout.bericht);
    throw fout;
  }
};
