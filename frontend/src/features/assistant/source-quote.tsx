import { TextLink } from "@/components/text-link";
import { sourcePath, type Source } from "./assistant-api";

/** The words of a document, then where they stand. The link opens the page and lights them. */
export function SourceQuote({ eventId, source }: { eventId: string; source: Source }) {
  return (
    <blockquote className="mt-2 border-l-4 border-mark pl-3">
      {source.quote}
      <cite className="mt-1 block text-small not-italic">
        <TextLink href={sourcePath(eventId, source)}>{source.filename}, page {source.page}</TextLink>
      </cite>
    </blockquote>
  );
}

/** Text from the model. It is only ever text: links, pictures and markup in it are not followed. */
export function PlainAnswer({ children }: { children: string }) {
  return <p className="whitespace-pre-wrap">{children}</p>;
}
