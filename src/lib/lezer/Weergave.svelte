<script lang="ts">
  // The reading settings menu (LZ-20): letter, size, line height, margins and colour scheme.
  // Every choice applies at once (the reader passes it to foliate) and is kept per device.
  // Choices are toggle buttons (aria-pressed), like the colours in Paneel.svelte, so every
  // group follows the ui-action-layout gate: whole buttons wrap, 44 × 44 px targets.
  import { onMount } from 'svelte';
  import {
    GENRES,
    meldingNaSprong,
    SPRONGMELDINGEN,
    type Boekgegevens,
    type Boekwijziging,
    type Genre,
  } from '../plank.ts';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import {
    GROOTTES,
    KLEURSTELLINGEN,
    LETTERS,
    MARGES,
    REGELAFSTANDEN,
    STANDAARD,
    FAMILIES,
    stap,
    type Leesinstellingen,
    type Marges,
    type Regelafstand,
  } from './leesinstellingen.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    instellingen,
    boek,
    boekBezig,
    boekfout,
    onwijzig,
    onwijzigBoek,
    onsluit,
  }: {
    instellingen: Leesinstellingen;
    boek: Boekgegevens | undefined;
    boekBezig: boolean;
    boekfout: string;
    onwijzig: (nieuw: Leesinstellingen) => void;
    onwijzigBoek: (wijziging: Boekwijziging) => void;
    onsluit: () => void;
  } = $props();

  const planktekst = $derived(copy.bibliotheek.plank);
  const boektekst = $derived(copy.weergave.boek);

  let kop: HTMLElement | undefined = $state();
  onMount(() => kop?.focus());

  const zet = (deel: Partial<Leesinstellingen>) => onwijzig({ ...instellingen, ...deel });
  const regelafstanden = Object.keys(REGELAFSTANDEN) as Regelafstand[];
  const marges = Object.keys(MARGES) as Marges[];
  const kleinste = GROOTTES[0];
  const grootste = GROOTTES.at(-1)!;

  function toets(event: KeyboardEvent) {
    if (event.key === 'Escape') onsluit();
  }
</script>

<svelte:window onkeydown={toets} />

<section class="weergave" aria-labelledby="weergave-kop">
  <div class="balk">
    <h2 id="weergave-kop" tabindex="-1" bind:this={kop}>{copy.weergave.titel}</h2>
    <button class="knop" onclick={onsluit}>{copy.weergave.sluit}</button>
  </div>
  <p class="subtle klein">{copy.weergave.uitleg}</p>

  <fieldset class="groep">
    <legend>{copy.weergave.letter}</legend>
    <div class="acties">
      {#each LETTERS as letter (letter)}
        <button
          class="knop"
          aria-pressed={instellingen.letter === letter}
          style={letter === 'boek' ? '' : `font-family: ${FAMILIES[letter]}`}
          onclick={() => zet({ letter })}
        >
          {copy.weergave.letters[letter]}
        </button>
      {/each}
    </div>
  </fieldset>

  <fieldset class="groep">
    <legend>{copy.weergave.grootte}</legend>
    <div class="acties">
      <button
        class="knop"
        disabled={instellingen.grootte <= kleinste}
        onclick={() => zet({ grootte: stap(instellingen.grootte, -1) })}
      >
        {copy.weergave.kleiner}
      </button>
      <output class="grootte" aria-live="polite">{instellingen.grootte}%</output>
      <button
        class="knop"
        disabled={instellingen.grootte >= grootste}
        onclick={() => zet({ grootte: stap(instellingen.grootte, 1) })}
      >
        {copy.weergave.groter}
      </button>
    </div>
  </fieldset>

  <fieldset class="groep">
    <legend>{copy.weergave.regelafstand}</legend>
    <div class="acties">
      {#each regelafstanden as regelafstand (regelafstand)}
        <button
          class="knop"
          aria-pressed={instellingen.regelafstand === regelafstand}
          onclick={() => zet({ regelafstand })}
        >
          {copy.weergave.regelafstanden[regelafstand]}
        </button>
      {/each}
    </div>
  </fieldset>

  <fieldset class="groep">
    <legend>{copy.weergave.marges}</legend>
    <div class="acties">
      {#each marges as m (m)}
        <button
          class="knop"
          aria-pressed={instellingen.marges === m}
          onclick={() => zet({ marges: m })}
        >
          {copy.weergave.margeOpties[m]}
        </button>
      {/each}
    </div>
  </fieldset>

  <fieldset class="groep">
    <legend>{copy.weergave.kleur}</legend>
    <div class="acties">
      {#each KLEURSTELLINGEN as kleur (kleur)}
        <button
          class="knop"
          aria-pressed={instellingen.kleur === kleur}
          onclick={() => zet({ kleur })}
        >
          <span class="staal staal-{kleur}"></span>
          {copy.weergave.kleuren[kleur]}
        </button>
      {/each}
    </div>
  </fieldset>

  <div class="acties ruimte">
    <button class="knop" onclick={() => onwijzig({ ...STANDAARD })}>
      {copy.weergave.standaard}
    </button>
  </div>
  {#if boek}
    <section class="dit-boek" aria-labelledby="dit-boek-kop">
      <h3 id="dit-boek-kop">{boektekst.titel}</h3>
      <label>
        {planktekst.genre}
        <select
          value={boek.genre}
          disabled={boekBezig}
          onchange={(e) => {
            const genre = e.currentTarget.value as Genre;
            if (!boek) return;
            e.currentTarget.value = boek.genre;
            onwijzigBoek({ genre });
          }}
        >
          {#each GENRES as genre}<option value={genre}>{planktekst[genre]}</option>{/each}
        </select>
      </label>
      <button
        class="knop"
        type="button"
        disabled={boekBezig}
        onclick={() =>
          onwijzigBoek({ status: boek?.status === 'gelezen' ? 'ongelezen' : 'gelezen' })}
      >
        {boek.status === 'gelezen' ? boektekst.markeerOngelezen : boektekst.markeerGelezen}
      </button>
      <!-- LZ-63: the way back after a jump, per book. Vanzelf shows what it follows now. -->
      <fieldset class="groep" aria-describedby="sprongmelding-uitleg">
        <legend>{boektekst.sprongmelding}</legend>
        <p id="sprongmelding-uitleg" class="subtle klein uitleg">
          {boektekst.sprongmeldingUitleg}
        </p>
        <div class="acties">
          {#each SPRONGMELDINGEN as keuze (keuze)}
            <button
              class="knop"
              type="button"
              aria-pressed={boek.sprongmelding === keuze}
              aria-disabled={boekBezig}
              onclick={() => {
                // aria-disabled, not disabled: a disabled button drops keyboard focus in WebKit.
                if (!boekBezig && boek?.sprongmelding !== keuze)
                  onwijzigBoek({ sprongmelding: keuze });
              }}
            >
              {keuze === 'vanzelf'
                ? boektekst.sprongmeldingen.vanzelf(
                    meldingNaSprong({ status: boek.status, sprongmelding: 'vanzelf' }),
                  )
                : boektekst.sprongmeldingen[keuze]}
            </button>
          {/each}
        </div>
      </fieldset>
      {#if boekfout}<p role="alert" class="melding melding-fout">{boekfout}</p>{/if}
    </section>
  {/if}
</section>

<style>
  /* A sheet at the bottom on a narrow screen, a card under the top bar on a wide one; the book
     stays in view above or beside it, so every choice shows at once. Same breakpoint as the
     panel (LZ-22). */
  .weergave {
    position: fixed;
    inset-block-end: 0;
    inset-inline: 0;
    max-block-size: 60dvh;
    overflow-y: auto;
    background: var(--color-surface);
    color: var(--color-ink);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 1rem clamp(1rem, 4vw, 2rem) 1.5rem;
    z-index: 20;
    box-sizing: border-box;
  }
  @media (min-width: 60rem) {
    .weergave {
      inset-block: 4rem auto;
      inset-inline: auto 1rem;
      inline-size: 24rem;
      max-block-size: calc(100dvh - 5rem);
      border: 1px solid var(--color-line);
      border-radius: 0.75rem;
      box-shadow: 0 8px 24px var(--color-schaduw);
    }
  }
  .balk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h2 {
    font-family: var(--font-display);
    margin: 0;
  }
  .klein {
    font-size: 0.85rem;
    margin: 0.25rem 0 0;
  }
  .groep {
    border: 0;
    padding: 0;
    margin: 1rem 0 0;
  }
  .groep legend {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  .knop[aria-pressed='true'] {
    border-color: var(--color-ink);
    border-width: 2px;
  }
  .knop {
    gap: 0.4rem;
  }
  .grootte {
    min-inline-size: 3.5em;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .staal {
    inline-size: 1rem;
    block-size: 1rem;
    border-radius: 50%;
    border: 1px solid var(--color-ink-soft);
  }
  .staal-licht {
    background: #ffffff;
  }
  .staal-sepia {
    background: #f8f0dc;
  }
  .staal-donker {
    background: #1b1a18;
  }
  .dit-boek {
    border-block-start: 1px solid var(--color-line);
    margin-block-start: 1.25rem;
    padding-block-start: 1rem;
  }
  .dit-boek h3 {
    margin: 0 0 0.75rem;
    font-family: var(--font-display);
  }
  .dit-boek label {
    display: grid;
    gap: 0.25rem;
  }
  .dit-boek select {
    min-block-size: 44px;
    min-inline-size: 44px;
    font: inherit;
    color: inherit;
    background: var(--color-surface);
    border: 1px solid var(--color-line);
    border-radius: 0.4rem;
    padding-inline: 0.5em;
    cursor: pointer;
  }
  .dit-boek > button {
    margin-block-start: 0.75rem;
    max-inline-size: 100%;
    white-space: normal;
    overflow-wrap: normal;
  }
  .ruimte {
    margin-top: 1.25rem;
  }
  .uitleg {
    margin: 0 0 0.5rem;
  }
</style>
