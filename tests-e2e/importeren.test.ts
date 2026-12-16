import { expect, test } from '@playwright/test';
import { maakEpub } from '../tests/helpers/epub.ts';

test('een beschadigd EPUB onderbreekt de import van de andere boeken niet', async ({
  page,
}, info) => {
  const mimeType = 'application/epub+zip';
  const eerste = `Eerste importproef (${info.project.name})`;
  const tweede = `Tweede importproef (${info.project.name})`;
  const kapot = 'Beschadigd.epub';
  const hoofdstukken = [{ titel: 'Proef', body: '<p>Een boek voor de importproef.</p>' }];
  const bestand = async (naam: string, titel: string) => ({
    name: naam,
    mimeType,
    buffer: Buffer.from(await maakEpub({ titel, hoofdstukken })),
  });
  const eersteBestand = await bestand('Eerste.epub', eerste);
  const bestanden = [
    eersteBestand,
    { name: kapot, mimeType, buffer: Buffer.from('Geen EPUB') },
    await bestand('Tweede.epub', tweede),
  ];

  await page.goto('/');
  const meer = page.getByRole('button', { name: 'Meer', exact: true });
  if (await meer.isVisible()) await meer.click();
  const invoer = page.getByLabel('Boek toevoegen');
  await expect(invoer).toBeEnabled();
  await invoer.setInputFiles(bestanden);

  await expect(page.getByRole('link', { name: eerste, exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: tweede, exact: false })).toBeVisible();
  await expect(page.getByText(`${eerste} en ${tweede} staan in de bibliotheek.`)).toBeVisible();
  const melding = page.getByRole('alert');
  await expect(melding).toContainText('Import mislukt voor 1 bestand.');
  await expect(melding.getByRole('listitem')).toContainText(kapot);
  await expect(melding).toContainText('Dit is geen leesbaar EPUB');

  await expect(invoer).toHaveValue('');
  await invoer.setInputFiles(eersteBestand);
  await expect(page.getByText(`${eerste} stond er al.`)).toBeVisible();
  await expect(melding).toHaveCount(0);
});
