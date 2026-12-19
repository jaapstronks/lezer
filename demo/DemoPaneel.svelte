<script lang="ts">
  import { onMount } from 'svelte';
  import { gebruikTaal } from '../src/i18n/context.ts';
  import { copyTeksten as teksten } from '../src/i18n/taal.ts';
  import type { LokaleAnnotatie } from '../src/lib/offline/spiegel.ts';
  import { KLEUREN } from '../src/lib/kleuren.ts';
  import Markdown from '../src/lib/lezer/Markdown.svelte';
  import Greep from '../src/lib/lezer/Greep.svelte';
  import KopieerKnop from '../src/lib/lezer/KopieerKnop.svelte';
  import type { ReaderBackend } from '../src/lib/lezer/reader-backend.ts';
  import { boekLink } from './storage.ts';
  import { demoCopy } from './copy.ts';

  let {
    annotaties,
    backend,
    onsluit,
    onwijziging,
  }: {
    annotaties: LokaleAnnotatie[];
    backend: ReaderBackend;
    onsluit: () => void;
    onwijziging: () => Promise<void>;
  } = $props();
  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);
  const demo = $derived(demoCopy[taal.lees()]);
  let kop: HTMLHeadingElement;
  let vol = $state(false);
  let sleep = $state<number | null>(null);
  let fout = $state(false);
  onMount(() => kop?.focus());

  async function verwijder(id: string) {
    fout = false;
    try {
      await backend.schrijf({ soort: 'verwijder', id, bijgewerkt_op: new Date().toISOString() });
      await onwijziging();
    } catch {
      fout = true;
    }
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') onsluit();
  }}
/>

<aside
  class="paneel"
  class:vol
  style:block-size={sleep === null ? undefined : `${sleep}px`}
  aria-labelledby="paneel-kop"
>
  <div class="kop">
    <Greep bind:vol basis={0.55} onsleep={(px) => (sleep = px)} />
    <div class="acties">
      <h2 id="paneel-kop" tabindex="-1" bind:this={kop}>{copy.paneel.titel}</h2>
      <button class="knop" onclick={onsluit}>{copy.paneel.sluit}</button>
    </div>
  </div>
  {#each annotaties as a (a.id)}
    <article>
      <blockquote style:border-color={KLEUREN[a.kleur as keyof typeof KLEUREN] ?? '#ccc'}>
        {a.citaat.exact}
      </blockquote>
      {#if a.auteur === 'agent:demo'}
        <p class="subtle">{demo.sample}</p>
        {#if a.noot}
          <h3>{copy.paneel.noot}</h3>
          <Markdown tekst={a.noot} />
        {/if}
        {#if a.berichten.length}
          <h3>{copy.paneel.draad}</h3>
          <ol class="draad">
            {#each a.berichten as b (b.id)}
              <li class:antwoord={b.soort === 'antwoord'}>
                <p class="subtle">{copy.paneel.soort[b.soort]} · Demo</p>
                <Markdown tekst={b.tekst} />
              </li>
            {/each}
          </ol>
        {/if}
      {:else}
        <p class="subtle">{demo.personal}</p>
      {/if}
      <div class="acties">
        <KopieerKnop
          label={copy.paneel.kopieerLink}
          tekst={() => new URL(boekLink(a.boek_id, { annotatie: a.id }), location.href).href}
        />
        {#if a.auteur === 'jaap'}
          <button class="knop" onclick={() => verwijder(a.id)}>{copy.paneel.verwijder}</button>
        {/if}
      </div>
      {#if fout}<p role="alert">{demo.saveError}</p>{/if}
    </article>
  {/each}
</aside>

<style>
  .paneel {
    position: fixed;
    inset: auto 0 0;
    block-size: var(--paneel-hoogte, 55dvh);
    overflow-y: auto;
    background: var(--color-surface);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 0 1rem 2rem;
    z-index: 20;
    box-sizing: border-box;
  }
  .paneel.vol {
    block-size: 100dvh;
  }
  .kop {
    position: sticky;
    inset-block-start: 0;
    background: var(--color-surface);
    padding-block: 0.5rem;
    border-bottom: 1px solid var(--color-line);
    z-index: 1;
  }
  .kop .acties {
    justify-content: space-between;
  }
  h2 {
    font-size: 1.2rem;
    margin: 0;
  }
  h3 {
    margin-block: 1rem 0.25rem;
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.25;
  }
  article {
    padding-block: 1rem;
    border-bottom: 1px solid var(--color-line);
  }
  blockquote {
    margin: 0;
    padding: 0.3rem 0.8rem;
    border-inline-start: 5px solid;
  }
  .draad {
    list-style: none;
    margin: 0 0 1rem;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .draad li {
    background: var(--color-bg);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
  }
  .draad li.antwoord {
    border-inline-start: 3px solid var(--color-primary);
  }
  .draad .subtle {
    margin-block-start: 0;
    font-size: 0.9rem;
  }
  @media (min-width: 60rem) {
    .paneel {
      inset: 0 0 0 auto;
      inline-size: var(--paneel-breedte, 26rem);
      block-size: auto;
      border-top: 0;
      border-left: 1px solid var(--color-line);
      padding-inline: 1.5rem;
    }
  }
</style>
