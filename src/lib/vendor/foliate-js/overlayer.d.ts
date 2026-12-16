// Lezer's narrow types for foliate-js overlayer.js: only what src/ uses. See UPSTREAM.md.
export class Overlayer {
  /** The SVG the drawings sit in, over the section. */
  readonly element: SVGSVGElement;
  /** Draws `range` under `key`; an earlier drawing with the same key goes. */
  add(
    key: string,
    range: Range,
    draw: (rects: DOMRect[], options: never) => SVGElement,
    options?: object,
  ): void;
  remove(key: string): void;
  /** Draw function for `draw-annotation`: a translucent box over each line of the range. */
  static highlight(rects: DOMRect[], options?: { color?: string }): SVGElement;
  /** A rounded outline round each line of the range (LZ-25: search hits). */
  static outline(
    rects: DOMRect[],
    options?: { color?: string; width?: number; radius?: number },
  ): SVGElement;
}
