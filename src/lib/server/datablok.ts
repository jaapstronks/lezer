// Text from a book in a prompt is data, never an instruction (CLAUDE.md decision 5). Every piece
// goes in a fenced, labelled block, shared by the question prompt (vraag/prompt.ts) and the
// lookup prompt (opzoeken/prompt.ts).

/** Fences a piece of data so a line in it cannot close the block it stands in. */
export function blok(naam: string, tekst: string): string {
  const schoon = tekst.replaceAll('<<<', '‹‹‹').replaceAll('>>>', '›››');
  return `<<<${naam}\n${schoon}\n>>>`;
}
