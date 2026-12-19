# Administering Lezer

Lezer is a private, single-user service for DRM-free EPUBs. This guide covers a Linux server with systemd. For a local trial on your computer, use the [README quickstart](../README.md#run-it-locally). You need Node.js 22.18 or newer, npm, Git, and a regular Linux user account with a running systemd user manager. OpenSSL is useful for generating credentials, and SSH is needed for the supplied off-machine backup.

## Install

1. Log in as the account that will own the library. Clone the repository into a persistent directory writable by that account. The installer uses the actual checkout location for both the reader and backup service.

   ```sh
   git clone https://github.com/jaapstronks/lezer.git
   cd lezer
   ORIGIN=https://lezer.example deploy/install.sh
   ```

   Replace `https://lezer.example` with the HTTPS origin your devices will actually use. The first run creates `~/.config/lezer/env` with empty token fields and stops. If an environment file already exists, edit it directly to change the origin.

2. Edit `~/.config/lezer/env`. Generate each of the two tokens independently with `openssl rand -base64 32` and store them securely. The file is private (mode 600). Use one assignment per line, separate comments and no shell commands or variable expansions. See [the configuration example](../.env.example) for the optional settings.

   | Setting | Purpose |
   | --- | --- |
   | `HOST` | `127.0.0.1`, the loopback interface |
   | `PORT` | Local listener, default `8803` |
   | `ORIGIN` | Exact browser origin, without a trailing slash, path or credentials |
   | `LEZER_DATA` | Absolute private directory outside the checkout, default `~/.local/share/lezer` (use an expanded path in the file) |
   | `LEZER_AGENT_TOKEN` | Credential for trusted CLI/MCP clients |
   | `LEZER_PAIR_TOKEN` | Credential used once to pair each reading device |
   | `BODY_SIZE_LIMIT` | Keep `101M` to permit EPUBs up to 100 MB |
   | `NODE_BIN` | Absolute Node executable, managed by the installer |

   Both tokens must be distinct and at least 32 characters long. Keep them out of source control, terminal recordings and shared logs. By default all built-in AI features are off. See [optional AI](../README.md#optional-built-in-ai) before enabling any feature, including what book and annotation data it sends to a provider.

3. Run the installer again. It checks the configuration before building, installs and starts `lezer.service` and `lezer-backup.timer` as user units, then waits for a successful loopback `/health` response. A failed configuration, build, port check, service start or health check returns a nonzero exit status.

   ```sh
   deploy/install.sh
   systemctl --user status lezer.service
   curl --fail http://127.0.0.1:8803/health
   ```

   Use the configured port if you changed it. To keep the user service running after logout and start it on boot, enable lingering for the service user (`sudo loginctl enable-linger "$(id -un)"` if your administrator permits it). The service uses the Node executable selected at installation time. Rerun the installer after changing Node or moving the checkout.

## Optional AI

Use the defaults and choice lists in [optional built-in AI](../README.md#optional-built-in-ai). An explicit model list records the additional aliases tested with this installation. The automatic option always follows the default. For an existing installation, include each previously available model that still works with the installed CLI and account in the appropriate list before restarting. Changing lists never rewrites the database or silently substitutes an unavailable model.

- Claude questions, lookups and automatic contents use `LEZER_CLAUDE_BIN` (default `claude` on the service PATH). The CLI must be authenticated as the service user. The server checks its effective tool list before sending book text.
- Codex questions use `LEZER_CODEX_BIN` (default `codex` on the service PATH). Install a retained copy of the tested release (currently **0.179.0**) and set the absolute executable path. The unit has no installation-specific default path. Authenticate the CLI using file-backed ChatGPT credentials in the service user's `~/.codex/auth.json`. A task runs in its own home, with links to that credential file and its writer lock. The tested release resolves the link before replacing rotated credentials. The per-task home is removed afterwards. The server refuses other CLI versions until their context, tools and credential rotation have been verified and the version check updated.

Verify each configured model against a synthetic EPUB. For Codex, inspect actual inference requests for the five task tools and the three MCP-resource operations, with both resource lists empty, with no global user instructions or skills, and check that each configured model answers via the book-task MCP. Repeat after any CLI update. Treat inference traces as private and remove them after inspecting the synthetic proof. See [agent tools](reference/agent-tools.md) for the question flow.

## Private HTTPS and device pairing

Lezer listens only on `127.0.0.1`. On the server, configure a reverse proxy with a TLS certificate that your devices trust, forwarding the entire origin to `http://127.0.0.1:8803`. Restrict access to your private network (for example Tailscale or WireGuard), using the proxy listener, firewall and network access rules. Keep the application port private. Use a single canonical HTTPS origin on all devices, and set precisely that value in `ORIGIN`. Ensure the proxy accepts uploads of at least 101 MB and supports streaming server-sent events without buffering them.

From a device connected to the private network, open the real HTTPS address followed by `/health` and confirm `{"ok":true}` with a valid certificate. Then open the root address, name the device, enter the pairing token and confirm that the library opens. Import a synthetic or DRM-free EPUB, select a sentence and save a highlight or note. Restart the service with `systemctl --user restart lezer.service`, reopen the reader and confirm that the book and annotation are still present. A loopback health check alone cannot verify the proxy, DNS, TLS or device access.

Pair subsequent devices in the same way. To revoke one, open **Devices** from the library (under **More** on a phone), choose **Unpair** for that device and confirm **Yes, unpair**. Its credential immediately stops working with the server, but an offline copy already downloaded to that device cannot be remotely erased. Changing `LEZER_PAIR_TOKEN` prevents future pairing with the old token; revoke existing devices individually. Changing `LEZER_AGENT_TOKEN` and restarting replaces the external agent credential.

## Choose and verify a backup policy

`LEZER_DATA` is the authoritative library. It contains `lezer.sqlite` (metadata, annotations, reading positions, paired devices and other state) and `boeken/` (content-addressed EPUB files). Depending on activity SQLite may also have WAL and SHM files. The nightly backup uses SQLite `VACUUM INTO` to make a consistent standalone database even while the reader is open, then transfers it and any new EPUB files over SSH. Do not copy just the live SQLite database file as a backup.

For the supplied nightly backup, set the following in `~/.config/lezer/env` and keep the data and backup directories private. Use an SSH account and directory you control, on a separate machine or storage system. Its host key must already be verified and trusted by the service account, and the account needs noninteractive SSH access. The optional key setting selects an identity file. Use ordinary absolute paths without shell metacharacters for the remote directory.

```dotenv
LEZER_BACKUP_SSH=backup@backup.example
LEZER_BACKUP_DIR=/srv/backups/lezer
# LEZER_BACKUP_KEY=/home/reader/.ssh/id_backup
```

```sh
systemctl --user start lezer-backup.service
systemctl --user show lezer-backup.service -p Result -p ExecMainStatus
journalctl --user -u lezer-backup.service --no-pager -n 30
systemctl --user list-timers lezer-backup.timer
```

The backup is a one-shot service, so it returns to inactive when finished. Look for `Result=success` and `ExecMainStatus=0`. A successful run reports a named SQLite snapshot on both machines with matching SHA-256 checksums, and copies missing EPUBs with hash verification. The timer runs daily around 03:45, with up to 10 minutes of random delay. It also catches up after downtime. The included script keeps approximately seven days of local database snapshots and 30 days on the remote. Remote EPUBs are retained indefinitely because older snapshots may reference them, so monitor available storage. A failed configured transfer retains the older local snapshots. With no SSH destination, the script makes only a local snapshot, prunes it to the local retention window and deliberately fails. Local snapshots alone do not protect the EPUB files or against disk loss.

If you use your own backup system, explicitly disable the supplied timer after each installation or update (`systemctl --user disable --now lezer-backup.timer`) and schedule a coordinated backup of both the database and EPUB files to independent storage. One simple manual method is to stop the service, copy the complete data directory to a private backup destination on separate storage, and restart the service. Back up the environment file independently in protected storage, including the credentials and chosen AI settings. Check the latest backup's age and perform a restore test periodically. The nightly job does not back up the environment file.

Optional notifications use `LEZER_NOTIFY_BIN`, a program called with title, text, sound and, for answered questions, a link. The default looks for `~/bin/claude-notify`. Set `LEZER_NOTIFY_BIN=` to disable notifications. Check the backup log and timer regardless of push availability.

## Update and roll back

Before updating, record the installed commit (`git rev-parse HEAD`) and verify that a complete backup of the current data and configuration is available. If you have local changes, resolve them before proceeding. From the checkout on `main`:

```sh
git pull --ff-only
deploy/install.sh
systemctl --user status lezer.service
curl --fail http://127.0.0.1:8803/health
```

Check the real HTTPS address again and open a known book and annotation. Reconfirm your backup choice and enabled timer. If a build fails before restart, the old service may still be running. Diagnose the failure before further changes. For rollback, stop the reader and backup timer, keep a separate copy of the current data, switch the checkout to the recorded commit (`git switch --detach <previous-commit>`), and use a copy of the pre-update backup in a fresh data directory. A newer database may have schema changes the older code cannot read. Follow the restore procedure below and retain both data versions until you have checked the result. Changes made after the snapshot will need separate recovery if you roll back to it.

## Restore and test a backup

Restore the database snapshot and its EPUB files together into a **new, empty** private data directory. Keep the original data directory untouched for recovery. In the following example, replace the remote host, directory and snapshot filename with the ones from your successful backup. Run as the service user.

```sh
systemctl --user stop lezer-backup.timer
systemctl --user stop lezer-backup.service
systemctl --user stop lezer.service
mkdir -p "$HOME/.local/share"
restore=$(mktemp -d "$HOME/.local/share/lezer-restore.XXXXXXXX")
scp backup@backup.example:/srv/backups/lezer/lezer-YYYYMMDDTHHMMSSZ-XXXXXXXX.sqlite "$restore/lezer.sqlite"
scp -r backup@backup.example:/srv/backups/lezer/boeken "$restore/boeken"
chmod 700 "$restore"
chmod 600 "$restore/lezer.sqlite"
```

If you backed up the entire stopped data directory with another tool, restore its contents into the new directory instead. If the remote backup has no books, create an empty `boeken/` directory. Do not mix a snapshot with WAL or SHM files from an earlier database.

From your checkout, check the SQLite file and the copied EPUBs before starting the service:

```sh
node --input-type=module - "$restore/lezer.sqlite" <<'JS'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const check = db.prepare('PRAGMA integrity_check').get();
if (check.integrity_check !== 'ok') process.exit(1);
console.log('SQLite integrity check: ok');
JS
(
  cd "$restore/boeken" || exit 1
  for book in ./*.epub; do
    [ -e "$book" ] || continue
    hash=${book#./}
    printf '%s  %s\n' "${hash%.epub}" "$book" | sha256sum --check || exit 1
  done
)
```

Save the original environment file securely. Edit `LEZER_DATA` in `~/.config/lezer/env` to the absolute path printed by `printf '%s\n' "$restore"`. On a replacement server use the backed-up environment settings, updating Node, paths, port and origin as appropriate. Start the intended version using `deploy/install.sh` and temporarily disable the backup timer until you have verified the restored library. If running a restore drill on the same server, use only a private maintenance window or a separate disposable instance and port.

Check `/health`, pair a test device if needed, open a known EPUB, and confirm a saved highlight and its note by opening the marked passage. Check that the library contains the expected books and that their files open. Review the paired devices, since restoring an older database can also restore old device credentials. Revoke devices that should no longer have access. Once satisfied, reenable the selected backup policy and verify its next run. Keep the original directory until you know that the new store is complete and the current data is backed up.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Installer stops before building | Check Node and npm versions, the checkout path, the environment file, token requirements, origin, port and the private data directory. |
| `systemctl --user` cannot connect to the bus | Log in as the service user, check the user manager and enable lingering if required. Do not install the unit as root. |
| Service cannot become healthy | Run `systemctl --user status lezer.service` and `journalctl --user -u lezer.service --no-pager -n 50`. Check the configured port for a conflicting listener, the selected Node executable, data permissions and startup errors. |
| Loopback health works but the browser cannot connect | Check private-network access, DNS, proxy upstream port, TLS certificate and the real HTTPS `/health`. |
| Pairing or writing returns 403 | Confirm that the browser's exact scheme, hostname and port match `ORIGIN`, and restart after changing it. |
| Import fails | Confirm the EPUB is DRM-free, within the 100 MB limit, and the proxy and adapter allow that upload size. |
| Backup unit fails | Check both SSH destination variables, the host key, batch-mode authentication, remote disk space and permissions. Verify a new remote snapshot and books before considering the issue resolved. |
| AI option missing or request fails | Check that the corresponding optional model is enabled, the server user can run and authenticate its provider CLI, and review the service log. Leave the feature disabled when it is not needed. |

For bug reports, provide only sanitised information: the Lezer commit, Node and OS version, affected browser, reproducible steps with an invented EPUB or sample text, and relevant error codes or redacted log lines. Remove credentials, private URLs, hostnames, file paths, book titles, quotations, notes and other personal data. Never attach the environment file, database, EPUBs, cookies or unredacted logs. See [SECURITY.md](../SECURITY.md) for private vulnerability reporting.
