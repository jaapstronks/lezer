import { getContext } from 'svelte';
import type { Taal } from './taal.ts';

export const TAAL_CONTEXT = Symbol('taal');
export interface TaalContext {
  lees: () => Taal;
  kies: (taal: Taal) => void;
}
export const gebruikTaal = () => getContext<TaalContext>(TAAL_CONTEXT);
