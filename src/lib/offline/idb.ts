// The queue and the local copy in IndexedDB (LZ-7), same behaviour as geheugenOpslag() in
// spiegel.ts. Browser only. One database per origin; wisLokaal() in lokaal.ts deletes it when
// the device is no longer paired.
import {
  nieuwste,
  type Opslag,
  type SpiegelAnnotatie,
  type SpiegelBericht,
  type SpiegelBladwijzer,
} from './spiegel.ts';
import type { Actie, Rij } from './wachtrij.ts';

export const DATABASE = 'lezer';

const verzoek = <T>(v: IDBRequest<T>) =>
  new Promise<T>((goed, fout) => {
    v.onsuccess = () => goed(v.result);
    v.onerror = () => fout(v.error);
  });

const klaar = (t: IDBTransaction) =>
  new Promise<void>((goed, fout) => {
    t.oncomplete = () => goed();
    t.onerror = () => fout(t.error);
    t.onabort = () => fout(t.error);
  });

export async function openIdb(): Promise<Opslag> {
  // Version 2 (LZ-26) adds the bookmarks.
  const open = indexedDB.open(DATABASE, 2);
  open.onupgradeneeded = (e) => {
    const d = open.result;
    if (e.oldVersion < 1) {
      d.createObjectStore('rij', { keyPath: 'nr', autoIncrement: true });
      d.createObjectStore('annotaties', { keyPath: 'id' }).createIndex('boek', 'boek_id');
      d.createObjectStore('berichten', { keyPath: 'id' }).createIndex('annotatie', 'annotatie_id');
      d.createObjectStore('stand');
    }
    if (e.oldVersion < 2) {
      d.createObjectStore('bladwijzers', { keyPath: 'id' }).createIndex('boek', 'boek_id');
      // An older copy synced past bookmarks it could not keep: fetch everything once more.
      if (e.oldVersion >= 1) open.transaction!.objectStore('stand').put(0, 'seq');
    }
  };
  const db = await verzoek(open);
  // Another tab (or wisLokaal) wants to delete or upgrade: let it.
  db.onversionchange = () => db.close();

  return {
    async rij() {
      const t = db.transaction('rij');
      return (await verzoek(t.objectStore('rij').getAll())) as Rij[];
    },
    async zetInRij(actie: Actie) {
      const t = db.transaction('rij', 'readwrite');
      t.objectStore('rij').add({ actie });
      await klaar(t);
    },
    async vervangInRij(nr: number, actie: Actie) {
      const t = db.transaction('rij', 'readwrite');
      t.objectStore('rij').put({ nr, actie });
      await klaar(t);
    },
    async haalUitRij(nr: number) {
      const t = db.transaction('rij', 'readwrite');
      t.objectStore('rij').delete(nr);
      await klaar(t);
    },
    async seq() {
      const t = db.transaction('stand');
      return ((await verzoek(t.objectStore('stand').get('seq'))) as number | undefined) ?? 0;
    },
    async bewaar(b) {
      const t = db.transaction(['annotaties', 'berichten', 'bladwijzers', 'stand'], 'readwrite');
      const annotaties = t.objectStore('annotaties');
      const berichten = t.objectStore('berichten');
      const bladwijzers = t.objectStore('bladwijzers');
      if (b.reset) {
        annotaties.clear();
        berichten.clear();
        bladwijzers.clear();
      }
      // Read-compare-write inside one transaction: a slower answer cannot overwrite a newer row.
      const zet = <T extends { id: string; seq: number }>(winkel: IDBObjectStore, rij: T) => {
        const oud = winkel.get(rij.id);
        oud.onsuccess = () => winkel.put(nieuwste(oud.result as T | undefined, rij));
      };
      for (const a of b.annotaties ?? []) zet(annotaties, a);
      for (const x of b.berichten ?? []) zet(berichten, x);
      for (const x of b.bladwijzers ?? []) zet(bladwijzers, x);
      if (b.seq !== undefined) t.objectStore('stand').put(b.seq, 'seq');
      await klaar(t);
    },
    async spiegelVan(boek: string) {
      const t = db.transaction(['annotaties', 'berichten', 'bladwijzers']);
      const bladwijzers = verzoek(
        t.objectStore('bladwijzers').index('boek').getAll(boek),
      ) as Promise<SpiegelBladwijzer[]>;
      const annotaties = (await verzoek(
        t.objectStore('annotaties').index('boek').getAll(boek),
      )) as SpiegelAnnotatie[];
      const index = t.objectStore('berichten').index('annotatie');
      const draden = await Promise.all(
        annotaties.map((a) => verzoek(index.getAll(a.id)) as Promise<SpiegelBericht[]>),
      );
      return { annotaties, berichten: draden.flat(), bladwijzers: await bladwijzers };
    },
  };
}
