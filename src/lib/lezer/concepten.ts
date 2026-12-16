import { SvelteMap } from 'svelte/reactivity';

type Veld = 'noot' | 'bericht';
type Markering = { boek_id: string; id: string };

const PREFIX = 'lezer:concept:';
const sleutel = (a: Markering, veld: Veld) => `${PREFIX}${a.boek_id}:${a.id}:${veld}`;
const concepten = new SvelteMap<string, string>();

export const concept = (a: Markering, veld: Veld) => concepten.get(sleutel(a, veld));

export function laadConcept(a: Markering, veld: Veld) {
  const id = sleutel(a, veld);
  if (!concepten.has(id)) {
    try {
      const tekst = localStorage.getItem(id);
      if (tekst !== null) concepten.set(id, tekst);
    } catch {
      // The panel remains usable when the browser denies storage access.
    }
  }
  return concepten.get(id);
}

export function zetConcept(a: Markering, veld: Veld, tekst: string | undefined) {
  const id = sleutel(a, veld);
  if (tekst === undefined) concepten.delete(id);
  else concepten.set(id, tekst);
  try {
    if (tekst === undefined) localStorage.removeItem(id);
    else localStorage.setItem(id, tekst);
  } catch {
    // Keep the draft in memory as long as this instance of the reader is open.
  }
}

/** Removes draft text when this device's pairing has been revoked. */
export function wisConcepten() {
  concepten.clear();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const id = localStorage.key(i);
      if (id?.startsWith(PREFIX)) localStorage.removeItem(id);
    }
  } catch {
    // The browser may deny access to local storage.
  }
}
