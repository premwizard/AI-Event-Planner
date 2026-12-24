import type { ReactNode } from "react";

/** What the marks on the axis mean. Screen readers hear each row's marks in words instead. */
export function Legend() {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-small text-pencil">
      <Key name="Open task"><span className="size-2.5 rounded-full border-2 border-ink" /></Key>
      <Key name="Late task"><span className="size-2.5 rotate-45 bg-late" /></Key>
      <Key name="Event day"><span className="h-3.5 w-5 rounded-corner bg-plum" /></Key>
      <Key name="Not booked yet"><span className="w-6 border-t-3 border-dotted border-pencil" /></Key>
    </div>
  );
}

function Key({ name, children }: { name: string; children: ReactNode }) {
  return <span className="flex items-center gap-2 whitespace-nowrap">{children}{name}</span>;
}
