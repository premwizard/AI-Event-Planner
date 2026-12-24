export interface Source {
  page: number;
  words: string;
  /** Which of several places with the same words, counted from 0. Left out means the first. */
  nth?: number;
}

/** A piece of a page. Its keys name the fields that were read from it, usually none or one. */
export interface Piece {
  text: string;
  keys: string[];
}

/** Cuts a page where fields were read from, so that each can be lit and pressed. */
export function cutPage(text: string, page: number, sources: Record<string, Source>): Piece[] {
  const places = Object.entries(sources)
    .filter(([, source]) => source.page === page && source.words)
    .map(([key, source]) => ({ key, start: placeOf(text, source), length: source.words.length }))
    .filter(({ start }) => start >= 0)
    .sort((one, other) => one.start - other.start || other.length - one.length);

  const pieces: Piece[] = [];
  let done = 0;
  for (const { key, start, length } of places) {
    const end = start + length;
    const last = pieces.at(-1);
    if (start < done && last) {
      // Two fields share words, such as a deposit inside the terms. The longer piece lights up.
      last.keys.push(key);
      if (end > done) {
        last.text += text.slice(done, end);
        done = end;
      }
      continue;
    }
    if (start > done) pieces.push({ text: text.slice(done, start), keys: [] });
    pieces.push({ text: text.slice(start, end), keys: [key] });
    done = end;
  }
  if (done < text.length) pieces.push({ text: text.slice(done), keys: [] });
  return pieces;
}

function placeOf(text: string, { words, nth = 0 }: Source): number {
  const all: number[] = [];
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) all.push(at);
  const whole = all.filter((start) => standsAlone(text, start, start + words.length));
  const places = whole.length > 0 ? whole : all;
  // Both halves of a split line can come from one place, so there may be fewer than expected.
  return places[Math.min(nth, places.length - 1)] ?? -1;
}

/** "Total 400" is not inside "Subtotal 400", nor "4,800" inside "1,44,800". */
function standsAlone(text: string, start: number, end: number): boolean {
  const [before, words, after] = [text.slice(0, start), text.slice(start, end), text.slice(end)];
  const cutsWord = /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(words);
  const cutsNextWord = /[\p{L}\p{N}]$/u.test(words) && /^[\p{L}\p{N}]/u.test(after);
  const cutsNumber = /\d[.,]$/.test(before) && /^\d/.test(words);
  const cutsNextNumber = /\d$/.test(words) && /^[.,]\d/.test(after);
  return !(cutsWord || cutsNextWord || cutsNumber || cutsNextNumber);
}
