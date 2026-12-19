<script module lang="ts">
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  // Requests keep running if the reader closes and reopens the panel while saving.
  const bewaart = new SvelteSet<string>();
  const verstuurt = new SvelteMap<string, 'vraag' | 'notitie'>();
</script>

<script lang="ts">
  // The panel of a tapped highlight (LZ-5): quote, who made it, colour, note and the thread.
  // Messages are Markdown from people and agents, rendered as a small subset by Markdown.svelte
  // (LZ-21) without any HTML from the text; the server's `fout` messages stay plain text. A note
  // shows the same way, so a link in it opens (a Dash document says "Dash"); Bewerk noot turns
  // it into its textarea with Bewaar and Annuleer; a mark without a note shows only Noot
  // toevoegen (LZ-44, LZ-46). Kopieer link copies the mark's address. Vraag de agent (LZ-6) starts
  // a task, Notitie is a message without one; while an agent is on a question the thread shows a
  // waiting bubble with its running time (LZ-46). A failed one offers "Opnieuw vragen" under its
  // `fout` message. Verwijder markering sits apart at the bottom. On a phone the grip above the
  // heading drags the sheet to the full screen and back (LZ-53).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import { LezerFout, vraag } from '../api.ts';
  import { lopendeVragen } from '../draad.ts';
  import type { Bericht } from '../klant.ts';
  import { KLEUREN } from '../kleuren.ts';
  import { annotatieLink } from '../links.ts';
  import { concept, laadConcept, zetConcept } from './concepten.ts';
  import Greep from './Greep.svelte';
  import KopieerKnop from './KopieerKnop.svelte';
  import Markdown from './Markdown.svelte';
  import { klok, schrijf, synchroniseer } from '../offline/lokaal.ts';
  import type { LokaleAnnotatie } from '../offline/spiegel.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let {
    annotaties,
    vragenAan,
    focus = 'kop',
    onsluit,
    onwijziging,
  }: {
    annotaties: LokaleAnnotatie[];
    vragenAan: boolean;
    /** Where the keyboard starts: the heading, the note (Noot) or the message field (Vraag). */
    focus?: 'kop' | 'noot' | 'bericht';
    onsluit: () => void;
    /** After every write: the reader rebuilds what it shows from server, local copy and queue. */
    onwijziging: () => Promise<void>;
  } = $props();

  let kop: HTMLElement | undefined = $state();
  /** At the full screen on a phone (LZ-53); `sleep` is the height while the grip is dragged. */
  let vol = $state(false);
  let sleep = $state<number | null>(null);
  let meldingen = $state<Record<string, string>>({});
  let fouten = $state<Record<string, string>>({});
  let zeker = $state<string | null>(null);
  /** Marks whose note is open in its textarea; without a note only after Noot toevoegen. */
  let bewerken = $state<Record<string, boolean>>({});
  /** Ticks every second while a waiting bubble shows its running time. */
  let nu = $state(Date.now());
  const klokje = setInterval(() => (nu = Date.now()), 1000);
  let gemonteerd = true;
  onDestroy(() => {
    gemonteerd = false;
    clearInterval(klokje);
  });

  $effect(() => {
    const open = annotaties;
    untrack(() => {
      for (const a of open) {
        laadConcept(a, 'bericht');
        if (laadConcept(a, 'noot') !== undefined) bewerken[a.id] = true;
      }
    });
  });

  onMount(() => {
    const eerste = annotaties[0];
    if (focus === 'noot' && eerste) bewerk(eerste);
    if (focus === 'kop') kop?.focus();
    else document.getElementById(`${focus}-${eerste?.id}`)?.focus();
  });

  async function bewerk(a: LokaleAnnotatie) {
    bewerken[a.id] = true;
    await tick();
    document.getElementById(`noot-${a.id}`)?.focus();
  }

  /** Back to the shown note, the keyboard on Bewerk noot or Noot toevoegen (same id). */
  async function klaarMetBewerken(a: LokaleAnnotatie) {
    bewerken[a.id] = false;
    await tick();
    document.getElementById(`bewerk-${a.id}`)?.focus();
  }

  const annuleerNoot = (a: LokaleAnnotatie) => {
    zetConcept(a, 'noot', undefined);
    return klaarMetBewerken(a);
  };

  const bewaarNoot = (a: LokaleAnnotatie) =>
    doe(a.id, async () => {
      if (bewaart.has(a.id)) return;
      const klad = concept(a, 'noot');
      const noot = (klad ?? a.noot)?.trim() || null;
      bewaart.add(a.id);
      try {
        const uit = await schrijf({ soort: 'wijzig', id: a.id, noot, bijgewerkt_op: klok() });
        if (concept(a, 'noot') === klad) zetConcept(a, 'noot', undefined);
        await onwijziging();
        meldingen[a.id] = 'data' in uit ? copy.paneel.opgeslagen : copy.paneel.bewaardHier;
        if (gemonteerd && concept(a, 'noot') === undefined) await klaarMetBewerken(a);
      } finally {
        bewaart.delete(a.id);
      }
    });

  const link = (a: LokaleAnnotatie) => annotatieLink(location.origin, a.boek_id, a.id);

  const wie = (auteur: string) =>
    auteur === 'jaap'
      ? copy.paneel.jij
      : auteur.startsWith('agent:')
        ? copy.paneel.agent(auteur.slice(6))
        : copy.paneel.lezer;

  async function doe(id: string, werk: () => Promise<void>) {
    fouten[id] = '';
    meldingen[id] = '';
    try {
      await werk();
    } catch (e) {
      fouten[id] = e instanceof LezerFout ? e.message : copy.netwerk;
    }
  }

  // Every write goes through the offline queue (LZ-7): online straight to the server on its
  // clock, without a connection it waits on this device and the reader shows it at once.
  const wijzigKleur = (a: LokaleAnnotatie, kleur: string) =>
    doe(a.id, async () => {
      await schrijf({ soort: 'wijzig', id: a.id, kleur, bijgewerkt_op: klok() });
      await onwijziging();
    });

  // A question waits in the queue like any write; the server starts its task when it arrives.
  // A Notitie is the same message without `vraag`: no task, no answer.
  const plaats = (a: LokaleAnnotatie, soort: 'vraag' | 'notitie') =>
    doe(a.id, async () => {
      const klad = concept(a, 'bericht');
      const tekst = klad?.trim();
      if (!tekst || verstuurt.get(a.id) || (soort === 'vraag' && !vragenAan)) return;
      verstuurt.set(a.id, soort);
      try {
        const uit = await schrijf({
          soort: 'bericht',
          id: crypto.randomUUID(),
          annotatie_id: a.id,
          tekst,
          ...(soort === 'vraag' ? { vraag: true } : {}),
          bijgewerkt_op: klok(),
        });
        if (concept(a, 'bericht') === klad) zetConcept(a, 'bericht', undefined);
        await onwijziging();
        if ('wacht' in uit) meldingen[a.id] = copy.paneel.bewaardHier;
        else if (
          soort === 'vraag' &&
          (uit.data as { bericht?: Bericht })?.bericht?.soort === 'reactie'
        )
          meldingen[a.id] = copy.paneel.vraagAlsNotitie;
      } finally {
        verstuurt.delete(a.id);
      }
    });

  // Online only: restarting a task is not a write the queue could replay later.
  const opnieuw = (a: LokaleAnnotatie, vraagId: string) =>
    doe(a.id, async () => {
      if (!vragenAan) return;
      await vraag(`/api/vraagtaken/${encodeURIComponent(vraagId)}/opnieuw`, { methode: 'POST' });
      await synchroniseer();
      await onwijziging();
      meldingen[a.id] = copy.paneel.opnieuwGestart;
    });

  /**
   * The oldest question that went out and has no answer or fout yet: an agent is (about to be) on
   * it. A question still in this device's queue has not gone out; Bewaard op dit apparaat says so.
   */
  const wachtOpAgent = (a: LokaleAnnotatie) =>
    lopendeVragen(a.berichten as (Bericht & { wacht?: boolean })[]).find((v) => !v.wacht);

  const looptijd = (sinds: string) =>
    copy.paneel.looptijd(Math.max(0, Math.floor((nu - Date.parse(sinds)) / 1000)));

  const verwijder = (a: LokaleAnnotatie) =>
    doe(a.id, async () => {
      await schrijf({ soort: 'verwijder', id: a.id, bijgewerkt_op: klok() });
      zetConcept(a, 'noot', undefined);
      zetConcept(a, 'bericht', undefined);
      zeker = null;
      await onwijziging();
    });

  function toets(event: KeyboardEvent) {
    if (event.key === 'Escape') onsluit();
  }
</script>

<svelte:window onkeydown={toets} />

<aside
  class="paneel"
  class:vol
  class:sleept={sleep !== null}
  style:block-size={sleep === null ? undefined : `${sleep}px`}
  aria-labelledby="paneel-kop"
>
  <div class="kop">
    <!-- The sheet's own share, 55dvh, set on .lezer as --paneel-hoogte (LZ-22). -->
    <Greep bind:vol basis={0.55} onsleep={(px) => (sleep = px)} />
    <div class="balk">
      <h2 id="paneel-kop" tabindex="-1" bind:this={kop}>{copy.paneel.titel}</h2>
      <button class="knop" onclick={onsluit}>{copy.paneel.sluit}</button>
    </div>
  </div>

  {#each annotaties as a (a.id)}
    <article class="annotatie">
      <blockquote style="border-color: {KLEUREN[a.kleur as keyof typeof KLEUREN] ?? '#ccc'}">
        {a.citaat.exact}
      </blockquote>
      <p class="subtle klein">{wie(a.auteur)}{a.wacht ? ` · ${copy.paneel.wacht}` : ''}</p>

      <fieldset class="kleuren">
        <legend>{copy.paneel.kleur}</legend>
        <div class="acties">
          {#each Object.entries(KLEUREN) as [naam, verf] (naam)}
            <button
              class="knop kleur"
              aria-pressed={a.kleur === naam}
              onclick={() => wijzigKleur(a, naam)}
            >
              <span class="staal" style="background: {verf}"></span>
              {copy.paneel.kleurNaam[naam]}
            </button>
          {/each}
        </div>
      </fieldset>

      {#if bewerken[a.id]}
        <label class="label" for="noot-{a.id}">{copy.paneel.noot}</label>
        <textarea
          id="noot-{a.id}"
          rows="3"
          maxlength="20000"
          readonly={bewaart.has(a.id)}
          bind:value={
            () => concept(a, 'noot') ?? a.noot ?? '',
            (tekst) => zetConcept(a, 'noot', tekst === (a.noot ?? '') ? undefined : tekst)
          }></textarea>
        <div class="acties ruimte notitie-acties">
          <button class="knop" disabled={bewaart.has(a.id)} onclick={() => bewaarNoot(a)}>
            {copy.paneel.bewaarNoot}
          </button>
          <button class="knop" disabled={bewaart.has(a.id)} onclick={() => annuleerNoot(a)}>
            {copy.paneel.annuleer}
          </button>
        </div>
      {:else if !a.noot}
        <div class="acties ruimte notitie-acties">
          <button class="knop" id="bewerk-{a.id}" onclick={() => bewerk(a)}>
            {copy.paneel.nootToevoegen}
          </button>
          <KopieerKnop tekst={() => link(a)} label={copy.paneel.kopieerLink} />
        </div>
      {:else}
        <h3 class="label">{copy.paneel.noot}</h3>
        <div class="notitie">
          <Markdown tekst={a.noot ?? ''} />
        </div>
        <div class="acties ruimte notitie-acties">
          <button class="knop" id="bewerk-{a.id}" onclick={() => bewerk(a)}>
            {copy.paneel.bewerkNoot}
          </button>
          <KopieerKnop tekst={() => link(a)} label={copy.paneel.kopieerLink} />
        </div>
      {/if}

      {#if a.berichten.length}
        <h3>{copy.paneel.draad}</h3>
        <ol class="draad">
          {#each a.berichten as b (b.id)}
            <li class="bericht bericht-{b.soort}">
              <p class="subtle klein">{copy.paneel.soort[b.soort]} · {wie(b.auteur)}</p>
              {#if b.soort === 'fout'}
                <p class="tekst">{b.tekst}</p>
              {:else}
                <Markdown tekst={b.tekst} />
              {/if}
              {#if vragenAan && b.soort === 'fout' && b.vraag_id}
                <div class="acties ruimte">
                  <button class="knop" onclick={() => opnieuw(a, b.vraag_id!)}>
                    {copy.paneel.opnieuw}
                  </button>
                </div>
              {/if}
            </li>
          {/each}
          {#if vragenAan && wachtOpAgent(a)}
            {@const vraag = wachtOpAgent(a)!}
            <li class="bericht bericht-wacht">
              <p class="subtle klein">
                <span role="status">{copy.paneel.agentLeest}</span>
                <span class="looptijd" aria-hidden="true">· {looptijd(vraag.gemaakt_op)}</span>
              </p>
              <span class="puntjes" aria-hidden="true">
                <span></span><span></span><span></span>
              </span>
            </li>
          {/if}
        </ol>
      {/if}

      <label for="bericht-{a.id}">
        {vragenAan
          ? a.berichten.length
            ? copy.paneel.berichtInDraad
            : copy.paneel.bericht
          : copy.paneel.alleenNotitie}
      </label>
      {#if vragenAan}
        <p class="subtle klein uitleg" id="bericht-uitleg-{a.id}">{copy.paneel.berichtUitleg}</p>
      {/if}
      <textarea
        id="bericht-{a.id}"
        rows="2"
        maxlength="20000"
        aria-describedby={vragenAan ? `bericht-uitleg-${a.id}` : undefined}
        readonly={verstuurt.has(a.id)}
        bind:value={
          () => concept(a, 'bericht') ?? '', (tekst) => zetConcept(a, 'bericht', tekst || undefined)
        }></textarea>
      <div class="acties ruimte bericht-acties">
        {#if vragenAan}
          <button
            class="knop knop-primair"
            disabled={verstuurt.has(a.id)}
            onclick={() => plaats(a, 'vraag')}
          >
            {verstuurt.get(a.id) === 'vraag' ? copy.paneel.versturen : copy.paneel.vraagAgent}
          </button>
        {/if}
        <button
          class="knop"
          class:knop-primair={!vragenAan}
          disabled={verstuurt.has(a.id)}
          onclick={() => plaats(a, 'notitie')}
        >
          {verstuurt.get(a.id) === 'notitie' ? copy.paneel.versturen : copy.paneel.notitie}
        </button>
        {#if concept(a, 'bericht') !== undefined}
          <button
            class="knop knop-stil"
            disabled={verstuurt.has(a.id)}
            onclick={() => {
              zetConcept(a, 'bericht', undefined);
              document.getElementById(`bericht-${a.id}`)?.focus();
            }}
          >
            {copy.paneel.wisConcept}
          </button>
        {/if}
      </div>

      {#if meldingen[a.id]}<p class="subtle" aria-live="polite">{meldingen[a.id]}</p>{/if}
      {#if fouten[a.id]}<p class="melding melding-fout" role="alert">{fouten[a.id]}</p>{/if}

      <div class="weg">
        {#if zeker === a.id}
          <p>{copy.paneel.zekerVerwijder}</p>
          <div class="acties">
            <button class="knop knop-primair" onclick={() => verwijder(a)}>
              {copy.paneel.jaVerwijder}
            </button>
            <button class="knop" onclick={() => (zeker = null)}>{copy.paneel.nee}</button>
          </div>
        {:else}
          <div class="acties">
            <button class="knop knop-stil" onclick={() => (zeker = a.id)}>
              {copy.paneel.verwijder}
            </button>
          </div>
        {/if}
      </div>
    </article>
  {/each}
</aside>

<style>
  .paneel {
    position: fixed;
    inset-block-end: 0;
    inset-inline: 0;
    /* A fixed share, so the book above it keeps one layout while the panel's content changes;
       the reader leaves exactly this much free (LZ-22). */
    block-size: var(--paneel-hoogte, 55dvh);
    overflow-y: auto;
    background: var(--color-surface);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 1rem clamp(1rem, 4vw, 2rem) 2rem;
    z-index: 20;
    box-sizing: border-box;
  }
  @media (min-width: 60rem) {
    .paneel {
      inset-inline: auto 0;
      inset-block: 0;
      inline-size: var(--paneel-breedte, 26rem);
      block-size: auto;
      border-top: 0;
      border-left: 1px solid var(--color-line);
    }
  }
  /* On a phone the grip takes the sheet to the full screen and back (LZ-53). The book above
     keeps its layout at --paneel-hoogte: at the full screen nothing of it shows, and back at
     the sheet's own height the same page is there without a new layout. While dragging the
     sheet follows the finger without easing; letting go eases to the nearest height. */
  @media not (min-width: 60rem) {
    .paneel {
      padding-block-start: 0;
      transition: block-size 0.2s ease-out;
    }
    .paneel.vol {
      block-size: 100dvh;
    }
    .paneel.sleept {
      transition: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .paneel {
      transition: none;
    }
  }
  /* Grip, heading and Sluit stay at the top while the thread scrolls: closing is always one tap
     away (LZ-49). The negative margins cover the panel's padding, so text does not show beside
     or above it. */
  .kop {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    margin: 0 calc(-1 * clamp(1rem, 4vw, 2rem)) 0;
    padding: 0 clamp(1rem, 4vw, 2rem) 0.5rem;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-line);
  }
  @media (min-width: 60rem) {
    .kop {
      inset-block-start: -1rem;
      margin-block-start: -1rem;
      padding-block-start: 1rem;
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
  h3 {
    font-size: 1rem;
    margin: 1rem 0 0.25rem;
  }
  .annotatie + .annotatie {
    border-top: 1px solid var(--color-line);
    margin-top: 1rem;
  }
  blockquote {
    margin: 1rem 0 0.25rem;
    padding-inline-start: 0.75rem;
    border-inline-start: 4px solid;
    font-family: Georgia, serif;
  }
  .klein {
    font-size: 0.85rem;
    margin: 0;
  }
  .uitleg {
    margin-bottom: 0.5rem;
  }
  .kleuren {
    border: 0;
    padding: 0;
    margin: 1rem 0 0;
  }
  .kleuren legend {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  .kleur {
    gap: 0.4rem;
  }
  .kleur[aria-pressed='true'] {
    border-color: var(--color-ink);
    border-width: 2px;
  }
  .staal {
    inline-size: 1rem;
    block-size: 1rem;
    border-radius: 50%;
    border: 1px solid rgb(0 0 0 / 0.2);
  }
  .ruimte {
    margin-top: 0.5rem;
  }
  .label {
    display: block;
    font-size: 1rem;
    font-weight: 600;
    margin: 1rem 0 0.25rem;
  }
  .notitie {
    overflow-wrap: anywhere;
  }
  .draad {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .bericht {
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: var(--color-bg);
  }
  .bericht-fout {
    color: var(--color-fout);
  }
  .tekst {
    white-space: pre-wrap;
    margin: 0.25rem 0 0;
  }
  /* Where the answer will come: the running time, and three dots that pulse unless the reader
     asked for less motion. */
  .bericht-wacht {
    border: 1px dashed var(--color-line);
  }
  .puntjes {
    display: inline-flex;
    gap: 0.3rem;
    padding-block: 0.4rem 0.1rem;
  }
  .puntjes span {
    inline-size: 0.45rem;
    block-size: 0.45rem;
    border-radius: 50%;
    background: var(--color-ink-soft);
    animation: puls 1.2s ease-in-out infinite;
  }
  .puntjes span:nth-child(2) {
    animation-delay: 0.2s;
  }
  .puntjes span:nth-child(3) {
    animation-delay: 0.4s;
  }
  @keyframes puls {
    0%,
    80%,
    100% {
      opacity: 0.25;
    }
    40% {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .puntjes span {
      animation: none;
      opacity: 0.6;
    }
  }
  /* Verwijder markering apart at the bottom, quiet until it is needed. */
  .weg {
    margin-top: 1.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--color-line);
  }
  .knop-stil {
    border-color: transparent;
    background: transparent;
    color: var(--color-ink-soft);
    text-decoration: underline;
    text-underline-offset: 0.2em;
    padding-inline: 0.25rem;
  }
</style>
