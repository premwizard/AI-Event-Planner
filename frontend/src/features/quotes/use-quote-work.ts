import { useEffect, useMemo, useState } from "react";
import { newId } from "./new-id";
import type { VendorQuote } from "./quote-api";
import { draftOf, linesClash, mergeDrafts, sameValues, type QuoteDraft } from "./quote-draft";
import { keepWork, loadQuoteWork, workNames } from "./unsaved-work";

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
  currency: string;
}

/** The form's values: what is saved, with the planner's unsaved changes kept on every keystroke. */
export function useQuoteWork({ userId, name, quote, currency }: QuoteWorkOptions) {
  const saved = useMemo(() => draftOf(quote, currency), [quote, currency]);
  const [start] = useState(() => loadQuoteWork(userId, name));
  const [requestId] = useState(() => start?.requestId ?? newId());
  const [sent, setSent] = useState(start?.sent ?? false);
  const [typed, setTyped] = useState<Typed | null>(start);
  const [finished, setFinished] = useState(false);

  const changed = typed !== null && isChanged(typed, saved);
  // An empty row counts for nothing, but it must stay on screen.
  const draft = typed && (changed || finished || sameValues(typed.first, saved)) ? typed.draft : saved;
  const unsaved = changed && !finished;

  useEffect(() => {
    keepWork(userId, name, unsaved && typed ? { ...typed, requestId, sent } : null);
  }, [userId, name, unsaved, typed, requestId, sent]);

  const forget = () => keepWork(userId, name, null);
  const conflict = unsaved && !sameValues(typed.first, saved);
  return {
    draft,
    saved,
    changed,
    unsaved,
    requestId,
    /** True when a try to save may have arrived without a reply. */
    sent,
    markSent: () => setSent(true),
    /** Someone else saved other values while this planner was typing. */
    conflict,
    /** They changed the lines too, so keeping this planner's lines replaces theirs. */
    linesClash: conflict && linesClash(typed.first, typed.draft, saved),
    /** The planner chose to lose what was typed. */
    forget,
    change(changes: Partial<QuoteDraft>) {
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
    finish() {
      setFinished(true);
      forget();
    },
    /** The document already has this quote, so what was typed is offered there. */
    moveTo(quoteId: string) {
      if (typed) keepWork(userId, workNames.quote(quoteId), { ...typed, requestId, sent: false });
      setFinished(true);
      forget();
    },
  };
}
