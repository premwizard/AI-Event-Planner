import type { Ref } from "react";
import { Button } from "@/components/button";
import { useMoney } from "@/lib/use-money";
import type { PriceOut } from "./pricing-queries";

interface PriceConflictProps {
  saved: PriceOut;
  onKeep: () => void;
  onDiscard: () => void;
  ref: Ref<HTMLElement>;
}

/** Shown when the saved price changed elsewhere while this planner had unsaved numbers. */
export function PriceConflict({ saved, onKeep, onDiscard, ref }: PriceConflictProps) {
  const { format } = useMoney();
  return (
    <section ref={ref} tabIndex={-1} role="alert" className="mt-4 max-w-[34rem] outline-offset-8">
      <p className="text-lead">
        <span className="mark font-bold">The saved price has changed</span>
      </p>
      <p className="mt-2">
        {saved.total === null ? "" : `It is now ${format(saved.total)}. `}
        Your unsaved numbers are still here.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button onClick={onKeep}>Keep my numbers</Button>
        <Button onClick={onDiscard}>Use the saved price</Button>
      </div>
    </section>
  );
}
