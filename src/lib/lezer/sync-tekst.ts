import { copy as nlCopy } from '../../i18n/nl.ts';
import type { Syncstand } from '../offline/lokaal.ts';

export const syncTekst = (s: Syncstand, copy = nlCopy): string =>
  s.wachtend
    ? copy.sync.wachtend(s.wachtend, s.offline)
    : s.verworpen.length
      ? copy.sync.verworpen(s.verworpen.length)
      : '';
