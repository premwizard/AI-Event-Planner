"use client";

import { useRef, useState, type ReactNode } from "react";
import { useDocumentPages, type DocumentRecord } from "@/features/documents/document-api";
import { DocumentPane } from "@/features/documents/document-pane";
import type { VendorQuote } from "./quote-api";
import { QuoteForm } from "./quote-form";

interface ReviewLayoutProps {
  eventId: string;
  document: Pick<DocumentRecord, "id" | "filename">;
  quote: VendorQuote | null;
  /** Above the fields: why they are empty, for example. */
  above?: ReactNode;
  children?: ReactNode;
}

/** The original beside its fields. Using a field lights its words, and pressing words finds it. */
export function ReviewLayout({ eventId, document, quote, above, children }: ReviewLayoutProps) {
  const [active, setActive] = useState<string | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  const { data: pages } = useDocumentPages(document.id, true);
  const sources = quote ? sourcesOf(quote) : {};

  function pick(key: string) {
    const field = fields.current?.querySelector(`[data-for="${key}"]`);
    field?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }

  return (
    <div className="-mx-gutter grid grid-cols-2 border-t border-rule max-review:block">
      <DocumentPane document={document} pages={pages} sources={sources} active={active} onPick={pick} />
      {/* On a phone the original stays on top, so a focused field stops below it. */}
      <div
        ref={fields}
        className="px-gutter pt-6 max-aside:px-6 max-narrow:px-gutter max-review:[&_:is(input,select,textarea,button)]:scroll-mt-[36vh]"
      >
        {above}
        <QuoteForm eventId={eventId} quote={quote} documentId={document.id} onActive={setActive}>
          {children}
        </QuoteForm>
      </div>
    </div>
  );
}

function sourcesOf(quote: VendorQuote) {
  const lines = quote.items.flatMap(({ source }, index) =>
    source ? [[`items.${index}`, source] as const] : [],
  );
  return { ...quote.sources, ...Object.fromEntries(lines) };
}
