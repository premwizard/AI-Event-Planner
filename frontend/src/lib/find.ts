/** True when every typed word is somewhere in the texts, in any order. Nothing typed fits all. */
export function matchesWords(typed: string, texts: string[]): boolean {
  const text = texts.join(" ").toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
