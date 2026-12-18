<script lang="ts">
  import { gebruikTaal } from '../i18n/context.ts';
  import { isTaal, teksten } from '../i18n/taal.ts';

  const taal = gebruikTaal();
  const copy = $derived(teksten[taal.lees()].copy);
</script>

<div class="taalkeuze">
  <label for="taal">{copy.taal.titel}</label>
  <select
    id="taal"
    value={taal.lees()}
    onchange={(event) => {
      const keuze = event.currentTarget.value;
      if (isTaal(keuze)) taal.kies(keuze);
    }}
  >
    <option value="nl" lang="nl">Nederlands</option>
    <option value="en" lang="en">English</option>
  </select>
  <p class="subtle">{copy.taal.uitleg}</p>
</div>

<style>
  .taalkeuze {
    margin-block: 1rem;
  }
  select {
    display: block;
    font: inherit;
    min-height: 44px;
    max-width: 100%;
    padding: 0.4em;
    border: 1px solid currentColor;
    border-radius: 0.3rem;
    color: inherit;
    background: transparent;
  }
</style>
