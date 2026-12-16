<script lang="ts">
  // A message in the thread as Markdown (LZ-21). markdown.ts parses the text into plain data
  // and these snippets turn it into elements with text interpolation only: no {@html}, so
  // whatever an agent writes, the DOM gets no element or attribute this file does not name.
  // Links are http(s) only (markdown.ts) and open outside the reader without a referrer. The
  // text is underlined and followed by the destination's host, small and muted (LZ-30): the
  // host comes from the URL, so a link cannot promise one site and open another. It sits inside
  // the <a>, so a screen reader names the destination too.
  import { markdown, type Blok, type Inline } from '../markdown.ts';

  let { tekst }: { tekst: string } = $props();

  const blokken = $derived(markdown(tekst));
</script>

{#snippet inline(inhoud: Inline[])}
  {#each inhoud as k, n (n)}
    {#if k.soort === 'tekst'}{k.tekst}{:else if k.soort === 'breuk'}<br
      />{:else if k.soort === 'code'}<code>{k.tekst}</code>{:else if k.soort === 'nadruk'}<em>
        {@render inline(k.inhoud)}
      </em>{:else if k.soort === 'sterk'}<strong>
        {@render inline(k.inhoud)}
      </strong>{:else if k.soort === 'link'}<a
        href={k.href}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="linktekst">{@render inline(k.inhoud)}</span>{#if k.host}{' '}<span
            class="host"
          >
            ({k.host})
          </span>{/if}
      </a>{/if}
  {/each}
{/snippet}

{#snippet blok(lijst: Blok[])}
  {#each lijst as b, n (n)}
    {#if b.soort === 'alinea'}
      <p>{@render inline(b.inhoud)}</p>
    {:else if b.soort === 'kop'}
      <p><strong>{@render inline(b.inhoud)}</strong></p>
    {:else if b.soort === 'citaat'}
      <blockquote>{@render blok(b.blokken)}</blockquote>
    {:else if b.soort === 'codeblok'}
      <pre><code>{b.tekst}</code></pre>
    {:else if b.soort === 'lijst'}
      {#if b.geordend}
        <ol start={b.start}>
          {#each b.items as item, m (m)}<li>{@render blok(item)}</li>{/each}
        </ol>
      {:else}
        <ul>
          {#each b.items as item, m (m)}<li>{@render blok(item)}</li>{/each}
        </ul>
      {/if}
    {/if}
  {/each}
{/snippet}

<div class="md">{@render blok(blokken)}</div>

<style>
  /* Sizes in em, colours from the shell's tokens: the message follows the app's text size and
     colour scheme (LZ-20) like the rest of the panel. */
  .md :global(:is(p, ul, ol, blockquote, pre)) {
    margin: 0.4em 0 0;
  }
  .md > :global(:first-child) {
    margin-top: 0.25rem;
  }
  .md :global(:is(ul, ol)) {
    padding-inline-start: 1.4em;
  }
  /* Tailwind's preflight takes the markers away; a list in a message wants them back. */
  .md :global(ul) {
    list-style: disc;
  }
  .md :global(ol) {
    list-style: decimal;
  }
  .md :global(strong) {
    font-weight: 700;
  }
  .md :global(li > p:first-child) {
    margin-top: 0;
  }
  .md :global(blockquote) {
    padding-inline-start: 0.75em;
    border-inline-start: 3px solid var(--color-line);
    color: var(--color-ink-soft);
  }
  .md :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.9em;
    background: var(--color-surface);
    border: 1px solid var(--color-line);
    border-radius: 0.25em;
    padding: 0 0.2em;
  }
  .md :global(pre) {
    overflow-x: auto;
    white-space: pre;
    background: var(--color-surface);
    border: 1px solid var(--color-line);
    border-radius: 0.35em;
    padding: 0.5em 0.6em;
  }
  /* Only the text is underlined; the host after it is the quieter half of the same link. A
     long host breaks anywhere (body's overflow-wrap) instead of running out of the thread. */
  .md :global(a) {
    text-decoration: none;
  }
  .md :global(.linktekst) {
    text-decoration: underline;
    text-decoration-thickness: from-font;
  }
  .md :global(.host) {
    font-size: 0.85em;
    color: var(--color-ink-soft);
    overflow-wrap: anywhere;
  }
  .md :global(pre code) {
    border: 0;
    padding: 0;
    background: none;
  }
</style>
