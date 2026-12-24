"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { useEventQuery } from "@/features/event-workspace/event-api";
import { EventLine } from "@/features/quotes/event-line";
import { loadText, workNames } from "@/features/quotes/unsaved-work";
import { messageFor } from "@/lib/api-error";
import { ACTIVE_STAGES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { AddDocument } from "./add-document";
import { useDocuments } from "./document-api";
import { DocumentRow } from "./document-row";

export function DocumentsScreen({ eventId }: { eventId: string }) {
  const { session } = useSession();
  return session.status === "signed-in" ? <Documents eventId={eventId} userId={session.userId} /> : null;
}

/** The event's files, and one way to add a contract or a note. */
function Documents({ eventId, userId }: { eventId: string; userId: string }) {
  const event = useEventQuery(eventId);
  const documents = useDocuments(eventId);
  // Text that was pasted before a reload or an expired login opens again.
  const [adding, setAdding] = useState(() => loadText(userId, workNames.documentText(eventId)) !== "");
  const [added, setAdded] = useState<string | null>(null);
  const opener = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const open = event.data ? ACTIVE_STAGES.includes(event.data.stage) : false;
  const failed = [event, documents].find((one) => one.error && !one.data && !isRedirecting(one.error));
  const items = documents.data?.items;

  useEffect(() => {
    if (adding || !cancelled.current) return;
    cancelled.current = false;
    // After the question about unsent text, which gives the focus back in its own timer.
    const timer = setTimeout(() => opener.current?.querySelector("button")?.focus());
    return () => clearTimeout(timer);
  }, [adding]);

  return (
    <>
      <EventLine eventId={eventId} part="documents" />
      <div ref={opener} className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h1>Documents</h1>
        {open && !failed && !adding && <Button onClick={() => setAdding(true)}>Add a document</Button>}
      </div>
      {failed ? (
        <div className="pt-6">
          <Notice
            alert
            title="The documents did not load"
            actions={
              <Button look="go" busy={failed.isFetching && "Loading"} onClick={() => void failed.refetch()}>
                Try again
              </Button>
            }
          >
            <p>{messageFor(failed.error)}</p>
          </Notice>
        </div>
      ) : items && event.data ? (
        <>
          {open && adding && (
            <AddDocument
              eventId={eventId}
              userId={userId}
              onSent={(document) => {
                setAdded(document.id);
                setAdding(false);
              }}
              onCancel={() => {
                cancelled.current = true;
                setAdding(false);
              }}
            />
          )}
          {items.length > 0 ? (
            <ul className="mt-6 max-w-[46rem] border-t-2 border-ink">
              {items.map((document) => (
                <DocumentRow
                  key={document.id}
                  document={document}
                  readOnly={!open}
                  added={document.id === added}
                />
              ))}
            </ul>
          ) : (
            !adding && (
              <div className="mt-6 max-w-[34rem]">
                <p className="text-lead">{open ? "No documents yet." : "No documents."}</p>
                {open && <p className="mt-1 text-pencil">Add contracts and notes to search them from the assistant.</p>}
              </div>
            )
          )}
        </>
      ) : (
        <div className="max-w-[46rem] pt-6"><LoadingLines label="Loading the documents" rows={4} /></div>
      )}
    </>
  );
}
