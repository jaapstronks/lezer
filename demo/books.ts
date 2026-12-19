import type { Annotatie, Bericht } from '../src/lib/klant.ts';
import type { Taal } from '../src/i18n/taal.ts';
import anchors from './anchors.json';

export const boeken = [
  {
    id: 'alice',
    titel: 'Alice’s Adventures in Wonderland',
    auteur: 'Lewis Carroll',
    jaar: '1865',
    bron: 'https://www.gutenberg.org/ebooks/11',
    voorbeeld: 'alice-curiosity',
  },
  {
    id: 'frankenstein',
    titel: 'Frankenstein',
    auteur: 'Mary Shelley',
    jaar: '1831',
    bron: 'https://www.gutenberg.org/ebooks/42324',
    voorbeeld: 'frankenstein-adam',
  },
] as const;

export type Demoboek = (typeof boeken)[number];
const datum = '2026-01-01T00:00:00.000Z';

const voorbeelden = {
  'alice-curiosity': {
    en: [
      'Curiosity is what sets the story in motion. Alice acts before she has time to reflect.',
      'How does curiosity function in this scene?',
      'The rabbit breaks Alice’s expectations, but her desire to understand the anomaly is stronger than caution. The fall starts a story in which asking questions repeatedly exposes the limitations of familiar rules.',
    ],
    nl: [
      'Nieuwsgierigheid zet het verhaal in beweging. Alice handelt voordat ze tijd heeft om na te denken.',
      'Welke rol speelt nieuwsgierigheid in deze scène?',
      'Het konijn doorbreekt de verwachtingen van Alice. Haar behoefte de afwijking te begrijpen is sterker dan haar voorzichtigheid. De val begint een verhaal waarin vragen telkens de grenzen van vertrouwde regels blootleggen.',
    ],
  },
  'alice-reading': {
    en: [
      'The opening treats reading as part of the story itself. Alice wants books to combine words with other forms of expression.',
    ],
    nl: [
      'De opening maakt lezen zelf onderdeel van het verhaal. Alice wil boeken die woorden combineren met andere expressievormen.',
    ],
  },
  'frankenstein-adam': {
    en: [
      'A reference to the creation story: the creature reads its own relationship to Victor through a different model of responsibility.',
      'Why does the creature call himself Adam?',
      'Adam is the first human in Genesis, made by God. By invoking him, the creature claims a duty of care from his creator. The comparison also shows how far Victor’s rejection falls short of that ideal.',
    ],
    nl: [
      'Een verwijzing naar het scheppingsverhaal. Het wezen duidt zijn verhouding tot Victor vanuit een ander idee van verantwoordelijkheid.',
      'Waarom noemt het wezen zichzelf Adam?',
      'Adam is de eerste mens in Genesis, gemaakt door God. Met die verwijzing spreekt het wezen zijn schepper aan op diens zorgplicht. De vergelijking laat ook zien hoe ver Victors afwijzing afstaat van dat ideaal.',
    ],
  },
  'frankenstein-night': {
    en: [
      'The November weather sets the emotional tone for a moment that Victor had expected to be triumphant.',
    ],
    nl: [
      'Het novemberweer bepaalt de emotionele toon van een moment waarvan Victor had verwacht dat het een triomf zou zijn.',
    ],
  },
} satisfies Record<string, Record<Taal, string[]>>;

export function voorbeeldenVan(boek: Demoboek, taal: Taal): Annotatie[] {
  return anchors
    .filter((a) => a.boek === boek.id)
    .map((a) => {
      const [noot, vraag, antwoord] = voorbeelden[a.id as keyof typeof voorbeelden][taal];
      const berichten: Bericht[] =
        vraag && antwoord
          ? [
              {
                id: `${a.id}-vraag`,
                annotatie_id: a.id,
                soort: 'vraag',
                auteur: 'demo',
                tekst: vraag,
                volgnr: 1,
                gemaakt_op: datum,
              },
              {
                id: `${a.id}-antwoord`,
                annotatie_id: a.id,
                soort: 'antwoord',
                auteur: 'agent:demo',
                tekst: antwoord,
                volgnr: 2,
                gemaakt_op: datum,
                vraag_id: `${a.id}-vraag`,
              },
            ]
          : [];
      return {
        id: a.id,
        boek_id: boek.id,
        sectie_idx: a.sectie,
        cfi: a.cfi,
        citaat: { exact: a.exact, voor: '', na: '' },
        kleur: berichten.length ? 'groen' : 'geel',
        noot: noot!,
        auteur: 'agent:demo',
        gemaakt_op: datum,
        bijgewerkt_op: datum,
        berichten,
        open_vraag: false,
      };
    });
}
