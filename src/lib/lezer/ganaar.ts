// A jump that really lands (LZ-12). foliate's paginator ignores goTo while a page turn is in
// progress (its private #locked, from the tap until 100 ms after the next section has loaded),
// without an error, and view.goTo still resolves. A jump that lands always relocates before goTo
// resolves (#afterScroll dispatches synchronously), so no relocate means it was dropped: wait a
// moment and try again, until the turn is over or the time is up. Without this an `open` from an
// agent that arrives while Jaap turns a page opens the panel on the wrong page.

/** The part of foliate's View this needs; a fake in tests/ganaar.test.ts. */
export interface Springbaar {
  goTo(doel: string | number): Promise<unknown>;
  addEventListener(type: 'relocate', listener: () => void): void;
  removeEventListener(type: 'relocate', listener: () => void): void;
}

export interface GaNaarOpties {
  /** Total time to keep trying, in ms. A section load plus the 100 ms lock fits easily. */
  budget?: number;
  /** Pause between attempts, in ms. */
  pauze?: number;
  /** True when a newer jump took over: stop without trying again. */
  vervangen?: () => boolean;
  wacht?: (ms: number) => Promise<void>;
  nu?: () => number;
}

/**
 * goTo until the view relocates. 'geland' when it did, 'vervangen' when a newer jump took over,
 * 'niet' when the budget ran out. A goTo that throws is left to the caller.
 */
export async function gaNaar(
  view: Springbaar,
  doel: string | number,
  {
    budget = 3_000,
    pauze = 50,
    vervangen = () => false,
    wacht = (ms) => new Promise((klaar) => setTimeout(klaar, ms)),
    nu = () => Date.now(),
  }: GaNaarOpties = {},
): Promise<'geland' | 'vervangen' | 'niet'> {
  const tot = nu() + budget;
  for (;;) {
    let verplaatst = false;
    const bijVerplaatsen = () => (verplaatst = true);
    view.addEventListener('relocate', bijVerplaatsen);
    try {
      await view.goTo(doel);
    } finally {
      view.removeEventListener('relocate', bijVerplaatsen);
    }
    if (verplaatst) return 'geland';
    if (vervangen()) return 'vervangen';
    if (nu() >= tot) return 'niet';
    await wacht(pauze);
    if (vervangen()) return 'vervangen';
  }
}
