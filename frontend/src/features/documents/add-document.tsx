"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { workNames } from "@/features/quotes/unsaved-work";
import { LEAVES_PAGE } from "@/features/settings/use-leave-warning";
import type { DocumentRecord } from "./document-api";
import { SendDocument } from "./send-document";

const KINDS = [
  { kind: "contract", name: "Contract" },
  { kind: "note", name: "Note" },
] as const;

interface AddDocumentProps {
  eventId: string;
  userId: string;
  onSent: (document: DocumentRecord) => void;
  onCancel: () => void;
}

export function AddDocument({ eventId, userId, onSent, onCancel }: AddDocumentProps) {
  const [kind, setKind] = useState<(typeof KINDS)[number]["kind"]>("contract");
  return (
    <SendDocument
      eventId={eventId}
      userId={userId}
      kind={kind}
      keepAs={workNames.documentText(eventId)}
      what="Document"
      placeholder="Paste the text here, or drop a PDF"
      sendText="Add text"
      noText="Paste the text first, or choose a file."
      chooseFile="Choose a file"
      nameText={firstLine}
      autoFocus
      onSent={onSent}
      before={
        <fieldset className="mt-4 flex flex-wrap gap-x-6">
          <legend className="sr-only">Kind of document</legend>
          {KINDS.map((option) => (
            <label key={option.kind} className="group flex min-h-target cursor-pointer items-center gap-3 font-bold">
              <input
                type="radio"
                name="document_kind"
                value={option.kind}
                checked={option.kind === kind}
                onChange={() => setKind(option.kind)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="size-5 shrink-0 rounded-full border border-edge bg-paper outline-offset-2 group-hover:border-ink peer-checked:border-6 peer-checked:border-ink peer-focus-visible:outline-3 peer-focus-visible:outline-ink"
              />
              {option.name}
            </label>
          ))}
        </fieldset>
      }
    >
      <span {...LEAVES_PAGE}><Button look="plain" onClick={onCancel}>Cancel</Button></span>
    </SendDocument>
  );
}

/** Tells several pasted notes apart in the list. A slash would be taken for a folder. */
function firstLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.replace(/[/\\]/g, "-").slice(0, 60).trim();
}
