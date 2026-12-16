<script lang="ts">
  import { invalidate } from '$app/navigation';
  import { page } from '$app/state';
  import '../app.css';
  import '@fontsource/funnel-sans/400.css';
  import '@fontsource/funnel-sans/700.css';
  import '@fontsource/bricolage-grotesque/600.css';
  import { houdLive } from '../lib/live.ts';
  import { houdBij } from '../lib/offline/lokaal.ts';
  let { children } = $props();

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
        () => {
          if (location.pathname === '/') void invalidate('lezer:plank');
        },
      );
  });
</script>

{@render children()}
