<script lang="ts">
  import { goto } from '$app/navigation';
  import Taalkeuze from '../../lib/Taalkeuze.svelte';
  import { onMount } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { teksten } from '../../i18n/taal.ts';
  import { LezerFout, vraag } from '../../lib/api.ts';
  import { wisLokaal } from '../../lib/offline/lokaal.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let { data } = $props();

  let naam = $state('');
  let token = $state('');
  let bezig = $state(false);
  let fout = $state('');

  // The server renders this page when no valid device cookie came with the request. That is not
  // proof that the device is unpaired: the cookie is SameSite=Strict, so a link on another site
  // arrives here without it. So the page asks the server itself (same origin, the cookie travels
  // along). Only a 401 deletes what an earlier pairing left on this device: stored pages and
  // books, the local copy and unsent writes (LZ-7). A paired device goes on to where it came
  // from (?terug=, checked on the server: a path on this origin), else to the library.
  async function ruimOp() {
    let status: number;
    try {
      status = (await fetch('/api/wie')).status;
    } catch {
      return;
    }
    if (status === 401) await wisLokaal();
    else if (status === 200) location.replace(data.terug ?? '/');
  }

  // A sensible default name; Jaap can change it. Not over a name typed before the page came
  // alive (slow connection): that name stays (LZ-12).
  onMount(() => {
    void ruimOp();
    if (naam) return;
    const ua = navigator.userAgent;
    naam = /iPhone/.test(ua)
      ? 'iPhone'
      : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
        ? 'iPad'
        : /Macintosh/.test(ua)
          ? 'Mac'
          : '';
  });

  async function koppel(event: SubmitEvent) {
    event.preventDefault();
    bezig = true;
    fout = '';
    try {
      await vraag('/api/koppel', { methode: 'POST', json: { token, naam } });
      taal.kies(taal.lees());
      await goto(data.terug ?? '/', { invalidateAll: true });
    } catch (e) {
      fout = e instanceof LezerFout ? e.message : copy.netwerk;
    } finally {
      bezig = false;
    }
  }
</script>

<svelte:head>
  <title>{copy.koppel.titel} · {copy.title}</title>
</svelte:head>

<main class="shell">
  <h1>{copy.koppel.titel}</h1>
  <Taalkeuze />
  <p class="subtle">{copy.koppel.uitleg}</p>
  <form onsubmit={koppel}>
    <label for="naam">{copy.koppel.naam}</label>
    <input id="naam" type="text" bind:value={naam} maxlength="64" required autocomplete="off" />
    <label for="token">{copy.koppel.token}</label>
    <input id="token" type="password" bind:value={token} required autocomplete="current-password" />
    {#if fout}
      <p class="melding melding-fout" role="alert">{fout}</p>
    {/if}
    <div class="acties" style="margin-top: 1.25rem">
      <button class="knop knop-primair" type="submit" disabled={bezig}>
        {bezig ? copy.koppel.bezig : copy.koppel.knop}
      </button>
    </div>
  </form>
</main>
