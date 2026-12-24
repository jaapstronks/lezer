# Lezer

Lezer is a self-hosted reader for DRM-free EPUB books. Build your library, read and highlight passages, write notes and pick up where you left off on another device. Your books, notes and reading positions sync through your own server. Books you have opened stay available offline, and highlights made offline sync when you reconnect.

![Reading Nietzsche's The Gay Science with a highlighted passage and an agent's answer in the adjacent thread](docs/screenshots/agent-question.png)

An agent can answer questions about highlighted passages directly in the reader. The screenshot shows Nietzsche's _The Gay Science_ in [Thomas Common's public-domain translation](https://www.gutenberg.org/ebooks/52124).

Lezer works as a web app on Mac, iPhone and iPad, with English and Dutch interfaces. The automated browser suite runs in WebKit using desktop Safari and iPhone 13 profiles. The initial renderer was also tested in desktop Chromium.

**Status: a personal project in daily use, shared as it is.** Lezer is designed for one user per server on a private network. Issues and pull requests are welcome, with no guarantee of support.

## Try the demo

[Open the public Lezer demo](https://jaapstronks.github.io/lezer/). It contains two public-domain books and prewritten example annotations and conversations. You can read, search, highlight, bookmark and change the appearance. Changes stay in your browser and can be reset. The demo has no account, import, editing of notes or AI connection. See the [book editions and sources](demo/SOURCES.md).

## Run it locally

Node 22.18 or newer. From a checkout of this repository, run the following commands. No AI account is needed.

```sh
npm ci
node scripts/setup-local.ts
node scripts/maak-fixture.ts .scratch/proefboek.epub
npm run dev
```

Open <http://127.0.0.1:5191> in your browser. Open the local `.env` file and copy the value of `LEZER_PAIR_TOKEN` into the pairing form. Give the device a name, choose English if needed and pair it. Choose **Add book** and select `.scratch/proefboek.epub` from the checkout (or any DRM-free EPUB). Open the book, select a sentence and choose **Highlight**. Stop the server with Ctrl+C and run `npm run dev` again to continue reading. Both the configuration and the library survive a restart.

The setup script creates `.env` with two distinct local tokens. Running it again keeps existing values. Keep `.env` private. `LEZER_AGENT_TOKEN` is for authorised CLI and MCP clients. If you change the development port in `.env`, update `ORIGIN` accordingly and use the new address in your browser.

## Reading features

- Search within a book or across your library, open the table of contents, and bookmark pages.
- Highlight passages with notes and threaded comments. Highlights use both a quote and a position in the EPUB, so they survive changes in font size and layout.
- Choose fonts, text size, line spacing, margins and light, sepia or dark appearance on each device.
- Open EPUB footnotes without leaving the page, and return to your original position after following an internal link.

![The library with a synthetic sample book](docs/screenshots/library.png)

![Reading a sample book with a highlighted passage and note](docs/screenshots/reader.png)

## Run it on a server

Lezer is made for a private network such as Tailscale or WireGuard. It listens on loopback. Put a reverse proxy with TLS in front of it and keep access within your private network. Pair each reading device using the pairing token. Only import books you have the right to read.

Follow the [administration guide](docs/administration.md) to install or update the Linux systemd user service, set up private HTTPS, choose a backup policy and restore from a backup. The installer creates a private environment file on its first run and asks you to fill in two distinct tokens. It checks the running service's loopback `/health` before reporting success.

### Install with an agent

Copy this instruction into a trusted coding agent on the machine where you want to run Lezer:

```text
Install Lezer from https://github.com/jaapstronks/lezer using its README and docs/administration.md. Ask me whether this is a local trial or a persistent Linux server, and for the private HTTPS origin if needed. Keep credentials and library data private and outside git. Verify /health on the configured address, help me pair a device, import the synthetic sample EPUB, save a highlight and confirm that it survives a restart. Choose and test a backup policy with me (including restoring into a fresh directory). Leave built-in AI disabled unless I opt in. Report the working address, configuration location, backup status and any step that still needs my attention.
```

## Install it as an app

On a Mac, iPhone or iPad, Safari can turn your Lezer server into an app with its own icon and window. Start from the address you use for reading, with the device connected to your private network.

**Mac** (macOS Sonoma 14 or later)

1. Open your Lezer address in Safari.
2. Choose **File > Add to Dock**, keep the name `Lezer` and click **Add**.
3. Open Lezer from the Dock or Spotlight. The app is saved in the Applications folder of your home folder. If another launcher such as Raycast does not find it yet, restart that launcher.

**iPhone and iPad**

1. Open your Lezer address in Safari.
2. Tap **Share**, then **Add to Home Screen**. In some Safari layouts, Share is inside the page menu.
3. If you see **Open as Web App**, turn it on. Tap **Add** and open Lezer from the Home Screen.

If the app shows the pairing form, pair it there, even if Safari is already paired: the app can count as a separate device. Open a book once in the app while connected to make it available offline there. The app loads Lezer from your server, so there is no separate app to update.

## Optional built-in AI

Reading, highlights, notes, search, manual contents and sync work without a model or provider account. All built-in AI features are off by default. To enable one, install and authenticate the relevant model CLI on the server and set its model in `.env` locally or in `~/.config/lezer/env` on a systemd installation, then restart Lezer. Each feature has its own setting and sends the following data to a provider.

| Setting | Feature | Data sent |
| --- | --- | --- |
| `LEZER_VRAAG_MODEL` | Questions at highlights | Book and section metadata, the question, thread, note, quote and surrounding text. Also sent are any passages and other highlights the agent retrieves from the same book, including the highlights’ notes, questions, answers, comments and links. Anthropic via Claude CLI, or OpenAI via Codex when Astra or Sol is the configured or selected model. |
| `LEZER_OPZOEK_MODEL` | Look up a selection | Book and section metadata, selected text and nearby context, to Anthropic via Claude CLI. |
| `LEZER_INHOUD_MODEL` | Automatic contents on import when contents are unusable | Book metadata and the passages needed to locate headings, to Anthropic via Claude CLI. |

The built-in question and contents agents receive tools limited to the relevant book. Lookup runs without tools.

Use a Claude model alias (`opus`, `sonnet`, `haiku`, `fable`) or a `claude-*` model ID. For questions, `astra` and `sol` use Codex (`gpt-6.2-astra` and `gpt-6.2-sol`). An absent, empty or whitespace-only default disables that feature, including its startup model checks. Install and test the CLI and models before enabling them.

The automatic choice in Settings follows the corresponding default. To offer additional tested choices, set `LEZER_VRAAG_MODELLEN` to a comma-separated subset of `astra,fable,opus,sol` and `LEZER_OPZOEK_MODELLEN` to a subset of `haiku,sonnet`. Omit either list to offer just Automatic for that feature. Contents uses only its configured Claude model. For example, a Codex-only installation can use `LEZER_VRAAG_MODEL=sol` and `LEZER_VRAAG_MODELLEN=astra,sol` with the other defaults empty. See [AI administration](docs/administration.md#optional-ai) for the CLI and upgrade requirements.

**Upgrading an existing installation:** the previous defaults came from the systemd unit or the CLI. To retain questions and automatic contents, explicitly set `LEZER_VRAAG_MODEL=opus` and `LEZER_INHOUD_MODEL=opus` in the environment file before restarting (or choose only the features you want). Set the corresponding choice lists before upgrading to retain previously offered model choices that were tested on your installation. Stored choices and queued tasks are preserved. If their selected model is no longer available, the reader reports the error and lets you choose an available model in Settings. Restart with `systemctl --user restart lezer` after reinstalling the updated unit. A disabled feature closes previously queued tasks. Old notes and answers stay, and pending questions remain readable. Questions from stale offline clients are saved as notes while questions are disabled.

## Agent clients (CLI and MCP)

You can independently connect an authorised agent to the HTTP API even when built-in AI is disabled. Agents can search books, read sections, mark passages by quote, write notes and replies, and send an open reader to a passage. The agent's operator decides where any retrieved text goes. Keep the agent token private and share it only with trusted clients.

Set `LEZER_URL` to the server address and `LEZER_TOKEN` to the value of `LEZER_AGENT_TOKEN` from `.env` in your local shell. Then, for example:

```sh
node src/cli.ts boeken
node src/cli.ts lees Proefboek --sectie 1 --lengte 500
```

The `lees` example reads the sample book imported in the local quickstart. For MCP, configure your client to launch the stdio server with `node /path/to/checkout/src/cli.ts mcp` and the same two environment variables. The CLI and MCP operations are documented in [`agent-tools`](docs/reference/agent-tools.md) (Dutch).

## Development

```sh
npm run verify          # format, unit tests, types, build
npx playwright install webkit
npm run e2e             # the reader in WebKit, after a build
```

In a fresh disposable checkout after `npm ci` and the WebKit installation, `npm run proef:local` checks the quickstart through a restart. It creates a local `.env`, a test book and a library in that checkout.

The design and contracts are in [`architecture`](docs/reference/architecture.md), [`datamodel`](docs/reference/datamodel.md), [`api`](docs/reference/api.md) and [`agent-tools`](docs/reference/agent-tools.md) (Dutch). Code comments are in English.

## Licence

AGPL-3.0-only, see [`LICENSE`](LICENSE). Code from others keeps its own licence: [`THIRD_PARTY.md`](THIRD_PARTY.md). Security reports: [`SECURITY.md`](SECURITY.md).
