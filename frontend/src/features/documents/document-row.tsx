"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { TextLink } from "@/components/text-link";
import { quotePath } from "@/features/quotes/quote-api";
import { RemoveButton } from "@/features/quotes/remove-button";
import { failureText } from "@/lib/api-error";
import {
  canReadAgain, documentPath, documentTextPath, isGone, readingState, useDeleteDocument, useRetryDocument,
  useTakeOffList, type DocumentRecord,
} from "./document-api";

const KIND_NAMES = { quote: "Quote", contract: "Contract", note: "Note" };

interface DocumentRowProps {
  document: DocumentRecord;
  readOnly: boolean;
  /** It was sent a moment ago, so the focus goes here. */
  added: boolean;
}

export function DocumentRow({ document, readOnly, added }: DocumentRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const isQuote = document.kind === "quote";
  const href = linkOf(document);

  useEffect(() => {
    if (added) row.current?.focus();
  }, [added]);

  return (
    <li ref={row} tabIndex={-1} className="flex flex-wrap items-center gap-x-4 border-b border-rule py-1.5">
      <span className="flex min-h-target min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-4">
        {href ? (
          <TextLink href={href} className="min-w-0 font-bold [overflow-wrap:anywhere]">{document.filename}</TextLink>
        ) : (
          <b className="min-w-0 [overflow-wrap:anywhere]">{document.filename}</b>
        )}
        <span className="text-pencil">
          {KIND_NAMES[document.kind]}
          {document.status !== "ready" && `, ${readingState(document).toLowerCase()}`}
        </span>
      </span>
      {/* A quote is tried again and removed on its own page, where its choices are. */}
      {!isQuote && !readOnly && <Actions document={document} />}
      {!isQuote && document.status === "failed" && document.failure && (
        <p className="basis-full pb-2">{document.failure.message}</p>
      )}
    </li>
  );
}

/** Where the name leads, or null while there is no text to show. */
function linkOf({ id, event_id: eventId, kind, quote_id: quoteId, status }: DocumentRecord): string | null {
  if (kind === "quote") return quoteId ? quotePath(eventId, quoteId) : documentPath(eventId, id);
  return status === "ready" ? documentTextPath(eventId, id) : null;
}

function Actions({ document }: { document: DocumentRecord }) {
  const retry = useRetryDocument(document.id);
  const remove = useDeleteDocument(document.id);
  const takeOffList = useTakeOffList();

  return (
    <>
      <div className="ml-auto flex gap-x-4">
        {canReadAgain(document) && (
          <Button look="plain" busy={retry.isPending && "Trying"} onClick={() => retry.mutate()}>
            <span>Try <span className="sr-only">{document.filename}</span> again</span>
          </Button>
        )}
        <RemoveButton
          label={<span>Remove <span className="sr-only">{document.filename}</span></span>}
          title="Remove this file?"
          description="The uploaded file is deleted."
          pending={remove.isPending || remove.isSuccess}
          error={isGone(remove.error) ? null : remove.error}
          onRemove={() =>
            remove.mutate(undefined, {
              onSuccess: () => takeOffList(document),
              // Someone else was first, so there is nothing left to remove.
              onError: (error) => void (isGone(error) && takeOffList(document)),
            })
          }
        />
      </div>
      {retry.isError && (
        <p role="alert" className="basis-full font-bold text-late">{failureText("Not tried again.", retry.error)}</p>
      )}
    </>
  );
}
