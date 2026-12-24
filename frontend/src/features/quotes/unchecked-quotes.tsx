import { TextLink } from "@/components/text-link";
import { documentPath, isBeingRead, useDocuments, type DocumentRecord } from "@/features/documents/document-api";
import { quotePath, type QuoteSummary } from "./quote-api";

interface UncheckedQuotesProps {
  eventId: string;
  quotes: QuoteSummary[];
}

/** What still needs the planner before it can be compared: files being read, and drafts. */
export function UncheckedQuotes({ eventId, quotes }: UncheckedQuotesProps) {
  const { data } = useDocuments(eventId);
  const files = (data?.items ?? []).filter(
    (document) => document.kind === "quote" && document.status !== "ready",
  );
  const drafts = quotes.filter((quote) => quote.status === "draft");
  if (files.length + drafts.length === 0) return null;
  return (
    <section aria-labelledby="unchecked" className="mt-6 max-w-[46rem]">
      <h2 id="unchecked">To check</h2>
      <ul className="mt-3 border-t-2 border-ink">
        {files.map((document) => (
          <Row
            key={document.id}
            name={document.filename}
            state={stateOf(document)}
            href={documentPath(eventId, document.id)}
            action={isBeingRead(document) ? "Open" : "See why"}
          />
        ))}
        {drafts.map((quote) => (
          <Row
            key={quote.id}
            name={quote.vendor_name || "Unnamed vendor"}
            state="Not in the comparison yet"
            href={quotePath(eventId, quote.id)}
            action="Check"
          />
        ))}
      </ul>
    </section>
  );
}

function stateOf(document: DocumentRecord): string {
  if (!isBeingRead(document)) return "Not read";
  return document.failure ? "Waiting for the AI service" : "Being read";
}

function Row({ name, state, href, action }: { name: string; state: string; href: string; action: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 border-b border-rule py-1.5">
      <b className="min-w-0 [overflow-wrap:anywhere]">{name}</b>
      <span className="text-pencil">{state}</span>
      <TextLink look="plain" href={href} className="ml-auto">
        {action}<span className="sr-only"> {name}</span>
      </TextLink>
    </li>
  );
}
