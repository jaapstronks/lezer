import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const bronbestanden = {
  'BOOKS.md': './SOURCES.md',
  'AGPL-3.0.txt': '../LICENSE',
  'THIRD_PARTY.md': '../THIRD_PARTY.md',
  'foliate-js.txt': '../src/lib/vendor/foliate-js/LICENSE',
  'atkinson.txt': '../node_modules/@fontsource-variable/atkinson-hyperlegible-next/LICENSE',
  'literata.txt': '../node_modules/@fontsource-variable/literata/LICENSE',
  'bricolage.txt': '../node_modules/@fontsource/bricolage-grotesque/LICENSE',
  'funnel.txt': '../node_modules/@fontsource/funnel-sans/LICENSE',
};

/** Fail the static build if a private service module ever enters its dependency graph. */
function demoGrens(): Plugin {
  return {
    name: 'lezer-demo-grens',
    generateBundle() {
      for (const id of this.getModuleIds()) {
        if (
          /\/src\/(?:routes\/|lib\/server\/|hooks\.server\.|service-worker\.|cli\.|lib\/(?:api|live)\.ts|lib\/offline\/(?:lokaal|idb|cachebeleid|wachtrij)\.ts)/.test(
            id,
          )
        )
          this.error(`Private Lezer module in demo: ${id}`);
      }
      for (const [fileName, pad] of Object.entries(bronbestanden))
        this.emitFile({
          type: 'asset',
          fileName: `licenses/${fileName}`,
          source: readFileSync(new URL(pad, import.meta.url)),
        });
    },
  };
}

// A separate entry point and public directory. No SvelteKit routes, server adapter, .env,
// service worker or private installation assets can enter this build.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  envDir: false,
  plugins: [tailwindcss(), svelte(), demoGrens()],
  build: {
    outDir: '../build-demo',
    emptyOutDir: true,
  },
  preview: { host: '127.0.0.1', port: 5193, strictPort: true },
});
