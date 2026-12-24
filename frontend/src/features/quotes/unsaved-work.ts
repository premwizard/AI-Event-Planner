import { draftKey } from "@/lib/session";
import type { QuoteDraft } from "./quote-draft";

/**
 * What a planner typed and did not save yet, kept in this browser tab so that an expired login or
 * a reload loses nothing. draftKey separates people, and signing out on purpose clears it all.
 */
export const workNames = {
  quote: (quoteId: string) => `quote:${quoteId}`,
  typedBeside: (documentId: string) => `quote-beside:${documentId}`,
  typed: (eventId: string) => `quote-typed:${eventId}`,
  pastedText: (eventId: string) => `quote-text:${eventId}`,
  documentText: (eventId: string) => `document-text:${eventId}`,
};

export interface QuoteWork {
  /** The saved values that the planner started from. */
  first: QuoteDraft;
  draft: QuoteDraft;
  /** Names a new quote towards the API. */
  requestId: string;
  /** It was sent before, so it may be saved already. */
  sent: boolean;
}

export function keepWork(userId: string, name: string, work: QuoteWork | QuoteWork[] | string | null): void {
  try {
    if (work) sessionStorage.setItem(draftKey(userId, name), JSON.stringify(work));
    else sessionStorage.removeItem(draftKey(userId, name));
  } catch {
    // Storage can be blocked or full. The work is still on screen.
  }
}

export const dropWork = (userId: string, name: string) => keepWork(userId, name, null);

export function loadWork(userId: string, name: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey(userId, name)) ?? "null");
  } catch {
    return null;
  }
}

export function loadText(userId: string, name: string): string {
  const text = loadWork(userId, name);
  return typeof text === "string" ? text : "";
}

export function loadQuoteWork(userId: string, name: string): QuoteWork | null {
  const work = loadWork(userId, name);
  return isQuoteWork(work) ? work : null;
}

export function isQuoteWork(value: unknown): value is QuoteWork {
  const work = value as Partial<QuoteWork> | null;
  return typeof work?.requestId === "string" && isDraft(work.first) && isDraft(work.draft);
}

const TEXTS = [
  "vendor_name", "total", "tax_included", "tax_amount", "currency", "deposit", "expires_on", "terms", "notes",
] as const;

/** An older version of the app can have kept another shape. */
function isDraft(value: unknown): value is QuoteDraft {
  const draft = value as Partial<QuoteDraft> | null | undefined;
  return (
    TEXTS.every((name) => typeof draft?.[name] === "string") &&
    Array.isArray(draft?.lines) &&
    draft.lines.length > 0 &&
    draft.lines.every((line) =>
      [line?.key, line?.description, line?.purpose, line?.amount].every((text) => typeof text === "string"),
    )
  );
}
