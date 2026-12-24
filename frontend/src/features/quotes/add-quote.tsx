"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/button";
import { TextArea } from "@/components/text-area";
import { TextLink } from "@/components/text-link";
import { documentPath, fileProblem, pastedFile, useAddDocument } from "@/features/documents/document-api";
import { quotePath, quotesPath, typeQuotePath } from "./quote-api";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { EventLine } from "./event-line";

export function AddQuote({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const add = useAddDocument(eventId);
  const failed = add.isError && !isRedirecting(add.error);
  const message = refused ?? (failed ? messageFor(add.error) : null);
  // Kept, so a lost connection does not mean choosing it again.
  const file = add.variables;

  useEffect(() => {
    if (message) problem.current?.focus();
  }, [message, add.failureReason]);

  function send(chosen: File) {
    const found = fileProblem(chosen);
    setRefused(found);
    if (found) return add.reset();
    add.mutate(chosen, {
      onSuccess: (document) =>
        // The same file as before opens the quote it already has.
        router.push(
          document.quote_id
            ? quotePath(eventId, document.quote_id)
            : documentPath(eventId, document.id),
        ),
    });
  }

  function drop(event: DragEvent) {
    const [dropped] = event.dataTransfer.files;
    // Dropped words go into the field by themselves.
    if (!dropped || add.isPending) return;
    event.preventDefault();
    send(dropped);
  }

  function readText() {
    if (text.trim()) return send(pastedFile(text));
    setRefused("Paste the words of the quote first, or choose a PDF.");
  }

  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-4">Add a quote</h1>
      <div className="max-w-[46rem]" onDrop={drop} onDragOver={(event) => event.preventDefault()}>
        {message && (
          <p ref={problem} role="alert" tabIndex={-1} className="mt-4 text-lead font-bold text-late outline-none">
            {message}
          </p>
        )}
        {failed && !refused && file && file.name !== pastedFile("").name && (
          <Button className="mt-2" onClick={() => send(file)}>Try {file.name} again</Button>
        )}
        <div className="mt-4">
          <TextArea
            label="Quote text"
            hideLabel
            placeholder="Paste the quote here, or drop a PDF"
            className="min-h-[220px]! border-2! border-dashed! p-4! placeholder:text-pencil"
            value={text}
            onChange={(event) => setText(event.target.value)}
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
          <Button look="go" busy={add.isPending && "Sending"} onClick={readText}>Read quote</Button>
          {!add.isPending && (
            <>
              <Button onClick={() => picker.current?.click()}>Choose a PDF</Button>
              <TextLink look="plain" href={typeQuotePath(eventId)}>Type it in</TextLink>
              <TextLink look="plain" href={quotesPath(eventId)}>Cancel</TextLink>
            </>
          )}
        </div>
      </div>
    </>
  );
}
