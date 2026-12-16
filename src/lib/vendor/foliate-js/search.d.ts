// Lezer's narrow types for foliate-js search.js: only what src/ and tests/ use. See UPSTREAM.md.
// The reader searches through view.search() (view.d.ts), which yields the items below.

/** A hit's context: the match and up to 50 characters either side, whitespace folded. */
export interface Uitsnede {
  pre: string;
  match: string;
  post: string;
}

/** What view.search() yields: progress, the hits of one section, and 'done' at the end. */
export type Zoekitem =
  | { progress: number }
  | { label?: string | null; subitems: { cfi: string; excerpt: Uitsnede }[] }
  | 'done';

export interface Zoekopties {
  locales?: string;
  /** 'grapheme' finds the query inside words, 'word' only whole words. */
  granularity?: 'grapheme' | 'word';
  /** As Intl.Collator: 'base' ignores case and diacritics, 'variant' matches them exactly. */
  sensitivity?: 'base' | 'accent' | 'case' | 'variant';
}

/** The matching itself, over the text nodes of one document (here in tests/zoeken.test.ts). */
export function search(
  strs: string[],
  query: string,
  options: Zoekopties,
): Generator<{
  range: { startIndex: number; startOffset: number; endIndex: number; endOffset: number };
  excerpt: Uitsnede;
}>;
