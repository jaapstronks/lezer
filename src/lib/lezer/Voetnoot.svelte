<script lang="ts">
  // A footnote without leaving the page (LZ-24). The note is book text, so data: it arrives as
  // plain paragraphs (voetnoot.ts) and is rendered as text, never as HTML. A link in it leads
  // only somewhere else inside the book, through the reader's jump with "Terug naar waar je
  // was" (LZ-23), as does "Ga naar de noot". Size, letter and line height follow the reading
  // settings (LZ-20). A sheet at the bottom on a narrow screen, a card on a wide one, like
  // Weergave.svelte; the book stays in view.
  import { onMount } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import { FAMILIES, REGELAFSTANDEN, type Leesinstellingen } from './leesinstellingen.ts';
  import type { NootAlinea, NootSoort } from './voetnoot.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    soort,
    alineas,
    instellingen,
    onga,
    onsluit,
  }: {
    soort: NootSoort;
    alineas: NootAlinea[];
    instellingen: Leesinstellingen;
    /** Jump to a place in the book: the note itself, or a link in it. */
    onga: (href: string | null) => void;
    onsluit: () => void;
  } = $props();

  let kop: HTMLElement | undefined = $state();
  onMount(() => kop?.focus());

  const titel = $derived(copy.voetnoot.soort[soort ?? 'note'] ?? copy.voetnoot.soort.note);
  const stijl = $derived(
    [
      `font-size: ${instellingen.grootte / 100}rem`,
      `line-height: ${REGELAFSTANDEN[instellingen.regelafstand]}`,
      instellingen.letter === 'boek' ? '' : `font-family: ${FAMILIES[instellingen.letter]}`,
    ]
      .filter(Boolean)
      .join('; '),
  );

  function toets(event: KeyboardEvent) {
    if (event.key === 'Escape') onsluit();
  }
</script>

<svelte:window onkeydown={toets} />

<section class="voetnoot" aria-labelledby="voetnoot-kop">
  <div class="balk">
    <h2 id="voetnoot-kop" tabindex="-1" bind:this={kop}>{titel}</h2>
    <button class="knop" onclick={onsluit}>{copy.voetnoot.sluit}</button>
  </div>
  <div class="tekst" style={stijl}>
    {#each alineas as alinea, i (i)}
      <p>
        {#each alinea as stuk, j (j)}
          {#if stuk.href}
            <button class="link" onclick={() => onga(stuk.href!)}>{stuk.tekst}</button>
          {:else}
            {stuk.tekst}
          {/if}
        {/each}
      </p>
    {:else}
      <p class="subtle">{copy.voetnoot.leeg}</p>
    {/each}
  </div>
  <div class="acties">
    <button class="knop" onclick={() => onga(null)}>{copy.voetnoot.gaNaar}</button>
  </div>
</section>

<style>
  .voetnoot {
    position: fixed;
    inset-block-end: 0;
    inset-inline: 0;
    max-block-size: 50dvh;
    overflow-y: auto;
    background: var(--color-surface);
    color: var(--color-ink);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 1rem clamp(1rem, 4vw, 2rem) 1.5rem;
    z-index: 20;
    box-sizing: border-box;
  }
  @media (min-width: 60rem) {
    .voetnoot {
      inset-block: auto 5rem;
      inset-inline: auto 1rem;
      inline-size: 28rem;
      max-block-size: calc(100dvh - 10rem);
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
  .tekst {
    margin-block: 0.75rem 1rem;
    overflow-wrap: anywhere;
  }
  .tekst p {
    margin: 0 0 0.5em;
  }
  /* A link in the note: text in the sentence, but a button, since it jumps inside the reader. */
  .link {
    font: inherit;
    color: var(--color-primary);
    background: none;
    border: 0;
    padding: 0;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
