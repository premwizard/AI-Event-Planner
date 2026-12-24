import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { addLeft, dropLeft, endSending, leaveForm, moveLeft, onReturn, returnedWork, startSending } from "./left-work";
import { newId } from "./new-id";
import type { VendorQuote } from "./quote-api";
import { draftOf, sameValues, type QuoteDraft } from "./quote-draft";
import { conflictWords, mergeDrafts } from "./quote-merge";
import { dropWork, keepWork, loadQuoteWork, workNames, type QuoteWork } from "./unsaved-work";

interface Typed {
  first: QuoteDraft;
  draft: QuoteDraft;
}

const isChanged = ({ first, draft }: Typed, saved: QuoteDraft) =>
  !sameValues(draft, first) && !sameValues(draft, saved);

interface QuoteWorkOptions {
  userId: string;
  /** Where unsaved work is kept, one of `workNames`. */
  name: string;
  quote: VendorQuote | null;
  /** A new quote that is typed in for a document. */
  besideDocument: boolean;
  currency: string;
}

/** The form's values: what is saved, with the planner's unsaved changes kept on every keystroke. */
export function useQuoteWork({ userId, name, quote, besideDocument, currency }: QuoteWorkOptions) {
  const saved = useMemo(() => draftOf(quote, currency), [quote, currency]);
  const [start] = useState(() => loadQuoteWork(userId, name) ?? returnedWork(userId, name)[0] ?? null);
  const [requestId, setRequestId] = useState(() => start?.requestId ?? newId());
  const [sent, setSent] = useState(start?.sent ?? false);
  const [typed, setTyped] = useState<Typed | null>(start);
  const [finished, setFinished] = useState(false);
  // Quotes that were left while they were being saved, and were not saved: the one on screen, and
  // the one that waits for its turn.
  const [returned, setReturned] = useState<QuoteWork | null>(
    () => returnedWork(userId, name).find((work) => work.requestId === start?.requestId) ?? null,
  );
  const [waiting, setWaiting] = useState<QuoteWork | null>(
    () => returnedWork(userId, name).find((work) => work.requestId !== start?.requestId) ?? null,
  );
  const saving = useRef(false);

  const changed = typed !== null && isChanged(typed, saved);
  // An empty row counts for nothing, but it must stay on screen.
  const draft = typed && (changed || finished || sameValues(typed.first, saved)) ? typed.draft : saved;
  const unsaved = changed && !finished;

  useEffect(() => {
    keepWork(userId, name, unsaved && typed ? { ...typed, requestId, sent } : null);
    // It has its place in the form again.
    dropLeft(userId, name, requestId);
  }, [userId, name, unsaved, typed, requestId, sent]);
  useEffect(() => () => leaveForm(userId, name, requestId), [userId, name, requestId]);

  const takeBack = useEffectEvent(() => {
    const [first = null, second = null] = returnedWork(userId, name);
    // Never over something else that was typed, or that is on its way.
    if (!first || changed || finished || saving.current) return setWaiting(first);
    setTyped(first);
    setRequestId(first.requestId);
    setSent(first.sent);
    setReturned(first);
    setWaiting(second);
  });
  useEffect(() => onReturn(() => takeBack()), []);

  const forget = () => dropWork(userId, name);
  function close() {
    setFinished(true);
    forget();
  }
  function stopSending() {
    saving.current = false;
    endSending(requestId);
  }
  const conflict = unsaved && !sameValues(typed.first, saved);
  return {
    draft,
    saved,
    changed,
    unsaved,
    requestId,
    /** True when a try to save may have arrived without a reply. */
    sent,
    startSaving() {
      saving.current = true;
      if (unsaved) startSending(requestId);
      if (!quote) setSent(true);
    },
    refused: stopSending,
    returned,
    waiting,
    /** Someone else saved other values while this planner was typing. */
    conflict,
    /** What to know before keeping these changes. */
    conflictWords: conflict ? conflictWords(typed.first, typed.draft, saved) : "",
    /** The planner chose to lose what was typed. */
    forget,
    change(changes: Partial<QuoteDraft>) {
      setReturned(null);
      if (sent && !changed) {
        // Everything was erased, so this is another quote. Under the old id it would overwrite the
        // first one, if that was saved after all.
        setRequestId(newId());
        setSent(false);
      }
      setTyped((now) => {
        const mine = now && isChanged(now, saved) ? now : { first: saved, draft };
        return { first: mine.first, draft: { ...mine.draft, ...changes } };
      });
    },
    /** Keeps what this planner changed. Everything else comes from the newer quote. */
    keepMine: () =>
      setTyped((now) => now && { first: saved, draft: mergeDrafts(now.first, now.draft, saved) }),
    takeSaved: () => setTyped(null),
    /** After saving. The values stay on screen until the page changes. */
    finish(quoteId: string, open: boolean) {
      // Before the answer is told to other forms, or they would offer a saved quote.
      dropLeft(userId, name, requestId);
      if (besideDocument) moveLeft(userId, name, workNames.quote(quoteId));
      stopSending();
      // After leaving, this place can hold the next quote.
      if (open) close();
    },
    /** The document already has this quote, so what was typed is offered there. */
    moveTo(quoteId: string, open: boolean) {
      const there = workNames.quote(quoteId);
      if (open && typed) {
        const mine = { ...typed, requestId, sent: false };
        if (loadQuoteWork(userId, there)) addLeft(userId, there, mine);
        else keepWork(userId, there, mine);
      }
      moveLeft(userId, name, there);
      stopSending();
      if (open) close();
    },
  };
}
