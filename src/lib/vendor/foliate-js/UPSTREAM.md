# foliate-js, gevendord

- Bron: https://github.com/johnfactotum/foliate-js
- Commit: `78914ae` (2026-05-01 19:24:25 +0000)
- Gevendord op: 2026-11-30 (LZ-2).
- Licentie: MIT, zie `LICENSE`.

## Wat er wel en niet in staat

Overgenomen, ongewijzigd: de modules in de root (`epub.js`, `epubcfi.js`, `view.js`, `paginator.js`, `overlayer.js` enzovoort), `vendor/zip.js`, `vendor/fflate.js`, `LICENSE` en `README.md`.

Weggelaten: `pdf.js`, `vendor/pdfjs/`, `ui/`, `reader.html`, `reader.js`, `tests/`, en de build- en lintbestanden (`package.json`, `package-lock.json`, `eslint.config.js`, `rollup/`, `rollup.config.js`). Lezer leest alleen EPUB, en de bundel in `vendor/` is al gebouwd.

## Lokale wijzigingen

- `pdf.js` is een **stub** van Lezer, geen upstreamcode: `view.js` importeert `./pdf.js` dynamisch voor PDF-bestanden, en zonder dat bestand faalt de bundler. De stub gooit een fout.
- `*.d.ts`-bestanden naast de modules (`epub`, `epubcfi`, `view`, `overlayer`, `footnotes`, `search`) zijn van Lezer: smalle types voor alleen wat Lezer gebruikt, zodat eigen code geen `any` nodig heeft. De `.js`-bestanden zelf worden niet getypecheckt (`tsconfig.json` sluit deze map uit).

## Bijwerken

Een bewuste PR: nieuwe commit hier noteren, de citaatgevallen in `tests/anker.test.ts` laten slagen (server en browser geven dezelfde CFI), en de `.d.ts`-bestanden nalopen.
