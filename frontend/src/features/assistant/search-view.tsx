import { Button } from "@/components/button";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { SourceQuote } from "./source-quote";
import type { AssistantState } from "./use-assistant";
import { CLOSEST, NO_PASSAGE, searchingWords } from "./wording";

type Search = AssistantState["search"];

/** Without an AI key: the passages that fit best. Nobody has checked that they answer it. */
export function SearchView({ eventId, search, documents }: { eventId: string; search: Search; documents: number }) {
  const { data, error, isFetching, refetch } = search.query;
  return (
    <>
      <p className="font-bold not-first:mt-2">{search.words}</p>
      {data ? (
        <div>
          <p>{data.passages.length === 0 ? NO_PASSAGE : CLOSEST}</p>
          {data.passages.map((passage, index) => (
            <SourceQuote key={index} eventId={eventId} source={passage} />
          ))}
        </div>
      ) : error && !isRedirecting(error) ? (
        <div role="alert">
          <p className="font-bold text-late">{messageFor(error)}</p>
          <Button className="mt-2" busy={isFetching && "Searching"} onClick={() => refetch()}>Search again</Button>
        </div>
      ) : (
        <p>{searchingWords(null, documents)}</p>
      )}
    </>
  );
}

export function searchHeard({ words, query }: Search, documents: number): string {
  if (words === null || query.error) return "";
  if (!query.data) return searchingWords(null, documents);
  const { length } = query.data.passages;
  return length === 0 ? NO_PASSAGE : `${length} ${length === 1 ? "passage" : "passages"} found`;
}
