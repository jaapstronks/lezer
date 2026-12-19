import type { Annotatie, Bladwijzer } from '../klant.ts';
import type { OpenOpdracht } from '../live.ts';
import type { Syncstand, schrijf, stand } from '../offline/lokaal.ts';
import type { Actie } from '../offline/wachtrij.ts';
import type { Boekgegevens, Boekwijziging } from '../plank.ts';
import type { InhoudItem } from '../server/epub.ts';
import type { Positie } from '../server/posities.ts';

export interface ReaderData {
  boek: { id: string; titel: string; auteur: string };
  eigenInhoud: InhoudItem[] | null;
  boekgegevens: Boekgegevens;
  annotaties: Annotatie[];
  bladwijzers: Bladwijzer[];
  posities: Positie[];
  apparaat: string;
  dashHost: string | null;
}

/** The reader handles layout, navigation and selection. Its host supplies all I/O. */
export interface ReaderBackend {
  demo?: boolean;
  bibliotheek: string;
  instellingSleutel: string;
  bestand: (boek: string) => Promise<Blob>;
  stand: typeof stand;
  schrijf: typeof schrijf;
  synchroniseer: () => Promise<void>;
  opWijziging: (f: (s: Syncstand) => void) => () => void;
  bijOpen: (f: (o: OpenOpdracht) => boolean) => () => void;
  posities: (boek: string) => Promise<Positie[] | undefined>;
  bewaarPositieBijVertrek: (actie: Extract<Actie, { soort: 'positie' }>) => void;
  wijzigBoek: (boek: string, wijziging: Boekwijziging) => Promise<void>;
  opzoeken: (invoer: {
    boek: string;
    sectie: number;
    selectie: string;
    voor: string;
    na: string;
  }) => Promise<{ tekst: string }>;
  adres: () => URLSearchParams;
  plekLink: (boek: string, cfi: string) => string;
}
