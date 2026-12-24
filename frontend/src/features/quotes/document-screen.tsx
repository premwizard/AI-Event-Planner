"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import {
  isBeingRead,
  useDeleteDocument,
  useDocument,
  useDocumentPages,
  useRetryDocument,
  type DocumentRecord,
} from "@/features/documents/document-api";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { EventLine } from "./event-line";
import { newQuotePath, quotePath, quotesPath } from "./quote-api";
import { LoadProblem } from "./quote-screen";
import { RemoveButton } from "./remove-button";
import { ReviewLayout } from "./review-layout";

/** Reading the same file again cannot help these. */
const FILE_FAULTS = [
  "empty", "unsupported_type", "too_large", "too_many_pages", "too_much_text", "too_slow",
  "too_complex", "encrypted", "damaged", "image_only", "ai_too_long", "file_missing",
];

/** What happens between sending a file and checking its quote. */
export function DocumentScreen({ eventId, documentId }: { eventId: string; documentId: string }) {
  const router = useRouter();
  const { data: document, error, refetch, isFetching } = useDocument(documentId);
  const quoteId = document?.quote_id;

  useEffect(() => {
    // Replaced, so going back does not return to a page that only leads here again.
    if (quoteId) router.replace(quotePath(eventId, quoteId));
  }, [router, eventId, quoteId]);

  if (document?.status === "failed") {
    return <FailedDocument eventId={eventId} document={document} />;
  }
  return (
    <>
      <EventLine eventId={eventId} />
      <div className="pt-4">
        {!document && error && !isRedirecting(error) ? (
          <LoadProblem
            what="document"
            error={error}
            eventId={eventId}
            busy={isFetching}
            onRetry={() => void refetch()}
          />
        ) : (
          <Reading eventId={eventId} document={document} />
        )}
      </div>
    </>
  );
}

function Reading({ eventId, document }: { eventId: string; document: DocumentRecord | undefined }) {
  const waiting = document && isBeingRead(document) ? document.failure?.message : undefined;
  return (
    <div className="max-w-[46rem]">
      <h1 className="[overflow-wrap:anywhere]">{document?.filename || "Check quote"}</h1>
      <p role="status" className="my-6 text-lead font-bold">
        {waiting ?? "Reading the quote. You can leave this page."}
      </p>
      <LoadingLines label="Reading" rows={3} />
      <TextLink look="alt" href={quotesPath(eventId)} className="mt-6">Back to the quotes</TextLink>
    </div>
  );
}

function FailedDocument({ eventId, document }: { eventId: string; document: DocumentRecord }) {
  const router = useRouter();
  const [typing, setTyping] = useState(false);
  const { data: pages } = useDocumentPages(document.id, true);
  const retry = useRetryDocument(document.id);
  const remove = useDeleteDocument(document.id);
  const readable = Boolean(pages?.length);
  const canRetry = !FILE_FAULTS.includes(document.failure?.code ?? "");

  if (typing) {
    return (
      <>
        <EventLine eventId={eventId} />
        <h1 className="my-4">Type in the quote</h1>
        <ReviewLayout eventId={eventId} document={document} quote={null}>
          <Button look="plain" onClick={() => setTyping(false)}>Cancel</Button>
        </ReviewLayout>
      </>
    );
  }

  const again = (
    <Button look={readable ? "alt" : "go"} busy={retry.isPending && "Trying"} onClick={() => retry.mutate()}>
      Try again
    </Button>
  );
  return (
    <>
      <EventLine eventId={eventId} />
      <div className="pt-s6">
        <Notice
          alert
          level={1}
          title="This quote was not read"
          actions={
            <>
              {readable && <Button look="go" onClick={() => setTyping(true)}>Type it in beside the text</Button>}
              {canRetry && again}
              <TextLink look={readable || canRetry ? "plain" : "go"} href={newQuotePath(eventId)}>
                Choose another file
              </TextLink>
              <RemoveButton
                title="Remove this file?"
                description="The uploaded file is deleted."
                pending={remove.isPending}
                error={remove.error}
                onRemove={() => remove.mutate(undefined, { onSuccess: () => router.push(quotesPath(eventId)) })}
              />
            </>
          }
        >
          <p>{document.failure?.message}</p>
          {retry.isError && <p className="font-bold text-late">{messageFor(retry.error)}</p>}
        </Notice>
      </div>
    </>
  );
}
