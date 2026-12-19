import type { Annotatie } from '../src/lib/klant.ts';
import type { ReaderBackend, ReaderData } from '../src/lib/lezer/reader-backend.ts';
import type { Spiegel } from '../src/lib/offline/spiegel.ts';
import type { Actie } from '../src/lib/offline/wachtrij.ts';
import type { Positie } from '../src/lib/server/posities.ts';
import { isTaal, type Taal } from '../src/i18n/taal.ts';
import { LezerFout } from '../src/lib/lezer-fout.ts';
import { demoCopy } from './copy.ts';
import { boeken, voorbeeldenVan, type Demoboek } from './books.ts';

const PREFIX = 'lezer-demo.v1.';
export const TAAL = PREFIX + 'taal';
export const INSTELLINGEN = PREFIX + 'instellingen';

interface Bewaard extends Spiegel {
  positie?: Positie;
}
const leeg = (): Bewaard => ({ annotaties: [], berichten: [], bladwijzers: [] });
const sleutel = (boek: string) => PREFIX + 'boek.' + boek;

function lees(boek: string): Bewaard {
  try {
    const opgeslagen = localStorage.getItem(sleutel(boek));
    if (opgeslagen) return JSON.parse(opgeslagen) as Bewaard;
  } catch {
    // A damaged or unavailable local store must not prevent opening the example books.
  }
  return leeg();
}

function bewaar(boek: string, data: Bewaard): void {
  try {
    localStorage.setItem(sleutel(boek), JSON.stringify(data));
  } catch {
    const taal = document.documentElement.lang;
    throw new LezerFout(500, 'opslag', demoCopy[isTaal(taal) ? taal : 'en'].saveError);
  }
}

export function reset() {
  for (const boek of boeken) localStorage.removeItem(sleutel(boek.id));
  localStorage.removeItem(INSTELLINGEN);
  localStorage.removeItem(TAAL);
}

export function boekLink(boek: string, params: Record<string, string> = {}): string {
  return `?${new URLSearchParams({ boek, ...params })}`;
}

export function readerData(boek: Demoboek, taal: Taal): ReaderData {
  const positie = lees(boek.id).positie;
  return {
    boek,
    eigenInhoud: null,
    boekgegevens: { genre: 'fictie', status: 'bezig', sprongmelding: 'aan' },
    annotaties: voorbeeldenVan(boek, taal),
    bladwijzers: [],
    posities: positie ? [positie] : [],
    apparaat: 'demo',
    dashHost: null,
  };
}

function schrijfActie(boek: Demoboek, actie: Actie): Annotatie | undefined {
  const data = lees(boek.id);
  if ('boek' in actie && actie.boek !== boek.id) throw new Error('Unknown demo book');
  let annotatie: Annotatie | undefined;
  switch (actie.soort) {
    case 'maak': {
      const dubbel = data.annotaties.find((a) => a.cfi === actie.cfi && !a.verwijderd_op);
      if (dubbel) {
        annotatie = { ...dubbel, berichten: [], open_vraag: false };
        break;
      }
      const rij = {
        id: actie.id,
        boek_id: boek.id,
        sectie_idx: actie.sectie,
        cfi: actie.cfi,
        citaat: { exact: actie.citaat.exact, voor: '', na: '' },
        kleur: actie.kleur,
        noot: null,
        auteur: 'jaap',
        gemaakt_op: actie.bijgewerkt_op,
        bijgewerkt_op: actie.bijgewerkt_op,
        verwijderd_op: null,
        seq: 1,
      };
      data.annotaties.push(rij);
      annotatie = { ...rij, berichten: [], open_vraag: false };
      break;
    }
    case 'verwijder':
      data.annotaties = data.annotaties.filter((a) => a.id !== actie.id);
      break;
    case 'bladwijzer':
      if (!data.bladwijzers.some((b) => b.cfi === actie.cfi))
        data.bladwijzers.push({
          id: actie.id,
          boek_id: boek.id,
          sectie_idx: actie.sectie,
          cfi: actie.cfi,
          fractie: actie.fractie,
          fragment: actie.fragment,
          gemaakt_op: actie.bijgewerkt_op,
          bijgewerkt_op: actie.bijgewerkt_op,
          verwijderd_op: null,
          seq: 1,
        });
      break;
    case 'bladwijzer_weg':
      data.bladwijzers = data.bladwijzers.filter((b) => b.id !== actie.id);
      break;
    case 'positie':
      data.positie = {
        boek_id: boek.id,
        apparaat_id: 'demo',
        apparaat_naam: 'Demo',
        cfi: actie.cfi,
        fractie: actie.fractie,
        bijgewerkt_op: actie.bijgewerkt_op,
        seq: 1,
      };
      break;
    default:
      throw new Error('Unsupported demo action');
  }
  bewaar(boek.id, data);
  return annotatie;
}

export function demoBackend(boek: Demoboek): ReaderBackend {
  return {
    demo: true,
    bibliotheek: './',
    instellingSleutel: INSTELLINGEN,
    async bestand(id) {
      if (id !== boek.id) throw new Error('Unknown demo book');
      const res = await fetch(new URL(`books/${boek.id}.epub`, location.href), {
        credentials: 'omit',
      });
      if (!res.ok) throw new Error('Book unavailable');
      return res.blob();
    },
    async stand() {
      return { spiegel: lees(boek.id), acties: [] };
    },
    async schrijf<T>(actie: Actie) {
      const annotatie = schrijfActie(boek, actie);
      return { data: { annotatie } as T };
    },
    async synchroniseer() {},
    bijOpen: () => () => {},
    opWijziging: () => () => {},
    posities: async () => [],
    bewaarPositieBijVertrek(actie) {
      try {
        schrijfActie(boek, actie);
      } catch {
        /* Storage is unavailable. */
      }
    },
    wijzigBoek: async () => {
      throw new Error('Unavailable in the demo');
    },
    opzoeken: async () => {
      throw new Error('Unavailable in the demo');
    },
    adres() {
      const params = new URLSearchParams(location.search);
      if (params.has('annotatie') || params.has('cfi'))
        history.replaceState(null, '', boekLink(boek.id));
      return params;
    },
    plekLink: (id, cfi) => new URL(boekLink(id, { cfi }), location.href).href,
  };
}
