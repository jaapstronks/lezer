# Lezer

A self-hosted EPUB reader that agents can operate. Read in the browser on a Mac, iPhone or iPad, with sync through your own server. An agent (Claude Code, Codex or anything that speaks MCP) can read along, mark passages with notes, and answer a question you ask at a highlight; the answer appears in the thread of that highlight.

**Status: a personal project in daily use, made public as it is.** It has one user per server. The interface and the reference documentation are in Dutch; code comments are in English. Issues and pull requests are welcome, but there is no support promise.

## What it does

- A library of DRM-free EPUB files with search across all books, and reading positions per device.
- Highlights with notes and threads, anchored on the quote as well as on an EPUB CFI, so an agent never needs to know a position.
- English and Dutch interface, with a language choice per device from pairing and Settings.
- Offline reading: books you opened stay on the device, and highlights made offline are sent later.
- A CLI and an MCP server with the same operations: read, search, highlight, answer, and send the open reader to a passage.
- Optional, with the `claude` command line tool on the server: ask a question at a highlight, look up a word, and have an agent build a table of contents for a book without one. Those agents only get the tools of this reader, for that one book.

The design is in [`docs/reference/architecture.md`](docs/reference/architecture.md); the contracts are in [`datamodel`](docs/reference/datamodel.md), [`api`](docs/reference/api.md) and [`agent-tools`](docs/reference/agent-tools.md).

## Run it locally

Node 22.18 or newer.

```sh
npm ci
cp .env.example .env    # fill in LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN (openssl rand -base64 32)
npm run dev             # http://127.0.0.1:5173, pair the browser with LEZER_PAIR_TOKEN
npm run verify          # format, unit tests, types, build
npm run e2e             # the reader in WebKit, after a build (once: npx playwright install webkit)
```

The CLI is a client of the HTTP API:

```sh
export LEZER_URL=http://127.0.0.1:5173 LEZER_TOKEN=<LEZER_AGENT_TOKEN from .env>
node scripts/maak-fixture.ts .scratch/proefboek.epub
node src/cli.ts import .scratch/proefboek.epub
node src/cli.ts lees Proefboek --sectie 1 --lengte 500
claude mcp add lezer -e LEZER_URL -e LEZER_TOKEN -- node "$PWD/src/cli.ts" mcp
```

## Run it on a server

Lezer is made for a private network such as Tailscale or WireGuard. It listens on loopback; put a reverse proxy with TLS in front of it. Do not put it on the open internet: pairing is protected by one token, and the books are yours to read, not to distribute.

[`deploy/install.sh`](deploy/install.sh) installs a systemd user service on Linux, with a nightly backup over ssh ([`deploy/backup.sh`](deploy/backup.sh)). The settings are in [`.env.example`](.env.example).

### Optional built-in AI

Reading, highlights, notes, search, manual contents and sync work without a model or provider account. To enable any of the built-in features, set its model in `.env` locally or in `~/.config/lezer/env` on a systemd installation, then restart Lezer.

| Setting | Feature | Data sent |
| --- | --- | --- |
| `LEZER_VRAAG_MODEL=opus` | Questions at highlights | The question, thread, note, quote and surrounding text, plus passages retrieved by the agent. Anthropic for Claude models, OpenAI for Astra or Sol if selected in Settings. |
| `LEZER_OPZOEK_MODEL=sonnet` | Look up a selection | Book metadata, selected text and nearby context, to Anthropic. |
| `LEZER_INHOUD_MODEL=opus` | Automatic contents on import | Book metadata and the passages needed to locate headings, to Anthropic. |

Each setting is independent. Use an explicit Claude model alias (`opus`, `sonnet`, `haiku`, `fable`) or a `claude-*` model ID. An absent, empty or whitespace-only setting disables that feature, including its startup model checks. With questions or lookups enabled, the reader still offers the existing model choices in Settings.

**Upgrading an existing installation:** the previous defaults came from the systemd unit or the CLI. To retain them, explicitly set the models above in the environment file before restarting (or choose only the features you want). Restart with `systemctl --user restart lezer` after reinstalling the updated unit. A disabled feature closes previously queued tasks; old notes and answers stay, and pending questions remain readable. Questions from stale offline clients are saved as notes while questions are disabled.

The independently authorised HTTP, CLI and MCP clients retain their existing rights. They can still read books and write annotations; their operators decide where any retrieved text goes.

## Licence

AGPL-3.0-only, see [`LICENSE`](LICENSE). Code from others keeps its own licence: [`THIRD_PARTY.md`](THIRD_PARTY.md). Security reports: [`SECURITY.md`](SECURITY.md).
