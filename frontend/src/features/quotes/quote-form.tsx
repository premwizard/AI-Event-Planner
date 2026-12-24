"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { LeaveDialog } from "@/features/settings/leave-dialog";
import { useLeaveWarning } from "@/features/settings/use-leave-warning";
import { ApiError, hasCode, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { useWorkspace } from "@/lib/workspace";
import { quotePath, quotesPath, type VendorQuote } from "./quote-api";
import { QuoteConflict } from "./quote-conflict";
import {
  bodyOf, fieldOfDetail, firstGap, tidied, unreadable, type LineDraft, type QuoteDraft,
} from "./quote-draft";
import { QuoteFields } from "./quote-fields";
import { workNames, type QuoteWork } from "./unsaved-work";
import { useQuoteWork } from "./use-quote-work";
import { useSaveQuote } from "./use-save-quote";

const UNTICK_FIRST = "Untick this quote before changing its currency.";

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

export function QuoteForm(props: QuoteFormProps) {
  const { session } = useSession();
  // Unsaved work belongs to a person, so there is no form before it is known who types.
  return session.status === "signed-in" ? <FormOf {...props} userId={session.userId} /> : null;
}

function FormOf({ eventId, quote, documentId, onActive, children, userId }: QuoteFormProps & { userId: string }) {
  const router = useRouter();
  const { currency } = useWorkspace();
  const name = quote
    ? workNames.quote(quote.id)
    : documentId ? workNames.typedBeside(documentId) : workNames.typed(eventId);
  const work = useQuoteWork({ userId, name, quote, besideDocument: !quote && documentId !== null, currency });
  const { draft, saved, conflict } = work;
  const [gap, setGap] = useState<{ field: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLElement>(null);
  const save = useSaveQuote({
    eventId, quote, documentId, own: currency, requestId: work.requestId,
    onSaved(result, open) {
      work.finish(result.id, open);
      if (open) router.push(quotesPath(eventId, result.categories[0]));
    },
    onRefused(error, open) {
      const takenBy = quoteOfDocument(error);
      if (!takenBy) return work.refused();
      work.moveTo(takenBy, open);
      if (open) router.replace(quotePath(eventId, takenBy));
    },
  });
  // Links and Back lose nothing during a save: a draft whose save fails comes back. Closing the tab
  // would lose it, and the browser asks about that itself (left-work.ts).
  const warning = useLeaveWarning(work.unsaved && !save.busy);
  const leaving = {
    ...warning,
    confirm() {
      work.forget();
      warning.confirm();
    },
  };
  const confirmed = quote?.status === "confirmed";
  const refused = save.error && !isRedirecting(save.error) ? save.error : null;

  useEffect(() => {
    if (!refused) return;
    if (conflict && hasCode(refused, "quote_changed")) notice.current?.focus();
    // The form itself has already moved to a field with an error, if there is one.
    else if (!area.current?.querySelector('[aria-invalid="true"]')) {
      area.current?.querySelector<HTMLElement>("[data-about-lines]")?.focus();
    }
  }, [refused, conflict]);

  function change(changes: Partial<QuoteDraft>) {
    // What is typed now would not be part of the quote that is on its way.
    if (save.busy) return;
    setGap(null);
    // The refusal was about the old values.
    save.clearError();
    work.change(changes);
  }

  // A chosen quote stays in the price's currency. Said at the field, when that is what changed.
  const newCurrency = draft.currency !== saved.currency;
  const currencyRefused = hasCode(refused, "currency_differs") && newCurrency;
  function errorOf(field: string): string | undefined {
    if (gap?.field === field) return gap.message;
    if (field === "currency" && currencyRefused) return UNTICK_FIRST;
    if (!(refused instanceof ApiError)) return undefined;
    return refused.details.find((one) => one.field && fieldOfDetail(draft, one.field) === field)?.message;
  }

  /** A warning about a value, until the planner changes that value. */
  const warningFor = (field: string) =>
    quote?.problems.find((problem) => problem.field === field && !problem.blocking)?.message;
  function hintOf(field: string) {
    const name = field as keyof QuoteDraft;
    if (name === "currency" && draft.currency && draft.currency !== currency) {
      // One sentence only: the refusal already says it.
      if (currencyRefused) return undefined;
      return quote?.selected && newCurrency
        ? UNTICK_FIRST
        : `This quote cannot be chosen until its amounts are in ${currency}.`;
    }
    return draft[name] === saved[name] ? warningFor(field) : undefined;
  }
  function lineHintOf(line: LineDraft) {
    // The API counts the lines as they were saved.
    const index = saved.lines.findIndex((one) => one.key === line.key);
    return saved.lines[index]?.amount === line.amount ? warningFor(`items.${index}`) : undefined;
  }

  function submit(confirm: boolean) {
    if (save.busy) return;
    if (conflict) return notice.current?.focus();
    // As leaving the field would do. Later it would look like a change and hide the message.
    const tidy = tidied(draft, currency);
    if (JSON.stringify(tidy) !== JSON.stringify(draft)) work.change(tidy);
    const found = confirm ? firstGap(tidy) : unreadable(tidy);
    setGap(found);
    setAttempt((count) => count + 1);
    if (found) return;
    const body = bodyOf(tidy, confirm);
    // Left out of a correction that is not about it, so that the API keeps what it has. Empty is
    // no answer yet, and the API would take it for the workspace's own.
    if (tidy.currency && (!quote || tidy.currency !== saved.currency)) body.currency = tidy.currency;
    save.save({ body, again: work.sent });
    work.startSaving();
  }

  function decide(choice: () => void) {
    choice();
    save.clearError();
    // The pressed button is gone with the question.
    area.current?.querySelector<HTMLElement>('[data-for="vendor_name"] input')?.focus();
  }

  function focused(event: FocusEvent<HTMLElement>) {
    const field = event.target.closest<HTMLElement>("[data-for]")?.dataset.for;
    if (field) onActive?.(field);
  }

  const toldElsewhere = conflict || quoteOfDocument(refused) || currencyRefused;
  return (
    <div ref={area} onFocus={focused} className="clear-of-bar">
      {conflict && (
        <QuoteConflict
          ref={notice}
          words={work.conflictWords}
          onKeep={() => decide(work.keepMine)}
          onDiscard={() => decide(work.takeSaved)}
        />
      )}
      {(work.returned || work.waiting) && (
        <p role="status" className="mb-4 max-w-[34rem] font-bold">
          {returnedWords(work.returned ?? work.waiting!, quote !== null, work.returned !== null)}
        </p>
      )}
      <CheckedForm onSubmit={() => submit(true)} attempt={attempt} serverError={refused}>
        <QuoteFields
          draft={draft}
          own={currency}
          currencyMatters={saved.currency !== currency || warningFor("currency") !== undefined}
          untouched={!quote && !work.changed && attempt === 0}
          onChange={change}
          errorOf={errorOf}
          hintOf={hintOf}
          lineHintOf={lineHintOf}
        />
        {refused && !toldElsewhere && (
          <p role="alert" className="font-bold text-late">{messageFor(refused)}</p>
        )}
        <div className="sticky bottom-0 z-2 -mx-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-ink bg-page px-2 py-3">
          <Button look="go" type="submit" busy={save.busy && "Saving"}>
            {confirmed ? "Save changes" : "Confirm quote"}
          </Button>
          {!confirmed && !save.busy && (
            <Button look="plain" onClick={() => submit(false)}>Finish later</Button>
          )}
          {children}
        </div>
      </CheckedForm>
      <LeaveDialog leaving={leaving} description="What you typed in this quote will be lost." />
    </div>
  );
}

/** A quote or a correction that was left while it was being saved, and got no good answer. */
function returnedWords({ draft }: QuoteWork, correction: boolean, onScreen: boolean): string {
  if (correction) {
    return `Your earlier changes may not have been saved. ${
      onScreen ? "Here they are again." : "They come back after these."
    }`;
  }
  return `${draft.vendor_name.trim() || "An earlier quote"} may not have been saved. ${
    onScreen ? "Here it is again." : "It comes back after this one."
  }`;
}

/** Another quote was made from this document meanwhile. */
function quoteOfDocument(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "document_has_quote") return null;
  const id = error.details.find((detail) => typeof detail.quote_id === "string")?.quote_id;
  return typeof id === "string" ? id : null;
}
