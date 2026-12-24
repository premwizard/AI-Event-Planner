"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { LEAVES_PAGE } from "@/features/settings/use-leave-warning";
import {
  isBeingRead,
  isGone,
  useDeleteDocument,
  useDocument,
  useDocumentPages,
  useRetryDocument,
  type DocumentRecord,
} from "@/features/documents/document-api";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { EventLine } from "./event-line";
import { newQuotePath, quotePath, quotesPath } from "./quote-api";
import { LoadProblem } from "./quote-screen";
import { RemoveButton } from "./remove-button";
import { ReviewLayout } from "./review-layout";
import { returnedWork } from "./left-work";
import { loadQuoteWork, workNames } from "./unsaved-work";

/** Reading the same file again cannot help these. */
const FILE_FAULTS = [
  "empty", "unsupported_type", "old_encoding", "too_large", "too_many_pages", "too_much_text", "too_slow",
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

  // Removed elsewhere while it was read. There is nothing to wait for any more.
  const gone = isGone(error);
  if (document?.status === "failed" && !gone) {
    return <FailedDocument eventId={eventId} document={document} />;
  }
  return (
    <>
      <EventLine eventId={eventId} />
      <div className="pt-4">
        {(gone || !document) && error && !isRedirecting(error) ? (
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

const hasTyped = (userId: string, name: string) =>
  loadQuoteWork(userId, name) !== null || returnedWork(userId, name).length > 0;

function FailedDocument({ eventId, document }: { eventId: string; document: DocumentRecord }) {
  const router = useRouter();
  const { session } = useSession();
  // What was typed before a reload or an expired login opens again.
  const [typing, setTyping] = useState(
    () => session.status === "signed-in" && hasTyped(session.userId, workNames.typedBeside(document.id)),
  );
  const screen = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const text = useDocumentPages(document.id, true);
  const { data: pages } = text;
  const retry = useRetryDocument(document.id);
  const remove = useDeleteDocument(document.id);
  const readable = Boolean(pages?.length);
  const canRetry = !FILE_FAULTS.includes(document.failure?.code ?? "");

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const next = typing ? '[data-for="vendor_name"] input' : "[data-type-beside] button";
    // After the question about unsaved work, which gives the focus back in its own timer.
    const timer = setTimeout(() => screen.current?.querySelector<HTMLElement>(next)?.focus());
    return () => clearTimeout(timer);
  }, [typing]);

  function show(form: boolean) {
    moved.current = true;
    setTyping(form);
  }

  if (typing) {
    return (
      <div ref={screen}>
        <EventLine eventId={eventId} />
        <h1 className="my-4">Type in the quote</h1>
        <ReviewLayout eventId={eventId} document={document} quote={null}>
          <span {...LEAVES_PAGE}><Button look="plain" onClick={() => show(false)}>Cancel</Button></span>
        </ReviewLayout>
      </div>
    );
  }

  const again = (
    <Button look={readable ? "alt" : "go"} busy={retry.isPending && "Trying"} onClick={() => retry.mutate()}>
      Try again
    </Button>
  );
  const noText = text.isError && !pages && !isRedirecting(text.error);
  return (
    <div ref={screen}>
      <EventLine eventId={eventId} />
      <div className="pt-s6">
        <Notice
          alert
          level={1}
          title="This quote was not read"
          actions={
            <>
              {readable && (
                <span data-type-beside><Button look="go" onClick={() => show(true)}>Type it in beside the text</Button></span>
              )}
              {noText && (
                <Button busy={text.isFetching && "Loading"} onClick={() => void text.refetch()}>Load the text</Button>
              )}
              {canRetry && again}
              <TextLink look={readable || canRetry ? "plain" : "go"} href={newQuotePath(eventId)}>
                Choose another file
              </TextLink>
              <RemoveButton
                title="Remove this file?"
                description="The uploaded file is deleted."
                pending={remove.isPending || remove.isSuccess}
                error={remove.error}
                onRemove={() => remove.mutate(undefined, { onSuccess: () => router.push(quotesPath(eventId)) })}
              />
            </>
          }
        >
          <p>{document.failure?.message}</p>
          {noText && <p>The text did not load. {messageFor(text.error)}</p>}
          {retry.isError && <p className="font-bold text-late">{messageFor(retry.error)}</p>}
        </Notice>
      </div>
    </div>
  );
}
