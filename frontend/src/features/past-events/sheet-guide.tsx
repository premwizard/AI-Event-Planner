import { Button } from "@/components/button";

const COLUMNS = [
  { names: "name", example: "Sharma wedding" },
  { names: "event_type", example: "wedding, corporate, birthday or other" },
  { names: "event_date", example: "2025-02-10" },
  { names: "guest_count", example: "120" },
  { names: "charged", example: "4,20,000 or 420000. May be blank" },
  {
    names: "venue, catering, photography, decor, music, other",
    example: "What each one cost. Blank if there was none",
  },
];

/** The sheet's columns by name, with what goes in them. One row in the sheet is one event. */
export function SheetGuide({ onDownload }: { onDownload: () => void }) {
  return (
    <section aria-labelledby="sheet" className="mt-s6 max-w-[46rem]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="sheet">One row for each event</h2>
        <Button look="plain" onClick={onDownload}>Download template</Button>
      </div>
      <dl className="border-t-2 border-ink">
        {COLUMNS.map(({ names, example }) => (
          <div
            key={names}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-4 border-b border-rule py-3"
          >
            <dt className="font-bold">{names}</dt>
            <dd>{example}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
