"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { TextArea } from "@/components/text-area";
import { LeaveDialog } from "@/features/settings/leave-dialog";
import { usePastedText } from "@/features/quotes/use-pasted-text";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import {
  canSendAgain, fileProblem, pastedFile, useAddDocument, type DocumentKind, type DocumentRecord,
} from "./document-api";
import { useFileDrop } from "./use-file-drop";

interface SendDocumentProps {
  eventId: string;
  userId: string;
  kind: DocumentKind;
  /** Unsent text is kept under this name. */
  keepAs: string;
  /** What the file and its text are called, such as "Quote". */
  what: string;
  placeholder: string;
  /** On the button that sends the pasted text. */
  sendText: string;
  /** Said when that button is pressed without any text. */
  noText: string;
  chooseFile: string;
  /** What pasted text is called in lists. */
  nameText?: (text: string) => string;
  autoFocus?: boolean;
  onSent: (document: DocumentRecord) => void;
  /** Stands above the text. */
  before?: ReactNode;
  /** Other ways on, beside the buttons. */
  children?: ReactNode;
}

/** A box for pasted text that also takes a file, chosen or dropped. */
export function SendDocument({
  eventId, userId, kind, keepAs, what, placeholder, sendText, noText, chooseFile, nameText,
  autoFocus, onSent, before, children,
}: SendDocumentProps) {
  const pasted = usePastedText(userId, keepAs);
  const { text } = pasted;
  const [refused, setRefused] = useState<string | null>(null);
  // Kept, so a lost connection does not mean choosing it again.
  const [chosen, setChosen] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const add = useAddDocument(eventId, kind);
  const failed = add.isError && !isRedirecting(add.error);
  const message = refused ?? (failed ? messageFor(add.error) : null);
  // Until the next page has opened.
  const busy = add.isPending || add.isSuccess;

  useEffect(() => {
    if (message) problem.current?.focus();
  }, [message, add.failureReason]);

  function send(file: File, afterwards?: () => void) {
    const found = fileProblem(file);
    setRefused(found);
    if (found) return add.reset();
    add.mutate(file, {
      onSuccess: (document) => {
        afterwards?.();
        onSent(document);
      },
    });
  }

  function sendFile(file: File) {
    setChosen(file);
    send(file);
  }

  function sendPasted() {
    setChosen(null);
    if (text.trim()) return send(pastedFile(text, nameText?.(text)), pasted.finish);
    setRefused(noText);
  }

  useFileDrop((file) => {
    if (!busy) sendFile(file);
  });

  return (
    <div className="max-w-[46rem]">
      {message && (
        <p ref={problem} role="alert" tabIndex={-1} className="mt-4 text-lead font-bold text-late outline-none">
          {message}
        </p>
      )}
      {failed && !refused && canSendAgain(add.error) && chosen && (
        <Button className="mt-2" onClick={() => sendFile(chosen)}>Try {chosen.name} again</Button>
      )}
      {before}
      <div className="mt-4">
        <TextArea
          label={`${what} text`}
          hideLabel
          autoFocus={autoFocus}
          placeholder={placeholder}
          className="min-h-[220px]! border-2! border-dashed! p-4! placeholder:text-pencil"
          value={text}
          onChange={(event) => pasted.change(event.target.value)}
        />
      </div>
      <input
        ref={picker}
        type="file"
        accept=".pdf,.txt,application/pdf,text/plain"
        aria-label={`${what} file`}
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          if (file) sendFile(file);
          // Cleared, or choosing the same file again would go unnoticed.
          event.target.value = "";
        }}
      />
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button look="go" busy={busy && "Sending"} onClick={sendPasted}>{sendText}</Button>
        {!busy && (
          <>
            <Button onClick={() => picker.current?.click()}>{chooseFile}</Button>
            {children}
          </>
        )}
      </div>
      <LeaveDialog leaving={pasted.leaving} description="The text you pasted will be lost." />
    </div>
  );
}
