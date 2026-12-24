// Finishing a swipe (LZ-101). Let go halfway and foliate puts the page straight: at once, or
// gliding there when the renderer has the attribute `animated`. That attribute also animates the
// buttons and the arrow keys, so it is only there from the moment the finger lets go until the
// page has landed.
//
// foliate cannot interrupt that glide. Putting the page straight again while it runs starts a
// second glide against the first, from a place in between and with the old limits: a quick
// second swipe would be lost. So a finger that lets go during the glide is held back, and let
// through once the page lies still; foliate remembers how fast that finger was.

/** The part of foliate's paginator this needs; a fake in tests/veeg.test.ts. */
export interface Veegbaar extends EventTarget {
  readonly page: number;
  readonly pages: number;
  /** How far the section has scrolled, and the size of one page, in px. */
  readonly start: number;
  readonly size: number;
  toggleAttribute(naam: string, aan?: boolean): boolean;
}

export interface VeegOpties {
  /** Reduced motion: the page goes straight at once. */
  rustig: () => boolean;
  /** Zoomed in, foliate does not put the page straight. */
  ingezoomd: () => boolean;
  nu?: () => number;
}

/** After this long without landing (a section that fails to load) a swipe counts again, in ms. */
const HOOGUIT = 1_000;

/** Returns the touchend listener: capturing, so it runs before foliate's own. */
export function maakVeegAf(
  renderer: Veegbaar,
  { rustig, ingezoomd, nu = () => performance.now() }: VeegOpties,
): (e: Event) => void {
  let sinds: number | null = null;
  let wachtend = false;

  function laatLos(glijdt: boolean) {
    sinds = nu();
    renderer.toggleAttribute('animated', glijdt && !rustig());
  }

  renderer.addEventListener('relocate', () => {
    renderer.toggleAttribute('animated', false);
    // Past the first or last page of a section: the next section is still to come, and it
    // relocates again when it is there.
    if (renderer.page <= 0 || renderer.page >= renderer.pages - 1) return;
    sinds = null;
    if (!wachtend) return;
    wachtend = false;
    laatLos(true);
    renderer.dispatchEvent(new Event('touchend'));
  });

  return (e) => {
    if (ingezoomd()) return;
    if (sinds !== null && nu() - sinds < HOOGUIT) {
      wachtend = true;
      e.stopPropagation();
      return;
    }
    wachtend = false;
    // A tap leaves the page where it was. Pages have a fractional size and scroll places are
    // whole pixels, so foliate would glide over that half pixel too.
    laatLos(Math.abs(renderer.start - renderer.page * renderer.size) > 1);
  };
}
