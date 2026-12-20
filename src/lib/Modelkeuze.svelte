<script lang="ts" generics="M extends string">
  // One model setting in Instellingen (LZ-60, LZ-62): a radio group with the option that follows
  // the server first, and Opslaan. It applies to every device once saved.
  import { gebruikTaal } from '../i18n/context.ts';
  import { teksten } from '../i18n/taal.ts';
  import { LezerFout, vraag } from './api.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  interface Instelling {
    model: M;
    standaard: string;
    modellen: readonly M[];
  }

  let {
    id,
    pad,
    titel,
    uitleg,
    namen,
    instelling: begin,
  }: {
    /** Unique on the page: the radio group's name and the id of its explanation. */
    id: string;
    /** The API route that reads and sets it. */
    pad: string;
    titel: string;
    uitleg: string;
    namen: Record<M, string>;
    instelling: Instelling | null;
  } = $props();

  let keuze = $state<M>();
  let opgeslagen = $state<Instelling>();
  let instelling = $derived(opgeslagen ?? begin);
  let bezig = $state(false);
  let fout = $state('');
  let status = $state('');

  async function bewaar(event: SubmitEvent) {
    event.preventDefault();
    if (bezig || !keuze || keuze === instelling?.model) return;
    bezig = true;
    fout = '';
    status = '';
    try {
      opgeslagen = await vraag<Instelling>(pad, { methode: 'PUT', json: { model: keuze } });
      keuze = undefined;
      status = copy.instellingen.bewaard;
    } catch (e) {
      fout = e instanceof LezerFout ? e.message : copy.netwerk;
    } finally {
      bezig = false;
    }
  }
</script>

{#if instelling}
  <form onsubmit={bewaar}>
    <fieldset disabled={bezig} aria-describedby="{id}-uitleg">
      <legend>{titel}</legend>
      <p class="subtle" id="{id}-uitleg">{uitleg}</p>
      {#if !instelling.modellen.includes(instelling.model)}
        <p role="alert" class="melding melding-fout">
          {copy.instellingen.modelOnbeschikbaar(namen[instelling.model])}
        </p>
      {/if}
      <div class="modellen">
        {#each instelling.modellen as model (model)}
          <label class="optie">
            <input
              type="radio"
              name={id}
              value={model}
              checked={(keuze ?? instelling.model) === model}
              onchange={() => {
                keuze = model;
                fout = '';
                status = '';
              }}
            />
            <span>
              {namen[model]}
              {#if model === 'standaard'}
                <small>{copy.instellingen.standaard(instelling.standaard)}</small>
              {/if}
            </span>
          </label>
        {/each}
      </div>
    </fieldset>
    <div class="acties">
      <button class="knop knop-primair" disabled={bezig || !keuze || keuze === instelling.model}>
        {bezig ? copy.instellingen.bezig : copy.instellingen.bewaar}
      </button>
      <p role="status">{status}</p>
    </div>
    {#if fout}<p class="melding melding-fout" role="alert">{fout}</p>{/if}
  </form>
{:else}
  <p class="melding melding-fout" role="alert">{copy.instellingen.laadfout}</p>
{/if}

<style>
  form {
    border: 1px solid var(--color-line);
    border-radius: 1rem;
    background: var(--color-surface);
    padding: clamp(12px, 3vw, 28px);
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-inline-size: 0;
  }
  legend {
    font: 600 1.4rem/1.2 var(--font-display);
    padding: 0;
  }
  .subtle {
    margin: 0.4rem 0 1rem;
    line-height: 1.45;
  }
  .modellen {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 0.5rem;
  }
  .optie {
    display: flex;
    align-items: center;
    gap: 0.6em;
    min-height: 44px;
    padding: 0.6rem 0.75rem;
    margin: 0;
    border-radius: 0.6rem;
    border: 1px solid var(--color-line);
    cursor: pointer;
    line-height: 1.25;
  }
  .optie:first-child {
    grid-column: 1 / -1;
  }
  .optie:has(:checked) {
    border-color: var(--color-primary);
    background: color-mix(in srgb, var(--color-primary) 8%, var(--color-surface));
  }
  .optie:focus-within {
    outline: 3px solid var(--color-primary);
    outline-offset: 2px;
  }
  .optie input {
    flex: none;
    width: 1em;
    height: 1em;
    margin: 0;
    accent-color: var(--color-primary);
  }
  small {
    display: block;
    margin-top: 0.15em;
    color: var(--color-ink-soft);
    font-size: 0.9em;
    font-weight: 400;
  }
  .acties {
    margin-top: 1.15rem;
    padding-top: 1rem;
    border-top: 1px solid var(--color-line);
  }
  [role='status'] {
    color: var(--color-ink-soft);
  }
  @media (max-width: 26rem) {
    .optie {
      padding-inline: 10px;
      gap: 8px;
    }
  }
  @media (hover: hover) and (pointer: fine) {
    .optie:hover:not(:has(:disabled)) {
      border-color: var(--color-primary);
    }
  }
</style>
