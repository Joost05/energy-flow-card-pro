/**
 * Shortens text to a pixel width without measuring the DOM (which is not possible for hidden cards). The widths are
 * rough, deliberately generous per-character factors for a semi-bold sans serif font.
 */
function charWidth(char: string): number {
  if (/[ijlI.,:;'!|]/.test(char)) return 0.32;
  if (/[frt ()[\]\-/]/.test(char)) return 0.42;
  if (/[mwMW@%]/.test(char)) return 0.92;
  if (/[A-ZÄÖÜ0-9]/.test(char)) return 0.7;
  return 0.6;
}

export function estimateWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width * fontSize;
}

export function fitText(text: string, maxWidth: number, fontSize: number): string {
  if (estimateWidth(text, fontSize) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && estimateWidth(`${chars.join('').trimEnd()}…`, fontSize) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}
