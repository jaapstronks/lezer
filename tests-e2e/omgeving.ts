// Shared settings of the browser tests: a server of their own on a throwaway data directory.
export const E2E = {
  poort: 8899,
  origin: 'http://127.0.0.1:8899',
  data: '.scratch/e2e/data',
  sessie: '.scratch/e2e/sessie.json',
  boeken: '.scratch/e2e/boeken.json',
  /** HOME of the server, where the fake claude writes what it saw (LZ-6). */
  thuis: '.scratch/e2e/thuis',
  agentToken: 'e2e-agent-token-0123456789abcdefghijklmnop',
  koppelToken: 'e2e-koppel-token-0123456789abcdefghijklmno',
  /**
   * Where the iPhone project saves its screenshots for a PR: ignored by git by default, so a run
   * leaves `git status` clean. `LEZER_BEWIJS=<dir> npm run e2e` writes them to that
   * folder instead, for a PR that renews the evidence on purpose (LZ-18).
   */
  bewijs: process.env.LEZER_BEWIJS || '.scratch/e2e-bewijs',
};

export interface E2eBoeken {
  gewoon: string;
  boobytrap: string;
  /** A book with footnotes (LZ-24). */
  noten: string;
  /** Device secret of a second device ("iPhone") with a position further on in `gewoon`. */
  anderApparaat: string;
}
