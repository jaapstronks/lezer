#!/usr/bin/env bash
# Nightly backup of lezer to another machine over ssh, via lezer-backup.timer.
#
# Settings from ~/.config/lezer/env (the unit reads it):
#   LEZER_BACKUP_SSH   user@host of the backup machine
#   LEZER_BACKUP_DIR   directory there
#   LEZER_BACKUP_KEY   ssh key for it; optional, default is what ssh itself finds
# Without the first two there is only a local snapshot, and the job fails on purpose: a backup
# that silently stays on one disk is worse than a red unit.
#
# Two parts:
# 1. lezer.sqlite: a VACUUM INTO snapshot (deploy/snapshot.ts), copied as .part, renamed, and
#    checked by sha256; 7 days kept locally, 30 on the backup machine.
# 2. boeken/<sha256>.epub: content-addressed and never changed, so only books the backup machine
#    does not have yet are copied, each checked against its own name. Books deleted in lezer stay
#    there: the snapshots of the last 30 days may still point at them.
set -euo pipefail
umask 077
repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
data="${LEZER_DATA:?LEZER_DATA required}"
node_bin="${NODE_BIN:-node}"
backup_dir="$data/backup"
nas="${LEZER_BACKUP_SSH:-}"
nas_dir="${LEZER_BACKUP_DIR:-}"
ssh_nas=(ssh -o BatchMode=yes -o ConnectTimeout=20)
if [ -n "${LEZER_BACKUP_KEY:-}" ]; then
  ssh_nas+=(-i "$LEZER_BACKUP_KEY" -o IdentitiesOnly=yes -o IdentityAgent=none)
fi
notify_bin="${LEZER_NOTIFY_BIN-$HOME/bin/claude-notify}"
notify_failure() {
  if [ -n "$notify_bin" ]; then
    "$notify_bin" "lezer: backup faalde" "journalctl --user -u lezer-backup" Basso >/dev/null 2>&1 || true
  fi
}
trap notify_failure ERR

install -d -m 700 "$backup_dir"
snapshot="$(mktemp "$backup_dir/lezer-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX.sqlite")"
# VACUUM INTO refuses a target that holds data; an empty reserved name is fine, but remove it
# so the snapshot creates the file itself.
rm -- "$snapshot"
"$node_bin" "$repo_dir/deploy/snapshot.ts" "$data/lezer.sqlite" "$snapshot"
name="$(basename -- "$snapshot")"

# Local retention applies even when the external backup is absent or fails.
find "$backup_dir" -type f -name 'lezer-*.sqlite' -mtime +6 -delete

if [ -z "$nas" ] || [ -z "$nas_dir" ]; then
  echo "lezer-backup: $name staat alleen lokaal; LEZER_BACKUP_SSH en LEZER_BACKUP_DIR ontbreken" >&2
  false # not exit: the ERR trap sends the push
fi

"${ssh_nas[@]}" "$nas" "umask 077 &&
  mkdir -p '$nas_dir/boeken' && chmod 700 '$nas_dir' '$nas_dir/boeken' &&
  cat > '$nas_dir/$name.part' && chmod 600 '$nas_dir/$name.part' &&
  mv '$nas_dir/$name.part' '$nas_dir/$name'" < "$snapshot"
local_hash="$(sha256sum "$snapshot" | cut -d ' ' -f 1)"
remote_hash="$("${ssh_nas[@]}" "$nas" "sha256sum '$nas_dir/$name'" | cut -d ' ' -f 1)"
# `[ ]`, not `[[ ]]`: bash before 4.1 does not stop on a failed `[[ ]]` under set -e, and this
# line is what keeps remote retention from running after a bad copy.
[ "$local_hash" = "$remote_hash" ]

nieuw=0
if [ -d "$data/boeken" ]; then
  aanwezig="$("${ssh_nas[@]}" "$nas" "ls '$nas_dir/boeken'")"
  for pad in "$data"/boeken/*.epub; do
    [ -e "$pad" ] || continue
    boek="$(basename -- "$pad")"
    grep -qxF -- "$boek" <<<"$aanwezig" && continue
    "${ssh_nas[@]}" "$nas" "umask 077 &&
      cat > '$nas_dir/boeken/$boek.part' &&
      mv '$nas_dir/boeken/$boek.part' '$nas_dir/boeken/$boek'" < "$pad"
    remote_hash="$("${ssh_nas[@]}" "$nas" "sha256sum '$nas_dir/boeken/$boek'" | cut -d ' ' -f 1)"
    [ "$remote_hash.epub" = "$boek" ]
    nieuw=$((nieuw + 1))
  done
fi

# A .part is an interrupted transfer; the current run renamed its own already, so anything
# older than a day is abandoned.
"${ssh_nas[@]}" "$nas" "find '$nas_dir' -type f \\( \\( -name 'lezer-*.sqlite' -mtime +29 \\) -o \\( -name '*.part' -mtime +0 \\) \\) -delete"
echo "lezer-backup: $name lokaal en op $nas (sha256 gelijk), $nieuw nieuwe boeken"
