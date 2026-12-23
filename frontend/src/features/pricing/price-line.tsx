"use client";

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { AmountField } from "@/components/amount-field";
import { Figure } from "@/components/figure";
import { messageFor } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { CATEGORY_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import { EvidenceStrip } from "./evidence-strip";
import { EvidenceTable, type PastEvents } from "./evidence-table";
import { EvidenceButton, LineBasis, type LineActions, type LineState } from "./line-basis";
import { amountProblem, readAmount } from "./price-draft";
import type { PriceLineDetail } from "./pricing-queries";
import { isLong } from "./wording";

export const ROW =
  "grid grid-cols-[minmax(0,1fr)_140px] items-center gap-x-6 " +
  "aside:grid-cols-[170px_minmax(0,1fr)_150px_290px]";

interface PriceLineProps {
  line: PriceLineDetail;
  /** The planner's own text, or undefined while the line follows the suggestion. */
  text: string | undefined;
  suggested: string | null;
  removed: boolean;
  canRemove: boolean;
  readOnly: boolean;
  busy: boolean;
  /** Why "Not needed" or its undo failed. */
  error: unknown;
  past: PastEvents;
  onType: (text: string) => void;
  actions: LineActions;
  inputRef: Ref<HTMLInputElement>;
}

export function PriceLine(props: PriceLineProps) {
  const { line, text, suggested, removed, readOnly, past, inputRef } = props;
  const { format } = useMoney();
  const id = useId();
  const [open, setOpen] = useState(false);
  const name = CATEGORY_NAMES[line.category];
  const state = stateOf(text, line, removed);
  const { row, actions } = useFocusAfter(state, props.actions);

  const shown = text ?? (line.amount === null ? "" : format(line.amount));
  const amount = text === undefined ? line.amount : readAmount(text);
  const hasEvidence = line.evidence.length > 0;
  const showEvidence = open && hasEvidence && !removed;
  const perGuest = new Map(line.evidence.map((event) => [event.amount, event.per_guest]));

  return (
    <section
      ref={row}
      aria-label={name}
      className={`${ROW} min-h-[84px] border-b border-rule max-aside:gap-y-1 max-aside:py-3 ${showEvidence ? "aside:pt-3.5" : ""}`}
    >
      <h2 className="text-[1.375rem]">{name}</h2>
      <EvidenceStrip
        past={removed ? [] : line.evidence.map((event) => event.amount)}
        // Catering sits on the scale by its total, but planners know it by the guest.
        label={(value) => format(perGuest.get(value) ?? value)}
        suffix={line.evidence.some((event) => event.per_guest !== null) ? " a guest" : ""}
        current={amount}
      />
      <div>
        {!removed && readOnly && (
          <p className={classNames("pr-[13px] text-right", isLong(shown) && "[&_*]:text-[1rem]")}>
            {line.amount === null ? (
              <span className="text-pencil">No amount</span>
            ) : (
              <Figure value={line.amount} size="sum" certainty={line.basis === "past_events" ? "pencil" : "ink"} />
            )}
          </p>
        )}
        {!removed && !readOnly && (
          <AmountField
            ref={inputRef}
            label={`${name} cost`}
            hideLabel
            className={classNames("scroll-mt-4 scroll-mb-48", isLong(shown) && "px-2! text-[1rem]!")}
            aria-describedby={`${id}-basis`}
            value={shown}
            error={text === undefined ? undefined : amountProblem(text)}
            certainty={state === "gap" ? "missing" : state === "typed" ? "ink" : certaintyOf(line)}
            onChange={(next) => props.onType(next)}
          />
        )}
      </div>
      <LineBasis
        id={`${id}-basis`}
        state={state}
        line={line}
        suggested={suggested}
        canRemove={props.canRemove}
        busy={props.busy}
        readOnly={readOnly}
        actions={actions}
        evidence={
          hasEvidence && (
            <EvidenceButton
              count={line.evidence.length}
              open={open}
              controls={`${id}-evidence`}
              onClick={() => setOpen(!open)}
            />
          )
        }
      />
      {Boolean(props.error) && (
        <p role="alert" className="col-span-full pb-3 font-bold text-late">
          {messageFor(props.error)}
        </p>
      )}
      {showEvidence && <EvidenceTable id={`${id}-evidence`} line={line} past={past} />}
    </section>
  );
}

function stateOf(text: string | undefined, line: PriceLineDetail, removed: boolean): LineState {
  if (removed) return "removed";
  if (text !== undefined) return text.trim() === "" ? "gap" : "typed";
  return line.basis === "missing" ? "gap" : "suggested";
}

function certaintyOf(line: PriceLineDetail) {
  return line.basis === "past_events" ? "pencil" : "ink";
}

/** The pressed button disappears with its state, so focus moves to what took its place. */
function useFocusAfter(state: LineState, actions: LineActions) {
  const row = useRef<HTMLElement>(null);
  const pressedIn = useRef<LineState | null>(null);

  useEffect(() => {
    if (pressedIn.current === null || pressedIn.current === state) return;
    pressedIn.current = null;
    // Not when the planner has already moved on to another line.
    const lost = document.activeElement === document.body || row.current?.contains(document.activeElement);
    if (lost) row.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [state]);

  return {
    row,
    actions: {
      useSuggestion() {
        pressedIn.current = state;
        actions.useSuggestion();
      },
      setNeeded(needed: boolean) {
        pressedIn.current = state;
        actions.setNeeded(needed);
      },
    },
  };
}
