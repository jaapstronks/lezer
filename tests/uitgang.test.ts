// LZ-5: which links of a book may leave the reader. Only http(s); the href is the book's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkNaarBuiten } from '../src/lib/uitgang.ts';

test('an http(s) link leaves the reader as a parsed URL', () => {
  assert.equal(linkNaarBuiten('https://example.org/a b'), 'https://example.org/a%20b');
  assert.equal(linkNaarBuiten('http://example.org'), 'http://example.org/');
  assert.equal(linkNaarBuiten('  HTTPS://Example.org/x#y '), 'https://example.org/x#y');
});

test('every other scheme and anything unparsable stays inside', () => {
  for (const href of [
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'blob:https://example.org/1',
    'mailto:iemand@example.org',
    'vbscript:x',
    '//example.org/zonder-schema',
    'hoofdstuk2.xhtml',
    'https://',
    '',
  ])
    assert.equal(linkNaarBuiten(href), null, JSON.stringify(href));
});
