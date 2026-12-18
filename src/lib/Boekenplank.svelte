<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { gebruikTaal } from '../i18n/context.ts';
  import { teksten } from '../i18n/taal.ts';
  import BoekVerwijderen from './BoekVerwijderen.svelte';
  import { GENRES, omslagTint, type Plankboek } from './plank.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    boeken,
    zoekveld,
    zoekresultaten,
    meerOpen,
    onverwijderd,
  }: {
    boeken: Plankboek[];
    zoekveld: Snippet;
    zoekresultaten: Snippet;
    meerOpen: boolean;
    onverwijderd: (boek: Plankboek) => Promise<void>;
  } = $props();
  const tekst = $derived(copy.bibliotheek.plank);
  const velden = ['taal', 'genre', 'auteur', 'status'] as const;
  type Veld = (typeof velden)[number];
  const leeg = () => ({ taal: null, genre: null, auteur: null, status: null });
  let filters = $state<Record<Veld, string | null>>(leeg());
  const zichtbaar = $derived(
    boeken.filter((b) => velden.every((v) => filters[v] === null || b[v] === filters[v])),
  );
  const aantalFilters = $derived(velden.filter((v) => filters[v] !== null).length);
  let filtersOpen = $state(false);
  const weergavesleutel = 'lezer:boekenplank';
  let lijst = $state(false);
  let mislukt = $state<Record<string, boolean>>({});
  // Deleting (LZ-79) is a mode of the shelf: only then a tile has its full title, as editions can
  // share a cover, and a button of its own.
  let verwijderen = $state(false);
  let verwijderknop: HTMLButtonElement | undefined = $state();
  let kandidaat = $state<Plankboek | null>(null);
  let aanleiding: HTMLButtonElement | null = null;
  function sluitVraag() {
    kandidaat = null;
    // Safari gives a clicked button no focus, so the dialog has nothing to give it back to.
    aanleiding?.focus({ preventScroll: true });
  }
  async function isVerwijderd(boek: Plankboek) {
    kandidaat = null;
    await onverwijderd(boek);
    // The tile with the button is gone; the focus goes to the way out of the mode.
    verwijderknop?.focus({ preventScroll: true });
  }
  // On a phone the way out of the mode sits under Meer: closing that ends it.
  $effect(() => {
    if (meerOpen) return () => (verwijderen = false);
  });
  const talen = $derived(new Intl.DisplayNames(taal.lees(), { type: 'language' }));
  onMount(() => {
    try {
      lijst = localStorage.getItem(weergavesleutel) === 'lijst';
    } catch {
      // Storage can be unavailable in the browser.
    }
  });
  function wisselWeergave() {
    lijst = !lijst;
    try {
      localStorage.setItem(weergavesleutel, lijst ? 'lijst' : 'raster');
    } catch {
      // The view still switches without storage.
    }
  }
  function label(veld: Veld, waarde: string) {
    if (!waarde) return tekst.onbekend;
    if (veld === 'genre' || veld === 'status')
      return tekst[waarde as Plankboek['genre'] | Plankboek['status']];
    if (veld === 'taal') {
      try {
        return talen.of(waarde) ?? waarde;
      } catch {
        return waarde;
      }
    }
    return waarde;
  }
  function opties(veld: Veld) {
    if (veld === 'genre') return GENRES;
    if (veld === 'status') return ['ongelezen', 'bezig', 'gelezen'];
    return Array.from(new Set(boeken.map((b) => b[veld]))).sort((a, b) =>
      label(veld, a).localeCompare(label(veld, b), taal.lees()),
    );
  }
</script>

<div class="acties werkbalk">
  {@render zoekveld()}
  <div id="plankopties" class="acties plankopties" class:meerOpen>
    <button
      type="button"
      class="knop filterknop"
      aria-expanded={filtersOpen}
      aria-controls="plankfilters"
      onclick={() => (filtersOpen = !filtersOpen)}
    >
      {tekst.filters}{aantalFilters ? ` (${aantalFilters})` : ''}
    </button>
    <button type="button" class="knop" onclick={wisselWeergave}>
      {lijst ? tekst.raster : tekst.lijst}
    </button>
    <button
      type="button"
      class="knop"
      bind:this={verwijderknop}
      onclick={() => (verwijderen = !verwijderen)}
    >
      {verwijderen ? copy.bibliotheek.verwijderen.klaar : copy.bibliotheek.verwijderen.begin}
    </button>
  </div>
</div>
<fieldset id="plankfilters" class="filters" class:meerOpen hidden={!filtersOpen}>
  <legend>{tekst.filters}</legend>
  {#each velden as veld}
    <label>
      {tekst[veld]}
      <span class="filterkeuze">
        <span class="filterwaarde" aria-hidden="true">
          {filters[veld] === null ? tekst.alle : label(veld, filters[veld])}
        </span>
        <select bind:value={filters[veld]}>
          <option value={null}>{tekst.alle}</option>
          {#each opties(veld) as waarde}
            <option value={waarde}>{label(veld, waarde)}</option>
          {/each}
        </select>
      </span>
    </label>
  {/each}
  {#if aantalFilters}<button class="knop" onclick={() => (filters = leeg())}>
      {tekst.wis}
    </button>{/if}
</fieldset>

{@render zoekresultaten()}
<p class="subtle filterstatus" role="status">
  {#if !zichtbaar.length}{tekst.geen}{:else if aantalFilters}{tekst.aantal(
      zichtbaar.length,
      boeken.length,
    )}{/if}
</p>
<ul class="plank" class:lijst>
  {#each zichtbaar as boek, i (boek.id)}
    {@const auteur = boek.auteur || copy.bibliotheek.onbekendeAuteur}
    {@const heeftOmslag = boek.omslag && !mislukt[boek.id]}
    <li>
      <a
        href="/boek/{boek.id}"
        class="boek"
        aria-label={!lijst && heeftOmslag ? boek.titel : undefined}
        class:miniatuur={lijst && heeftOmslag}
      >
        {#if heeftOmslag}
          <img
            src="/api/boeken/{boek.id}/omslag"
            alt=""
            width="192"
            height="288"
            loading={i === 0 ? 'eager' : 'lazy'}
            onerror={() => (mislukt[boek.id] = true)}
          />
        {:else if !lijst}
          <span class="omslag" style:background-color={omslagTint(boek.id)}>
            <strong>{boek.titel}</strong><span>{auteur}</span>
          </span>
        {/if}
        <span class="boektekst">
          {#if lijst}<strong>{boek.titel}</strong><span>{auteur}</span>{/if}
          {#if boek.fractie !== null}<progress
              max="1"
              value={boek.fractie}
              aria-label={copy.bibliotheek.gelezen(copy.procent(boek.fractie))}
            ></progress>{/if}
          <small class="boekstatus">
            <span>
              {tekst[boek.status]}{boek.fractie === null
                ? ''
                : ' · ' + copy.bibliotheek.gelezen(copy.procent(boek.fractie))}
            </span>
            <span class="bestemming" aria-hidden="true">›</span>
          </small>
        </span>
      </a>
      {#if verwijderen}
        <div class="weg">
          {#if !lijst && heeftOmslag}<strong class="titel">{boek.titel}</strong>{/if}
          <button
            type="button"
            class="knop"
            aria-label={copy.bibliotheek.verwijderen.knopVoor(boek.titel)}
            onclick={(e) => {
              aanleiding = e.currentTarget;
              kandidaat = boek;
            }}
          >
            {copy.bibliotheek.verwijderen.knop}
          </button>
        </div>
      {/if}
    </li>
  {/each}
</ul>

{#if kandidaat}
  {#key kandidaat.id}
    <BoekVerwijderen boek={kandidaat} onverwijderd={isVerwijderd} onsluit={sluitVraag} />
  {/key}
{/if}

<style>
  .werkbalk {
    justify-content: space-between;
    margin-block-start: 1rem;
  }
  .filterstatus:empty {
    margin: 0;
  }
  .filters,
  .plank {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    gap: 1rem;
    min-inline-size: 0;
  }
  .filterknop {
    gap: 0.65em;
  }
  .filterknop::after {
    content: '';
    flex: none;
    inline-size: 0.4em;
    block-size: 0.4em;
    border: solid currentColor;
    border-width: 0 2px 2px 0;
    transform: translateY(-25%) rotate(45deg);
  }
  .filterknop[aria-expanded='true']::after {
    transform: translateY(25%) rotate(225deg);
  }
  .filters[hidden] {
    display: none;
  }
  .filters {
    margin-block-start: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    align-items: end;
  }
  legend {
    font-weight: 700;
    padding-inline: 0.25em;
  }
  label {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }
  /* The native picker fills the field. Its visible value can wrap beside the arrow. */
  .filterkeuze {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35em;
    min-height: 44px;
    background: var(--color-surface);
    border: 1px solid var(--color-line);
    border-radius: 0.4rem;
    padding: 0.25em;
  }
  .filterwaarde {
    overflow-wrap: anywhere;
  }
  .filterkeuze::after {
    content: '';
    inline-size: 0.4em;
    block-size: 0.4em;
    border: solid currentColor;
    border-width: 0 2px 2px 0;
    transform: translateY(-25%) rotate(45deg);
    margin-inline: 0.125em;
  }
  .filterkeuze select {
    position: absolute;
    inset: 0;
    width: 100%;
    min-width: 0;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .filterkeuze:has(select:focus-visible) {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
  .plank {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 11rem), 1fr));
    list-style: none;
    padding: 0;
    margin: 1.5rem 0;
    align-items: start;
  }
  @media (max-width: 40rem) {
    .werkbalk:not(:has(.plankopties.meerOpen, :global(.zoekveld.zoekenOpen))) {
      display: none;
    }
    .plankopties:not(.meerOpen),
    .filters:not(.meerOpen) {
      display: none;
    }
    .plank {
      margin-block-start: 0.75rem;
    }
  }
  .plank.lijst {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
  }
  li {
    container-type: inline-size;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    background: var(--color-surface);
    min-width: 0;
  }
  .lijst li {
    padding: 0.65rem;
  }
  .boek,
  .boektekst,
  .omslag {
    display: grid;
    gap: 0.35rem;
    overflow-wrap: anywhere;
  }
  .boek {
    color: inherit;
    text-decoration: none;
  }
  .plank:not(.lijst) .boek {
    gap: 0;
  }
  .plank:not(.lijst) .boektekst {
    padding: 0.65rem;
  }
  .weg {
    display: grid;
    justify-items: start;
    gap: 0.5rem;
    padding: 0 0.65rem 0.65rem;
  }
  .lijst .weg {
    padding: 0.5rem 0 0;
  }
  .titel {
    font-size: 1.05rem;
    overflow-wrap: anywhere;
  }
  .miniatuur {
    grid-template-columns: min(3.5rem, 18%) minmax(0, 1fr);
    align-items: start;
    gap: 0.5rem;
  }
  .lijst .boektekst strong {
    font-size: 1.05rem;
  }
  img,
  .omslag {
    width: 100%;
    aspect-ratio: 2/3;
    border-radius: 0.3rem;
  }
  .plank:not(.lijst) :is(img, .omslag) {
    border-radius: calc(0.75rem - 1px) calc(0.75rem - 1px) 0 0;
  }
  img {
    height: auto;
    object-fit: contain;
    background: var(--color-bg);
  }
  /* At least 2/3 like a cover, and higher for a long title in large text: with aspect-ratio
     WebKit kept the height and the title spilled out over the buttons above the shelf (LZ-79). */
  .omslag {
    aspect-ratio: auto;
    min-block-size: 150cqi;
    color: white;
    align-content: center;
    padding: 1rem;
    border-inline-start: 0.35rem solid #0003;
  }
  strong {
    font: 600 1.25rem/1.2 var(--font-display);
  }
  progress {
    width: 100%;
    height: 0.3rem;
    accent-color: var(--color-primary);
  }
  .boekstatus {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5em;
  }
  .bestemming {
    flex: none;
    font-size: 1.25em;
    line-height: 1;
  }
  small {
    color: var(--color-ink-soft);
  }
  .knop {
    white-space: normal;
    overflow-wrap: normal;
    hyphens: none;
    max-width: 100%;
  }
</style>
