import type { Ref } from "react";
import { Button } from "@/components/button";

interface QuoteConflictProps {
  /** Both changed the lines, and only one version of them can stay. */
  linesClash: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  ref: Ref<HTMLElement>;
}

/** Shown when the quote was saved elsewhere while this planner had unsaved changes. */
export function QuoteConflict({ linesClash, onKeep, onDiscard, ref }: QuoteConflictProps) {
  return (
    <section ref={ref} tabIndex={-1} role="alert" className="mb-6 max-w-[34rem] outline-offset-8">
      <p className="text-lead">
        <span className="mark mx-0! font-bold">This quote has changed</span>
      </p>
      <p className="mt-2">It was saved somewhere else. Your changes are still here.</p>
      {linesClash && <p className="mt-2">The lines were changed there too. If you keep your changes, your lines replace them.</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        <Button onClick={onKeep}>Keep my changes</Button>
        <Button onClick={onDiscard}>Use the newer quote</Button>
      </div>
    </section>
  );
}
