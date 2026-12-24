import type { ReactNode } from "react";
import { Button } from "@/components/button";
import { useMoney } from "@/lib/use-money";
import type { PriceLineDetail } from "./pricing-queries";
import { countOf } from "./wording";

/** Whether the planner has taken the line over: their number, a blank field, or neither. */
export type LineState = "suggested" | "typed" | "gap" | "removed";

export interface LineActions {
  useSuggestion: () => void;
  setNeeded: (needed: boolean) => void;
}

interface LineBasisProps {
  id: string;
  state: LineState;
  line: PriceLineDetail;
  /** What the line would be without the planner's number, if anything. */
  suggested: string | null;
  /** The button that opens the past events, or null when there are none. */
  evidence: ReactNode;
  /** The last category of an event cannot be removed. */
  canRemove: boolean;
  busy: boolean;
  readOnly: boolean;
  actions: LineActions;
}

/** The words beside an amount: always where it came from, and the way to change that. */
export function LineBasis({ id, readOnly, ...props }: LineBasisProps) {
  return (
    <div id={id} className="leading-[1.35] max-aside:col-span-full">
      {readOnly ? <Source {...props} /> : <EditableBasis {...props} />}
    </div>
  );
}

function EditableBasis(props: Omit<LineBasisProps, "id" | "readOnly">) {
  const { format } = useMoney();
  const { state, suggested, canRemove, busy, actions } = props;

  if (state === "removed") {
    return (
      <>
        <p>Not needed</p>
        <SmallButton busy={busy && "Adding it back"} onClick={() => actions.setNeeded(true)}>
          Add it back
        </SmallButton>
      </>
    );
  }

  const goBack = suggested !== null && (
    <SmallButton onClick={actions.useSuggestion}>Go back to {format(suggested)}</SmallButton>
  );
  if (state === "typed") return <><p>Your number</p>{goBack}</>;
  if (state === "suggested" && props.line.basis !== "missing") return <Source {...props} />;
  return (
    <>
      {goBack || <p>No past events to go on</p>}
      {canRemove && (
        <Button
          className="mt-1 min-h-9! max-narrow:min-h-target!"
          busy={busy && "Removing"}
          onClick={() => actions.setNeeded(false)}
        >
          Not needed
        </Button>
      )}
    </>
  );
}

/** Where the API took the amount from. */
function Source({ line, evidence }: Pick<LineBasisProps, "line" | "evidence">) {
  const { format } = useMoney();
  switch (line.basis) {
    case "override":
      return <p>Your number</p>;
    case "selected_quote":
      return (
        <>
          <p>Chosen quote</p>
          <p className="[overflow-wrap:anywhere]">{line.vendors.join(", ")}</p>
          {line.tax_not_stated && <p><span className="mark mx-0!">Tax not stated</span></p>}
          {evidence}
        </>
      );
    case "missing":
      return <p>No past events to go on</p>;
    case "past_events":
      if (line.low_confidence) {
        const words = line.match_count === 1 ? "From only" : "Middle of only";
        return <><p><span className="mark">Low confidence</span></p><p>{words} {evidence}</p></>;
      }
      return (
        <p>
          {line.per_guest ? `${format(line.per_guest)} a guest, middle of ` : "Middle of "}
          {evidence}
        </p>
      );
  }
}

interface EvidenceButtonProps {
  count: number;
  open: boolean;
  controls: string;
  onClick: () => void;
}

export function EvidenceButton({ count, open, controls, onClick }: EvidenceButtonProps) {
  return (
    <SmallButton aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onClick}>
      {countOf(count, "past event")}
    </SmallButton>
  );
}

function SmallButton(props: React.ComponentProps<typeof Button>) {
  // Lower than other buttons, as it stands in a line of text. A phone still gets a full target.
  return <Button {...props} look="plain" className="min-h-7! py-0.5 max-narrow:min-h-target!" />;
}
