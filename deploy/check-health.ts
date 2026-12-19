// Wait for the loopback liveness endpoint after systemd starts the service.
import { setTimeout as wait } from 'node:timers/promises';

const url = `http://127.0.0.1:${process.argv[2]}/health`;
const deadline = Date.now() + 30_000;
while (Date.now() < deadline) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000), redirect: 'error' });
    if (response.status === 200 && (await response.json()).ok === true) process.exit(0);
  } catch {
    // The listener may not have started yet.
  }
  await wait(500);
}
process.exitCode = 1;
