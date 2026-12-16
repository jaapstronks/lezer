import { readFile } from 'node:fs/promises';
import { boekBestand } from '../../../../../lib/server/boeken.ts';
import { api, vereis } from '../../../../../lib/server/http.ts';

// The EPUB itself, for the reader on a paired device only: books never leave the server
// otherwise (CLAUDE.md decision 6). Immutable: the sha256 is the content.
export const GET = api(async ({ locals, params, request }) => {
  vereis(locals, 'apparaat');
  const { pad, sha256 } = boekBestand(params.id!);
  const etag = `"${sha256}"`;
  const headers = {
    'Cache-Control': 'private, max-age=31536000, immutable',
    ETag: etag,
  };
  if (request.headers.get('if-none-match') === etag)
    return new Response(null, { status: 304, headers });
  const bytes = await readFile(pad);
  return new Response(bytes, {
    headers: { ...headers, 'Content-Type': 'application/epub+zip' },
  });
});
