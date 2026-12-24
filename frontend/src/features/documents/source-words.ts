/** Reads "#page=4&words=..." from the address. Anyone can write one, so nothing in it is trusted. */
export function readPlace(hash: string): { page: number | null; words: string } {
  const values = new URLSearchParams(hash.replace(/^#/, ""));
  const page = values.get("page") ?? "";
  return { page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : null, words: values.get("words") ?? "" };
}

/**
 * The words as they stand on the page, or null when they are not there. Spaces and line breaks
 * may differ, because a passage can be passed on as one line.
 */
export function findWords(text: string, words: string): string | null {
  const parts = words.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  // Every sign that means something in a pattern is made an ordinary one.
  const plain = parts.map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  return new RegExp(plain.join("\\s+")).exec(text)?.[0] ?? null;
}
