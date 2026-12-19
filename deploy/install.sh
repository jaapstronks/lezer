#!/usr/bin/env bash
# Install or update Lezer as a systemd user service on Linux, from any checkout.
# Usage: ORIGIN=https://lezer.example deploy/install.sh (first time), then deploy/install.sh.
# See docs/administration.md for configuration, private HTTPS, and backup and restore.
set -euo pipefail

fail() { echo "install.sh: $*" >&2; exit 1; }
[ "$(uname -s)" = Linux ] || fail 'Linux with systemd is required.'

repo="$(cd "$(dirname "$0")/.." && pwd -P)"
[ -f "$repo/package.json" ] && [ -f "$repo/deploy/lezer.service" ] || fail 'Use the script from a Lezer checkout.'
# WorkingDirectory is a literal systemd path; percent signs introduce specifiers.
case "$repo" in
  *$'\n'*|*$'\r'*) fail 'The checkout path must be on one line.' ;;
esac
unit_path="${repo//%/%%}"
conf_dir="$HOME/.config/lezer"
env_file="$conf_dir/env"
unit_dir="$HOME/.config/systemd/user"

node_bin="$(command -v node || true)"
if [ -z "$node_bin" ]; then
  node_bin="$HOME/.local/share/fnm/aliases/default/bin/node"
  [ -x "$node_bin" ] || fail 'Node was not found (PATH or fnm default).'
fi
# Resolve temporary fnm paths to the actual executable that systemd can use after logout.
node_dir="$(dirname "$node_bin")"
node_bin="$("$node_bin" -p 'process.execPath')" || fail 'The Node executable could not run.'
"$node_bin" -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)' || fail 'Node 22.18 or newer is required.'
export PATH="$node_dir:$PATH"
command -v npm >/dev/null || fail 'npm was not found.'
command -v systemctl >/dev/null || fail 'systemctl was not found.'

umask 077
mkdir -p "$conf_dir" "$unit_dir"
chmod 700 "$conf_dir"
# Check the file, without sourcing it or exporting its secrets to the build.
port="$("$node_bin" "$repo/deploy/check-config.ts" "$env_file" "$repo")"
systemctl --user show-environment >/dev/null || fail 'The systemd user manager is unavailable. Log in as the service user.'

(cd "$repo" && npm ci --no-audit --no-fund && npm run build)

# Keep the checked-in defaults usable by provisioning at ~/src/lezer, while installing
# both units with the actual checkout location. Bash substitution needs no sed escaping.
for unit in lezer.service lezer-backup.service lezer-backup.timer; do
  contents="$(cat "$repo/deploy/$unit")"
  contents="${contents//%h\/src\/lezer/"$unit_path"}"
  printf '%s\n' "$contents" > "$unit_dir/$unit"
  chmod 644 "$unit_dir/$unit"
done
systemctl --user daemon-reload
systemctl --user enable lezer.service
# Stop the old instance only after a successful build. Before starting the new one,
# ensure another listener cannot supply a misleading /health response.
systemctl --user stop lezer.service
if ! "$node_bin" --input-type=module - "$port" <<'JS'
import { createServer } from 'node:net';
const listener = createServer();
listener.once('error', () => { process.exitCode = 1; });
listener.listen(Number(process.argv[2]), '127.0.0.1', () => listener.close());
JS
then
  fail "Cannot listen on 127.0.0.1:$port. Check for a conflicting listener."
fi
systemctl --user start lezer.service

# A successful systemctl start is not a readiness check. Allow a short startup window
# and require the open liveness endpoint on the configured loopback port to answer.
if ! "$node_bin" "$repo/deploy/check-health.ts" "$port"; then
  fail 'Lezer did not become healthy. Check journalctl --user -u lezer.service.'
fi
systemctl --user is-active --quiet lezer.service || fail 'Lezer is not active. Check journalctl --user -u lezer.service.'
systemctl --user enable --now lezer-backup.timer
echo "Lezer is healthy at http://127.0.0.1:$port/health. Check ORIGIN through your private HTTPS proxy separately."
