const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

/**
 * Turn raw caption text into something a human can reasonably type on a
 * standard keyboard: plain ASCII punctuation, no sound annotations, single spaces.
 */
export function normalizeCaptionText(raw: string): string {
  return (
    decodeEntities(raw)
      // sound / music annotations: [Music], (applause), ♪ lyrics markers
      .replace(/\[[^\]]*\]/g, ' ')
      // short parenthetical cues: (Laughter), (Audience), (baaahhh!!) — real speech rarely uses parentheses
      .replace(/\(\s*[^()\s]+(?:\s+[^()\s]+){0,2}\s*\)/g, ' ')
      .replace(/[♪♫♬♩]/g, ' ')
      // speaker change markers
      .replace(/>>+/g, ' ')
      .replace(/^\s*-\s+/gm, ' ')
      // typographic punctuation → keyboard punctuation
      .replace(/[‘’‚′´`]/g, "'")
      .replace(/[“”„″«»‹›]/g, '"')
      .replace(/[–—―−]/g, '-')
      .replace(/…/g, '...')
      .replace(/[  -​  　]/g, ' ')
      .replace(/[‌‍﻿]/g, '')
      // whitespace
      .replace(/\s+/g, ' ')
      .trim()
  );
}
