import { classNames } from "@/lib/class-names";

interface LoadingLinesProps {
  /** Said by screen readers, such as "Loading events". */
  label: string;
  rows?: number;
}

const WIDTHS = ["w-[42%]", "w-[58%]", "w-[35%]", "w-[50%]"];

/** Rows of the table that is coming, so nothing jumps when it arrives. */
export function LoadingLines({ label, rows = 3 }: LoadingLinesProps) {
  return (
    <div>
      <p role="status" className="sr-only">{label}</p>
      <div aria-hidden="true" className="border-t-2 border-ink">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex min-h-[76px] items-center justify-between border-b border-rule">
            <span className={classNames("loading-line", WIDTHS[row % WIDTHS.length])} />
            <span className="loading-line w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
