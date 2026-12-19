import * as nl from './nl.ts';
import * as en from './en.ts';

export type Taal = 'nl' | 'en';
export const TAAL_COOKIE = 'lezer_taal';
export const TAAL_OPSLAG = 'lezer.taal';
export const teksten = { nl, en };
// Client-only dictionaries do not pull server error and worker messages into the demo.
export const copyTeksten = { nl: { copy: nl.copy }, en: { copy: en.copy } };

export const isTaal = (waarde: unknown): waarde is Taal => waarde === 'nl' || waarde === 'en';

export function browserTaal(header: string): Taal {
  const eerste = header.split(',')[0]?.split(';')[0]?.trim().toLowerCase();
  return eerste === 'nl' || eerste?.startsWith('nl-') ? 'nl' : 'en';
}

export function voorkeur(cookie: unknown, gekoppeld: boolean, acceptLanguage: string): Taal {
  if (isTaal(cookie)) return cookie;
  return gekoppeld ? 'nl' : browserTaal(acceptLanguage);
}

export function leesTaal(): Taal | undefined {
  try {
    const taal = localStorage.getItem(TAAL_OPSLAG);
    if (isTaal(taal)) return taal;
  } catch {
    // Storage can be unavailable.
  }
}

export function bewaarTaal(taal: Taal) {
  try {
    localStorage.setItem(TAAL_OPSLAG, taal);
  } catch {
    // The cookie still persists the choice for server rendering.
  }
  document.cookie = `${TAAL_COOKIE}=${taal}; Path=/; Max-Age=34560000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  document.documentElement.lang = taal;
}

export function clientTaal(): Taal {
  return (
    leesTaal() ??
    (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'nl')
  );
}
