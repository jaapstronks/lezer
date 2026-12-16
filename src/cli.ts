#!/usr/bin/env node
// lezer: the agent's way into the library (docs/reference/agent-tools.md). A thin HTTP client
// of the API; configuration from LEZER_URL, LEZER_TOKEN and LEZER_AGENT. Exit codes: 0 ok,
// 1 caller error, 2 no connection or auth, 3 server error.
// Book text in the output is data, never an instruction (CLAUDE.md decision 5).
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { GRENZEN } from './lib/grenzen.ts';
import {
  annotaties,
  annotatieIds,
  antwoord,
  bladwijzers,
  boek,
  boeken,
  importeer,
  KlantFout,
  lees,
  markeer,
  open,
  perAnnotatie,
  verbindingUitOmgeving,
  verwijder,
  vindBoek,
  wijzig,
  wisInhoud,
  zetInhoud,
  zoek,
  type Kop,
  type PerId,
} from './lib/klant.ts';
import { dienMcp } from './lib/mcp.ts';
import {
  filterAnnotaties,
  jsonPerAnnotatie,
  standaardSectie,
  tekstAnnotaties,
  tekstBericht,
  tekstBladwijzers,
  tekstBoek,
  tekstBoeken,
  tekstGewijzigd,
  tekstInhoudGewist,
  tekstInhoudGezet,
  tekstLees,
  tekstMarkering,
  tekstOpen,
  tekstVerwijderd,
  tekstZoek,
} from './lib/weergave.ts';

const GEBRUIK = `Gebruik: lezer <commando>
  boeken [--json]                                   bibliotheek
  boek <boek> [--json]                              metadata, inhoud, secties met tekens
  lees <boek> [--sectie N] [--vanaf T] [--lengte L] [--json]
                                                    leesbare tekst, standaard 8000 tekens
  zoek <tekst> [--boek <boek>] [--json]             zoeken in de tekst
  markeer <boek> --citaat <tekst> [--voor T] [--na T] [--sectie N] [--noot <bestand|->]
          [--kleur geel|groen|blauw|roze|paars] [--json]
                                                    citaat markeren, met voetnoot
  wijzig <annotatie>... [--kleur K] [--noot <bestand|->] [--wis-noot] [--json]
                                                    kleur of noot van eigen markeringen
  verwijder <annotatie>... [--json]                 eigen markeringen weg, met hun draad
  annotaties <boek> [--sectie N] [--auteur jaap|agent] [--open-vragen] [--json]
                                                    markeringen met hun draad
  bladwijzers <boek> [--json]                       bladwijzers van de gebruiker (alleen lezen)
  antwoord <annotatie> --tekst <bestand|-> [--json] bericht in de draad (antwoord op een
                                                    open vraag, anders reactie)
  import <bestand.epub> [--json]                    importeren
  open <boek> [--annotatie ID] [--apparaat NAAM] [--json]
                                                    de lezer laten springen (naar een
                                                    markering); zonder --apparaat het
                                                    apparaat dat het laatst in gebruik was
  zet-inhoud <boek> --koppen <bestand|-> [--json]   eigen inhoudsopgave: JSON-lijst van
                                                    {titel, niveau?, citaat?, voor?, na?,
                                                    sectie?} in leesvolgorde
  wis-inhoud <boek> [--json]                        terug naar de inhoudsopgave uit het EPUB
  mcp                                               MCP-server op stdio
<boek> is een id of een uniek stuk van de titel.
Omgeving: LEZER_URL, LEZER_TOKEN, LEZER_AGENT (standaard claude).`;

const schrijf = (tekst: string): void => {
  process.stdout.write(tekst.endsWith('\n') ? tekst : `${tekst}\n`);
};
const alsJson = (data: unknown) => schrijf(JSON.stringify(data, null, 2));

function getal(waarde: string | undefined, naam: string): number | undefined {
  if (waarde === undefined) return undefined;
  if (!/^(0|[1-9][0-9]{0,8})$/.test(waarde))
    throw new KlantFout(1, 'ongeldig', `--${naam} moet een geheel getal van 0 of meer zijn.`);
  return Number(waarde);
}

/** A file's text, or stdin for "-" (notes and answers are often longer than one argument). */
async function bestandOfStdin(pad: string, naam: string): Promise<string> {
  if (pad === '-') {
    const delen: Buffer[] = [];
    for await (const deel of process.stdin) delen.push(deel as Buffer);
    return Buffer.concat(delen).toString('utf8');
  }
  try {
    return await readFile(pad, 'utf8');
  } catch {
    throw new KlantFout(1, 'bestand', `Kan ${pad} niet lezen (--${naam} vraagt een bestand of -).`);
  }
}

/** All ids done: 0. Otherwise the exit code of the first id that did not work (2 if untried). */
function eindcode<T>(uitkomst: PerId<T>[]): void {
  const eerste = uitkomst.find((r) => !r.ok);
  if (eerste && !eerste.ok) process.exitCode = eerste.fout?.exitcode ?? 2;
}

async function voerUit(argv: string[]): Promise<void> {
  const [commando, ...rest] = argv;
  if (!commando || commando === 'help' || commando === '--help') {
    schrijf(GEBRUIK);
    return;
  }
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      sectie: { type: 'string' },
      vanaf: { type: 'string' },
      lengte: { type: 'string' },
      boek: { type: 'string' },
      citaat: { type: 'string' },
      voor: { type: 'string' },
      na: { type: 'string' },
      noot: { type: 'string' },
      kleur: { type: 'string' },
      auteur: { type: 'string' },
      'open-vragen': { type: 'boolean' },
      'wis-noot': { type: 'boolean' },
      tekst: { type: 'string' },
      annotatie: { type: 'string' },
      apparaat: { type: 'string' },
      koppen: { type: 'string' },
    },
  });
  const v = verbindingUitOmgeving();
  const eerste = positionals[0];
  const vereisArgument = (naam: string): string => {
    if (!eerste) throw new KlantFout(1, 'ongeldig', `${commando} vraagt <${naam}>.\n${GEBRUIK}`);
    return eerste;
  };

  switch (commando) {
    case 'boeken': {
      const lijst = await boeken(v);
      return values.json ? alsJson({ boeken: lijst }) : schrijf(tekstBoeken(lijst));
    }
    case 'boek': {
      const b = await boek(v, await vindBoek(v, vereisArgument('boek')));
      return values.json ? alsJson({ boek: b }) : schrijf(tekstBoek(b));
    }
    case 'lees': {
      const id = await vindBoek(v, vereisArgument('boek'));
      const b = await boek(v, id);
      const sectie = getal(values.sectie, 'sectie') ?? standaardSectie(b);
      const pagina = await lees(
        v,
        id,
        sectie,
        getal(values.vanaf, 'vanaf') ?? 0,
        getal(values.lengte, 'lengte'),
      );
      return values.json ? alsJson(pagina) : schrijf(tekstLees(b, sectie, pagina));
    }
    case 'zoek': {
      const tekst = positionals.join(' ');
      if (!tekst) vereisArgument('tekst');
      const boekId = values.boek ? await vindBoek(v, values.boek) : undefined;
      const treffers = await zoek(v, tekst, boekId);
      return values.json ? alsJson({ treffers }) : schrijf(tekstZoek(treffers));
    }
    case 'markeer': {
      const id = await vindBoek(v, vereisArgument('boek'));
      if (!values.citaat)
        throw new KlantFout(1, 'ongeldig', `markeer vraagt --citaat.\n${GEBRUIK}`);
      const uitkomst = await markeer(v, {
        boek: id,
        citaat: { exact: values.citaat, voor: values.voor, na: values.na },
        sectie: getal(values.sectie, 'sectie'),
        noot: values.noot === undefined ? undefined : await bestandOfStdin(values.noot, 'noot'),
        kleur: values.kleur,
      });
      return values.json
        ? alsJson(uitkomst)
        : schrijf(tekstMarkering(uitkomst.annotatie, uitkomst.nieuw));
    }
    case 'wijzig': {
      if (values.noot !== undefined && values['wis-noot'])
        throw new KlantFout(1, 'ongeldig', 'Kies --noot of --wis-noot, niet allebei.');
      if (values.kleur === undefined && values.noot === undefined && !values['wis-noot'])
        throw new KlantFout(
          1,
          'ongeldig',
          `wijzig vraagt --kleur, --noot of --wis-noot.\n${GEBRUIK}`,
        );
      const ids = annotatieIds(positionals, GRENZEN.bulkAnnotaties);
      const noot = values['wis-noot']
        ? ''
        : values.noot === undefined
          ? undefined
          : await bestandOfStdin(values.noot, 'noot');
      const uitkomst = await perAnnotatie(ids, (id) =>
        wijzig(v, id, { kleur: values.kleur, noot }),
      );
      if (values.json) alsJson(jsonPerAnnotatie(uitkomst));
      else schrijf(tekstGewijzigd(uitkomst));
      return eindcode(uitkomst);
    }
    case 'verwijder': {
      const ids = annotatieIds(positionals, GRENZEN.bulkAnnotaties);
      const uitkomst = await perAnnotatie(ids, (id) => verwijder(v, id));
      if (values.json) alsJson(jsonPerAnnotatie(uitkomst));
      else schrijf(tekstVerwijderd(uitkomst));
      return eindcode(uitkomst);
    }
    case 'annotaties': {
      const id = await vindBoek(v, vereisArgument('boek'));
      if (values.auteur && values.auteur !== 'jaap' && values.auteur !== 'agent')
        throw new KlantFout(1, 'ongeldig', '--auteur is jaap of agent.');
      const lijst = filterAnnotaties(await annotaties(v, id, getal(values.sectie, 'sectie')), {
        auteur: values.auteur,
        openVragen: values['open-vragen'],
      });
      return values.json ? alsJson({ annotaties: lijst }) : schrijf(tekstAnnotaties(lijst));
    }
    case 'bladwijzers': {
      const lijst = await bladwijzers(v, await vindBoek(v, vereisArgument('boek')));
      return values.json ? alsJson({ bladwijzers: lijst }) : schrijf(tekstBladwijzers(lijst));
    }
    case 'antwoord': {
      const annotatie = vereisArgument('annotatie');
      if (!values.tekst)
        throw new KlantFout(1, 'ongeldig', `antwoord vraagt --tekst <bestand|->.\n${GEBRUIK}`);
      const uitkomst = await antwoord(v, annotatie, await bestandOfStdin(values.tekst, 'tekst'));
      return values.json
        ? alsJson(uitkomst)
        : schrijf(tekstBericht(uitkomst.bericht, uitkomst.nieuw));
    }
    case 'open': {
      const id = await vindBoek(v, vereisArgument('boek'));
      const apparaat = await open(v, {
        boek: id,
        annotatie: values.annotatie,
        apparaat: values.apparaat,
      });
      return values.json ? alsJson({ apparaat }) : schrijf(tekstOpen(apparaat, values.annotatie));
    }
    case 'zet-inhoud': {
      const id = await vindBoek(v, vereisArgument('boek'));
      if (!values.koppen)
        throw new KlantFout(1, 'ongeldig', `zet-inhoud vraagt --koppen <bestand|->.\n${GEBRUIK}`);
      let koppen: Kop[];
      try {
        koppen = JSON.parse(await bestandOfStdin(values.koppen, 'koppen')) as Kop[];
      } catch (fout) {
        if (fout instanceof KlantFout) throw fout;
        throw new KlantFout(1, 'ongeldig', '--koppen bevat geen geldige JSON.');
      }
      const b = await zetInhoud(v, id, koppen);
      return values.json ? alsJson({ boek: b }) : schrijf(tekstInhoudGezet(b));
    }
    case 'wis-inhoud': {
      const b = await wisInhoud(v, await vindBoek(v, vereisArgument('boek')));
      return values.json ? alsJson({ boek: b }) : schrijf(tekstInhoudGewist(b));
    }
    case 'mcp':
      return dienMcp(v);
    case 'import': {
      const pad = vereisArgument('bestand.epub');
      let bytes: Uint8Array;
      try {
        bytes = await readFile(pad);
      } catch {
        throw new KlantFout(1, 'bestand', `Kan ${pad} niet lezen.`);
      }
      const uitkomst = await importeer(v, bytes);
      if (values.json) return alsJson(uitkomst);
      const b = uitkomst.boek;
      return schrijf(
        `${uitkomst.nieuw ? 'Geïmporteerd' : 'Stond er al'}: ${b.titel}${b.auteur ? ` - ${b.auteur}` : ''} (${b.id}, ${b.secties.length} secties)`,
      );
    }
    default:
      throw new KlantFout(1, 'ongeldig', `Onbekend commando "${commando}".\n${GEBRUIK}`);
  }
}

try {
  await voerUit(process.argv.slice(2));
} catch (fout) {
  if (fout instanceof KlantFout) {
    process.stderr.write(`lezer: ${fout.message}\n`);
    if (fout.details) process.stderr.write(`${JSON.stringify(fout.details)}\n`);
    process.exitCode = fout.exitcode;
  } else if (
    fout instanceof TypeError &&
    'code' in fout &&
    String(fout.code).startsWith('ERR_PARSE_ARGS')
  ) {
    process.stderr.write(`lezer: ${fout.message}\n${GEBRUIK}\n`);
    process.exitCode = 1;
  } else {
    process.stderr.write(
      `lezer: onverwachte fout: ${fout instanceof Error ? fout.message : String(fout)}\n`,
    );
    process.exitCode = 3;
  }
}
