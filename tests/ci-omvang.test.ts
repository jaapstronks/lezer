// LZ-81: when a push to main may skip the full run. A wrong "yes" leaves code untested on main.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alleenDocs, bewezen, bewijsnaam, type Artefact } from '../scripts/ci-omvang.ts';

test('docs/ and Markdown in the root are docs', () => {
  assert.ok(alleenDocs(['docs/README.md', 'docs/beeld/plank.png', 'CLAUDE.md']));
  assert.ok(alleenDocs(['docs/reference/api.md']));
});

test('one other file makes it code', () => {
  for (const pad of [
    'src/lib/plank.ts',
    'src/lib/vendor/foliate-js/README.md',
    'tests/plank.test.ts',
    'tests-e2e/hulp.ts',
    'package.json',
    'package-lock.json',
    '.github/workflows/verify.yml',
    '.prettierrc',
    'scripts/docs/x.md',
  ])
    assert.equal(alleenDocs(['docs/README.md', pad]), false, pad);
  // No changed files at all is not a known situation.
  assert.equal(alleenDocs([]), false);
});

test('only a live artifact of this repository for exactly this tree is proof', () => {
  const a: Artefact = {
    name: bewijsnaam('abc'),
    expired: false,
    workflow_run: { repository_id: 1, head_repository_id: 1 },
  };
  assert.ok(bewezen([a], 'abc'));
  assert.equal(bewezen([], 'abc'), false);
  assert.equal(bewezen([a], 'abd'), false);
  assert.equal(bewezen([{ ...a, expired: true }], 'abc'), false);
  assert.equal(bewezen([{ ...a, workflow_run: null }], 'abc'), false);
  const fork = { repository_id: 1, head_repository_id: 2 };
  assert.equal(bewezen([{ ...a, workflow_run: fork }], 'abc'), false);
});
