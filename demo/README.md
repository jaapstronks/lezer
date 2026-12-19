# Static demo

The public demo shares `Reader.svelte`, the foliate EPUB renderer, navigation, reading settings, search and footnotes with the private reader. The demo has its own Vite entry point, shelf, sample annotation panel and browser-only backend. Its sample notes and prewritten conversations are available in English and Dutch. Mutable data is stored per book under the `lezer-demo.v1.` prefix in localStorage. Reset removes the demo keys only.

## Build and test

```sh
npm ci
npm run demo:build
npm run demo:preview
npm run demo:test
```

Preview at `http://127.0.0.1:5193/`. Stop the preview before running the browser tests, which start it themselves under `/lezer/` to reproduce the project-site path. The static output is `build-demo/`, which is independent of the Node service's `build/` output. The build rejects private service modules in its dependency graph. Its artifact contains the static page, assets, the two bundled books from [SOURCES.md](SOURCES.md), and license notices. No `.env` is loaded. The demo browser tests inspect the artifact itself and enforce a GET-only, same-origin request allowlist throughout the reading flows.

## Publish an approved version

Destination: [GitHub Pages](https://jaapstronks.github.io/lezer/). Publish through the `Publish demo` Actions workflow from `main` after independent review and merge. At first launch, enable Pages in the repository settings with source **GitHub Actions**. The workflow builds and tests the demo again and uploads only `build-demo/`. Its deployment job has Pages permission and runs only for a build from `main`.

Read back the effective Pages source and public URL. Verify HTTPS, the library, a direct sample highlight link, local marking, appearance, reloading and reset from a fresh browser at the public address. Check the browser request log and ensure the private service receives no traffic. The demo has no notification routes or background jobs. If launch verification fails, disable Pages or redeploy the last reviewed working demo version. Updating the private reader follows its separate [administration guide](../docs/administration.md).
