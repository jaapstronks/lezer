// How deep the elements of an untrusted text document nest, and how many the parser would
// build, measured before jsdom builds its tree. jsdom's cost grows with the square of the depth
// (4,000 levels ≈ 0.8 s, 20,000 ≈ 5 s before its stack overflows), and in HTML a few kB of
// formatting tags make the parser rebuild them at every step (90 kB took 4 GB and 88 s).
//
// The measuring runs the same parsers jsdom uses, saxes for XML and parse5 for HTML, with a
// tree of plain objects that stops at the limit: the same tree shape as jsdom's, so no false
// alarm on sloppy but real books and no way around it, in linear time. A regex tag counter
// cannot do this: the HTML parser rebuilds formatting elements, moves nodes (adoption agency)
// and ignores end tags out of scope, which all add depth that no open/close count sees.
// The limits were measured in LZ-9.
import { defaultTreeAdapter, parse, type DefaultTreeAdapterMap, type TreeAdapter } from 'parse5';
import { SaxesParser } from 'saxes';

export type Meting =
  | { te: 'diep'; diepte: number }
  | { te: 'veel'; elementen: number }
  | { te: null; diepte: number; elementen: number };

export interface MeetGrenzen {
  /** Deepest element nesting allowed. */
  diepte: number;
  /** Elements allowed on top of one per character of the document. */
  elementenMarge: number;
}

const XML_TYPES = new Set([
  'application/xml',
  'text/xml',
  'application/xhtml+xml',
  'image/svg+xml',
]);

class Stop extends Error {
  readonly meting: Meting;
  constructor(meting: Meting) {
    super(meting.te ?? 'stop');
    this.meting = meting;
  }
}

/**
 * Measures `bron` the way jsdom's DOMParser would parse it as `type`, and stops as soon as a
 * limit is exceeded. Whatever is not XML is parsed as HTML, as DOMParser does.
 */
export function meetOpmaak(bron: string, type: string, grenzen: MeetGrenzen): Meting {
  const maxElementen = bron.length + grenzen.elementenMarge;
  try {
    return XML_TYPES.has(type)
      ? meetXml(bron, grenzen.diepte, maxElementen)
      : meetHtml(bron, grenzen.diepte, maxElementen);
  } catch (fout) {
    if (fout instanceof Stop) return fout.meting;
    throw fout;
  }
}

// jsdom (browser/parser/xml.js) parses with these options and stops at the first error, so
// what the document holds after that error is never built. Entities declared in the doctype
// are added the way jsdom does it, or this would stop earlier than jsdom on `&eigen;`.
function meetXml(bron: string, max: number, maxElementen: number): Meting {
  const parser = new SaxesParser({ xmlns: true, defaultXMLVersion: '1.0', forceXMLVersion: true });
  let diepte = 0;
  let diepste = 0;
  let elementen = 0;
  parser.on('opentag', () => {
    diepte++;
    elementen++;
    if (diepte > diepste) diepste = diepte;
    if (diepte > max) throw new Stop({ te: 'diep', diepte });
    if (elementen > maxElementen) throw new Stop({ te: 'veel', elementen });
  });
  parser.on('closetag', () => {
    diepte--;
  });
  parser.on('doctype', (dt) => {
    const entiteit = /<!ENTITY ([^ ]+) "([^"]+)">/g;
    let treffer;
    while ((treffer = entiteit.exec(dt))) {
      const [, naam, waarde] = treffer;
      if (!(naam! in parser.ENTITIES)) parser.ENTITIES[naam!] = waarde!;
    }
  });
  parser.on('error', () => {
    throw new Stop({ te: null, diepte: diepste, elementen });
  });
  parser.write(bron).close();
  return { te: null, diepte: diepste, elementen };
}

type Knoop = DefaultTreeAdapterMap['parentNode'] | DefaultTreeAdapterMap['childNode'];

// parse5 with its own plain-object tree, plus a depth per node and an element count. Depth is
// checked where a node is inserted; the adoption agency can still move a subtree one level
// deeper afterwards, so the finished tree is walked once more.
function meetHtml(bron: string, max: number, maxElementen: number): Meting {
  const diepten = new WeakMap<object, number>();
  let elementen = 0;
  const plaats = (ouder: object, kind: object) => {
    const diepte = (diepten.get(ouder) ?? 0) + 1;
    diepten.set(kind, diepte);
    if (diepte > max) throw new Stop({ te: 'diep', diepte });
  };
  const adapter: TreeAdapter<DefaultTreeAdapterMap> = {
    ...defaultTreeAdapter,
    createElement(...args) {
      if (++elementen > maxElementen) throw new Stop({ te: 'veel', elementen });
      return defaultTreeAdapter.createElement(...args);
    },
    appendChild(ouder, kind) {
      plaats(ouder, kind);
      defaultTreeAdapter.appendChild(ouder, kind);
    },
    insertBefore(ouder, kind, referentie) {
      plaats(ouder, kind);
      defaultTreeAdapter.insertBefore(ouder, kind, referentie);
    },
    setTemplateContent(template, inhoud) {
      diepten.set(inhoud, diepten.get(template) ?? 0);
      defaultTreeAdapter.setTemplateContent(template, inhoud);
    },
  };
  const document = parse(bron, { treeAdapter: adapter });

  // Iterative: the tree may be deeper than the limit, and recursion is what overflows.
  let diepste = 0;
  const open: [Knoop, number][] = [[document, 0]];
  while (open.length) {
    const [knoop, diepte] = open.pop()!;
    if (diepte > diepste) {
      diepste = diepte;
      if (diepte > max) return { te: 'diep', diepte };
    }
    const kinderen = 'childNodes' in knoop ? knoop.childNodes : [];
    for (const kind of kinderen) if ('tagName' in kind) open.push([kind, diepte + 1]);
    if ('content' in knoop && knoop.content) open.push([knoop.content, diepte]);
  }
  return { te: null, diepte: diepste, elementen };
}
