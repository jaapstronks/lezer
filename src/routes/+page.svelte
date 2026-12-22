<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { gebruikTaal } from '../i18n/context.ts';
  import { teksten } from '../i18n/taal.ts';
  import { LezerFout, vraag } from '../lib/api.ts';
  import {
    afgekapt,
    fragmentDelen,
    perBoek,
    trefferLink,
    type BibliotheekTreffer,
  } from '../lib/bibliotheekzoeken.ts';
  import { GRENZEN } from '../lib/grenzen.ts';
  import { bijPlankWijziging } from '../lib/live.ts';
  import type { Plankboek } from '../lib/plank.ts';

  import Prullenbak from '../lib/Prullenbak.svelte';
  import Boekenplank from '../lib/Boekenplank.svelte';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let { data } = $props();
  let actueleBoeken = $state<Plankboek[]>();
  const boeken = $derived(actueleBoeken ?? data.boeken);
  let prullenbak: Prullenbak | undefined;
  let plankNr = 0;
  async function verversPlank() {
    const nr = ++plankNr;
    const uit = await vraag<{ boeken: Plankboek[] }>('/api/plank');
    if (nr !== plankNr) return;
    actueleBoeken = uit.boeken;
    void prullenbak?.ververs();
  }
  onMount(() => bijPlankWijziging(() => void verversPlank().catch(() => {})));

  let invoer: HTMLInputElement | undefined = $state();
  let status = $state('');
  let importfouten = $state<{ naam: string; bericht: string }[]>([]);
  let verversfout = $state(false);
  let bezig = $state(false);
  let meerOpen = $state(false);
  let zoekenOpen = $state(false);
  let zoekinvoer: HTMLInputElement | undefined = $state();

  async function wisselZoeken() {
    zoekenOpen = !zoekenOpen;
    if (!zoekenOpen) return;
    meerOpen = false;
    await tick();
    zoekinvoer?.focus();
  }

  function wisselMeer() {
    meerOpen = !meerOpen;
    if (meerOpen) zoekenOpen = false;
  }

  // Searching the whole library (LZ-34): the server's full-text search over every book. Offline
  // there is no server to ask: say so, rather than show an empty list. The fragment is book text,
  // so data: plain parts, the matched words as <mark>, never {@html}.
  let zoektekst = $state('');
  let zoekNr = 0;
  let zoekuitslag = $state<{
    vraag: string;
    treffers: BibliotheekTreffer[] | null;
    offline?: boolean;
    fout?: string;
  } | null>(null);
  // The agent may have moved a book to the trash since this search started.
  const opPlank = $derived(new Set(boeken.map((b) => b.id)));
  const treffersOpPlank = $derived(zoekuitslag?.treffers?.filter((t) => opPlank.has(t.boek_id)));
  const zoekgroepen = $derived(perBoek(treffersOpPlank ?? []));
  const zoekstatus = $derived.by(() => {
    const u = zoekuitslag;
    if (!u || u.offline || u.fout) return '';
    if (!treffersOpPlank) return copy.bibliotheek.zoeken.bezig;
    if (!treffersOpPlank.length) return copy.bibliotheek.zoeken.geen(u.vraag);
    const aantal = copy.bibliotheek.zoeken.aantal(treffersOpPlank.length, zoekgroepen.length);
    return afgekapt(treffersOpPlank)
      ? `${aantal}. ${copy.bibliotheek.zoeken.afgekapt(treffersOpPlank.length)}`
      : aantal;
  });

  async function zoekOveral(event: SubmitEvent) {
    event.preventDefault();
    const q = zoektekst.trim();
    if (!q) return;
    const nr = ++zoekNr;
    if (!navigator.onLine) {
      zoekuitslag = { vraag: q, treffers: null, offline: true };
      return;
    }
    zoekuitslag = { vraag: q, treffers: null };
    try {
      const { treffers } = await vraag<{ treffers: BibliotheekTreffer[] }>(
        `/api/zoek?${new URLSearchParams({ q })}`,
      );
      if (nr === zoekNr) zoekuitslag = { vraag: q, treffers };
    } catch (e) {
      if (nr !== zoekNr) return;
      // No answer at all (status 0): no connection.
      zoekuitslag =
        e instanceof LezerFout && e.status !== 0
          ? { vraag: q, treffers: null, fout: e.message }
          : { vraag: q, treffers: null, offline: true };
    }
  }

  /** An emptied field (also the field's own clear button) takes the hits away. */
  function bijInvoer() {
    if (zoektekst.trim()) return;
    zoekNr++;
    zoekuitslag = null;
  }

  async function naWijziging(bericht: string) {
    status = bericht;
    importfouten = [];
    verversfout = false;
    try {
      await verversPlank();
    } catch {
      verversfout = true;
    }
  }

  async function voegToe() {
    const bestanden = Array.from(invoer?.files ?? []);
    if (bezig || !bestanden.length) return;
    bezig = true;
    importfouten = [];
    verversfout = false;
    const toegevoegd: string[] = [];
    const aanwezig: string[] = [];
    const mislukt: typeof importfouten = [];
    try {
      for (const bestand of bestanden) {
        status = copy.bibliotheek.bezig(bestand.name);
        try {
          const { boek, nieuw } = await vraag<{ boek: { titel: string }; nieuw: boolean }>(
            '/api/boeken',
            { methode: 'POST', body: bestand, type: 'application/epub+zip' },
          );
          (nieuw ? toegevoegd : aanwezig).push(boek.titel);
        } catch (e) {
          mislukt.push({
            naam: bestand.name,
            bericht: e instanceof LezerFout ? e.message : copy.netwerk,
          });
        }
      }
      await verversPlank();
    } catch {
      verversfout = true;
    } finally {
      status = [
        toegevoegd.length ? copy.bibliotheek.toegevoegd(toegevoegd) : '',
        aanwezig.length ? copy.bibliotheek.alAanwezig(aanwezig) : '',
      ]
        .filter(Boolean)
        .join(' ');
      importfouten = mislukt;
      bezig = false;
      if (invoer) invoer.value = '';
    }
  }
</script>

<svelte:head>
  <title>{copy.title}</title>
</svelte:head>

<main class="shell" class:brede-bibliotheek={boeken.length > 0}>
  <header class="kop">
    <h1>{copy.bibliotheek.titel}</h1>
    <div class="acties snel">
      <button
        class="knop"
        type="button"
        aria-label={copy.bibliotheek.zoeken.titel}
        aria-expanded={zoekenOpen}
        aria-controls="bibliotheekzoekveld"
        onclick={wisselZoeken}
      >
        {copy.bibliotheek.zoeken.zoek}
      </button>
      <button
        class="knop"
        type="button"
        aria-expanded={meerOpen}
        aria-controls={boeken.length ? 'bibliotheekbeheer plankopties' : 'bibliotheekbeheer'}
        onclick={wisselMeer}
      >
        {copy.bibliotheek.meer}
      </button>
    </div>
    <div id="bibliotheekbeheer" class="acties beheer" class:meerOpen class:leeg={!boeken.length}>
      <label class="knop knop-primair toevoegen" class:bezig>
        {copy.bibliotheek.toevoegen}
        <input
          bind:this={invoer}
          type="file"
          accept=".epub,application/epub+zip"
          multiple
          disabled={!invoer || bezig}
          onchange={voegToe}
        />
      </label>
      <Prullenbak
        bind:this={prullenbak}
        onhersteld={(titel) => naWijziging(copy.bibliotheek.prullenbak.gelukt(titel))}
      />
      <a class="knop" href="/instellingen">{copy.instellingen.titel}</a>
      <a class="knop" href="/apparaten">{copy.bibliotheek.apparaten}</a>
    </div>
  </header>

  <p class="subtle importstatus" aria-live="polite">{status}</p>
  {#if importfouten.length}
    <div class="melding melding-fout" role="alert">
      {copy.bibliotheek.importMislukt(importfouten.length)}
      <ul class="importfouten">
        {#each importfouten as fout}
          <li><strong>{fout.naam}</strong> · {fout.bericht}</li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if verversfout}
    <p class="melding melding-fout" role="alert">{copy.bibliotheek.verversfout}</p>
  {/if}

  {#snippet zoekveld()}
    <form
      id="bibliotheekzoekveld"
      class="acties zoekveld"
      class:zoekenOpen
      role="search"
      onsubmit={zoekOveral}
    >
      <label class="zoeklabel" for="bibliotheekzoekinvoer">{copy.bibliotheek.zoeken.veld}</label>
      <input
        bind:this={zoekinvoer}
        id="bibliotheekzoekinvoer"
        type="search"
        aria-label={copy.bibliotheek.zoeken.veld}
        placeholder={copy.bibliotheek.zoeken.veld}
        maxlength={GRENZEN.zoekVraagTekens}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="search"
        bind:value={zoektekst}
        oninput={bijInvoer}
      />
      <button class="knop" type="submit" disabled={!zoektekst.trim()}>
        {copy.bibliotheek.zoeken.zoek}
      </button>
    </form>
  {/snippet}

  {#snippet zoekresultaten()}
    <section class="overal" class:zoekenOpen aria-label={copy.bibliotheek.zoeken.titel}>
      <p class="subtle zoekstatus" role="status">{zoekstatus}</p>
      {#if zoekuitslag?.offline}
        <p class="melding" role="alert">{copy.bibliotheek.zoeken.offline}</p>
      {:else if zoekuitslag?.fout}
        <p class="melding melding-fout" role="alert">{zoekuitslag.fout}</p>
      {/if}
      {#if zoekgroepen.length && zoekuitslag}
        {@const q = zoekuitslag.vraag}
        <div class="treffers">
          {#each zoekgroepen as groep (groep.boek_id)}
            <h2>{groep.boek_titel}</h2>
            <ol>
              {#each groep.treffers as t, i (i)}
                <li>
                  <a class="treffer" href={trefferLink(t, q)}>
                    <span class="trefferkop subtle klein">
                      <span>
                        {t.sectie_titel || copy.bibliotheek.zoeken.sectie(t.sectie_idx + 1)}
                      </span>
                      <span aria-hidden="true">›</span>
                    </span>
                    <span class="fragment">
                      {#each fragmentDelen(t.fragment) as deel, d (d)}
                        {#if deel.nadruk}<mark>{deel.tekst}</mark>{:else}{deel.tekst}{/if}
                      {/each}
                    </span>
                  </a>
                </li>
              {/each}
            </ol>
          {/each}
        </div>
      {/if}
    </section>
  {/snippet}

  {#if boeken.length === 0}
    <div class="lege-zoekbalk">{@render zoekveld()}</div>
    {@render zoekresultaten()}
    <p class="subtle">{copy.bibliotheek.leeg}</p>
  {:else}
    <Boekenplank
      {boeken}
      {zoekveld}
      {zoekresultaten}
      {meerOpen}
      onverwijderd={(boek) => naWijziging(copy.bibliotheek.verwijderen.gelukt(boek.titel))}
    />
  {/if}
</main>

<style>
  .brede-bibliotheek {
    max-width: 86rem;
  }
  .kop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  /* A flex item is at least its min-content wide; without this a long word in the heading
     (no hyphenation dictionary, as in WebKit on Linux) widens the page. */
  .kop h1 {
    margin: 0;
    min-inline-size: 0;
  }
  .snel {
    display: none;
  }
  .beheer a::after {
    content: '';
    inline-size: 0.4em;
    block-size: 0.4em;
    margin-inline-start: 0.6em;
    border: solid currentColor;
    border-width: 2px 2px 0 0;
    transform: rotate(45deg);
    flex: none;
  }
  /* The invisible file input covers the button; the button clips it, so a browser that gives a
     file input a minimum width of its own cannot let it widen the page. */
  .toevoegen {
    margin: 0;
    font-weight: inherit;
    position: relative;
    overflow: hidden;
  }
  .toevoegen input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    inline-size: 100%;
  }
  .toevoegen:focus-within {
    outline: 3px solid var(--color-primary);
    outline-offset: 2px;
  }
  .bezig {
    opacity: 0.6;
  }
  .importstatus:empty {
    margin: 0;
  }
  .importstatus,
  .importfouten {
    overflow-wrap: anywhere;
  }
  .klein {
    font-size: 0.85rem;
  }
  /* The field and its button: an action group, the button wraps under the field when the two
     do not fit (ui-action-layout gate). */
  .lege-zoekbalk {
    margin-block-start: 1rem;
  }
  .zoekveld {
    flex: 1 1 24rem;
    max-inline-size: 32rem;
    min-inline-size: 0;
  }
  .zoeklabel {
    display: none;
  }
  @media (max-width: 40rem) {
    .kop {
      column-gap: 0.5rem;
    }
    .kop h1 {
      font-size: 1.4rem;
    }
    .snel {
      display: flex;
      gap: 0.35rem;
    }
    .snel .knop {
      padding-inline: 0.65em;
    }
    .snel [aria-expanded='true'] {
      border-color: var(--color-primary);
    }
    .beheer {
      flex-basis: 100%;
    }
    .beheer:not(.meerOpen, .leeg),
    .beheer.leeg:not(.meerOpen) :global(button),
    .beheer.leeg:not(.meerOpen) a,
    .zoekveld:not(.zoekenOpen),
    .overal:not(.zoekenOpen) {
      display: none;
    }
    .zoekveld {
      flex-basis: 100%;
    }
    .zoeklabel {
      display: block;
      flex-basis: 100%;
      margin: 0;
    }
    .zoekveld input::placeholder {
      color: transparent;
    }
  }
  .zoekveld input {
    flex: 1 1 12rem;
    min-inline-size: 0;
    inline-size: auto;
    min-block-size: 44px;
  }
  .overal {
    max-inline-size: 54rem;
  }
  .zoekstatus {
    margin: 0.5rem 0;
    font-size: 0.9rem;
  }
  .zoekstatus:empty {
    margin: 0;
  }
  .treffers h2 {
    font-family: var(--font-display);
    font-size: 1.05rem;
    margin: 1rem 0 0.25rem;
  }
  .treffers ol {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    background: var(--color-surface);
  }
  .treffers li + li {
    border-top: 1px solid var(--color-line);
  }
  .treffer {
    display: grid;
    gap: 0.15rem;
    min-block-size: 2.75rem;
    padding: 0.6rem 0.75rem;
    color: var(--color-ink);
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .trefferkop {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5em;
  }
  .treffer:hover {
    background: var(--color-bg);
  }
  .treffer:focus-visible {
    outline: 3px solid var(--color-primary);
    outline-offset: -3px;
  }
  .fragment {
    font-family: Georgia, serif;
  }
  /* The match: bold and underlined, as in the in-book search (Zoeken.svelte). */
  mark {
    background: none;
    color: inherit;
    font-weight: 700;
    text-decoration: underline 2px var(--color-primary);
    text-underline-offset: 0.15em;
  }
</style>
