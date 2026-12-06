/**
 * Smart Blanks (cloze dictation): hide some words, keep the rest as visible anchors.
 * Pure: given a sentence and a strategy, returns which character positions start hidden.
 */
import { bareWord, wordSpans, type WordSpan } from './words';

export type BlankStrategy = 'function' | 'content' | 'nth';

export const BLANK_STRATEGIES: { id: BlankStrategy; label: string; hint: string }[] = [
  { id: 'function', label: 'function words', hint: 'Hide the little words — articles, prepositions, pronouns, auxiliaries' },
  { id: 'content', label: 'content words', hint: 'Hide the meaning-carrying words — nouns, verbs, adjectives' },
  { id: 'nth', label: 'every 3rd word', hint: 'Hide every third word' },
];

/** Closed-class words per language (base code). Small, high-frequency lists are enough for cloze. */
const FUNCTION_WORDS: Record<string, string> = {
  en: `a an the this that these those my your his her its our their me him us them i you he she it we they
    of in on at to for from by with about into onto over under up down out off through after before between
    during without within against among around near than as like
    and or but nor so yet if because while although though since unless until when where whether
    is am are was were be been being do does did have has had will would shall should can could may might must
    not no there here what which who whom whose how why all any some each every both either neither
    just very too also only then`,
  es: `el la los las un una unos unas lo al del de en a por para con sin sobre entre hasta desde hacia
    y e o u ni pero sino que si porque como cuando donde mientras aunque
    yo tú tu él ella nosotros vosotros ellos ellas me te se nos os le les mi mis su sus
    es son está están era fue ser estar ha han he hay muy no ya también`,
  fr: `le la les l un une des du de d au aux à en dans par pour sur sous avec sans chez entre vers
    et ou mais donc car ni que qu qui quoi si comme quand où
    je j tu il elle on nous vous ils elles me m te t se s lui leur leurs mon ma mes ton ta tes son sa ses notre votre
    est sont était ai as a avons avez ont être avoir ne n pas plus très aussi y`,
  de: `der die das den dem des ein eine einen einem einer eines
    in an auf aus bei mit nach von zu für über unter vor durch gegen ohne um bis seit
    und oder aber denn sondern dass wenn weil als ob wie
    ich du er sie es wir ihr mich dich sich uns euch mir dir ihm ihn mein dein sein unser
    ist sind war waren bin bist hat haben habe wird werden kann nicht kein keine auch sehr`,
  pt: `o a os as um uma uns umas de do da dos das em no na nos nas por pelo pela para com sem sobre entre até
    e ou mas que se porque como quando onde
    eu tu ele ela nós vós eles elas me te se nos lhe lhes meu minha seu sua
    é são está estão era foi ser estar tem há não muito também já`,
  it: `il lo la i gli le un uno una di del della dei degli delle a al alla ai in nel nella da dal dalla con su per tra fra
    e o ma che se perché come quando dove
    io tu lui lei noi voi loro mi ti si ci vi gli le mio mia suo sua
    è sono era fu essere ha hanno ho non molto anche già`,
};

const FUNCTION_SETS = new Map(Object.entries(FUNCTION_WORDS).map(([lang, words]) => [lang, new Set(words.split(/\s+/).filter(Boolean))]));

function functionSet(lang?: string): Set<string> {
  const base = (lang ?? 'en').toLowerCase().split(/[-_]/)[0] ?? 'en';
  return FUNCTION_SETS.get(base) ?? FUNCTION_SETS.get('en')!;
}

/** Normalise a word for lookup: bare, lower-case, apostrophe-split ("l'homme" → "l", "don't" → "don't"). */
function lookupForms(word: string, lang?: string): string[] {
  let w = bareWord(word);
  try {
    w = w.toLocaleLowerCase(lang || undefined);
  } catch {
    w = w.toLowerCase();
  }
  const parts = w.split(/['’]/);
  return parts.length > 1 ? [w, parts[0]!] : [w];
}

export function isFunctionWord(word: string, lang?: string): boolean {
  const set = functionSet(lang);
  return lookupForms(word, lang).some((f) => set.has(f));
}

/** Words that can be blanked at all: they must contain a letter or digit. */
function blankable(span: WordSpan): boolean {
  return /[\p{L}\p{N}]/u.test(span.text);
}

export interface BlankOptions {
  lang?: string;
  /** For 'nth': hide every n-th word (default 3). */
  every?: number;
}

/** Indices (into wordSpans) of the words to hide. Always hides at least one word when possible. */
export function blankWordIndices(text: string, strategy: BlankStrategy, { lang, every = 3 }: BlankOptions = {}): number[] {
  const spans = wordSpans(text);
  const candidates = spans.map((s, i) => ({ s, i })).filter(({ s }) => blankable(s));
  if (!candidates.length) return [];

  let picked: number[];
  if (strategy === 'nth') {
    const n = Math.max(2, Math.floor(every));
    picked = candidates.filter((_, k) => k % n === n - 1).map(({ i }) => i);
  } else {
    const wantFunction = strategy === 'function';
    picked = candidates
      .filter(({ s }) => {
        const fn = isFunctionWord(s.text, lang);
        // content words: skip one-letter leftovers and pure numbers that aren't meaningful recall targets
        return wantFunction ? fn : !fn && bareWord(s.text).length >= 2;
      })
      .map(({ i }) => i);
  }
  if (!picked.length) {
    // Never leave a sentence with nothing to recall: hide its longest word.
    const longest = candidates.reduce((a, b) => (bareWord(b.s.text).length > bareWord(a.s.text).length ? b : a));
    picked = [longest.i];
  }
  // Never hide everything — keep at least one anchor if the sentence has 2+ words.
  if (picked.length === candidates.length && candidates.length > 1) picked = picked.filter((_, k) => k % 2 === 0);
  return picked;
}

/**
 * Per character: true = hidden until typed. Only letters and digits are hidden; punctuation
 * inside a blanked word stays visible ("_____," keeps its comma) so the shape is a fair hint.
 */
export function blankMask(text: string, strategy: BlankStrategy, opts: BlankOptions = {}): boolean[] {
  const mask = new Array<boolean>(text.length).fill(false);
  const spans = wordSpans(text);
  for (const wi of blankWordIndices(text, strategy, opts)) {
    const span = spans[wi]!;
    for (let i = span.start; i < span.end; i++) mask[i] = /[\p{L}\p{N}]/u.test(text[i]!);
  }
  return mask;
}

/** Index of the word the caret at character `i` is in (or about to start) — used to reveal it. */
export function wordIndexAt(text: string, i: number): number {
  const spans = wordSpans(text);
  const idx = spans.findIndex((s) => s.end > i);
  return idx >= 0 ? idx : spans.length - 1;
}

/** What a screen reader hears for a partly hidden sentence. */
export function maskedText(text: string, hidden: readonly boolean[]): string {
  return Array.from(text, (ch, i) => (hidden[i] ? '_' : ch)).join('').replace(/_+/g, 'blank');
}
