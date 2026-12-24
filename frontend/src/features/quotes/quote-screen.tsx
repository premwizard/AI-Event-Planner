"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { useDocument } from "@/features/documents/document-api";
import { ApiError, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { EventLine } from "./event-line";
import { quotesPath, useDeleteQuote, useQuote, type VendorQuote } from "./quote-api";
import { QuoteForm } from "./quote-form";
import { RemoveButton } from "./remove-button";
import { ReviewLayout } from "./review-layout";

/** Checking and correcting one quote, beside its document if it has one. */
export function QuoteScreen({ eventId, quoteId }: { eventId: string; quoteId: string }) {
  const { data: quote, error, refetch, isFetching } = useQuote(quoteId);
  if (quote) return <LoadedQuote key={quote.id} eventId={eventId} quote={quote} />;
  return (
    <>
      <EventLine eventId={eventId} />
      <div className="pt-s6">
        {error && !isRedirecting(error) ? (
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

function LoadedQuote({ eventId, quote }: { eventId: string; quote: VendorQuote }) {
  const router = useRouter();
  const remove = useDeleteQuote(quote.id);
  const back = quotesPath(eventId, quote.categories[0]);
  const actions = (
    <RemoveButton
      title={`Remove ${quote.vendor_name || "this quote"}?`}
      description={
        quote.document_id
          ? "The uploaded file is deleted too. Saved client quotes do not change."
          : "Saved client quotes do not change."
      }
      pending={remove.isPending}
      error={remove.error}
      onRemove={() => remove.mutate(undefined, { onSuccess: () => router.push(back) })}
    />
  );
  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-4 mb-4 [overflow-wrap:anywhere]">
        {quote.status === "draft" ? "Check quote" : quote.vendor_name}
      </h1>
      {quote.document_id ? (
        <WithDocument eventId={eventId} quote={quote} documentId={quote.document_id}>{actions}</WithDocument>
      ) : (
        <div className="max-w-[46rem]">
          <QuoteForm eventId={eventId} quote={quote} documentId={null}>{actions}</QuoteForm>
        </div>
      )}
    </>
  );
}

interface WithDocumentProps {
  eventId: string;
  quote: VendorQuote;
  documentId: string;
  children: React.ReactNode;
}

function WithDocument({ eventId, quote, documentId, children }: WithDocumentProps) {
  const { data: document } = useDocument(documentId);
  // The name can come later. The fields should not wait for it.
  const shown = document ?? { id: documentId, filename: "" };
  return (
    <ReviewLayout eventId={eventId} document={shown} quote={quote}>{children}</ReviewLayout>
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
