import { useState, type ReactNode } from "react";
import { Figure } from "@/components/figure";
import { classNames } from "@/lib/class-names";
import { useMoney } from "@/lib/use-money";
import { EvidenceStrip } from "./evidence-strip";
import type { Certainty } from "./price-totals";
import type { PriceOut } from "./pricing-queries";
import { useDebounced } from "./use-debounced";
import { isLong } from "./wording";

interface ClientPriceProps {
  price: PriceOut;
  /** Null while no line has an amount. */
  total: string | null;
  certainty: Certainty;
  updating: boolean;
  /** The main button and anything that went wrong with it. */
  children?: ReactNode;
}

/** The result of the sum. On narrow screens it stays in view while amounts above it change. */
export function ClientPrice({ price, total, certainty, updating, children }: ClientPriceProps) {
  const { format } = useMoney();
  const charged = price.similar_events.flatMap((event) => event.charged_amount ?? []);
  return (
    <div
      className={
        "grid items-center gap-x-6 border-t-2 border-ink bg-page " +
        "aside:mt-4 aside:grid-cols-[170px_minmax(0,1fr)_auto_290px] aside:pt-6 " +
        "max-aside:fixed max-aside:inset-x-0 max-aside:bottom-0 max-aside:z-5 max-aside:gap-y-2 " +
        "max-aside:grid-cols-[auto_minmax(0,1fr)] max-aside:px-gutter max-aside:py-3"
      }
    >
      <div className="relative">
        <h2 className="leading-none">Client price</h2>
        {/* Fades in late, so quick replies show nothing at all. */}
        <p
          aria-hidden="true"
          className={classNames(
            "absolute top-full pt-1 text-small text-pencil transition-opacity duration-(--settle)",
            updating ? "opacity-100 delay-300" : "opacity-0",
          )}
        >
          Updating
        </p>
      </div>
      {/* Without room for its two ends, the scale would only be noise. */}
      <div className="@container max-aside:hidden">
        <div className="@max-[290px]:hidden">
          <EvidenceStrip past={charged} label={format} suffix=" charged before" current={total} />
        </div>
      </div>
      <p
        className={classNames(
          "text-right aside:pr-[13px]",
          total !== null && isLong(format(total))
            ? "[&_*]:text-[3rem] max-aside:[&_*]:text-[1.875rem]"
            : "max-aside:[&_*]:text-[2.5rem]",
        )}
      >
        {total === null ? (
          <span className="font-narrow text-price leading-[1.1] text-pencil">
            <span aria-hidden="true">–</span>
            <span className="sr-only">No price yet</span>
          </span>
        ) : (
          <Figure value={total} certainty={certainty} size="price" />
        )}
      </p>
      <div className="max-aside:col-span-full">{children}</div>
      <SpokenPrice text={total === null ? "" : `Client price ${format(total)}`} />
    </div>
  );
}

/** Screen readers hear a new price once, after typing pauses, and nothing on arrival. */
function SpokenPrice({ text }: { text: string }) {
  const settled = useDebounced(text, 700);
  const [first] = useState(text);
  const [changed, setChanged] = useState(false);
  // After one change, going back to the first price is news too.
  if (!changed && settled !== first) setChanged(true);
  return <p role="status" className="sr-only">{changed ? settled : ""}</p>;
}
