/** The top bar before there is an app to move around in. */
export function PlainHeader({ name }: { name: string }) {
  return (
    <header className="flex min-h-14 items-center border-b border-rule px-gutter">
      <span className="min-w-0 truncate font-narrow text-lead font-bold">{name}</span>
    </header>
  );
}
