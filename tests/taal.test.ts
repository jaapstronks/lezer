import assert from 'node:assert/strict';
import test from 'node:test';
import { browserTaal, voorkeur, teksten } from '../src/i18n/taal.ts';
import { actueleTaal, fouten, verzoekTaal } from '../src/lib/server/taal.ts';
import { maakOpzoekprompt } from '../src/lib/server/opzoeken/prompt.ts';

function vorm(data: object): unknown {
  return Object.fromEntries(
    Object.entries(data).map(([naam, waarde]) => [
      naam,
      typeof waarde === 'object' && waarde !== null ? vorm(waarde) : typeof waarde,
    ]),
  );
}

test('the two dictionaries have identical keys and value types', () => {
  assert.deepEqual(vorm(teksten.en), vorm(teksten.nl));
});

test('new devices follow browser language, paired devices retain Dutch, explicit preference wins', () => {
  assert.equal(browserTaal('nl-NL,nl;q=0.9,en;q=0.8'), 'nl');
  assert.equal(browserTaal('en-GB,en;q=0.8'), 'en');
  assert.equal(browserTaal('fr-FR'), 'en');
  assert.equal(voorkeur(undefined, true, 'en-US'), 'nl');
  assert.equal(voorkeur('en', true, 'nl'), 'en');
  assert.equal(voorkeur('invalid', false, 'nl'), 'nl');
});

test('API languages are isolated across concurrent requests and default to Dutch', async () => {
  const [english, dutch] = await Promise.all([
    verzoekTaal.run('en', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return fouten.koppelTokenFout;
    }),
    verzoekTaal.run('nl', async () => {
      await Promise.resolve();
      return fouten.koppelTokenFout;
    }),
  ]);
  assert.equal(english, teksten.en.fouten.koppelTokenFout);
  assert.equal(dutch, teksten.nl.fouten.koppelTokenFout);
  assert.equal(actueleTaal(), 'nl');
});

test('lookup asks for English explanations and translation when selected', () => {
  const c = {
    boek: { titel: 'Book', auteur: '', taal: 'en' },
    sectie: null,
    selectie: 'a word',
    voor: '',
    na: '',
  };
  assert.match(maakOpzoekprompt(c, 'en'), /Answer in English/);
  assert.doesNotMatch(maakOpzoekprompt(c, 'en'), /NL: <vertaling>/);
  assert.match(maakOpzoekprompt(c), /NL: <vertaling>/);
});
