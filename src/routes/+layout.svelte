<script lang="ts">
  import { page } from '$app/state';
  import { onMount, setContext } from 'svelte';
  import { TAAL_CONTEXT, type TaalContext } from '../i18n/context.ts';
  import { bewaarTaal, leesTaal, type Taal } from '../i18n/taal.ts';
  import { AI_CONTEXT, type AiBeschikbaarheid } from '../lib/ai.ts';
  import { vraag } from '../lib/api.ts';
  import '../app.css';
  import '@fontsource/funnel-sans/400.css';
  import '@fontsource/funnel-sans/700.css';
  import '@fontsource/bricolage-grotesque/600.css';
  import { houdLive } from '../lib/live.ts';
  import { houdBij } from '../lib/offline/lokaal.ts';
  let { children, data } = $props();
  let gekozen = $state<Taal>();
  const taal = $derived(gekozen ?? data.taal);
  const taalContext: TaalContext = {
    lees: () => taal,
    // The server-rendered language can still change when the stored preference is read on mount.
    gereed: () => gekozen !== undefined,
    kies: (keuze) => {
      gekozen = keuze;
      bewaarTaal(keuze);
    },
  };
  setContext(TAAL_CONTEXT, taalContext);
  onMount(() => {
    gekozen = leesTaal() ?? data.taal;
    document.documentElement.lang = gekozen;
    if (page.url.pathname !== '/koppel') bewaarTaal(gekozen);
  });
  let actueel = $state<AiBeschikbaarheid>();
  setContext(AI_CONTEXT, () => actueel ?? data.ai);

  // The page can have been opened from the offline cache. Refresh the flags independently
  // of SvelteKit's navigation, which can run at the same time as an agent's live jump.
  let volgnummer = 0;
  async function verversAi() {
    const nr = ++volgnummer;
    try {
      const flags = await vraag<AiBeschikbaarheid>('/api/ai');
      if (nr === volgnummer) actueel = flags;
    } catch {
      // The last known configuration remains usable offline; the server guards every write.
    }
  }

  // On every page of a paired device the offline queue keeps moving (LZ-7). Not on /koppel:
  // that page deletes what is stored locally once the server confirms the device is unpaired.
  $effect(() => {
    if (page.url.pathname !== '/koppel') return houdBij();
  });

  // And the live channel (LZ-8): a write elsewhere shows up at once, and an agent can make the
  // reader jump. Not on the book in question, `open` loads that book's page anew: SvelteKit
  // would keep the reader of the previous book (its onMount opened that one) on a client-side
  // navigation between two books.
  const opKoppel = $derived(page.url.pathname === '/koppel');
  $effect(() => {
    if (!opKoppel)
      return houdLive(
        (pad) => location.assign(pad),
        (verbonden) => {
          if (verbonden) void verversAi();
        },
      );
  });
</script>

{@render children()}
