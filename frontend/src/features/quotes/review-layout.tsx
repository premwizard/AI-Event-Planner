"use client";

import { useRef, useState, type ReactNode } from "react";
import { useDocumentPages } from "@/features/documents/document-api";
import { DocumentPane, type ShownDocument } from "@/features/documents/document-pane";
import type { Source } from "@/features/documents/source-marks";
import type { VendorQuote } from "./quote-api";
import { sourceKey } from "./quote-draft";
import { QuoteFacts } from "./quote-facts";
import { QuoteForm } from "./quote-form";

interface ReviewLayoutProps {
  eventId: string;
  document: ShownDocument;
  quote: VendorQuote | null;
  /** The event is over, so there is nothing left to correct. */
  readOnly?: boolean;
  children?: ReactNode;
}

/** The original beside its fields. Using a field lights its words, and pressing words finds it. */
export function ReviewLayout({ eventId, document, quote, readOnly = false, children }: ReviewLayoutProps) {
  const [active, setActive] = useState<string | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  const text = useDocumentPages(document.id, true);
  const sources = quote ? sourcesOf(quote) : {};

  function pick(key: string) {
    const field = fields.current?.querySelector(`[data-for="${key}"]`);
    field?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }

  return (
    <div className="-mx-gutter grid grid-cols-2 border-t border-rule max-review:block">
      <DocumentPane document={document} text={text} sources={sources} active={active} onPick={pick} />
      {/* On a phone the original stays on top, so a focused field stops below it. */}
      <div
        ref={fields}
        className="px-gutter pt-6 max-aside:px-6 max-narrow:px-gutter max-review:[&_:is(input,select,textarea,button)]:scroll-mt-[36vh]"
      >
        {quote && readOnly ? (
          <QuoteFacts quote={quote} />
        ) : (
          <QuoteForm eventId={eventId} quote={quote} documentId={document.id} onActive={setActive}>
            {children}
          </QuoteForm>
        )}
      </div>
    </div>
  );
}

function sourcesOf(quote: VendorQuote): Record<string, Source> {
  const sources: Record<string, Source> = { ...quote.sources };
  const seen = new Map<string, number>();
  for (const { id, source } of quote.items) {
    if (!source) continue;
    // Lines are in the order of the document, so the second "Staff 200" is its second place.
    const words = `${source.page} ${source.words}`;
    const nth = seen.get(words) ?? 0;
    seen.set(words, nth + 1);
    sources[sourceKey(id)] = { ...source, nth };
  }
  return sources;
}
