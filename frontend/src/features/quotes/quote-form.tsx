"use client";

import { useRouter } from "next/navigation";
import { useState, type FocusEvent, type ReactNode } from "react";
import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { SelectField } from "@/components/select-field";
import { TextArea } from "@/components/text-area";
import { TextField } from "@/components/text-field";
import { ApiError, messageFor } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { isRedirecting } from "@/lib/query";
import { useMoney } from "@/lib/use-money";
import { useWorkspace } from "@/lib/workspace";
import { quotesPath, useSaveQuote, type VendorQuote } from "./quote-api";
import { QuoteLines } from "./quote-lines";
import { bodyOf, checkSum, draftOf, firstGap, unreadable, type QuoteDraft, type TaxIncluded } from "./quote-draft";

const TAX_CHOICES: { value: TaxIncluded; label: string }[] = [
  { value: "yes", label: "Included in the lines" },
  { value: "no", label: "Added to the lines" },
  { value: "unknown", label: "Not in the quote" },
];

interface QuoteFormProps {
  eventId: string;
  /** Null for a quote that is typed in. */
  quote: VendorQuote | null;
  documentId: string | null;
  /** Called with the field in use, so the document can show its words. */
  onActive?: (field: string) => void;
  /** Ways out that belong to this quote, such as removing it. */
  children?: ReactNode;
}

export function QuoteForm({ eventId, quote, documentId, onActive, children }: QuoteFormProps) {
  const router = useRouter();
  const { currency } = useWorkspace();
  const [first] = useState(() => draftOf(quote, currency));
  const [draft, setDraft] = useState(first);
  const [gap, setGap] = useState<{ field: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const save = useSaveQuote({ eventId, quoteId: quote?.id ?? null, documentId });
  const confirmed = quote?.status === "confirmed";
  const refused = save.isError && !isRedirecting(save.error) ? save.error : null;

  const set = (changes: Partial<QuoteDraft>) => {
    setGap(null);
    setDraft((now) => ({ ...now, ...changes }));
  };
  const errorOf = (field: string) => (gap?.field === field ? gap.message : detailOf(refused, field));

  /** A warning about a value, until the planner changes that value. */
  function hintOf(field: string): string | undefined {
    const line = /^items\.(\d+)$/.exec(field);
    const same = line
      ? sameLine(first.lines[Number(line[1])], draft.lines[Number(line[1])])
      : first[field as keyof QuoteDraft] === draft[field as keyof QuoteDraft];
    if (!same) return undefined;
    return quote?.problems.find((problem) => problem.field === field && !problem.blocking)?.message;
  }
  const marked = (field: string) => {
    const words = hintOf(field);
    return words && <span className="mark mx-0!">{words}</span>;
  };

  function submit(confirm: boolean) {
    const found = confirm ? firstGap(draft) : unreadable(draft);
    setGap(found);
    setAttempt((count) => count + 1);
    if (found) return;
    save.mutate(bodyOf(draft, confirm), {
      onSuccess: (saved) => router.push(quotesPath(eventId, saved.categories[0])),
    });
  }

  function focused(event: FocusEvent<HTMLElement>) {
    const field = event.target.closest<HTMLElement>("[data-for]")?.dataset.for;
    if (field) onActive?.(field);
  }

  const otherCurrency = quote?.problems.find((problem) => problem.code === "other_currency");
  return (
    <div onFocus={focused} className="clear-of-bar">
      {otherCurrency && <p className="mb-3"><span className="mark mx-0! font-bold">{otherCurrency.message}</span></p>}
      <CheckedForm onSubmit={() => submit(true)} attempt={attempt} serverError={refused}>
        <Pair name="vendor_name">
          <TextField
            label="Vendor"
            maxLength={200}
            autoComplete="off"
            value={draft.vendor_name}
            error={errorOf("vendor_name")}
            hint={marked("vendor_name")}
            onChange={(event) => set({ vendor_name: event.target.value })}
          />
        </Pair>
        <QuoteLines lines={draft.lines} errorOf={errorOf} hintOf={hintOf} onChange={(lines) => set({ lines })} />
        <Pair name="tax_included">
          <SelectField
            label="Tax"
            options={TAX_CHOICES}
            value={draft.tax_included}
            hint={draft.tax_included === "unknown" ? marked("tax_included") : undefined}
            onChange={(event) => set({ tax_included: event.target.value as TaxIncluded })}
          />
        </Pair>
        {draft.tax_included !== "unknown" && (
          <Pair name="tax_amount">
            <AmountField
              label="Tax amount"
              {...SMALL_AMOUNT}
              value={draft.tax_amount}
              error={errorOf("tax_amount")}
              hint={draft.tax_included === "no" ? marked("tax_amount") : undefined}
              onChange={(tax_amount) => set({ tax_amount })}
            />
          </Pair>
        )}
        <Pair name="total">
          <AmountField
            label="Quote total"
            {...SMALL_AMOUNT}
            certainty={draft.total.trim() ? "ink" : "missing"}
            value={draft.total}
            error={errorOf("total")}
            hint={marked("total")}
            onChange={(total) => set({ total })}
          />
        </Pair>
        <Verdict draft={draft} />
        <Pair name="deposit">
          <AmountField
            label="Deposit"
            {...SMALL_AMOUNT}
            value={draft.deposit}
            error={errorOf("deposit")}
            hint={marked("deposit")}
            onChange={(deposit) => set({ deposit })}
          />
        </Pair>
        <Pair name="expires_on">
          <TextField
            label="Offer ends"
            type="date"
            value={draft.expires_on}
            error={errorOf("expires_on")}
            hint={marked("expires_on")}
            onChange={(event) => set({ expires_on: event.target.value })}
          />
        </Pair>
        <Pair name="terms">
          <TextArea
            label="Terms"
            maxLength={5000}
            rows={Math.min(8, draft.terms.split("\n").length + 1)}
            value={draft.terms}
            onChange={(event) => set({ terms: event.target.value })}
          />
        </Pair>
        <Pair name="notes">
          <TextArea
            label="Your notes"
            maxLength={5000}
            value={draft.notes}
            onChange={(event) => set({ notes: event.target.value })}
          />
        </Pair>
        {refused && <p role="alert" className="font-bold text-late">{messageFor(refused)}</p>}
        <div className="sticky bottom-0 z-2 -mx-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-ink bg-page px-2 py-3">
          <Button look="go" type="submit" busy={save.isPending && "Saving"}>
            {confirmed ? "Save changes" : "Confirm quote"}
          </Button>
          {!confirmed && !save.isPending && (
            <Button look="plain" onClick={() => submit(false)}>Finish later</Button>
          )}
          {children}
        </div>
      </CheckedForm>
    </div>
  );
}

const SMALL_AMOUNT = { className: "min-h-target! text-body!" };

/** The label stands beside its field. `name` ties the field to its words in the document. */
function Pair({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div
      data-for={name}
      className={classNames(
        "[&>div]:grid [&>div]:grid-cols-[130px_minmax(0,1fr)] [&>div]:items-center [&>div]:gap-x-3",
        "[&_label]:mb-0! [&_p]:col-start-2 max-review:[&>div]:grid-cols-[96px_minmax(0,1fr)]",
      )}
    >
      {children}
    </div>
  );
}

/** Changes on every key, so a screen reader hears it only when it settles on something new. */
function Verdict({ draft }: { draft: QuoteDraft }) {
  const { format } = useMoney();
  const sum = checkSum(draft);
  const what = draft.tax_included !== "yes" && draft.tax_amount.trim() ? "Lines and tax" : "Lines";
  return (
    <p role="status" className="font-bold">
      {sum.state === "gap" ? (
        <span className="mark mx-0!">{sum.count === 1 ? "One line needs" : `${sum.count} lines need`} an amount</span>
      ) : sum.state === "no-total" ? (
        <span className="mark mx-0!">Enter the quote total</span>
      ) : sum.state === "equal" ? (
        `${what} add up to ${format(sum.amount)}`
      ) : (
        <span className="text-late">{what} are {format(sum.amount)} {sum.state} the quote total</span>
      )}
    </p>
  );
}

function sameLine(one: QuoteDraft["lines"][number] | undefined, other: typeof one): boolean {
  return one?.key === other?.key && one?.amount === other?.amount;
}

/** The API names lines "items.0" for our own checks and "body.items.0.amount" for malformed ones. */
function detailOf(error: unknown, field: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.details.find((detail) => detail.field === field || detail.field === `body.${field}`)?.message;
}
