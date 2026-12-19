<script lang="ts">
  // Searching the open book (LZ-25): a field, and the hits as a list grouped under their
  // chapter, each with a bit of context. The reader does the searching (foliate's view.search,
  // so offline too) and keeps the hits when this sheet closes, for the hit bar. The context is
  // book text, so data: rendered as text, never as HTML. A tap hands the hit to the reader,
  // which jumps with its navigation jump (LZ-23) and lights the hit up. Same sheet as the
  // navigation panel: at the bottom on a narrow screen, a column on the right on a wide one.
  // Rows are list entries, not an action group; the heading bar and the field with its button
  // are action groups under the ui-action-layout gate (whole buttons wrap).
  import { onMount, tick } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import { MAX_TREFFERS, perGroep, type Zoekstand } from './zoeken.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    stand,
    actief,
    onzoek,
    onga,
    onsluit,
  }: {
    stand: Zoekstand | null;
    /** The hit the reader is at, marked in the list. */
    actief: number | null;
    onzoek: (vraag: string) => void;
    /** Index into stand.treffers. */
    onga: (index: number) => void;
    onsluit: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let tekst = $state(stand?.vraag ?? '');
  let invoer: HTMLInputElement | undefined = $state();
  let lijst: HTMLElement | undefined = $state();

  const groepen = $derived(stand ? perGroep(stand) : []);
  const status = $derived.by(() => {
    if (!stand) return '';
    const n = stand.treffers.length;
    if (!stand.klaar)
      return [copy.zoeken.bezig(copy.procent(stand.voortgang)), n ? copy.zoeken.aantal(n) : '']
        .filter(Boolean)
        .join(' · ');
    if (!n) return copy.zoeken.geen(stand.vraag);
    return stand.afgekapt ? copy.zoeken.afgekapt(MAX_TREFFERS) : copy.zoeken.aantal(n);
  });

  onMount(() => {
    invoer?.focus();
    invoer?.select();
    // Back in the list after a jump: the hit you are at, in the middle.
    void tick().then(() =>
      lijst?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }),
    );
  });

  function verstuur(event: SubmitEvent) {
    event.preventDefault();
    if (tekst.trim()) onzoek(tekst);
  }

  function toets(event: KeyboardEvent) {
    if (event.key === 'Escape') onsluit();
  }
</script>

<svelte:window onkeydown={toets} />

<section class="zoeken" aria-labelledby="zoeken-kop">
  <div class="balk">
    <h2 id="zoeken-kop">{copy.zoeken.titel}</h2>
    <button class="knop" onclick={onsluit}>{copy.zoeken.sluit}</button>
  </div>

  <form class="acties veld" role="search" onsubmit={verstuur}>
    <input
      type="search"
      aria-label={copy.zoeken.veld}
      maxlength="200"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="search"
      bind:value={tekst}
      bind:this={invoer}
    />
    <button class="knop knop-primair" type="submit" disabled={!tekst.trim()}>
      {copy.zoeken.zoek}
    </button>
  </form>

  <p class="status subtle" role="status">{status}</p>

  <div class="lijst" bind:this={lijst}>
    {#each groepen as groep, g (g)}
      <h3>{groep.label || copy.zoeken.begin}</h3>
      <ol>
        {#each groep.treffers as [treffer, i] (i)}
          <li>
            <button
              class="regel"
              aria-current={i === actief ? 'true' : undefined}
              onclick={() => onga(i)}
            >
              {treffer.voor}<mark>{treffer.woord}</mark>{treffer.na}
            </button>
          </li>
        {/each}
      </ol>
    {/each}
  </div>
</section>

<style>
  /* Same sheet as Navigatie.svelte: the heading, field and status stay put, the list scrolls.
     With big text on a small phone they would leave the list no room: then the list keeps at
     least 10rem and the sheet itself scrolls. */
  .zoeken {
    position: fixed;
    inset-block-end: 0;
    inset-inline: 0;
    block-size: 75dvh;
    display: flex;
    flex-direction: column;
    background: var(--color-surface);
    color: var(--color-ink);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 1rem clamp(1rem, 4vw, 2rem) 0;
    z-index: 20;
    box-sizing: border-box;
    overflow-y: auto;
  }
  @media (min-width: 60rem) {
    .zoeken {
      inset-block: 4rem 1rem;
      inset-inline: auto 1rem;
      inline-size: 26rem;
      block-size: auto;
      border: 1px solid var(--color-line);
      border-radius: 0.75rem;
      box-shadow: 0 8px 24px var(--color-schaduw);
    }
  }
  .balk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h2 {
    font-family: var(--font-display);
    margin: 0;
  }
  .veld {
    margin-block-start: 0.75rem;
  }
  .veld input {
    flex: 1 1 10rem;
    min-inline-size: 0;
    inline-size: auto;
    min-block-size: 44px;
  }
  .status {
    margin: 0.5rem 0;
    font-size: 0.9rem;
    min-block-size: 1.25em;
  }
  .lijst {
    flex: 1 0 10rem;
    min-block-size: 10rem;
    overflow-y: auto;
    padding-block-end: 1.5rem;
    border-top: 1px solid var(--color-line);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--color-line);
  }
  h3 {
    font-size: 0.9rem;
    margin: 1rem 0 0.25rem;
    color: var(--color-ink-soft);
  }
  .regel {
    display: block;
    inline-size: 100%;
    min-block-size: 2.75rem;
    box-sizing: border-box;
    padding: 0.6rem 0.5rem;
    border: 0;
    border-inline-start: 3px solid transparent;
    border-radius: 0.25rem;
    background: none;
    color: inherit;
    font: inherit;
    font-family: Georgia, serif;
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .regel:hover {
    background: var(--color-bg);
  }
  .regel[aria-current] {
    border-inline-start-color: var(--color-ink);
    background: var(--color-bg);
  }
  /* The match: bold and underlined, readable on every colour scheme. */
  mark {
    background: none;
    color: inherit;
    font-weight: 700;
    text-decoration: underline 2px var(--color-primary);
    text-underline-offset: 0.15em;
  }
</style>
