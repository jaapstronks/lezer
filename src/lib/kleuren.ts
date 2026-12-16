// The highlight colours (docs/reference/datamodel.md § annotaties). Names are the stored value
// and the API's; the values are what the reader (LZ-5) paints under the text. Shared by server
// and browser, so no imports.
export const KLEUREN = {
  geel: '#ffd84d',
  groen: '#8fd694',
  blauw: '#8cc8ff',
  roze: '#ff9ec7',
  paars: '#c3a6ff',
} as const;

export type Kleur = keyof typeof KLEUREN;

export const STANDAARD_KLEUR: Kleur = 'geel';

export const isKleur = (waarde: unknown): waarde is Kleur =>
  typeof waarde === 'string' && Object.hasOwn(KLEUREN, waarde);
