// Lezer is a private reading service behind a reverse proxy, so it needs a Node server
// (library, annotations and the agent API live in SQLite on the server). adapter-static
// was rejected: a static export cannot hold the annotation store that keeps devices in sync.
//
// CSP from day one, widened in LZ-5 for the EPUB renderer exactly as the LZ-1 spike proved
// necessary. foliate-js renders every section in an
// iframe from a blob: URL and loads the book's styles, images and fonts as blob: (or data:), so
// those sources need blob:. Scripts stay 'self' plus SvelteKit's hashes: that is what keeps a
// script inside an EPUB from running (foliate's own README demands it). frame-ancestors is
// 'self', not 'none': WebKit (Safari on the iPhone) applies the inherited 'none' to foliate's
// blob: iframes and then loads no section at all. LZ-7 names the service worker and the web app
// manifest explicitly (worker-src, manifest-src): both only from 'self'.
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  server: { port: Number(process.env.PORT ?? 5191), strictPort: true },
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      csp: {
        mode: 'auto',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          'style-src': ['self', 'unsafe-inline', 'blob:'],
          'img-src': ['self', 'blob:', 'data:'],
          'font-src': ['self', 'blob:', 'data:'],
          'media-src': ['self', 'blob:'],
          'frame-src': ['blob:'],
          'connect-src': ['self', 'blob:'],
          'frame-ancestors': ['self'],
          'worker-src': ['self'],
          'manifest-src': ['self'],
          'object-src': ['none'],
          'base-uri': ['self'],
          'form-action': ['self'],
        },
      },
    }),
  ],
});
