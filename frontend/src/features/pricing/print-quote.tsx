"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { pricePath } from "@/features/events/event-queries";
import { ApiError, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { HOME_PATH } from "@/lib/return-path";
import { priceKeys, pricingApi } from "./pricing-queries";
import { QuotePaper } from "./quote-paper";

interface PrintQuoteProps {
  quoteId: string;
  /** For the way back only. Null when the page was opened without it. */
  eventId: string | null;
}

export function PrintQuote({ quoteId, eventId }: PrintQuoteProps) {
  const { data: quote, error, refetch } = useQuery({
    queryKey: priceKeys.print(quoteId),
    queryFn: ({ signal }) => pricingApi.print(quoteId, signal),
    // A saved quote never changes.
    staleTime: Infinity,
  });

  // Browsers offer the title as the name of the PDF.
  const title = quote && `${quote.event_name}, quote ${quote.version}, ${quote.business_name}`;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  const back = eventId ? (
    <TextLink look="plain" href={pricePath(eventId)}>Back to price</TextLink>
  ) : (
    <TextLink look="plain" href={HOME_PATH}>Back to events</TextLink>
  );

  if (quote) {
    return (
      <Desk back={back} action={<Button look="go" onClick={() => window.print()}>Print or save PDF</Button>}>
        <QuotePaper quote={quote} />
      </Desk>
    );
  }
  if (error && !isRedirecting(error)) {
    const unknown = error instanceof ApiError && [404, 422].includes(error.status);
    return (
      <Desk back={back}>
        <main className="px-gutter py-s7">
          {unknown ? (
            <Notice level={1} title="Quote not found" />
          ) : (
            <Notice
              alert
              level={1}
              title="The quote did not load"
              actions={<Button look="go" onClick={() => refetch()}>Try again</Button>}
            >
              <p>It is still saved. {messageFor(error)}</p>
            </Notice>
          )}
        </main>
      </Desk>
    );
  }
  return (
    <Desk back={back}>
      <main className="mx-auto max-w-[210mm] px-gutter py-s7">
        <LoadingLines label="Loading the quote" />
      </main>
    </Desk>
  );
}

/** The surface the sheet lies on, with the controls that never reach paper. */
function Desk({ back, action, children }: { back: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flow-root min-h-dvh bg-wash print:min-h-0 print:bg-paper">
      <header className="flex min-h-16 items-center justify-between px-gutter py-3 print:hidden">
        {back}
        {action}
      </header>
      {children}
    </div>
  );
}
