<script lang="ts">
  import { gebruikTaal } from '../i18n/context.ts';
  import { teksten } from '../i18n/taal.ts';
  import { LezerFout, vraag } from './api.ts';

  type Boek = { id: string; titel: string; auteur: string };
  let { onhersteld }: { onhersteld: (titel: string) => Promise<void> } = $props();
  const taal = gebruikTaal();
  const tekst = $derived(teksten[taal.lees()].copy.bibliotheek.prullenbak);
  let knop: HTMLButtonElement;
  let venster: HTMLDialogElement;
  let boeken = $state<Boek[]>();
  let fout = $state('');
  let bezig = $state(false);
  let verzoek = 0;

  const melding = (e: unknown) =>
    e instanceof LezerFout && e.status !== 0 ? e.message : tekst.offline;

  // A live library update can arrive while a previous request is still in flight.
  export async function ververs() {
    if (!venster?.open) return;
    const nr = ++verzoek;
    try {
      const uit = await vraag<{ boeken: Boek[] }>('/api/prullenbak');
      if (nr === verzoek) {
        boeken = uit.boeken;
        fout = '';
      }
    } catch (e) {
      if (nr === verzoek) fout = melding(e);
    }
  }

  function toon() {
    boeken = undefined;
    fout = '';
    venster.showModal();
    void ververs();
  }

  async function herstel(boek: Boek) {
    bezig = true;
    fout = '';
    try {
      await vraag(`/api/boeken/${boek.id}/herstel`, { methode: 'POST' });
    } catch (e) {
      bezig = false;
      if (e instanceof LezerFout && e.status === 404) await ververs();
      fout = melding(e);
      return;
    }
    venster?.close();
    bezig = false;
    await onhersteld(boek.titel);
  }
</script>

<button class="knop" type="button" bind:this={knop} aria-haspopup="dialog" onclick={toon}>
  {tekst.titel}
</button>
<dialog
  bind:this={venster}
  aria-labelledby="prullenbak-kop"
  onclose={() => knop.focus({ preventScroll: true })}
>
  <header class="acties">
    <h2 id="prullenbak-kop">{tekst.titel}</h2>
    <button class="knop" type="button" onclick={() => venster.close()}>{tekst.sluit}</button>
  </header>
  {#if fout}
    <p class="melding melding-fout" role="alert">{fout}</p>
  {:else if !boeken?.length}
    <p role="status">{boeken ? tekst.leeg : tekst.laden}</p>
  {/if}
  {#if boeken?.length}
    <ul>
      {#each boeken as boek (boek.id)}
        <li class="acties">
          <div>
            <strong>{boek.titel}</strong>
            {#if boek.auteur}<p class="subtle">{boek.auteur}</p>{/if}
          </div>
          <button
            type="button"
            class="knop"
            aria-label={tekst.voor(boek.titel)}
            disabled={bezig}
            onclick={() => herstel(boek)}
          >
            {tekst.herstel}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</dialog>

<style>
  dialog {
    inline-size: min(36rem, calc(100vw - 16px));
    max-inline-size: none;
    max-block-size: calc(100dvh - 16px);
    margin: auto;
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
  header {
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font: 700 1.25rem/1.15 var(--font-display);
  }
  ul {
    list-style: none;
    margin: 1rem 0 0;
    padding: 0;
  }
  li {
    padding-block: 0.75rem;
    border-top: 1px solid var(--color-line);
  }
  li div {
    flex: 1 1 16rem;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  li p {
    margin: 0.15rem 0 0;
  }
</style>
