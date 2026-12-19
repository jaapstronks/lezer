<script lang="ts">
  // Copies a link (LZ-44): a mark from the panel, a place from the navigation panel. The button
  // says "Gekopieerd" for two seconds, and a status line says it to a screen reader. Copying
  // needs a secure context and a tap, which the reader has (https, a click).
  import { gebruikTaal } from '../../i18n/context.ts';
  import { copyTeksten as teksten } from '../../i18n/taal.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);

  let { tekst, label }: { tekst: () => string; label: string } = $props();

  let stand = $state<'rust' | 'gekopieerd' | 'mislukt'>('rust');
  let klok: ReturnType<typeof setTimeout> | undefined;

  async function kopieer() {
    clearTimeout(klok);
    try {
      await navigator.clipboard.writeText(tekst());
      stand = 'gekopieerd';
    } catch {
      stand = 'mislukt';
    }
    klok = setTimeout(() => (stand = 'rust'), 2_000);
  }

  const melding = $derived(
    stand === 'gekopieerd'
      ? copy.kopieer.gekopieerd
      : stand === 'mislukt'
        ? copy.kopieer.mislukt
        : '',
  );
</script>

<button class="knop" data-kopieer onclick={kopieer}>{melding || label}</button>
<span class="sr-only" role="status">{melding}</span>
