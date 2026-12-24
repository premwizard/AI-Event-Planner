export interface Source {
  page: number;
  words: string;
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
    .map(([key, { words }]) => ({ key, start: text.indexOf(words), length: words.length }))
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
