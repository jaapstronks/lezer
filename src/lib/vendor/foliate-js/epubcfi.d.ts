// Lezer's narrow types for foliate-js epubcfi.js: only what src/ uses. See UPSTREAM.md.
/** The CFI of a range inside one section document, without the spine step. */
export function fromRange(range: Range): string;
/** Joins a spine step and an in-document CFI with `!`, as one `epubcfi(...)`. */
export function joinIndir(...delen: string[]): string;
/** A range CFI collapsed to its start (or end): a point CFI. A point CFI stays as it is. */
export function collapse(cfi: string, toEnd?: boolean): string;
/** Orders two CFIs in reading order: negative, zero or positive. */
export function compare(a: string, b: string): number;
/** Parses a CFI into its parts; with an indirection, `parent` holds the spine step. */
export function parse(cfi: string): unknown;
/** The range a parsed in-document CFI points at. */
export function toRange(doc: Document, parts: unknown): Range;
