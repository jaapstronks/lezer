<script lang="ts">
  import { getContext } from 'svelte';
  import { AI_CONTEXT, type AiBeschikbaarheid } from '../../lib/ai.ts';
  import { vraag } from '../../lib/api.ts';
  import type { VraagmodelInstelling } from '../../lib/vraagmodel.ts';
  import type { OpzoekmodelInstelling } from '../../lib/opzoekmodel.ts';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { teksten } from '../../i18n/taal.ts';
  import Taalkeuze from '../../lib/Taalkeuze.svelte';
  import Modelkeuze from '../../lib/Modelkeuze.svelte';
  import { OPZOEKMODELLEN } from '../../lib/opzoekmodel.ts';
  import { VRAAGMODELLEN } from '../../lib/vraagmodel.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let { data } = $props();
  const ai = getContext<() => AiBeschikbaarheid>(AI_CONTEXT);
  let nieuweVraag = $state<VraagmodelInstelling>();
  let nieuweOpzoek = $state<OpzoekmodelInstelling>();
  const vraagmodel = $derived(ai().vraag ? (nieuweVraag ?? data.vraagmodel) : null);
  const opzoekmodel = $derived(ai().opzoeken ? (nieuweOpzoek ?? data.opzoekmodel) : null);

  // Also load the corresponding settings when a feature becomes available again.
  $effect(() => {
    const flags = ai();
    let weg = false;
    if (flags.vraag)
      void vraag<VraagmodelInstelling>('/api/instellingen/vraagmodel')
        .then((model) => {
          if (!weg) nieuweVraag = model;
        })
        .catch(() => {});
    else nieuweVraag = undefined;
    if (flags.opzoeken)
      void vraag<OpzoekmodelInstelling>('/api/instellingen/opzoekmodel')
        .then((model) => {
          if (!weg) nieuweOpzoek = model;
        })
        .catch(() => {});
    else nieuweOpzoek = undefined;
    return () => {
      weg = true;
    };
  });
</script>

<svelte:head>
  <title>{copy.instellingen.titel} · {copy.title}</title>
</svelte:head>

<main class="shell">
  <a class="terug" href="/"><span aria-hidden="true">←</span> {copy.instellingen.terug}</a>
  <h1>{copy.instellingen.titel}</h1>
  <Taalkeuze />
  {#if !ai().vraag && !ai().opzoeken}
    <p>{copy.instellingen.aiUit}</p>
  {:else}
    <div class="instellingen">
      {#if ai().vraag}
        <Modelkeuze
          id="vraagmodel"
          pad="/api/instellingen/vraagmodel"
          titel={copy.instellingen.vraagmodel}
          uitleg={copy.instellingen.uitleg}
          modellen={VRAAGMODELLEN}
          namen={copy.instellingen.modellen}
          instelling={vraagmodel}
        />
      {/if}
      {#if ai().opzoeken}
        <Modelkeuze
          id="opzoekmodel"
          pad="/api/instellingen/opzoekmodel"
          titel={copy.instellingen.opzoekmodel}
          uitleg={copy.instellingen.opzoekUitleg}
          modellen={OPZOEKMODELLEN}
          namen={copy.instellingen.opzoekmodellen}
          instelling={opzoekmodel}
        />
      {/if}
    </div>
  {/if}
</main>

<style>
  .shell {
    max-width: 39rem;
  }
  .terug {
    display: inline-flex;
    gap: 0.45em;
    align-items: center;
    min-height: 44px;
  }
  h1 {
    font-size: clamp(2rem, 5vw, 2.6rem);
    margin: 0.35rem 0 1.4rem;
  }
  .instellingen {
    display: grid;
    gap: 1.25rem;
  }
  @media (max-width: 26rem) {
    .shell {
      padding-inline: 12px;
    }
  }
  @media (hover: hover) and (pointer: fine) {
    .terug:hover {
      text-decoration: underline;
    }
  }
</style>
