// Request-local language for server error messages; CLI and background workers keep Dutch.
import { AsyncLocalStorage } from 'node:async_hooks';
import { teksten, type Taal } from '../../i18n/taal.ts';

export const verzoekTaal = new AsyncLocalStorage<Taal>();
export const actueleTaal = () => verzoekTaal.getStore() ?? 'nl';

export const fouten = new Proxy(teksten.nl.fouten, {
  get(_target, key: keyof typeof teksten.nl.fouten) {
    return teksten[actueleTaal()].fouten[key];
  },
});
