"use client";

import { TextLink } from "@/components/text-link";
import { documentsPath, useDocuments } from "@/features/documents/document-api";
import { pricePath } from "@/features/events/event-queries";
import { useLatestQuote } from "@/features/pricing/pricing-queries";
import { quotesPath, useQuotes } from "@/features/quotes/quote-api";

/** The way to an event's quotes and documents, beside the heading of its ledger. */
export function EventPapers({ eventId, closed }: { eventId: string; closed: boolean }) {
  if (closed) return <ClosedPapers eventId={eventId} />;
  return (
    <div className="-my-2 flex gap-x-4">
      <TextLink look="plain" href={quotesPath(eventId)}>Vendor quotes</TextLink>
      <TextLink look="plain" href={documentsPath(eventId)}>Documents</TextLink>
    </div>
  );
}

/** Nothing can be added any more, so only what is there is named. */
function ClosedPapers({ eventId }: { eventId: string }) {
  const clientQuote = useLatestQuote(eventId);
  const vendorQuotes = useQuotes(eventId);
  const documents = useDocuments(eventId);
  const papers = [
    // The price of a closed event is read-only, and lists every client quote.
    { name: "Client quotes", href: pricePath(eventId), shown: Boolean(clientQuote.data) || clientQuote.isError },
    { name: "Vendor quotes", href: quotesPath(eventId), shown: hasItems(vendorQuotes) },
    { name: "Documents", href: documentsPath(eventId), shown: hasItems(documents) },
  ].filter((paper) => paper.shown);
  if (papers.length === 0) return null;
  return (
    <div className="-my-2 flex flex-wrap gap-x-4">
      {papers.map(({ name, href }) => <TextLink key={name} look="plain" href={href}>{name}</TextLink>)}
    </div>
  );
}

/** Also true for a list that did not load: its own page then says why. */
function hasItems({ data, isError }: { data: { items: unknown[] } | undefined; isError: boolean }): boolean {
  return data ? data.items.length > 0 : isError;
}
