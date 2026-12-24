"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { useDocument } from "@/features/documents/document-api";
import { useEventQuery } from "@/features/event-workspace/event-api";
import { ApiError, messageFor } from "@/lib/api-error";
import { ACTIVE_STAGES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { EventLine } from "./event-line";
import { quotesPath, useDeleteQuote, useQuote, type VendorQuote } from "./quote-api";
import { QuoteFacts } from "./quote-facts";
import { QuoteForm } from "./quote-form";
import { RemoveButton } from "./remove-button";
import { ReviewLayout } from "./review-layout";
import { keepWork, workNames } from "./unsaved-work";

/** Checking and correcting one quote, beside its document if it has one. */
export function QuoteScreen({ eventId, quoteId }: { eventId: string; quoteId: string }) {
  const { data: quote, error, refetch, isFetching } = useQuote(quoteId);
  const event = useEventQuery(eventId);
  // Known first, so that no field appears that a finished event would take away again.
  if (quote && !event.isPending) {
    const readOnly = event.data !== undefined && !ACTIVE_STAGES.includes(event.data.stage);
    return <LoadedQuote key={quote.id} eventId={eventId} quote={quote} readOnly={readOnly} />;
  }
  return (
    <>
      <EventLine eventId={eventId} />
      <div className="pt-s6">
        {!quote && error && !isRedirecting(error) ? (
          <LoadProblem
            what="quote"
            error={error}
            eventId={eventId}
            busy={isFetching}
            onRetry={() => void refetch()}
          />
        ) : (
          <LoadingLines label="Loading the quote" rows={5} />
        )}
      </div>
    </>
  );
}

interface LoadedQuoteProps {
  eventId: string;
  quote: VendorQuote;
  readOnly: boolean;
}

function LoadedQuote({ eventId, quote, readOnly }: LoadedQuoteProps) {
  const router = useRouter();
  const { session } = useSession();
  const remove = useDeleteQuote(quote.id);
  const back = quotesPath(eventId, quote.categories[0]);

  function removed() {
    // Changes that were typed before belong to nothing now.
    if (session.status === "signed-in") keepWork(session.userId, workNames.quote(quote.id), null);
    router.push(back);
  }
  const actions = (
    <RemoveButton
      label="Remove quote"
      title={`Remove ${quote.vendor_name || "this quote"}?`}
      description={
        quote.document_id
          ? "The uploaded file is deleted too. Saved client quotes do not change."
          : "Saved client quotes do not change."
      }
      // Until the page changes, or a second press would ask for a quote that is gone.
      pending={remove.isPending || remove.isSuccess}
      error={remove.error}
      onRemove={() => remove.mutate(undefined, { onSuccess: removed })}
    />
  );
  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-4 mb-4 [overflow-wrap:anywhere]">
        {quote.status === "draft" && !readOnly ? "Check quote" : quote.vendor_name || "Unnamed vendor"}
      </h1>
      {quote.document_id ? (
        <WithDocument eventId={eventId} quote={quote} documentId={quote.document_id} readOnly={readOnly}>
          {actions}
        </WithDocument>
      ) : (
        <div className="max-w-[46rem]">
          {readOnly ? (
            <QuoteFacts quote={quote} />
          ) : (
            <QuoteForm eventId={eventId} quote={quote} documentId={null}>{actions}</QuoteForm>
          )}
        </div>
      )}
    </>
  );
}

interface WithDocumentProps extends LoadedQuoteProps {
  documentId: string;
  children: React.ReactNode;
}

function WithDocument({ eventId, quote, documentId, readOnly, children }: WithDocumentProps) {
  const { data: document } = useDocument(documentId);
  // The name can come later. The fields should not wait for it.
  const shown = document ?? { id: documentId, filename: "", unread_pages: [] };
  return (
    <ReviewLayout eventId={eventId} document={shown} quote={quote} readOnly={readOnly}>{children}</ReviewLayout>
  );
}

interface LoadProblemProps {
  what: "quote" | "document";
  error: unknown;
  eventId: string;
  busy: boolean;
  onRetry: () => void;
}

export function LoadProblem({ what, error, eventId, busy, onRetry }: LoadProblemProps) {
  // 422 is an address that was never an id.
  const missing = error instanceof ApiError && [404, 422].includes(error.status);
  return (
    <Notice
      alert
      level={1}
      title={missing ? `No such ${what}` : `The ${what} did not load`}
      actions={
        missing ? (
          <TextLink look="go" href={quotesPath(eventId)}>See the quotes</TextLink>
        ) : (
          <Button look="go" busy={busy && "Loading"} onClick={onRetry}>Try again</Button>
        )
      }
    >
      <p>{missing ? "It may have been removed." : `Nothing has been lost. ${messageFor(error)}`}</p>
    </Notice>
  );
}
