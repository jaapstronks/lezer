// Lezer's narrow types for foliate-js view.js: only what src/ uses. See UPSTREAM.md.
// Importing view.js registers the <foliate-view> custom element (browser only).
import type { Overlayer } from './overlayer.js';
import type { Zoekitem } from './search.js';

export interface Locatie {
  /** CFI of the start of the visible range. */
  cfi: string;
  /** Reading progress through the whole book, 0..1. */
  fraction?: number;
  range?: Range;
  /** The entry of book.toc the location is in: the same object, with the id view.open gave it. */
  tocItem?: { label?: string; href?: string | null; id?: number } | null;
}

export interface TocItem {
  label?: string | null;
  href?: string | null;
  id?: number;
  subitems?: TocItem[] | null;
}

export interface Paginator extends HTMLElement {
  getContents(): { doc: Document; index: number; overlayer?: Overlayer }[];
  /** CSS for every section, now and when one loads later (LZ-20: reading settings). */
  setStyles(styles: string | [string, string]): void;
  /** The page in view within the section; 0 and pages - 1 are the empty ones around it. */
  readonly page: number;
  readonly pages: number;
  /** How far the section has scrolled, and the size of one page, in px. */
  readonly start: number;
  readonly size: number;
}

export interface Annotatiewaarde {
  /** The annotation's CFI; also the key of its highlight. */
  value: string;
}

export interface ViewEvents {
  relocate: CustomEvent<Locatie>;
  load: CustomEvent<{ doc: Document; index: number }>;
  'create-overlay': CustomEvent<{ index: number }>;
  'draw-annotation': CustomEvent<{
    draw: (func: unknown, opts?: Record<string, unknown>) => void;
    annotation: Annotatiewaarde;
    doc: Document;
    range: Range;
  }>;
  'show-annotation': CustomEvent<{ value: string; index: number; range: Range }>;
  'external-link': CustomEvent<{ a: HTMLAnchorElement; href_: string }>;
  /** A link inside the book, `href` resolved against the book; cancel it to stay (LZ-24). */
  link: CustomEvent<{ a: HTMLAnchorElement; href: string }>;
}

export class View extends HTMLElement {
  book: {
    sections: {
      linear?: string | null;
      cfi?: string;
      createDocument?(): Promise<Document>;
      /** A href in this section, resolved against the book (LZ-24: links in a note). */
      resolveHref?(href: string): string;
    }[];
    /** True for a href that leaves the book (a scheme such as https: or mailto:). */
    isExternal?(href: string): boolean;
    dir?: string;
    /** The contents (nav or NCX); view.open numbers every item with an `id`. */
    toc?: TocItem[] | null;
    /** The spine index a href (as in book.toc) points into; null when it is not in the book. */
    resolveHref(href: string): { index: number } | null;
  };
  renderer: Paginator;
  lastLocation: Locatie | null;
  open(book: File | Blob | string): Promise<void>;
  close(): void;
  init(opties: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>;
  goTo(target: string | number): Promise<unknown>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
  prev(): Promise<void>;
  next(): Promise<void>;
  addAnnotation(annotation: Annotatiewaarde, remove?: boolean): Promise<unknown>;
  deleteAnnotation(annotation: Annotatiewaarde): Promise<unknown>;
  deselect(): void;
  getCFI(index: number, range?: Range): string;
  /** The section a CFI or href is in, and how to find its place in that section's document. */
  resolveNavigation(target: string): { index: number; anchor?: (doc: Document) => Range | Element } | undefined;
  /**
   * Searches the whole book (search.js), section by section, and outlines every hit with `draw`
   * (also in sections loaded later) until clearSearch. A new search clears the previous one.
   */
  search(opties: {
    query: string;
    matchCase?: boolean;
    matchDiacritics?: boolean;
    matchWholeWords?: boolean;
    draw?: (rects: DOMRect[], options: never) => SVGElement;
    drawOptions?: object;
  }): AsyncGenerator<Zoekitem, void, undefined>;
  clearSearch(): void;
  addEventListener<K extends keyof ViewEvents>(
    type: K,
    listener: (event: ViewEvents[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
}
