/** Joins class names, leaving out the ones whose condition was false. */
export function classNames(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
