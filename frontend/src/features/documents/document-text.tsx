"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { EventLine } from "@/features/quotes/event-line";
import { ApiError, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import {
  documentsPath, isBeingRead, isGone, useDocument, useDocumentPages, type DocumentRecord,
} from "./document-api";
import { DocumentPane } from "./document-pane";
import { findWords, readPlace } from "./source-words";

function onHashChange(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
/** The part of the address after "#". The server never sees it. */
const useHash = () => useSyncExternalStore(onHashChange, () => window.location.hash, () => "");

/** The words behind an answer, on the page they came from. */
export function DocumentText({ eventId, documentId }: { eventId: string; documentId: string }) {
  const { data: document, error, refetch, isFetching } = useDocument(documentId);
  const text = useDocumentPages(documentId, document?.status === "ready");
  const missing = [error, text.error].find(isNoDocument);

  return (
    <>
      <EventLine eventId={eventId} part="documents" />
      {missing ? (
        <Problem title={isGone(missing) ? "This document was removed" : "No such document"} eventId={eventId} />
      ) : document?.status === "failed" ? (
        <Problem title={`${document.filename} was not read`} eventId={eventId}>
          <p>{document.failure?.message}</p>
        </Problem>
      ) : document && !isBeingRead(document) ? (
        <Pages eventId={eventId} document={document} text={text} />
      ) : !document && error && !isRedirecting(error) ? (
        <div className="pt-s6">
          <Notice
            alert
            level={1}
            title="The document did not load"
            actions={<Button look="go" busy={isFetching && "Loading"} onClick={() => void refetch()}>Try again</Button>}
          >
            <p>{messageFor(error)}</p>
          </Notice>
        </div>
      ) : (
        <div className="pt-6">
          {document && <h1 className="mb-4 [overflow-wrap:anywhere]">{document.filename}</h1>}
          <LoadingLines label={document ? "Reading the document" : "Loading the document"} rows={5} />
        </div>
      )}
    </>
  );
}

/** Removed, or an address that was never an id (422). */
const isNoDocument = (error: unknown) =>
  isGone(error) || (error instanceof ApiError && error.status === 422);

interface PagesProps {
  eventId: string;
  document: DocumentRecord;
  text: ReturnType<typeof useDocumentPages>;
}

function Pages({ eventId, document, text }: PagesProps) {
  const hash = useHash();
  const { page, words } = readPlace(hash);
  const onPage = text.data?.find((one) => one.number === page);
  const found = onPage && findWords(onPage.text, words);
  return (
    <div className="-mx-gutter mt-4 border-t border-rule">
      <DocumentPane
        // Another address in the same document starts again, at its own words.
        key={hash}
        document={document}
        text={text}
        sources={onPage && found ? { source: { page: onPage.number, words: found } } : {}}
        active="source"
        alone={{ openAt: page }}
      >
        <TextLink look="plain" href={documentsPath(eventId)}>All documents</TextLink>
      </DocumentPane>
    </div>
  );
}

function Problem({ title, eventId, children }: { title: string; eventId: string; children?: React.ReactNode }) {
  return (
    <div className="pt-s6 [overflow-wrap:anywhere]">
      <Notice
        alert
        level={1}
        title={title}
        actions={<TextLink look="go" href={documentsPath(eventId)}>See the documents</TextLink>}
      >
        {children}
      </Notice>
    </div>
  );
}
