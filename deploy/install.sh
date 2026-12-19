#!/usr/bin/env bash
# Install or update lezer as a systemd user service on a Linux server.
#
# Idempotent. Owns nothing secret: LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN you add to
# ~/.config/lezer/env yourself. This script only writes the non-secret defaults when ~/.config/lezer/env is missing, refreshes NODE_BIN, keeps config
# and data directories at 700, builds and restarts the unit.
#
# Binds on 127.0.0.1:8803. Put a reverse proxy with TLS in front (Caddy, Tailscale Serve), on a
# private network; ORIGIN is the https address your devices use.
#
# The library (EPUB files) and the SQLite store live in ~/.local/share/lezer, outside the
# checkout, so a redeploy never touches books or annotations. lezer-backup.timer copies a
# snapshot and new books to another machine every night (deploy/backup.sh).
#
# Usage, from the checkout in ~/src/lezer (the units name that path):
#   ORIGIN=https://lezer.example deploy/install.sh     # the first time
#   deploy/install.sh                                  # after an update
set -euo pipefail

[ "$(uname -s)" = Linux ] || { echo "install.sh: alleen voor Linux met systemd" >&2; exit 1; }

repo="$(cd "$(dirname "$0")/.." && pwd)"
conf_dir="$HOME/.config/lezer"
data_dir="$HOME/.local/share/lezer"
env_file="$conf_dir/env"
unit_dir="$HOME/.config/systemd/user"

node_bin="$(command -v node || true)"
if [ -z "$node_bin" ]; then
  node_bin="$HOME/.local/share/fnm/aliases/default/bin/node"
  [ -x "$node_bin" ] || { echo "install.sh: node niet gevonden (PATH of fnm default)" >&2; exit 1; }
fi
case "$node_bin" in
  */fnm_multishells/*) node_bin="$(fnm exec --using=default which node 2>/dev/null || echo "$node_bin")" ;;
esac
node_dir="$(dirname "$node_bin")"
export PATH="$node_dir:$PATH"

mkdir -p "$conf_dir" "$data_dir" "$unit_dir"
chmod 700 "$conf_dir" "$data_dir"

if [ ! -f "$env_file" ]; then
  : "${ORIGIN:?het https-adres van de lezer, bijvoorbeeld ORIGIN=https://lezer.example}"
  umask 077
  cat > "$env_file" <<ENV
# lezer. Non-secret defaults from deploy/install.sh; add LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN.
HOST=127.0.0.1
PORT=8803
ORIGIN=$ORIGIN
LEZER_DATA=$data_dir
LEZER_AGENT_TOKEN=
LEZER_PAIR_TOKEN=
# Above the 100 MB EPUB upload limit, so the API answers an oversize in its own error shape.
BODY_SIZE_LIMIT=101M
NODE_BIN=$node_bin
ENV
  echo "nieuw: $env_file"
else
  grep -q '^NODE_BIN=' "$env_file" && sed -i "s|^NODE_BIN=.*|NODE_BIN=$node_bin|" "$env_file" || echo "NODE_BIN=$node_bin" >> "$env_file"
  grep -q '^BODY_SIZE_LIMIT=' "$env_file" || echo "BODY_SIZE_LIMIT=101M" >> "$env_file"
  echo "bestaand: $env_file (NODE_BIN bijgewerkt, BODY_SIZE_LIMIT aangevuld als die ontbrak)"
fi

# Check the file itself, without sourcing it or exporting its secrets to the build.
"$node_bin" - "$env_file" <<'JS'
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const path = process.argv[2];
const env = parseEnv(readFileSync(path, 'utf8'));
const missing = ['LEZER_AGENT_TOKEN', 'LEZER_PAIR_TOKEN'].filter(name => !env[name]?.trim());
if (missing.length) {
  console.error(`install.sh: missing ${missing.join(' and ')} in ${path}`);
  console.error('Set each missing token (generate a different one with openssl rand -base64 32) and rerun deploy/install.sh.');
  process.exitCode = 1;
}
JS

(cd "$repo" && npm ci --no-audit --no-fund && npm run build)

for unit in lezer.service lezer-backup.service lezer-backup.timer; do
  install -m 0644 "$repo/deploy/$unit" "$unit_dir/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now lezer.service lezer-backup.timer
systemctl --user restart lezer.service
sleep 1
systemctl --user --no-pager --lines=5 status lezer.service || true
echo "lezer: http://127.0.0.1:8803/"
