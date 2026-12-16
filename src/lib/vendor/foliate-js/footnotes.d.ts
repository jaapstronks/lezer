// Lezer's narrow types for foliate-js footnotes.js: only what src/ uses. See UPSTREAM.md.
import type { View } from './view.js';

export interface VoetnootRender {
  /** The hidden view the handler opened the note's section in; its body now holds the note. */
  view: View;
  href: string;
  type: 'footnote' | 'endnote' | 'note' | 'biblioentry' | 'definition' | null;
  /** True for an <aside> footnote, which a reading system usually hides in the running text. */
  hidden: boolean;
  /** What the reference pointed to: an element, or a Range; its contents were moved out. */
  target: Element | Range | null;
}

export class FootnoteHandler extends EventTarget {
  /** Also treat a superscript link without epub:type or role as a footnote reference. */
  detectFootnotes: boolean;
  /**
   * For a `link` event of the view: when its link is a footnote reference, cancels the event
   * and returns a promise that settles once the note is rendered (`render`). Otherwise undefined.
   */
  handle(book: View['book'], e: CustomEvent<{ a: HTMLAnchorElement; href: string }>):
    | Promise<void>
    | undefined;
  addEventListener(
    type: 'before-render',
    listener: (e: CustomEvent<{ view: View }>) => void,
  ): void;
  addEventListener(type: 'render', listener: (e: CustomEvent<VoetnootRender>) => void): void;
}
