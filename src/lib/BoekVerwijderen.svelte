<script lang="ts">
  // The question before a book goes (LZ-79): the full title, since editions can share a cover and
  // the first words of their title, and what is in it, asked of the server at this moment.
  // Deleting is not queued: without a connection nothing happens and the dialog says so.
  import { onMount } from 'svelte';
  import { gebruikTaal } from '../i18n/context.ts';
  import { teksten } from '../i18n/taal.ts';
  import { LezerFout, vraag } from './api.ts';
  import { synchroniseer } from './offline/lokaal.ts';
  import type { Plankboek } from './plank.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    boek,
    onverwijderd,
    onsluit,
  }: {
    boek: Plankboek;
    onverwijderd: (boek: Plankboek) => Promise<void>;
    onsluit: () => void;
  } = $props();
  const tekst = $derived(copy.bibliotheek.verwijderen);
  let venster: HTMLDialogElement | undefined = $state();
  let kop: HTMLHeadingElement | undefined = $state();
  let aantal = $state<{ markeringen: number; bladwijzers: number } | null>(null);
  let fout = $state('');
  let bezig = $state(false);
  let afgerond = false;

  const melding = (e: unknown) =>
    e instanceof LezerFout && e.status !== 0 ? e.message : tekst.offline;

  function toon() {
    venster?.showModal();
    // Not on a button: in large text that scrolls the title out of sight.
    kop?.focus();
  }

  onMount(() => {
    toon();
    void tel();
  });

  async function tel() {
    const pad = `/api/boeken/${boek.id}`;
    try {
      // Marks this device still had waiting count too.
      await synchroniseer();
      const [a, b] = await Promise.all([
        vraag<{ annotaties: unknown[] }>(`${pad}/annotaties`),
        vraag<{ bladwijzers: unknown[] }>(`${pad}/bladwijzers`),
      ]);
      aantal = { markeringen: a.annotaties.length, bladwijzers: b.bladwijzers.length };
    } catch (e) {
      if (isWeg(e)) return klaar();
      fout = melding(e);
    }
  }

  /** Already deleted on another device: the same outcome. */
  const isWeg = (e: unknown) => e instanceof LezerFout && e.status === 404;

  async function verwijder() {
    bezig = true;
    fout = '';
    try {
      await vraag(`/api/boeken/${boek.id}`, { methode: 'DELETE' });
    } catch (e) {
      if (!isWeg(e)) {
        fout = melding(e);
        bezig = false;
        return;
      }
    }
    await klaar();
  }

  function gesloten() {
    if (!bezig) onsluit();
    // WebKit lets a page hold back one Escape and closes on the next (LZ-80). While deleting the
    // dialog comes back, so a failure has a place to be told.
    else if (!afgerond) toon();
  }

  async function klaar() {
    afgerond = true;
    // Gone when Jaap closed the dialog while it was still counting.
    venster?.close();
    // Takes the stored copy off this device as well (lokaal.ts).
    void synchroniseer();
    await onverwijderd(boek);
  }
</script>

<dialog
  bind:this={venster}
  aria-labelledby="boekweg-kop"
  aria-describedby="boekweg-titel boekweg-inhoud"
  oncancel={(e) => {
    if (bezig) e.preventDefault();
  }}
  onclose={gesloten}
>
  <h2 id="boekweg-kop" tabindex="-1" bind:this={kop}>{tekst.vraag}</h2>
  <p class="titel" id="boekweg-titel">{boek.titel}</p>
  <div id="boekweg-inhoud" role="status">
    {#if aantal}
      <p>{tekst.inhoud(aantal.markeringen, aantal.bladwijzers)}</p>
      <p class="subtle">{tekst.gevolg}</p>
    {:else if !fout}
      <p>{tekst.tellen}</p>
    {/if}
  </div>
  {#if fout}<p class="melding melding-fout" role="alert">{fout}</p>{/if}
  <div class="acties">
    <button type="button" class="knop knop-primair" disabled={bezig || !aantal} onclick={verwijder}>
      {bezig ? tekst.bezig : tekst.ja}
    </button>
    <button type="button" class="knop" disabled={bezig} onclick={() => venster?.close()}>
      {tekst.nee}
    </button>
  </div>
</dialog>

<style>
  dialog {
    inline-size: min(30rem, calc(100vw - 16px));
    /* The browser's own maximum leaves 2em free. */
    max-inline-size: none;
    max-block-size: calc(100dvh - 16px);
    margin: auto;
    /* Margins not in rem: at 320 px with 200% text a word of the heading would break. */
    padding: clamp(12px, 4vw, 24px);
    overflow-y: auto;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    background: var(--color-surface);
    color: var(--color-ink);
  }
  dialog::backdrop {
    background: #0008;
  }
  h2 {
    margin: 0;
    outline: none;
    font-family: var(--font-display);
    font-size: 1.3rem;
    line-height: 1.2;
  }
  p {
    margin: 0.75rem 0 0;
    overflow-wrap: anywhere;
  }
  .titel {
    font-weight: 700;
  }
  .acties {
    margin-block-start: 1.25rem;
  }
</style>
