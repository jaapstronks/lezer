// Links into the reader and the one outside address the reader names (LZ-44). A link to a mark is
// /boek/<id>?annotatie=<id>: stable, because a mark's id never changes; a link to a place is
// /boek/<id>?cfi=<start of the page>, like a bookmark. The server puts the first in what agents
// get back (MCP, CLI), the reader copies both, and the push of an answer uses it too. No DOM,
// no server code: tests/links.test.ts runs this in Node.

export const zonderSlash = (basis: string) => basis.replace(/\/+$/, '');

/** The address of a mark, with the panel and its note open once the reader lands. */
export const annotatieLink = (basis: string, boek: string, annotatie: string): string =>
  `${zonderSlash(basis)}/boek/${encodeURIComponent(boek)}?annotatie=${encodeURIComponent(annotatie)}`;

/** The address of a place without a mark: a CFI, the start of the page. */
export const plekLink = (basis: string, boek: string, cfi: string): string =>
  `${zonderSlash(basis)}/boek/${encodeURIComponent(boek)}?cfi=${encodeURIComponent(cfi)}`;

/**
 * Dash, the companion dashboard, opens a document at https://<host>/open/document/<id>. Its host
 * is a setting of the server (LEZER_DASH_HOST); without one no link counts as a Dash document.
 */
const DASH_PAD = '/open/document/';
let dashHost: string | null = null;

/** Called with the server's setting before the first note renders. */
export function zetDashHost(host: string | null): void {
  dashHost = host?.trim().toLowerCase() || null;
}

/**
 * Whether a link opens a Dash document. Only the URL decides, never the link text, so a link
 * cannot say "Dash" and open something else.
 */
export function isDashDocument(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    dashHost !== null &&
    url.host === dashHost &&
    url.pathname.startsWith(DASH_PAD) &&
    url.pathname.length > DASH_PAD.length
  );
}
