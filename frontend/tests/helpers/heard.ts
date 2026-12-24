/** What a screen reader would read as the description of a field at the moment it gets focus. */
export function heardOnFocus(field: HTMLElement): () => string {
  let heard = "";
  field.addEventListener("focus", () => {
    const ids = field.getAttribute("aria-describedby")?.split(" ") ?? [];
    heard = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  });
  return () => heard;
}
