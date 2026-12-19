<script lang="ts">
  // The navigation panel (LZ-23): three tabs, Inhoud (the book's table of contents, nested, the
  // entry the reader is in marked), Markeringen (every mark of this book in reading order,
  // grouped under its chapter, with colour, note and thread) and Bladwijzers (LZ-26, grouped the
  // same way, each with Haal weg). A tap hands the target to the reader, which jumps with gaNaar
  // and offers the way back. Markeringen filters on colour or on who marked (LZ-32): one choice
  // at a time, Alle one tap back; beside it a second filter on what hangs on a mark, a note or a
  // question to an agent (LZ-64), combined with the first. Toon alle clears both. The choices
  // live in the page, so they stay while the panel closes and opens again. Bladwijzers starts
  // with Kopieer link naar deze plek (LZ-44): the start of the page the reader is on, the place
  // a bookmark there would get.
  // Rows are list entries, not an action group: each is one full-width button of at least
  // 44 px; the tabs, the filter row and a bookmark's row with Haal weg are action groups under
  // the ui-action-layout gate (whole buttons wrap).
  // Compact on a phone (LZ-52): the tabs are one segmented row with the count as a small number,
  // the filter is one select (colours and who marked as option groups) plus the select Noot of
  // vraag (LZ-64) on one line, with Toon alle while a filter is on, so the list gets the
  // height. The grip above the heading drags the sheet to the full screen and back (LZ-53).
  // For hundreds of headings (LZ-71) the levels fold: a heading with subheadings has a button
  // beside it with their number, and the branch being read starts open. With a contents of our
  // own (`eigen`) marks and bookmarks are grouped under their own heading, not per file.
  import { onMount, tick } from 'svelte';
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';
  import { KLEUREN } from '../kleuren.ts';
  import Greep from './Greep.svelte';
  import KopieerKnop from './KopieerKnop.svelte';
  import type { LokaleAnnotatie, LokaleBladwijzer } from '../offline/spiegel.ts';
  import {
    filterstand,
    groepeer,
    groepeerOpPlek,
    isOpen,
    kort,
    opLeesvolgorde,
    tak,
    zichtbaarHuidig,
    type Erbij,
    type ErbijKeuze,
    type Filter,
    type FilterKeuze,
    type InhoudItem,
    type Plaatsbaar,
  } from './navigatie.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  type Tab = 'inhoud' | 'markeringen' | 'bladwijzers';

  let {
    items,
    eigen = false,
    huidig,
    annotaties,
    bladwijzers,
    sectieVan,
    tab = $bindable('inhoud'),
    filter = $bindable('alles'),
    erbij = $bindable('alles'),
    plek = null,
    onga,
    onweg,
    onsluit,
  }: {
    items: InhoudItem[];
    /** The contents is our own (LZ-70): every heading has a CFI. */
    eigen?: boolean;
    /** Key of the entry the reader is in, from navigatie.ts huidig(). */
    huidig: string | null;
    annotaties: LokaleAnnotatie[];
    bladwijzers: LokaleBladwijzer[];
    /** foliate's book.resolveHref(href)?.index: the section a contents entry starts in. */
    sectieVan: (href: string) => number | null | undefined;
    tab?: Tab;
    /** The filter of the tab Markeringen (LZ-32). */
    filter?: Filter;
    /** Its second filter: a note or a question to an agent on the mark (LZ-64). */
    erbij?: Erbij;
    /** The link to the start of the page the reader is on; null before it has a place. */
    plek?: string | null;
    /** A href from the contents or a mark's CFI. */
    onga: (doel: string) => void;
    /** Removes a bookmark. */
    onweg: (id: string) => void;
    onsluit: () => void;
  } = $props();

  const TABS: Tab[] = ['inhoud', 'markeringen', 'bladwijzers'];
  const gefilterd = $derived(filterstand(annotaties, filter, erbij, Object.keys(KLEUREN)));
  const keuzes = $derived(gefilterd.keuzes);
  const erbijKeuzes = $derived(gefilterd.erbijKeuzes);
  const actief = $derived(gefilterd.filter);
  const actiefErbij = $derived(gefilterd.erbij);
  const getoond = $derived(gefilterd.getoond);
  const filterAan = $derived(actief !== 'alles' || actiefErbij !== 'alles');
  const perKop = <T extends Plaatsbaar>(lijst: readonly T[]) =>
    eigen
      ? groepeerOpPlek(opLeesvolgorde(lijst), items)
      : groepeer(opLeesvolgorde(lijst), items, sectieVan);
  const groepen = $derived(perKop(getoond));
  const wijzers = $derived(perKop(bladwijzers));
  const pad = $derived(tak(items, huidig));
  const boven = $derived(new Set(pad));
  /** What was folded out or in by hand, per entry; the rest follows the place being read. */
  const gekozen = $state<Record<string, boolean>>({});
  const open = (sleutel: string) => isOpen(items, sleutel, boven, gekozen);
  const hier = $derived(zichtbaarHuidig(pad, open));

  let kop: HTMLElement | undefined = $state();
  /** At the full screen on a phone (LZ-53); `sleep` is the height while the grip is dragged. */
  let vol = $state(false);
  let sleep = $state<number | null>(null);
  let lijst: HTMLElement | undefined = $state();
  const tabKnoppen: Record<string, HTMLButtonElement | undefined> = $state({});

  /** The current entry in the middle of the list, so a long contents opens where you are. */
  async function toonHuidig() {
    await tick();
    lijst?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }

  onMount(() => {
    kop?.focus();
    void toonHuidig();
  });

  function kies(nieuw: Tab) {
    tab = nieuw;
    if (nieuw === 'inhoud') void toonHuidig();
    else lijst?.scrollTo({ top: 0 });
  }

  // The tabs pattern: arrows move between tabs and select, Home and End go to the ends.
  function tabToets(event: KeyboardEvent) {
    const i = TABS.indexOf(tab);
    const naar =
      event.key === 'ArrowRight'
        ? TABS[(i + 1) % TABS.length]
        : event.key === 'ArrowLeft'
          ? TABS[(i - 1 + TABS.length) % TABS.length]
          : event.key === 'Home'
            ? TABS[0]
            : event.key === 'End'
              ? TABS.at(-1)
              : undefined;
    if (!naar) return;
    event.preventDefault();
    event.stopPropagation();
    kies(naar);
    tabKnoppen[naar]?.focus();
  }

  function toets(event: KeyboardEvent) {
    if (event.key === 'Escape') onsluit();
  }

  function filtreer(nieuw: Filter) {
    filter = nieuw;
    lijst?.scrollTo({ top: 0 });
  }

  function kiesErbij(nieuw: Erbij) {
    erbij = nieuw;
    lijst?.scrollTo({ top: 0 });
  }

  function toonAlle() {
    erbij = 'alles';
    filtreer('alles');
  }

  const filterLabel = (k: FilterKeuze) =>
    k.filter === 'alles'
      ? copy.navigatie.filter.alles(k.aantal)
      : k.filter === 'jij'
        ? copy.navigatie.filter.jij(k.aantal)
        : k.filter === 'agent'
          ? copy.navigatie.filter.agent(k.aantal)
          : copy.navigatie.filter.kleur(copy.paneel.kleurNaam[k.kleur!] ?? k.kleur!, k.aantal);

  const erbijLabel = (k: ErbijKeuze) => copy.navigatie.filter.erbij[k.erbij](k.aantal);

  /** "Alleen geel met noot: 12 van 395" while a filter is on. */
  const stand = $derived.by(() => {
    if (!filterAan) return null;
    const f = copy.navigatie.filter;
    const eerste =
      actief === 'alles'
        ? f.erbij.markeringen
        : actief === 'jij' || actief === 'agent'
          ? f.wat[actief]
          : (copy.paneel.kleurNaam[actief.slice(6)] ?? actief.slice(6)).toLowerCase();
    const wat = actiefErbij === 'alles' ? eerste : `${eerste} ${f.erbij.wat[actiefErbij]}`;
    return f.stand(wat, getoond.length, annotaties.length);
  });

  const label = (t: Tab) => copy.navigatie[t];
  const aantal = (t: Tab) =>
    t === 'markeringen' ? annotaties.length : t === 'bladwijzers' ? bladwijzers.length : 0;

  const kleurKeuzes = $derived(keuzes.filter((k) => k.kleur));
  const wieKeuzes = $derived(keuzes.filter((k) => k.filter === 'jij' || k.filter === 'agent'));
  /** The colour of the active colour filter, shown as a dot before the select. */
  const actieveKleur = $derived(actief.startsWith('kleur:') ? actief.slice(6) : null);
</script>

<svelte:window onkeydown={toets} />

{#snippet koppen(item: InhoudItem)}
  {copy.navigatie.koppen(item.kinderen.length)}<span class="pijl" aria-hidden="true"></span>
{/snippet}

{#snippet inhoudLijst(rij: InhoudItem[])}
  <ol class="inhoud">
    {#each rij as item (item.sleutel)}
      {@const ouder = item.kinderen.length > 0}
      {@const uit = ouder && open(item.sleutel)}
      {@const wissel = () => (gekozen[item.sleutel] = !uit)}
      {@const plaats = item.sleutel === hier ? 'location' : undefined}
      <li>
        <div class="rij acties" class:ouder>
          {#if item.href}
            <button
              class="regel"
              class:boven={boven.has(item.sleutel)}
              aria-current={plaats}
              onclick={() => onga(item.href!)}
            >
              <span>{item.label}</span>
              {#if plaats}<span class="hier">{copy.navigatie.hier}</span>{/if}
            </button>
            {#if ouder}
              <button
                class="knop vouw"
                aria-expanded={uit}
                aria-label={copy.navigatie.koppenLang(item.kinderen.length, item.label)}
                onclick={wissel}
              >
                {@render koppen(item)}
              </button>
            {/if}
          {:else if ouder}
            <!-- No place of its own to jump to: the whole row folds. -->
            <button
              class="regel kop"
              class:boven={boven.has(item.sleutel)}
              aria-current={plaats}
              aria-expanded={uit}
              onclick={wissel}
            >
              <span>{item.label}</span>
              {#if plaats}<span class="hier">{copy.navigatie.hier}</span>{/if}
              <span class="vouw">{@render koppen(item)}</span>
            </button>
          {:else}
            <span class="regel kop" class:boven={boven.has(item.sleutel)}>{item.label}</span>
          {/if}
        </div>
        {#if uit}{@render inhoudLijst(item.kinderen)}{/if}
      </li>
    {/each}
  </ol>
{/snippet}

<section
  class="navigatie"
  class:vol
  class:sleept={sleep !== null}
  style:block-size={sleep === null ? undefined : `${sleep}px`}
  aria-labelledby="navigatie-kop"
>
  <Greep bind:vol basis={0.92} onsleep={(px) => (sleep = px)} />
  <div class="balk">
    <h2 id="navigatie-kop" tabindex="-1" bind:this={kop}>{copy.navigatie.titel}</h2>
    <button class="knop" onclick={onsluit}>{copy.navigatie.sluit}</button>
  </div>

  <div class="acties tabs" role="tablist" aria-label={copy.navigatie.tabs}>
    {#each TABS as t (t)}
      <button
        class="knop"
        role="tab"
        id="tab-{t}"
        aria-selected={tab === t}
        aria-controls="navigatie-tabpaneel"
        tabindex={tab === t ? 0 : -1}
        aria-label={aantal(t) ? `${label(t)} (${aantal(t)})` : undefined}
        bind:this={tabKnoppen[t]}
        onclick={() => kies(t)}
        onkeydown={tabToets}
      >
        {label(t)}{#if aantal(t)}<span class="aantal">{aantal(t)}</span>{/if}
      </button>
    {/each}
  </div>

  <div class="tabpaneel" role="tabpanel" id="navigatie-tabpaneel" aria-labelledby="tab-{tab}">
    {#if tab === 'markeringen' && (keuzes.length || erbijKeuzes.length)}
      <div class="filter acties">
        {#if keuzes.length}
          <label class="knop kiezer" class:aan={actief !== 'alles'}>
            <span class="verborgen">{copy.navigatie.filter.groep}</span>
            {#if actieveKleur}<span
                class="staal"
                aria-hidden="true"
                style="background: {KLEUREN[actieveKleur as keyof typeof KLEUREN] ?? '#ccc'}"
              ></span>{/if}
            <select value={actief} onchange={(e) => filtreer(e.currentTarget.value as Filter)}>
              <option value="alles">{filterLabel(keuzes[0]!)}</option>
              {#if kleurKeuzes.length}
                <optgroup label={copy.navigatie.filter.kleuren}>
                  {#each kleurKeuzes as k (k.filter)}
                    <option value={k.filter} disabled={!k.aantal}>{filterLabel(k)}</option>
                  {/each}
                </optgroup>
              {/if}
              {#if wieKeuzes.length}
                <optgroup label={copy.navigatie.filter.wie}>
                  {#each wieKeuzes as k (k.filter)}
                    <option value={k.filter} disabled={!k.aantal}>{filterLabel(k)}</option>
                  {/each}
                </optgroup>
              {/if}
            </select>
            <span class="keuzetekst" aria-hidden="true">
              {filterLabel(keuzes.find((k) => k.filter === actief) ?? keuzes[0]!)}
            </span>
          </label>
        {/if}
        {#if erbijKeuzes.length}
          <label class="knop kiezer" class:aan={actiefErbij !== 'alles'}>
            <span class="verborgen">{copy.navigatie.filter.erbij.groep}</span>
            <select value={actiefErbij} onchange={(e) => kiesErbij(e.currentTarget.value as Erbij)}>
              {#each erbijKeuzes as k (k.erbij)}
                <option value={k.erbij} disabled={k.erbij !== 'alles' && !k.aantal}>
                  {erbijLabel(k)}
                </option>
              {/each}
            </select>
            <span class="keuzetekst" aria-hidden="true">
              {actiefErbij === 'alles'
                ? copy.navigatie.filter.erbij.groep
                : erbijLabel(erbijKeuzes.find((k) => k.erbij === actiefErbij)!)}
            </span>
          </label>
        {/if}
        {#if filterAan}
          <button class="knop" onclick={toonAlle}>
            {copy.navigatie.filter.toonAlle}
          </button>
        {/if}
        <p class="filterstand verborgen" role="status">{stand ?? ''}</p>
      </div>
    {/if}
    <div class="lijst" bind:this={lijst}>
      {#if tab === 'inhoud'}
        {#if items.length}
          {@render inhoudLijst(items)}
        {:else}
          <p class="subtle">{copy.navigatie.geenInhoud}</p>
        {/if}
      {:else if tab === 'bladwijzers'}
        {#if plek}
          <div class="plek">
            <div class="acties">
              <KopieerKnop tekst={() => plek ?? ''} label={copy.navigatie.kopieerPlek} />
            </div>
            <p class="subtle klein">{copy.navigatie.plekUitleg}</p>
          </div>
        {/if}
        {#each wijzers as groep (groep.sleutel ?? '')}
          <h3>{groep.label ?? copy.navigatie.begin}</h3>
          <ol class="markeringen">
            {#each groep.markeringen as b (b.id)}
              <li class="bladwijzer acties">
                <button class="regel" onclick={() => onga(b.cfi)}>
                  <span class="fragment">
                    {b.fragment ? kort(b.fragment, 120) : copy.navigatie.zonderTekst}
                  </span>
                  <span class="subtle klein">
                    {[copy.procent(b.fractie), b.wacht ? copy.navigatie.wacht : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
                <button
                  class="knop"
                  aria-label={copy.navigatie.haalWegLang(copy.procent(b.fractie))}
                  onclick={() => onweg(b.id)}
                >
                  {copy.navigatie.haalWeg}
                </button>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="subtle">{copy.navigatie.geenBladwijzers}</p>
        {/each}
      {:else if groepen.length}
        {#each groepen as groep (groep.sleutel ?? '')}
          <h3>{groep.label ?? copy.navigatie.begin}</h3>
          <ol class="markeringen">
            {#each groep.markeringen as a (a.id)}
              <li>
                <button class="regel markering" onclick={() => onga(a.cfi)}>
                  <span
                    class="citaat"
                    style="border-color: {KLEUREN[a.kleur as keyof typeof KLEUREN] ?? '#ccc'}"
                  >
                    {kort(a.citaat.exact, 160)}
                  </span>
                  {#if a.noot}
                    <span class="noot"><b>{copy.navigatie.noot}:</b> {kort(a.noot, 120)}</span>
                  {/if}
                  {#if a.berichten.length || a.wacht}
                    <span class="subtle klein">
                      {[
                        a.berichten.length ? copy.navigatie.berichten(a.berichten.length) : '',
                        a.wacht ? copy.navigatie.wacht : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  {/if}
                </button>
              </li>
            {/each}
          </ol>
        {/each}
      {:else}
        <p class="subtle">{copy.navigatie.geenMarkeringen}</p>
      {/if}
    </div>
  </div>
</section>

<style>
  /* A sheet at the bottom on a narrow screen, a column on the right on a wide one; same
     breakpoint as the panel and the menu (LZ-20, LZ-22). The heading and tabs stay put, the
     list scrolls. Nearly the full height on a phone (LZ-52): a sliver of the book says where
     you are, the rest goes to the list. */
  .navigatie {
    position: fixed;
    inset-block-end: 0;
    inset-inline: 0;
    block-size: 92dvh;
    border-start-start-radius: 0.75rem;
    border-start-end-radius: 0.75rem;
    display: flex;
    flex-direction: column;
    background: var(--color-surface);
    color: var(--color-ink);
    border-top: 1px solid var(--color-line);
    box-shadow: 0 -8px 24px var(--color-schaduw);
    padding: 0.5rem clamp(1rem, 4vw, 2rem) 0;
    overflow-y: auto;
    z-index: 20;
    box-sizing: border-box;
  }
  @media (min-width: 60rem) {
    .navigatie {
      inset-block: 4rem 1rem;
      inset-inline: auto 1rem;
      inline-size: 26rem;
      block-size: auto;
      border: 1px solid var(--color-line);
      border-radius: 0.75rem;
      box-shadow: 0 8px 24px var(--color-schaduw);
    }
  }
  /* The grip (LZ-53) sits at the top edge; the full screen drops the rounded corners. While
     dragging the sheet follows the finger; letting go eases to the nearest height. */
  @media not (min-width: 60rem) {
    .navigatie {
      padding-block-start: 0;
      transition: block-size 0.2s ease-out;
    }
    .navigatie.vol {
      block-size: 100dvh;
      border-start-start-radius: 0;
      border-start-end-radius: 0;
    }
    .navigatie.sleept {
      transition: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .navigatie {
      transition: none;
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
    font-size: 1.15rem;
    margin: 0;
  }
  /* A segmented control: one row on a phone, whole segments wrap only when they do not fit
     (320 px, 200% text). */
  .tabs {
    margin-block: 0.25rem 0.5rem;
    padding: 0.2rem;
    gap: 0.2rem;
    border-radius: 0.65rem;
    background: var(--color-bg);
  }
  .tabs .knop {
    flex: 1 1 auto;
    gap: 0.35rem;
    padding-inline: 0.6rem;
    white-space: nowrap;
    border-color: transparent;
    background: transparent;
  }
  .tabs .knop[aria-selected='true'] {
    background: var(--color-surface);
    border-color: var(--color-line);
    font-weight: 600;
  }
  .aantal {
    font-size: 0.8em;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    color: var(--color-ink-soft);
  }
  /* The list scrolls on its own while there is room; when the heading, wrapped tabs and filter
     take most of the sheet (320 px, 200% text) it keeps a usable height and the sheet scrolls.
     The filter stays above the list, so Alle is in reach however far down you are. */
  .tabpaneel {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    border-top: 1px solid var(--color-line);
  }
  .lijst {
    flex: 1 1 auto;
    min-block-size: min(10rem, 60dvh);
    overflow-y: auto;
    padding-block-end: 1.5rem;
  }
  /* The two selects on one line, also on an iPhone with Met vraag aan agent chosen; Toon alle
     beside them while it fits, otherwise whole on the next line (LZ-64). Slimmer padding than
     a plain button, so the selects keep sharing a line. */
  .filter {
    align-items: stretch;
    gap: 0.375rem;
    padding-block: 0.5rem;
    border-bottom: 1px solid var(--color-line);
  }
  .filter .knop {
    flex: none;
    padding-inline: 0.75rem;
    white-space: nowrap;
  }
  /* A select's choice may wrap between words inside its own box when it does not fit the line
     on its own (320 px, 200% text: Met vraag aan agent); whole boxes wrap first. */
  .filter .kiezer {
    flex: 0 1 auto;
    min-inline-size: 0;
    padding-inline: 0.6rem 1.75rem;
    white-space: normal;
  }
  /* The visible choice is plain text that may wrap between words (320 px, 200% text); the
     native select lies invisibly over the whole box, so a tap opens the system picker. */
  .kiezer {
    position: relative;
    justify-content: flex-start;
    gap: 0.4em;
    margin: 0;
    text-align: start;
    font-weight: 400;
  }
  .kiezer.aan {
    border-color: var(--color-ink);
    font-weight: 600;
  }
  /* A chevron drawn in CSS, the same in Safari and the WebKit tests. */
  .kiezer::after {
    content: '';
    position: absolute;
    inset-inline-end: 0.75rem;
    inset-block-start: 50%;
    inline-size: 0.45em;
    block-size: 0.45em;
    border-inline-end: 2px solid var(--color-ink-soft);
    border-block-end: 2px solid var(--color-ink-soft);
    transform: translateY(-70%) rotate(45deg);
    pointer-events: none;
  }
  .kiezer select {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    appearance: none;
    font: inherit;
    cursor: pointer;
  }
  .kiezer:has(select:focus-visible) {
    outline: 3px solid var(--color-primary);
    outline-offset: 2px;
  }
  .staal {
    display: inline-block;
    flex: none;
    inline-size: 0.75em;
    block-size: 0.75em;
    border-radius: 50%;
    border: 1px solid var(--color-line);
  }
  .verborgen {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .filterstand {
    margin: 0;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .inhoud .inhoud {
    padding-inline-start: 1rem;
  }
  /* A heading and the button that folds its subheadings (LZ-71): the heading takes the line and
     its words wrap; the whole button goes to the next line when it does not fit beside it. */
  .rij {
    gap: 0 0.25rem;
  }
  .rij .regel {
    flex: 1 1 10rem;
    min-inline-size: 0;
  }
  /* Inside the row: the scrolling list would cut off a ring around it. */
  .rij button:focus-visible {
    outline-offset: -3px;
  }
  .rij .knop.vouw {
    flex: none;
    margin-inline-start: auto;
    padding-inline: 0.6rem;
    border-color: transparent;
    background: transparent;
  }
  .vouw {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    white-space: nowrap;
    font-size: 0.85rem;
    font-weight: 400;
    color: var(--color-ink-soft);
  }
  /* Points right while folded in, down while folded out; the same drawn chevron as a select. */
  .pijl {
    inline-size: 0.5em;
    block-size: 0.5em;
    border-inline-end: 2px solid currentColor;
    border-block-end: 2px solid currentColor;
    transform: rotate(-45deg);
  }
  [aria-expanded='true'] .pijl {
    transform: translateY(-25%) rotate(45deg);
  }
  h3 {
    font-size: 0.9rem;
    margin: 1rem 0 0.25rem;
    color: var(--color-ink-soft);
  }
  .regel {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 0.75rem;
    inline-size: 100%;
    min-block-size: 2.75rem;
    box-sizing: border-box;
    padding: 0.6rem 0.5rem;
    border: 0;
    border-inline-start: 3px solid transparent;
    border-radius: 0.25rem;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    overflow-wrap: anywhere;
  }
  button.regel {
    cursor: pointer;
  }
  button.regel:hover {
    background: var(--color-bg);
  }
  .regel.kop {
    color: var(--color-ink-soft);
  }
  .regel.boven {
    font-weight: 600;
  }
  .regel[aria-current] {
    border-inline-start-color: var(--color-ink);
    background: var(--color-bg);
  }
  .hier {
    font-size: 0.8rem;
    font-weight: 400;
    color: var(--color-ink-soft);
  }
  .markering {
    flex-direction: column;
    align-items: stretch;
    gap: 0.25rem;
  }
  .markeringen li + li {
    border-top: 1px solid var(--color-line);
  }
  .citaat {
    padding-inline-start: 0.6rem;
    border-inline-start: 4px solid;
    font-family: Georgia, serif;
  }
  .noot {
    font-size: 0.9rem;
  }
  .klein {
    font-size: 0.85rem;
  }
  /* Above the bookmarks: copy the place you are, then what that link is. */
  .plek {
    padding-block: 0.75rem;
    border-bottom: 1px solid var(--color-line);
  }
  .plek p {
    margin: 0.4rem 0 0;
  }
  /* A bookmark: the row jumps, Haal weg removes; Haal weg wraps under the row when both do not
     fit side by side (ui-action-layout). */
  .bladwijzer {
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    padding-block: 0.25rem;
  }
  .bladwijzer .regel {
    flex: 1 1 12rem;
    inline-size: auto;
    min-inline-size: 0;
  }
  .bladwijzer .knop {
    flex: none;
    white-space: nowrap;
  }
  .fragment {
    font-family: Georgia, serif;
  }
</style>
