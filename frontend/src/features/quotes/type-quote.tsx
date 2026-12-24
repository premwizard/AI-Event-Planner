"use client";

import { TextLink } from "@/components/text-link";
import { EventLine } from "./event-line";
import { quotesPath } from "./quote-api";
import { QuoteForm } from "./quote-form";

export function TypeQuote({ eventId }: { eventId: string }) {
  return (
    <>
      <EventLine eventId={eventId} />
      <h1 className="mt-6 mb-4">Type in a quote</h1>
      <div className="max-w-[46rem]">
        <QuoteForm eventId={eventId} quote={null} documentId={null}>
          <TextLink look="plain" href={quotesPath(eventId)}>Cancel</TextLink>
        </QuoteForm>
      </div>
    </>
  );
}
