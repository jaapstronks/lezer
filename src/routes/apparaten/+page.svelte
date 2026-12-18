<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { teksten } from '../../i18n/taal.ts';
  import { LezerFout, vraag } from '../../lib/api.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let { data } = $props();
  let zeker = $state<string | null>(null);
  let fout = $state('');

  const datum = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(taal.lees(), { dateStyle: 'medium', timeStyle: 'short' })
      : '-';

  async function ontkoppel(id: string) {
    fout = '';
    try {
      await vraag(`/api/apparaten/${id}`, { methode: 'DELETE' });
      zeker = null;
      if (id === data.dit) await goto('/koppel', { invalidateAll: true });
      else await invalidateAll();
    } catch (e) {
      fout = e instanceof LezerFout ? e.message : copy.netwerk;
    }
  }
</script>

<svelte:head>
  <title>{copy.apparaten.titel} · {copy.title}</title>
</svelte:head>

<main class="shell">
  <p><a href="/">← {copy.apparaten.terug}</a></p>
  <h1>{copy.apparaten.titel}</h1>
  {#if fout}
    <p class="melding melding-fout" role="alert">{fout}</p>
  {/if}
  <ul class="lijst">
    {#each data.apparaten as apparaat (apparaat.id)}
      <li class="rij">
        <div>
          <strong>{apparaat.naam}</strong>
          {#if apparaat.id === data.dit}<span class="subtle"> ({copy.apparaten.dit})</span>{/if}
          <div class="subtle klein">
            {copy.apparaten.gekoppeld(datum(apparaat.gekoppeld_op))} · {copy.apparaten.gezien(
              datum(apparaat.laatst_gezien),
            )}
          </div>
        </div>
        {#if zeker === apparaat.id}
          <p class="klein">{copy.apparaten.zeker(apparaat.naam)}</p>
          <div class="acties">
            <button class="knop knop-primair" onclick={() => ontkoppel(apparaat.id)}>
              {copy.apparaten.jaOntkoppel}
            </button>
            <button class="knop" onclick={() => (zeker = null)}>{copy.apparaten.nee}</button>
          </div>
        {:else}
          <div class="acties">
            <button class="knop" onclick={() => (zeker = apparaat.id)}>
              {copy.apparaten.ontkoppel}
            </button>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</main>

<style>
  .lijst {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .rij {
    display: grid;
    gap: 0.5rem;
    padding: 1rem;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    background: var(--color-surface);
  }
  .klein {
    font-size: 0.85rem;
    margin: 0;
  }
</style>
