"use client";

import { useRouter } from "next/navigation";
import { TextLink } from "@/components/text-link";
import { documentPath } from "@/features/documents/document-api";
import { SendDocument } from "@/features/documents/send-document";
import { useSession } from "@/lib/session";
import { EventLine } from "./event-line";
import { quotePath, quotesPath, typeQuotePath } from "./quote-api";
import { workNames } from "./unsaved-work";

export function AddQuote({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { session } = useSession();
  if (session.status !== "signed-in") return null;
  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-4">Add a quote</h1>
      <SendDocument
        eventId={eventId}
        userId={session.userId}
        kind="quote"
        keepAs={workNames.pastedText(eventId)}
        what="Quote"
        placeholder="Paste the quote here, or drop a PDF"
        sendText="Read quote"
        noText="Paste the words of the quote first, or choose a PDF."
        chooseFile="Choose a PDF"
        onSent={(document) =>
          // The same file as before opens the quote it already has.
          router.push(
            document.quote_id ? quotePath(eventId, document.quote_id) : documentPath(eventId, document.id),
          )
        }
      >
        <TextLink look="plain" href={typeQuotePath(eventId)}>Type it in</TextLink>
        <TextLink look="plain" href={quotesPath(eventId)}>Cancel</TextLink>
      </SendDocument>
    </>
  );
}
