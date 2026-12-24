import { TextLink } from "@/components/text-link";
import { documentPath, isBeingRead, readingState, useDocuments } from "@/features/documents/document-api";
import { quotePath, type QuoteSummary } from "./quote-api";

interface UncheckedQuotesProps {
  eventId: string;
  quotes: QuoteSummary[];
  /** The event is over, so they stay as they are. */
  readOnly?: boolean;
}

/** What still needs the planner before it can be compared: files being read, and drafts. */
export function UncheckedQuotes({ eventId, quotes, readOnly = false }: UncheckedQuotesProps) {
  const { data } = useDocuments(eventId);
  const files = (data?.items ?? []).filter(
    (document) => document.kind === "quote" && document.status !== "ready",
  );
  const drafts = quotes.filter((quote) => quote.status === "draft");
  if (files.length + drafts.length === 0) return null;
  return (
    <section aria-labelledby="unchecked" className="mt-6 max-w-[46rem]">
      <h2 id="unchecked">{readOnly ? "Not compared" : "To check"}</h2>
      <ul className="mt-3 border-t-2 border-ink">
        {files.map((document) => (
          <Row
            key={document.id}
            name={document.filename}
            state={readingState(document)}
            href={documentPath(eventId, document.id)}
            action={readOnly || isBeingRead(document) ? "Open" : "See why"}
          />
        ))}
        {drafts.map((quote) => (
          <Row
            key={quote.id}
            name={quote.vendor_name || "Unnamed vendor"}
            state={readOnly ? "Not checked" : "Not in the comparison yet"}
            href={quotePath(eventId, quote.id)}
            action={readOnly ? "Open" : "Check"}
          />
        ))}
      </ul>
    </section>
  );
}

function Row({ name, state, href, action }: { name: string; state: string; href: string; action: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 border-b border-rule py-1.5">
      <b className="min-w-0 [overflow-wrap:anywhere]">{name}</b>
      <span className="text-pencil">{state}</span>
      <TextLink look="plain" href={href} className="ml-auto">
        {action} <span className="sr-only">{name}</span>
      </TextLink>
    </li>
  );
}
