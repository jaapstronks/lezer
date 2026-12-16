// GET /health answers {"ok":true} without a token.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/routes/health/+server.ts';

test('health is open and says ok', async () => {
  const res = GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});
