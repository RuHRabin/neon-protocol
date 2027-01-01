/** Things worth an achievement that only show in the line itself. Pure. */

/** The line without what is quoted or escaped: only the shell's own signs are left. */
const bare = (line: string): string => line.replace(/\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, 'x');

export function featsIn(line: string, exit: number): string[] {
  if (exit === 127) return ['typo'];
  if (exit !== 0) return [];
  const out: string[] = [];
  const text = bare(line);
  // three commands in one pipeline: two single | with no ; && || or new line between them
  if (text.split(/\|\||&&|[;\n]/).some((part) => part.split('|').filter((c) => c.trim()).length >= 3)) out.push('plumber');
  if (/(?:^|[;\n|&(]|\b(?:do|then|else)\s)\s*(?:for|while|until)\s[\s\S]*\bdone\b/.test(text)) out.push('loop');
  return out;
}
