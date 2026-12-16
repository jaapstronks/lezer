import { json } from '@sveltejs/kit';

// Open liveness without token, nothing about books.
export function GET() {
  return json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
