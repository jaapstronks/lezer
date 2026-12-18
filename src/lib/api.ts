// The reader's own client of the Lezer API (LZ-5): same origin, the device cookie travels along,
// and the browser sends Origin on writes (CSRF check in hooks.server.ts). Errors carry the
// server's localized `bericht`, which says what to do next.
import { clientTaal, teksten } from '../i18n/taal.ts';

export class LezerFout extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, bericht: string, details?: unknown) {
    super(bericht);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function vraag<T>(
  pad: string,
  opties: { methode?: string; json?: unknown; body?: BodyInit; type?: string } = {},
): Promise<T> {
  const taal = clientTaal();
  const copy = teksten[taal].copy;
  const headers: Record<string, string> = { 'X-Lezer-Taal': taal };
  let body = opties.body;
  if (opties.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opties.json);
  } else if (opties.type) headers['Content-Type'] = opties.type;
  let res: Response;
  try {
    res = await fetch(pad, { method: opties.methode ?? 'GET', headers, body });
  } catch {
    throw new LezerFout(0, 'netwerk', copy.netwerk);
  }
  const data = (await res.json().catch(() => null)) as
    (T & { fout?: { code: string; bericht: string; details?: unknown } }) | null;
  if (!res.ok || data === null) {
    const fout = data?.fout;
    throw new LezerFout(
      res.status,
      fout?.code ?? 'intern',
      fout?.bericht ?? copy.netwerk,
      fout?.details,
    );
  }
  return data;
}
