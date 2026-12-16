// A link out of the book (LZ-5). The href is the EPUB's, so it is data: the reader lets only
// http(s) through, as a parsed URL. Everything else (javascript:, data:, file:, custom schemes,
// an unparsable string) stays inside: null. The caller opens it in a tab without opener and
// referrer (src/routes/boek/[id]/+page.svelte).
export function linkNaarBuiten(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
}
