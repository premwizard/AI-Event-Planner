import { formatMoney } from "@/lib/money";

const SAMPLE_TOTAL = "14500.00";

interface QuotePreviewProps {
  name: string;
  currency: string;
}

/**
 * The top and bottom of a client quote, filled in as the planner types. It shows where the two
 * answers end up. Hidden from screen readers, which would only hear the fields repeated.
 */
export function QuotePreview({ name, currency }: QuotePreviewProps) {
  return (
    <div
      aria-hidden="true"
      className="mx-auto mt-s7 flex aspect-[1/1.2] h-fit w-full max-w-[400px] flex-col justify-between border border-rule bg-paper p-8"
    >
      <p className="min-h-6 font-narrow text-[1.25rem] leading-tight font-bold break-words">
        {name || <span className="loading-line mt-2 block w-40 animate-none" />}
      </p>
      <div>
        {["w-3/5", "w-2/5", "w-1/2"].map((width) => (
          <div key={width} className="border-t border-rule py-4 first:border-t-2 first:border-ink">
            <span className={`loading-line block animate-none ${width}`} />
          </div>
        ))}
        <p className="flex items-baseline justify-between gap-4 border-t-2 border-ink pt-4 font-narrow font-bold">
          <span className="text-title">Total</span>
          <span className="text-[2.5rem] leading-none whitespace-nowrap">
            {formatMoney(SAMPLE_TOTAL, currency || undefined)}
          </span>
        </p>
      </div>
    </div>
  );
}
