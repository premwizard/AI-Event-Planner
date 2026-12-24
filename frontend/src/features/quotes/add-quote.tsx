"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/button";
import { TextArea } from "@/components/text-area";
import { TextLink } from "@/components/text-link";
import { canSendAgain, documentPath, fileProblem, pastedFile, useAddDocument } from "@/features/documents/document-api";
import { LeaveDialog } from "@/features/settings/leave-dialog";
import { quotePath, quotesPath, typeQuotePath } from "./quote-api";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { EventLine } from "./event-line";
import { usePastedText } from "./use-pasted-text";

export function AddQuote({ eventId }: { eventId: string }) {
  const { session } = useSession();
  return session.status === "signed-in" ? <Adding eventId={eventId} userId={session.userId} /> : null;
}

function Adding({ eventId, userId }: { eventId: string; userId: string }) {
  const router = useRouter();
  const pasted = usePastedText(userId, eventId);
  const { text } = pasted;
  const [refused, setRefused] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const add = useAddDocument(eventId);
  const failed = add.isError && !isRedirecting(add.error);
  const message = refused ?? (failed ? messageFor(add.error) : null);
  // Until the next page has opened.
  const busy = add.isPending || add.isSuccess;
  // Kept, so a lost connection does not mean choosing it again.
  const file = add.variables;

  useEffect(() => {
    if (message) problem.current?.focus();
  }, [message, add.failureReason]);

  function send(chosen: File, onSent?: () => void) {
    const found = fileProblem(chosen);
    setRefused(found);
    if (found) return add.reset();
    add.mutate(chosen, {
      onSuccess: (document) => {
        onSent?.();
        // The same file as before opens the quote it already has.
        router.push(
          document.quote_id
            ? quotePath(eventId, document.quote_id)
            : documentPath(eventId, document.id),
        );
      },
    });
  }

  const drop = useEffectEvent((event: DragEvent) => {
    // Dropped words go into the field by themselves.
    if (!hasFiles(event)) return;
    event.preventDefault();
    const dropped = event.dataTransfer?.files[0];
    if (dropped && !busy) send(dropped);
  });
  useEffect(() => {
    // The whole window, because the browser would open a file that lands beside the box and
    // leave this page.
    const allow = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => drop(event);
    window.addEventListener("dragover", allow);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", allow);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  function readText() {
    if (text.trim()) return send(pastedFile(text), pasted.finish);
    setRefused("Paste the words of the quote first, or choose a PDF.");
  }

  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-4">Add a quote</h1>
      <div className="max-w-[46rem]">
        {message && (
          <p ref={problem} role="alert" tabIndex={-1} className="mt-4 text-lead font-bold text-late outline-none">
            {message}
          </p>
        )}
        {failed && !refused && canSendAgain(add.error) && file && file.name !== pastedFile("").name && (
          <Button className="mt-2" onClick={() => send(file)}>Try {file.name} again</Button>
        )}
        <div className="mt-4">
          <TextArea
            label="Quote text"
            hideLabel
            placeholder="Paste the quote here, or drop a PDF"
            className="min-h-[220px]! border-2! border-dashed! p-4! placeholder:text-pencil"
            value={text}
            onChange={(event) => pasted.change(event.target.value)}
          />
        </div>
        <input
          ref={picker}
          type="file"
          accept=".pdf,.txt,application/pdf,text/plain"
          aria-label="Quote file"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => {
            const [chosen] = event.target.files ?? [];
            if (chosen) send(chosen);
            // Cleared, or choosing the same file again would go unnoticed.
            event.target.value = "";
          }}
        />
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button look="go" busy={busy && "Sending"} onClick={readText}>Read quote</Button>
          {!busy && (
            <>
              <Button onClick={() => picker.current?.click()}>Choose a PDF</Button>
              <TextLink look="plain" href={typeQuotePath(eventId)}>Type it in</TextLink>
              <TextLink look="plain" href={quotesPath(eventId)}>Cancel</TextLink>
            </>
          )}
        </div>
      </div>
      <LeaveDialog leaving={pasted.leaving} description="The text you pasted will be lost." />
    </>
  );
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
