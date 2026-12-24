"use client";

import { useRef } from "react";
import { Button } from "@/components/button";
import { ACTIVE_STAGES, CATEGORIES, type Category } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useWorkspace } from "@/lib/workspace";
import { ClientPrice } from "./client-price";
import type { PastEvents } from "./evidence-table";
import { nextStep } from "./next-step";
import { PriceConflict } from "./price-conflict";
import { findGaps, readCharge } from "./price-draft";
import { PriceLine, ROW } from "./price-line";
import { PriceTotals } from "./price-totals";
import type { EventOut, PriceLineDetail, PriceOut } from "./pricing-queries";
import { useLivePrice, useSuggestions } from "./use-live-price";
import { useNeededCategories } from "./use-needed-categories";
import { usePriceDraft } from "./use-price-draft";
import { useSaveQuote } from "./use-save-quote";
import { formatRate, isZero } from "./wording";

interface PriceBuilderProps {
  event: EventOut;
  saved: PriceOut;
  userId: string;
}

export function PriceBuilder({ event, saved, userId }: PriceBuilderProps) {
  const readOnly = !ACTIVE_STAGES.includes(event.stage);
  const { yearly_increase: yearlyIncrease } = useWorkspace();
  const draft = usePriceDraft(userId, event.id, saved);
  // A closed event shows what was saved. Numbers typed before it closed can no longer be used.
  const dirty = draft.dirty && !readOnly;
  const { choices } = draft;
  const live = useLivePrice({ eventId: event.id, saved, choices, dirty });
  const suggestions = useSuggestions(event.id, saved, choices, !readOnly);
  const needed = useNeededCategories(event.id, draft);

  const fields = useRef<Partial<Record<Category | "charge", HTMLInputElement | null>>>({});
  const conflictNotice = useRef<HTMLElement>(null);

  const { price } = live;
  const gaps = findGaps(price, choices);
  const noCharge = readCharge(choices) === null;
  const total = gaps.length === price.lines.length ? null : price.known_total;
  const upToDate = !live.updating && !live.error;
  const quote = useSaveQuote({ eventId: event.id, draft, seenTotal: upToDate ? total : null });

  // A total is only as firm as its softest line.
  const softCost = gaps.length > 0 || price.lines.some((line) => line.basis === "past_events");
  const costCertainty = softCost ? "pencil" : "ink";
  const past = pastEvents(price, event, yearlyIncrease);

  function change(changes: Parameters<typeof draft.change>[0]) {
    quote.clearProblem();
    draft.change(changes);
  }

  function setAmount(category: Category, text: string | undefined) {
    const amounts = { ...choices.amounts };
    if (text === undefined) delete amounts[category];
    else amounts[category] = text;
    change({ amounts });
  }

  const next = nextStep(choices, gaps, draft.conflict);
  function takeNextStep() {
    if (next.goTo === null) quote.save();
    else if (next.goTo === "conflict") conflictNotice.current?.focus();
    else fields.current[next.goTo]?.focus();
  }

  const lineOf = (lines: PriceLineDetail[], category: Category) =>
    lines.find((line) => line.category === category);
  const canRemove = (category: Category) =>
    event.needed_categories.some((other) => other !== category);

  return (
    <>
      {!readOnly && (dirty || draft.canBringBack) && (
        // Beside the heading, where it moves nothing when it appears.
        <Button
          look="plain"
          className="absolute top-0 right-0"
          onClick={() => {
            quote.clearProblem();
            if (dirty) draft.discard();
            else draft.bringBack();
          }}
        >
          {dirty ? "Discard changes" : "Undo discard"}
        </Button>
      )}
      {draft.conflict && dirty && (
        <PriceConflict
          ref={conflictNotice}
          saved={saved}
          onKeep={() => {
            quote.clearProblem();
            draft.rebase(saved);
          }}
          onDiscard={() => {
            quote.clearProblem();
            draft.discard();
          }}
        />
      )}
      {/* Every field already has its full name for screen readers. */}
      <div aria-hidden="true" className={`${ROW} mt-4 h-7 items-start! text-pencil max-aside:hidden`}>
        <span>Service</span>
        <span className="px-6">Past events</span>
        <span className="text-right">This event</span>
        <span>Based on</span>
      </div>
      <div className="border-t-2 border-ink max-aside:mt-4">
        {CATEGORIES.map((category) => {
          const priced = lineOf(price.lines, category);
          const removed = !priced && !readOnly && needed.removed.includes(category);
          if (!priced && !removed) return null;
          const text = readOnly ? undefined : choices.amounts[category];
          const suggested = lineOf(suggestions, category);
          // Until the next reply, a line given back still holds the planner's old number.
          const givenBack = !readOnly && text === undefined && priced?.basis === "override";
          return (
            <PriceLine
              key={category}
              line={(givenBack && suggested) || priced || emptyLine(category)}
              text={removed ? undefined : text}
              suggested={suggested?.amount ?? null}
              removed={removed}
              canRemove={canRemove(category)}
              readOnly={readOnly}
              // After a removal its undo is on screen while the numbers still refresh.
              busy={needed.busy?.category === category && needed.busy.needed === removed}
              error={needed.failed === category && !isRedirecting(needed.error) ? needed.error : null}
              past={past}
              onType={(typed) => setAmount(category, typed)}
              actions={{
                useSuggestion: () => setAmount(category, undefined),
                setNeeded: (isNeeded) => needed.setNeeded(category, isNeeded),
              }}
              inputRef={(input) => {
                fields.current[category] = input;
              }}
            />
          );
        })}
      </div>
      <PriceTotals
        price={price}
        saved={saved}
        choices={choices}
        gaps={gaps}
        certainty={costCertainty}
        raisedBy={past.raisedBy}
        readOnly={readOnly}
        onChargeChange={change}
        chargeRef={(input) => {
          fields.current.charge = input;
        }}
      />
      <ClientPrice
        price={price}
        total={total}
        certainty={noCharge ? "pencil" : costCertainty}
        updating={live.updating}
      >
        {!readOnly && (
          <Button
            look="go"
            className="min-h-[52px]! w-full text-lead"
            busy={quote.saving && "Saving"}
            onClick={takeNextStep}
          >
            {next.name}
          </Button>
        )}
        {quote.problem && !draft.conflict && (
          <p role="alert" className="mt-2 font-bold text-late">{quote.problem}</p>
        )}
        {live.error && !isRedirecting(live.error) && (
          <p role="alert" className="mt-2">
            The price is not up to date.{" "}
            <Button look="plain" className="min-h-7!" onClick={() => live.retry()}>Try again</Button>
          </p>
        )}
      </ClientPrice>
    </>
  );
}

/** Stands in for a removed category, which the API no longer lists. */
const emptyLine = (category: Category): PriceLineDetail => ({
  category,
  amount: null,
  low: null,
  high: null,
  basis: "missing",
  match_count: 0,
  low_confidence: false,
  tax_not_stated: false,
  per_guest: null,
  evidence: [],
  past_amount: null,
  vendors: [],
});

/** Facts about the past events that the lines and the total both need. */
function pastEvents(price: PriceOut, event: EventOut, yearlyIncrease: string): PastEvents {
  const years = new Map(price.similar_events.map((past) => [past.id, past.year]));
  const eventYear = Number(event.event_date.slice(0, 4));
  const isOlder = (id: string) => (years.get(id) ?? eventYear) < eventYear;
  const raised = price.lines.some(
    (line) => line.basis === "past_events" && line.evidence.some((past) => isOlder(past.event_id)),
  );
  return { years, raisedBy: raised && !isZero(yearlyIncrease) ? formatRate(yearlyIncrease) : null };
}
