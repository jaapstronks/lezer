<script lang="ts">
  import { invalidate, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import Reader from '../../../lib/lezer/Reader.svelte';
  import Paneel from '../../../lib/lezer/Paneel.svelte';
  import type { ReaderBackend } from '../../../lib/lezer/reader-backend.ts';
  import { plekLink } from '../../../lib/links.ts';
  import { vraag } from '../../../lib/api.ts';
  import { bijOpen } from '../../../lib/live.ts';
  import { OPSLAG } from '../../../lib/lezer/leesinstellingen.ts';
  import { opWijziging, schrijf, stand, synchroniseer } from '../../../lib/offline/lokaal.ts';
  import { AI_CONTEXT, type AiBeschikbaarheid } from '../../../lib/ai.ts';
  import { getContext } from 'svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const ai = getContext<() => AiBeschikbaarheid>(AI_CONTEXT);
  const backend: ReaderBackend = {
    bibliotheek: '/',
    instellingSleutel: OPSLAG,
    async bestand(boek) {
      const res = await fetch(`/api/boeken/${boek}/bestand`);
      if (!res.ok) throw new Error(String(res.status));
      return res.blob();
    },
    stand,
    schrijf,
    synchroniseer,
    opWijziging,
    bijOpen,
    async posities(boek) {
      const r = await fetch(`/api/boeken/${boek}/posities`);
      if (!r.ok) return undefined;
      return (await r.json()).posities;
    },
    bewaarPositieBijVertrek(actie) {
      fetch(`/api/boeken/${actie.boek}/positie`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cfi: actie.cfi, fractie: actie.fractie }),
        keepalive: true,
      }).catch(() => schrijf(actie).catch(() => {}));
    },
    async wijzigBoek(boek, wijziging) {
      await vraag('/api/boeken/' + boek, { methode: 'PATCH', json: wijziging });
      await invalidate('lezer:boekgegevens');
    },
    opzoeken: (json) => vraag('/api/opzoeken', { methode: 'POST', json }),
    adres() {
      const params = new URLSearchParams(page.url.searchParams.toString());
      if (params.size) replaceState(page.url.pathname, page.state);
      return params;
    },
    plekLink: (boek, cfi) => plekLink(location.origin, boek, cfi),
  };
</script>

<Reader {data} {backend}>
  {#snippet toonPaneel(annotaties, focus, onsluit, onwijziging)}
    <Paneel {annotaties} vragenAan={!!ai().vraag} {focus} {onsluit} {onwijziging} />
  {/snippet}
</Reader>
