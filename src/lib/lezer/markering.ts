// How a mark is drawn over the book (LZ-49). The colour is the reader's category and says
// nothing else; whether a mark has something under it (a note, or a thread with the agent) is
// shown apart from the colour: a dotted line under each line of the mark and a dot after its
// last line, both in the theme's ink. So two yellow marks still differ when only one has a note.

/** What decides "has content": a note with text, or at least one message in the thread. */
export interface MetInhoud {
  noot: string | null;
  berichten: readonly unknown[];
}

export const heeftInhoud = (lijst: readonly MetInhoud[]): boolean =>
  lijst.some((a) => Boolean(a.noot?.trim()) || a.berichten.length > 0);

export interface Rechthoek {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The dotted line under one line of the mark: just below the box, its full width. */
export interface Lijn {
  x1: number;
  x2: number;
  y: number;
}

/** The marker after the last line, raised like a note reference. */
export interface Stip {
  cx: number;
  cy: number;
  r: number;
}

/**
 * The shapes for a mark with content, from the line boxes foliate hands the draw function. The
 * last box in reading order carries the dot; for right-to-left text that is its left end. foliate
 * hands a DOMRectList, not an array.
 */
export function inhoudVormen(
  rects: Iterable<Rechthoek>,
  rtl = false,
): { lijnen: Lijn[]; stip: Stip | null } {
  const zichtbaar = Array.from(rects).filter((r) => r.width > 0 && r.height > 0);
  const lijnen = zichtbaar.map((r) => ({
    x1: r.left,
    x2: r.left + r.width,
    y: r.top + r.height + 1,
  }));
  const laatste = zichtbaar.at(-1);
  if (!laatste) return { lijnen, stip: null };
  const r = Math.max(2.5, Math.min(4, laatste.height / 6));
  return {
    lijnen,
    stip: {
      cx: rtl ? laatste.left - r : laatste.left + laatste.width + r,
      cy: laatste.top + r,
      r,
    },
  };
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A draw function for foliate's overlayer: the plain highlight, and for a mark with content the
 * line and the dot on top. The ink comes from `--lezer-inhoud` on foliate-view (it inherits into
 * the overlay's shadow root), so it follows light, sepia and dark.
 */
export function tekenMarkering(
  highlight: (rects: DOMRect[], options: { color?: string }) => SVGElement,
  rects: Iterable<DOMRect>,
  options: { color: string; inhoud: boolean; rtl?: boolean },
): SVGElement {
  const vlak = highlight([...rects], { color: options.color });
  if (!options.inhoud) return vlak;
  const g = document.createElementNS(SVG, 'g');
  g.append(vlak);
  const { lijnen, stip } = inhoudVormen(rects, options.rtl);
  const inkt = 'var(--lezer-inhoud, currentColor)';
  for (const l of lijnen) {
    const el = document.createElementNS(SVG, 'line');
    el.setAttribute('x1', String(l.x1));
    el.setAttribute('x2', String(l.x2));
    el.setAttribute('y1', String(l.y));
    el.setAttribute('y2', String(l.y));
    el.setAttribute('stroke-width', '1.5');
    el.setAttribute('stroke-dasharray', '1.5 3');
    el.setAttribute('stroke-linecap', 'round');
    el.style.stroke = inkt;
    g.append(el);
  }
  if (stip) {
    const el = document.createElementNS(SVG, 'circle');
    el.setAttribute('cx', String(stip.cx));
    el.setAttribute('cy', String(stip.cy));
    el.setAttribute('r', String(stip.r));
    el.style.fill = inkt;
    g.append(el);
  }
  g.dataset['inhoud'] = '';
  return g;
}
