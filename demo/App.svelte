<script lang="ts">
  import { setContext } from 'svelte';
  import { TAAL_CONTEXT, type TaalContext } from '../src/i18n/context.ts';
  import { browserTaal, isTaal, type Taal } from '../src/i18n/taal.ts';
  import { AI_CONTEXT } from '../src/lib/ai.ts';
  import { leesUit } from '../src/lib/lezer/leesinstellingen.ts';
  import Reader from '../src/lib/lezer/Reader.svelte';
  import { boeken } from './books.ts';
  import { demoCopy } from './copy.ts';
  import DemoPaneel from './DemoPaneel.svelte';
  import { boekLink, demoBackend, readerData, reset, TAAL, INSTELLINGEN } from './storage.ts';

  function opgeslagen(sleutel: string) {
    try {
      return localStorage.getItem(sleutel);
    } catch {
      return null;
    }
  }
  const instelling = opgeslagen(TAAL);
  const beginTaal = isTaal(instelling) ? instelling : browserTaal(navigator.language);
  let taal = $state<Taal>(beginTaal);
  const kies = (keuze: Taal) => {
    taal = keuze;
    document.documentElement.lang = keuze;
    try {
      localStorage.setItem(TAAL, keuze);
    } catch {
      /* The preference applies in this page. */
    }
  };
  kies(beginTaal);
  const taalContext: TaalContext = { lees: () => taal, gereed: () => true, kies };
  setContext(TAAL_CONTEXT, taalContext);
  setContext(AI_CONTEXT, () => ({ vraag: false, opzoeken: false, inhoud: false }));
  const thema = leesUit(opgeslagen(INSTELLINGEN)).kleur;
  if (thema !== 'licht') document.documentElement.dataset.thema = thema;

  const gekozen = boeken.find((b) => b.id === new URLSearchParams(location.search).get('boek'));
  const backend = gekozen ? demoBackend(gekozen) : null;
  const data = gekozen ? readerData(gekozen, beginTaal) : null;
  const copy = $derived(demoCopy[taal]);
  let resetBevestigen = $state(false);
  let fout = $state(false);
  function herstel() {
    try {
      reset();
      location.assign('./');
    } catch {
      fout = true;
    }
  }
</script>

{#if gekozen && backend && data}
  <Reader {data} {backend}>
    {#snippet toonPaneel(annotaties, _focus, onsluit, onwijziging)}
      <DemoPaneel {annotaties} {backend} {onsluit} {onwijziging} />
    {/snippet}
  </Reader>
{:else}
  <main class="shell demo">
    <header>
      <h1>{copy.title}</h1>
      <label class="taal">
        {copy.language}
        <select
          value={taal}
          onchange={(e) => {
            if (isTaal(e.currentTarget.value)) kies(e.currentTarget.value);
          }}
        >
          <option value="en" lang="en">English</option>
          <option value="nl" lang="nl">Nederlands</option>
        </select>
      </label>
    </header>
    <p>{copy.intro}</p>
    <div class="boeken">
      {#each boeken as boek (boek.id)}
        <article class="boek">
          <a class="tegel" href={boekLink(boek.id)}>
            <img src={`books/${boek.id}.jpg`} alt="" />
            <span class="metadata">
              <strong>{boek.titel}</strong><span>{boek.auteur} · {boek.jaar}</span>
            </span>
            <span class="pijl" aria-hidden="true">›</span>
          </a>
          <p><a href={boekLink(boek.id, { annotatie: boek.voorbeeld })}>{copy.example}</a></p>
          <p class="subtle"><a href={boek.bron}>Project Gutenberg</a> · {copy.bookLanguage}</p>
        </article>
      {/each}
    </div>
    <footer>
      <p>{copy.sourceIntro} <a href="https://github.com/jaapstronks/lezer">GitHub</a>.</p>
      <p class="subtle">
        {copy.bookLicense} <a href="https://www.gutenberg.org/policy/license">{copy.license}</a>.
        <a href="licenses/BOOKS.md">{copy.notices}</a>.
      </p>
      <p class="subtle" lang="en">
        This eBook is for the use of anyone anywhere in the United States and most other parts of
        the world at no cost and with almost no restrictions whatsoever. You may copy it, give it
        away or re-use it under the terms of the <a href="https://www.gutenberg.org/policy/license">
          Project Gutenberg™ License
        </a>
        included with this eBook or online at
        <a href="https://www.gutenberg.org">www.gutenberg.org</a>. If you are not located in the
        United States, you will have to check the laws of the country where you are located before
        using this eBook.
      </p>
      {#if resetBevestigen}
        <p>{copy.confirm}</p>
        <div class="acties">
          <button class="knop knop-primair" onclick={herstel}>{copy.reset}</button>
          <button class="knop" onclick={() => (resetBevestigen = false)}>{copy.cancel}</button>
        </div>
      {:else}
        <button class="knop" onclick={() => (resetBevestigen = true)}>{copy.reset}</button>
      {/if}
      {#if fout}<p role="alert">{copy.resetError}</p>{/if}
    </footer>
  </main>
{/if}

<style>
  .demo {
    max-width: 56rem;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  header h1 {
    flex: 1 1 16rem;
  }
  h1 {
    margin-block: 0.45rem 0.75rem;
    max-width: 17ch;
  }
  .taal {
    display: grid;
    gap: 0.25rem;
  }
  select {
    min-height: 44px;
    max-width: 100%;
    font: inherit;
    background: var(--color-surface);
    color: inherit;
    border: 1px solid var(--color-line);
    padding: 0.4em;
    border-radius: 0.3rem;
  }
  .boeken {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    gap: 1rem;
    margin-block: 2rem;
  }
  .boek {
    min-width: 0;
    border: 1px solid var(--color-line);
    padding: 1rem;
    background: var(--color-surface);
    border-radius: 0.5rem;
  }
  .tegel {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
    color: inherit;
    text-decoration: none;
  }
  .tegel:hover {
    color: var(--color-primary);
  }
  .tegel img {
    width: 5rem;
    height: auto;
    object-fit: contain;
  }
  .metadata {
    flex: 1 1 8rem;
    min-width: 0;
    display: grid;
    gap: 0.4rem;
    overflow-wrap: break-word;
  }
  .metadata strong {
    font-family: var(--font-display);
    font-size: 1.2rem;
  }
  .metadata span {
    color: var(--color-ink-soft);
  }
  .pijl {
    font-size: 1.75rem;
  }
  .boek p {
    margin-block: 0.75rem 0;
  }
  p a {
    text-decoration: underline;
  }
  footer {
    border-top: 1px solid var(--color-line);
    padding-top: 1rem;
  }
</style>
