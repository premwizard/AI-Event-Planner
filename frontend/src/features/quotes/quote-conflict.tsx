import type { Ref } from "react";
import { Button } from "@/components/button";

interface QuoteConflictProps {
  /** What keeping the changes would replace. Empty when nothing. */
  words: string;
  onKeep: () => void;
  onDiscard: () => void;
  ref: Ref<HTMLElement>;
}

/** Shown when the quote was saved elsewhere while this planner had unsaved changes. */
export function QuoteConflict({ words, onKeep, onDiscard, ref }: QuoteConflictProps) {
  return (
    <section ref={ref} tabIndex={-1} role="alert" className="mb-6 max-w-[34rem] outline-offset-8">
      <p className="text-lead">
        <span className="mark mx-0! font-bold">This quote has changed</span>
      </p>
      <p className="mt-2">It was saved somewhere else. Your changes are still here.</p>
      {words && <p className="mt-2">{words}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        <Button onClick={onKeep}>Keep my changes</Button>
        <Button onClick={onDiscard}>Use the newer quote</Button>
      </div>
    </section>
  );
}
