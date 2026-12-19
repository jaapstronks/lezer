// Shared by the three Claude entry points. Keep the explicit settings and the
// text representation identical for the lookup and both kinds of task.
export const CLAUDE_SETTINGS = JSON.stringify({ permissions: { deny: ['Read'] } });

/** Pass literal text to Claude while keeping the original book and task data intact. */
export function claudeInvoer(prompt: string): string {
  if (!prompt.includes('@')) return prompt;
  return [
    'Lees het teken ＠ in deze prompt als het gewone apenstaartje U+0040. Gebruik bij citeren en in toolargumenten U+0040.',
    '',
    prompt.replaceAll('@', '＠'),
  ].join('\n');
}
