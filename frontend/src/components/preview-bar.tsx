/** Says why nothing can be saved, without standing in the way of the screens. */
export function PreviewBar() {
  return (
    <p role="status" className="border-b border-rule px-gutter py-2">
      Preview. You can look around, but nothing can be saved until the app is connected.
    </p>
  );
}
