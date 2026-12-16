// Reading the SSE stream of GET /api/live in tests (LZ-8).
import { verzoek } from './app.ts';

export interface Gebeurtenis {
  soort: string;
  data: any;
}

export interface Stroom {
  /** The next event of this kind; earlier events of other kinds are skipped. */
  volgende(soort: string, ms?: number): Promise<Gebeurtenis>;
  /** Everything received so far that is not a whole event yet, plus comments. */
  ruw(): string;
  /** Resolves when the server closed the stream. */
  dicht(ms?: number): Promise<boolean>;
  stop(): Promise<void>;
}

export function leesStroom(body: ReadableStream<Uint8Array>): Stroom {
  const lezer = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let alles = '';
  let klaar = false;
  let bezig: Promise<void> | null = null;

  const lees = (): Promise<void> => {
    bezig ??= lezer.read().then(({ done, value }) => {
      bezig = null;
      if (done) klaar = true;
      else {
        const tekst = decoder.decode(value, { stream: true });
        buffer += tekst;
        alles += tekst;
      }
    });
    return bezig;
  };

  const metTijd = <T>(p: Promise<T>, ms: number, wat: string): Promise<T> => {
    let klok: ReturnType<typeof setTimeout> | undefined;
    const tijd = new Promise<never>((_, nee) => {
      klok = setTimeout(() => nee(new Error(`geen ${wat} binnen ${ms} ms`)), ms);
    });
    return Promise.race([p, tijd]).finally(() => clearTimeout(klok));
  };

  return {
    async volgende(soort, ms = 2_000) {
      // A call that timed out stops reading, so it cannot take the event of the next call.
      let afgebroken = false;
      const zoek = async (): Promise<Gebeurtenis> => {
        for (;;) {
          if (afgebroken) throw new Error('afgebroken');
          let einde = buffer.indexOf('\n\n');
          while (einde !== -1) {
            const blok = buffer.slice(0, einde);
            buffer = buffer.slice(einde + 2);
            const regels = blok.split('\n');
            const s = regels.find((r) => r.startsWith('event: '))?.slice(7);
            const d = regels.find((r) => r.startsWith('data: '))?.slice(6);
            if (s === soort) return { soort: s, data: d === undefined ? null : JSON.parse(d) };
            einde = buffer.indexOf('\n\n');
          }
          if (klaar) throw new Error(`stroom dicht zonder ${soort}`);
          await lees();
        }
      };
      return metTijd(zoek(), ms, soort).catch((fout: unknown) => {
        afgebroken = true;
        throw fout;
      });
    },
    ruw: () => alles,
    async dicht(ms = 2_000) {
      const wacht = async () => {
        while (!klaar) await lees();
        return true;
      };
      return metTijd(wacht(), ms, 'einde').catch(() => false);
    },
    stop: () => lezer.cancel(),
  };
}

/** Opens the live channel as the device with this secret (bearer). */
export async function verbindLive(geheim: string): Promise<Stroom> {
  const res = await verzoek('/api/live', { headers: { Authorization: `Bearer ${geheim}` } });
  if (res.status !== 200 || !res.body) throw new Error(`live gaf ${res.status}`);
  return leesStroom(res.body);
}
