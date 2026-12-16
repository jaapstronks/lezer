// The reader's colour scheme (LZ-20) before the first paint: a plain file, so it runs under
// script-src 'self' without a hash. Same key and values as src/lib/lezer/leesinstellingen.ts
// (OPSLAG, BALK). The browser bar follows the scheme too (LZ-29): the theme-color meta tag
// stands above this script in app.html, so it is already parsed here.
const BALK = { licht: '#f7f4ee', sepia: '#efe4ca', donker: '#141311' };
try {
  const kleur = JSON.parse(localStorage.getItem('lezer.leesinstellingen') || '{}').kleur;
  if (kleur === 'sepia' || kleur === 'donker') {
    document.documentElement.dataset.thema = kleur;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BALK[kleur]);
  }
} catch {
  // No storage, or a broken value: the light scheme.
}
