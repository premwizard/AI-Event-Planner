"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import type { QuoteSummary } from "@/features/pricing/pricing-queries";
import { fieldMessage, messageFor } from "@/lib/api-error";
import { CATEGORIES, CATEGORY_NAMES, type Category } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useMoney } from "@/lib/use-money";
import {
  checkCompletion,
  startDraft,
  suggestCharge,
  typeCost,
  type CompletionDraft,
  type CompletionProblems,
  type CostKey,
} from "./completion-draft";
import { CostRow } from "./cost-row";
import { useCompleteEvent, type EventRecord, type Price } from "./event-api";

interface CompletionFormProps {
  event: EventRecord;
  /** Undefined when it did not load. Every number can still be typed. */
  price: Price | undefined;
  /** The latest client quote, null when there is none. Undefined when it did not load. */
  quote: QuoteSummary | null | undefined;
  onClose: () => void;
  onCompleted: () => void;
}

export function CompletionForm({ event, price, quote, onClose, onCompleted }: CompletionFormProps) {
  const { format } = useMoney();
  // Wider than the event's list: a chosen quote can pay for more than was planned.
  const needed = event.cost_categories ?? event.needed_categories;
  const [own, setOwn] = useState<CompletionDraft>(() => startDraft(needed, price, format));
  // Kept apart until the planner changes it, so a quote saved in another tab still arrives here.
  const draft: CompletionDraft = { ...own, charged: own.charged ?? suggestCharge(quote, price, format) };
  const [checked, setChecked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const complete = useCompleteEvent(event.id, onCompleted);

  // Also what only the API knows to be missing, or its message would have no place.
  const isAsked = (category: Category) =>
    Boolean(draft[category] || fieldMessage(complete.error, `costs.${category}`)) || needed.includes(category);
  const rows = CATEGORIES.filter(isAsked);
  const unplanned = CATEGORIES.filter((category) => !isAsked(category));
  const sources = suggestionSources(draft, quote);
  const { problems } = checkCompletion(draft, needed);

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("h2")?.focus();
  }, []);

  function focusOn(selector: string) {
    form.current?.querySelector<HTMLElement>(selector)?.focus();
  }

  function type(key: CostKey, text: string) {
    setOwn((now) => ({ ...now, [key]: typeCost(now[key] ?? draft[key], text) }));
  }

  function confirm(key: CostKey) {
    setOwn((now) => ({ ...now, [key]: { text: draft[key]?.text ?? "", suggested: false } }));
    // The pressed button goes away, and this field is the thing it was about.
    focusOn(`[name="${key}"]`);
  }

  function addRow(category: Category) {
    setOwn((now) => ({ ...now, [category]: { text: "", suggested: false } }));
  }

  function handleSubmit(submitted: FormEvent) {
    submitted.preventDefault();
    if (complete.isPending) return;
    setChecked(true);
    const result = checkCompletion(draft, needed);
    if (result.body) return complete.mutate(result.body);
    focusOn(`[name="${firstProblem(result.problems)}"]`);
  }

  const problemWith = (key: CostKey) =>
    (checked ? problems[key] : undefined) ??
    fieldMessage(complete.error, key === "charged" ? "charged_amount" : `costs.${key}`);
  const showError = complete.isError && !complete.isPending && !isRedirecting(complete.error);

  return (
    <form ref={form} method="post" noValidate onSubmit={handleSubmit} className="mt-s6 max-w-[46rem]">
      <h2 tabIndex={-1} className="outline-none">What did it cost?</h2>
      {sources.length > 0 && (
        <p className="mt-2 text-pencil">
          <span className="pencil">Dotted</span> amounts are suggestions from {sources.join(" and ")}. Confirm
          each one, or type the real amount.
        </p>
      )}
      <div className="mt-4 border-t-2 border-ink">
        {rows.map((category) => (
          <CostRow
            key={category}
            name={category}
            label={CATEGORY_NAMES[category]}
            fieldLabel={`${CATEGORY_NAMES[category]} cost`}
            cost={draft[category]}
            problem={problemWith(category)}
            onType={(text) => type(category, text)}
            onConfirm={() => confirm(category)}
            // Only a row that was just added starts out empty and unplanned.
            autoFocus={!needed.includes(category)}
          />
        ))}
        {unplanned.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 border-b border-rule py-2">
            <span className="text-pencil">Also paid for</span>
            {unplanned.map((category) => (
              <Button key={category} look="plain" onClick={() => addRow(category)}>
                {CATEGORY_NAMES[category]}
              </Button>
            ))}
          </div>
        )}
        <div className="mt-6 border-t-2 border-ink">
          <CostRow
            name="charged"
            label="Charged to the client"
            fieldLabel="Charged to the client"
            cost={draft.charged}
            problem={problemWith("charged")}
            onType={(text) => type("charged", text)}
            onConfirm={() => confirm("charged")}
          />
        </div>
      </div>
      <p className="mt-4">
        Your next prices learn from these numbers. You can correct them later under Past events.
      </p>
      {showError && <p role="alert" className="mt-3 font-bold text-late">{messageFor(complete.error)}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Button type="submit" look="go" busy={complete.isPending && "Saving"}>Complete event</Button>
        <Button look="plain" onClick={onClose}>Not yet</Button>
      </div>
    </form>
  );
}

/** Where the amounts come from that still wait for a yes. */
function suggestionSources(draft: CompletionDraft, quote: QuoteSummary | null | undefined): string[] {
  const { charged, ...costs } = draft;
  const chargeWaits = charged?.suggested ?? false;
  const fromPrice = Object.values(costs).some((cost) => cost.suggested) || (chargeWaits && !quote);
  return [
    ...(fromPrice ? ["your price"] : []),
    ...(chargeWaits && quote ? [`client quote ${quote.version}`] : []),
  ];
}

/** In the order of the screen, where the charge comes last. */
function firstProblem(problems: CompletionProblems): CostKey {
  return CATEGORIES.find((category) => problems[category]) ?? "charged";
}
