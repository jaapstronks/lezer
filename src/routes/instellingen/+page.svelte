<script lang="ts">
  import { copy } from '../../i18n/nl.ts';
  import Modelkeuze from '../../lib/Modelkeuze.svelte';
  import { OPZOEKMODELLEN } from '../../lib/opzoekmodel.ts';
  import { VRAAGMODELLEN } from '../../lib/vraagmodel.ts';

  let { data } = $props();
</script>

<svelte:head>
  <title>{copy.instellingen.titel} · {copy.title}</title>
</svelte:head>

<main class="shell">
  <a class="terug" href="/"><span aria-hidden="true">←</span> {copy.instellingen.terug}</a>
  <h1>{copy.instellingen.titel}</h1>
  <div class="instellingen">
    <Modelkeuze
      id="vraagmodel"
      pad="/api/instellingen/vraagmodel"
      titel={copy.instellingen.vraagmodel}
      uitleg={copy.instellingen.uitleg}
      modellen={VRAAGMODELLEN}
      namen={copy.instellingen.modellen}
      instelling={data.vraagmodel}
    />
    <Modelkeuze
      id="opzoekmodel"
      pad="/api/instellingen/opzoekmodel"
      titel={copy.instellingen.opzoekmodel}
      uitleg={copy.instellingen.opzoekUitleg}
      modellen={OPZOEKMODELLEN}
      namen={copy.instellingen.opzoekmodellen}
      instelling={data.opzoekmodel}
    />
  </div>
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
