// What a run of .github/workflows/verify.yml has to do (LZ-81): everything, or only the format
// check. Writes `alles=true|false` for the steps after it. Only a push to main can be light:
//   - every changed file is in docs/ or a Markdown file in the root; nothing in src, tests or the
//     build reads those;
//   - or a pull request already passed the full run on exactly this git tree. That run leaves an
//     artifact with the hash of the tree it tested in its name.
// Anything unclear (a force push, an API error) means everything.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const alleenDocs = (paden: string[]) =>
  paden.length > 0 && paden.every((p) => /^docs\//.test(p) || /^[^/]+\.md$/.test(p));

export const bewijsnaam = (boom: string) => `verify-groen-${boom}`;

export interface Artefact {
  name: string;
  expired: boolean;
  workflow_run: { repository_id: number; head_repository_id: number } | null;
}

/** Not from a fork: there anyone can upload an artifact under any name. */
export const bewezen = (artefacten: Artefact[], boom: string) =>
  artefacten.some(
    (a) =>
      a.name === bewijsnaam(boom) &&
      !a.expired &&
      a.workflow_run !== null &&
      a.workflow_run.head_repository_id === a.workflow_run.repository_id,
  );

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

/** The files between the previous tip of main and this one; null when that tip is gone. */
function gewijzigd(vorige: string): string[] | null {
  try {
    git('fetch', '--quiet', '--depth=1', 'origin', vorige);
    // Without renames: a file moved from src to docs counts under both names.
    return git('diff', '--name-only', '--no-renames', '-z', vorige, 'HEAD')
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

async function artefacten(boom: string): Promise<Artefact[]> {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  try {
    const res = await fetch(
      `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/artifacts?name=${bewijsnaam(boom)}`,
      { headers: { Authorization: `Bearer ${GITHUB_TOKEN}` }, signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return ((await res.json()) as { artifacts: Artefact[] }).artifacts;
  } catch (e) {
    console.log(`Geen antwoord over eerdere runs: ${e}`);
    return [];
  }
}

async function omvang(boom: string): Promise<{ alles: boolean; reden: string }> {
  if (process.env.GITHUB_EVENT_NAME !== 'push') return { alles: true, reden: 'geen push' };
  const paden = gewijzigd(process.env.VORIGE ?? '');
  if (paden && alleenDocs(paden)) return { alles: false, reden: 'alleen documentatie' };
  if (bewezen(await artefacten(boom), boom))
    return { alles: false, reden: `boom ${boom} was al groen op een pull request` };
  return { alles: true, reden: 'code die nog niet getest is' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const boom = git('rev-parse', 'HEAD^{tree}');
  const { alles, reden } = await omvang(boom);
  const regel = `${alles ? 'Volledige verify en e2e' : 'Alleen de opmaakcontrole'}: ${reden}.`;
  console.log(regel);
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `alles=${alles}\nbewijs=${bewijsnaam(boom)}\n`);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${regel}\n`);
}
