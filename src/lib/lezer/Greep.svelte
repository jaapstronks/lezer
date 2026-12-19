<script lang="ts">
  // The grip at the top edge of a sheet on a phone (LZ-53): drag it up for the full screen and
  // down again, or tap it to switch. While dragging the sheet follows the finger (`onsleep` gives
  // its height in px); on release it settles at the nearest of its two heights, or the one a
  // flick points to. A button with a visible name and `aria-expanded`, so the keyboard and
  // VoiceOver switch it too. Only the grip catches the drag: the list or thread below scrolls
  // as before. Hidden on a wide screen, where the panels are columns.
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    vol = $bindable(false),
    basis,
    onsleep,
  }: {
    /** True at the full screen. */
    vol?: boolean;
    /** The sheet's own height as a share of the screen: Markering 0.55, In dit boek 0.92. */
    basis: number;
    /** The height the sheet follows while dragging; null when it settles. */
    onsleep: (px: number | null) => void;
  } = $props();

  /** Past this many px a press is a drag, not a tap. */
  const DREMPEL = 8;
  /** px per ms: faster than this on release decides by direction, not by the nearest height. */
  const VEEG = 0.5;

  let start: { y: number; hoogte: number; t: number } | null = null;
  let laatste = { y: 0, t: 0, v: 0 };
  let sleept = false;
  /** A drag ends in a click as well; that click must not switch back. */
  let negeerKlik = false;

  const hoogten = () => {
    const scherm = window.innerHeight;
    return { laag: basis * scherm, hoog: scherm };
  };

  function neer(event: PointerEvent) {
    if (event.button !== 0) return;
    negeerKlik = false;
    const { laag, hoog } = hoogten();
    start = { y: event.clientY, hoogte: vol ? hoog : laag, t: event.timeStamp };
    laatste = { y: event.clientY, t: event.timeStamp, v: 0 };
    sleept = false;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function beweeg(event: PointerEvent) {
    if (!start) return;
    const dy = event.clientY - start.y;
    if (!sleept && Math.abs(dy) < DREMPEL) return;
    sleept = true;
    const dt = event.timeStamp - laatste.t;
    if (dt > 0)
      laatste = { y: event.clientY, t: event.timeStamp, v: (event.clientY - laatste.y) / dt };
    const { laag, hoog } = hoogten();
    onsleep(Math.round(Math.min(hoog, Math.max(laag * 0.5, start.hoogte - dy))));
  }

  function los(event: PointerEvent) {
    if (!start) return;
    if (sleept) {
      const { laag, hoog } = hoogten();
      const hoogte = Math.min(hoog, Math.max(laag * 0.5, start.hoogte - (event.clientY - start.y)));
      // A recent fast move decides by its direction; otherwise the nearest height.
      const recent = event.timeStamp - laatste.t < 100;
      vol = recent && Math.abs(laatste.v) > VEEG ? laatste.v < 0 : hoogte > (laag + hoog) / 2;
      negeerKlik = true;
      onsleep(null);
    }
    start = null;
    sleept = false;
  }

  function breekAf() {
    if (start && sleept) onsleep(null);
    start = null;
    sleept = false;
  }

  function klik(event: MouseEvent) {
    if (negeerKlik && event.detail > 0) {
      negeerKlik = false;
      return;
    }
    vol = !vol;
  }
</script>

<button
  class="knop greep"
  aria-expanded={vol}
  onpointerdown={neer}
  onpointermove={beweeg}
  onpointerup={los}
  onpointercancel={breekAf}
  onclick={klik}
>
  <span class="streep" aria-hidden="true"></span>
  <span class="naam">{vol ? copy.greep.kleiner : copy.greep.vol}</span>
</button>

<style>
  /* The whole strip is the target (at least 44 px high, full width); a short bar shows where to
     take it, the name says what a tap does. touch-action: none keeps the drag from scrolling the
     page. */
  .greep {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.15rem 0.6rem;
    inline-size: 100%;
    max-inline-size: none;
    min-block-size: 2.75rem;
    padding: 0.25rem 0.5rem;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--color-ink-soft);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    cursor: grab;
  }
  .greep:active {
    cursor: grabbing;
  }
  .streep {
    inline-size: 2.25rem;
    block-size: 0.3rem;
    border-radius: 0.15rem;
    background: var(--color-ink-soft);
    opacity: 0.6;
  }
  .naam {
    font-size: 0.8rem;
    white-space: nowrap;
  }
  @media (min-width: 60rem) {
    .greep {
      display: none;
    }
  }
</style>
