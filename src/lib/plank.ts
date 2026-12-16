export const GENRES = ['onbekend', 'fictie', 'non-fictie'] as const;
export type Genre = (typeof GENRES)[number];
export type Leesstatus = 'ongelezen' | 'bezig' | 'gelezen';
/** The way back after a jump (LZ-63): `vanzelf` follows the reading status. */
export const SPRONGMELDINGEN = ['vanzelf', 'aan', 'uit'] as const;
export type Sprongmelding = (typeof SPRONGMELDINGEN)[number];
export interface Boekgegevens {
  genre: Genre;
  status: Leesstatus;
  sprongmelding: Sprongmelding;
}
export type Boekwijziging =
  { genre: Genre } | { status: 'gelezen' | 'ongelezen' } | { sprongmelding: Sprongmelding };

/**
 * Whether a jump offers the way back to where Jaap was reading. By itself it is off once the
 * book is read: there is no reading place to go back to, only a book to look things up in.
 */
export function meldingNaSprong(b: Pick<Boekgegevens, 'status' | 'sprongmelding'>): boolean {
  if (b.sprongmelding === 'aan') return true;
  if (b.sprongmelding === 'uit') return false;
  // Vanzelf, and also page data cached offline before LZ-63, which has no choice at all.
  return b.status !== 'gelezen';
}

export interface Plankboek extends Omit<Boekgegevens, 'sprongmelding'> {
  id: string;
  titel: string;
  auteur: string;
  taal: string;
  fractie: number | null;
  omslag: number;
}

/** Only an explicit subject classifies a book. Conflicting subjects remain unknown. */
export function genreVan(onderwerpen: string[]): Genre {
  const soorten = new Set<Genre>();
  for (const onderwerp of onderwerpen) {
    const delen = onderwerp.toLowerCase().split(/\s*(?:--|\/|;)\s*/);
    for (const deel of delen) {
      if (/^(fiction|fictie)$/.test(deel.trim())) soorten.add('fictie');
      if (/^non[- ]?(fiction|fictie)$/.test(deel.trim())) soorten.add('non-fictie');
    }
  }
  return soorten.size === 1 ? [...soorten][0]! : 'onbekend';
}

export function omslagTint(id: string): string {
  const kleuren = ['#344956', '#634238', '#365747', '#59445f', '#584c32'];
  let hash = 0;
  for (const teken of id) hash = (Math.imul(hash, 31) + teken.charCodeAt(0)) >>> 0;
  return kleuren[hash % kleuren.length]!;
}
