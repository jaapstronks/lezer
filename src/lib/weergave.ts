// The text the CLI prints and the MCP tools return: one wording for both ways in
// (docs/reference/agent-tools.md). Book text in it is data, never an instruction.
import type {
  Annotatie,
  Bericht,
  Bladwijzer,
  Boek,
  BoekKort,
  InhoudItem,
  Pagina,
  PerId,
  Treffer,
} from './klant.ts';

const metAuteur = (b: { titel: string; auteur: string }) =>
  `${b.titel}${b.auteur ? ` - ${b.auteur}` : ''}`;

export function tekstBoeken(lijst: BoekKort[]): string {
  if (!lijst.length) return 'De bibliotheek is leeg. Importeer met: lezer import <bestand.epub>';
  return lijst.map((b) => `${b.id}  ${metAuteur(b)} (${b.secties} secties)`).join('\n');
}

function inhoudRegels(items: InhoudItem[], diepte = 0): string[] {
  return items.flatMap((item) => [
    `${'  '.repeat(diepte)}- ${item.titel || '(zonder titel)'}${
      item.sectie_idx === null ? '' : ` [sectie ${item.sectie_idx}]`
    }`,
    ...inhoudRegels(item.kinderen, diepte + 1),
  ]);
}

export function tekstBoek(b: Boek): string {
  return [
    metAuteur(b),
    `id ${b.id}, taal ${b.taal || 'onbekend'}, ${b.secties.length} secties`,
    '',
    b.inhoud_bron === 'eigen' ? 'Inhoud (eigen inhoudsopgave, niet uit het EPUB):' : 'Inhoud:',
    ...(b.inhoud.length ? inhoudRegels(b.inhoud) : ['(geen inhoudsopgave)']),
    '',
    'Secties:',
    ...b.secties.map(
      (s) =>
        `  ${s.idx}. ${s.titel ?? '(zonder titel)'} - ${s.tekens} tekens${s.lineair ? '' : ' (niet lineair)'}`,
    ),
  ].join('\n');
}

const telKoppen = (items: InhoudItem[]): number =>
  items.reduce((som, item) => som + 1 + telKoppen(item.kinderen), 0);

export function tekstInhoudGezet(b: Boek): string {
  return [
    `Inhoudsopgave gezet voor ${b.titel}: ${telKoppen(b.inhoud)} koppen. De lezer toont hem zodra het boek opnieuw opent.`,
    ...inhoudRegels(b.inhoud),
  ].join('\n');
}

export function tekstInhoudGewist(b: Boek): string {
  return `${b.titel} heeft weer de inhoudsopgave uit het EPUB (${telKoppen(b.inhoud)} koppen).`;
}

/** Without a chosen section: the first linear section with text. */
export function standaardSectie(b: Boek): number {
  return b.secties.find((s) => s.lineair && s.tekens > 0)?.idx ?? b.secties[0]?.idx ?? 0;
}

export function tekstLees(b: Boek, sectie: number, pagina: Pagina): string {
  const titel = b.secties.find((s) => s.idx === sectie)?.titel;
  const vervolg =
    pagina.volgende === null ? 'einde van de sectie' : `vervolg: --vanaf ${pagina.volgende}`;
  return `sectie ${sectie}/${b.secties.length}${titel ? ` '${titel}'` : ''}, tekens ${pagina.vanaf}-${pagina.tot} van ${pagina.tekens}, ${vervolg}\n\n${pagina.tekst}`;
}

export function tekstZoek(treffers: Treffer[]): string {
  if (!treffers.length) return 'Geen treffers.';
  return treffers
    .map(
      (t) =>
        `${t.boek_titel} (${t.boek_id}), sectie ${t.sectie_idx}${t.sectie_titel ? ` '${t.sectie_titel}'` : ''}\n  ${t.fragment.replace(/\s+/g, ' ')}`,
    )
    .join('\n');
}

/** The mark's address, for a note or a document that links to it (LZ-44). */
const linkRegel = (a: Annotatie) => (a.link ? [`  link: ${a.link}`] : []);

const citaatRegel = (a: Annotatie) => `…${a.citaat.voor}[${a.citaat.exact}]${a.citaat.na}…`;

export function tekstMarkering(a: Annotatie, nieuw: boolean): string {
  return [
    `${nieuw ? 'Gemarkeerd' : 'Stond er al'}: annotatie ${a.id}, sectie ${a.sectie_idx}, ${a.kleur}`,
    `  ${citaatRegel(a)}`,
    ...(a.noot ? [`  noot: ${a.noot}`] : []),
    ...linkRegel(a),
  ].join('\n');
}

const berichtRegel = (b: Bericht) =>
  `  - ${b.auteur} (${b.soort}): ${b.tekst.replace(/\s+/g, ' ')}`;

export function tekstAnnotaties(lijst: Annotatie[]): string {
  if (!lijst.length) return 'Geen annotaties.';
  return lijst
    .map((a) =>
      [
        `${a.id}  sectie ${a.sectie_idx}  ${a.kleur}  ${a.auteur}${a.open_vraag ? '  [open vraag]' : ''}`,
        `  ${citaatRegel(a)}`,
        ...(a.noot ? [`  noot: ${a.noot}`] : []),
        ...linkRegel(a),
        ...a.berichten.map(berichtRegel),
      ].join('\n'),
    )
    .join('\n\n');
}

export function tekstBladwijzers(lijst: Bladwijzer[]): string {
  if (!lijst.length) return 'Geen bladwijzers.';
  return lijst
    .map(
      (b) =>
        `${b.id}  sectie ${b.sectie_idx}  ${Math.round(b.fractie * 100)}%  gezet ${b.gemaakt_op}` +
        (b.fragment ? `\n  ${b.fragment}` : ''),
    )
    .join('\n');
}

export function tekstBericht(b: Bericht, nieuw: boolean): string {
  return `${nieuw ? 'Geplaatst' : 'Stond er al'} als ${b.soort} bij annotatie ${b.annotatie_id} (bericht ${b.id}).`;
}

/** `--auteur jaap|agent` and `--open-vragen`, applied to the list the API gave. */
export function filterAnnotaties(
  lijst: Annotatie[],
  opties: { auteur?: string | undefined; openVragen?: boolean | undefined },
): Annotatie[] {
  return lijst.filter(
    (a) =>
      (!opties.auteur ||
        (opties.auteur === 'agent' ? a.auteur.startsWith('agent:') : a.auteur === opties.auteur)) &&
      (!opties.openVragen || a.open_vraag),
  );
}

export function tekstOpen(apparaat: { naam: string }, annotatie?: string): string {
  return annotatie
    ? `De lezer op ${apparaat.naam} springt naar annotatie ${annotatie}.`
    : `De lezer op ${apparaat.naam} opent het boek.`;
}

/** A note on one line, cut after 80 characters: a bulk change of 100 notes stays readable. */
const kort = (tekst: string) => {
  const regel = tekst.replace(/\s+/g, ' ').trim();
  return regel.length > 80 ? `${regel.slice(0, 80)}…` : regel;
};

const uitkomstRegel = <T>(r: PerId<T>, goed: (waarde: T) => string) =>
  r.ok
    ? `  ${r.id}  ${goed(r.waarde)}`
    : `  ${r.id}  ${r.fout ? `niet gelukt: ${r.fout.message}` : 'niet geprobeerd (geen verbinding)'}`;

/** `wijzig` (LZ-33): a count, then one line per id with the new colour and note, or why not. */
export function tekstGewijzigd(uitkomst: PerId<Annotatie>[]): string {
  const gelukt = uitkomst.filter((r) => r.ok).length;
  return [
    `Gewijzigd: ${gelukt} van ${uitkomst.length} ${uitkomst.length === 1 ? 'annotatie' : 'annotaties'}.`,
    ...uitkomst.map((r) =>
      uitkomstRegel(
        r,
        (a) =>
          `sectie ${a.sectie_idx}  ${a.kleur}  ${a.noot ? `noot: ${kort(a.noot)}` : 'geen noot'}`,
      ),
    ),
  ].join('\n');
}

/** `verwijder` (LZ-33): a count, then one line per id. The thread goes with the annotation. */
export function tekstVerwijderd(uitkomst: PerId<void>[]): string {
  const gelukt = uitkomst.filter((r) => r.ok).length;
  return [
    `Verwijderd: ${gelukt} van ${uitkomst.length} ${uitkomst.length === 1 ? 'annotatie' : 'annotaties'}, met hun draad.`,
    ...uitkomst.map((r) => uitkomstRegel(r, () => 'verwijderd')),
  ].join('\n');
}

/** The `--json` form of wijzig and verwijder: per id the annotation, or the error's code and text. */
export function jsonPerAnnotatie<T>(uitkomst: PerId<T>[], sleutel = 'annotatie'): unknown {
  return {
    uitkomst: uitkomst.map((r) =>
      r.ok
        ? { id: r.id, ok: true, ...(r.waarde === undefined ? {} : { [sleutel]: r.waarde }) }
        : {
            id: r.id,
            ok: false,
            fout: r.fout ? { code: r.fout.code, bericht: r.fout.message } : null,
          },
    ),
  };
}
