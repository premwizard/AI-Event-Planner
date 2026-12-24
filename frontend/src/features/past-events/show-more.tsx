import { Button } from "@/components/button";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";

interface ShowMoreProps {
  list: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    error: unknown;
    fetchNextPage: () => unknown;
  };
  /** What the button says. */
  children: string;
}

/** The next page of a long list. Nothing once everything is shown. */
export function ShowMore({ list, children }: ShowMoreProps) {
  if (!list.hasNextPage) return null;
  return (
    <div className="mt-6">
      <Button busy={list.isFetchingNextPage && "Loading"} onClick={() => list.fetchNextPage()}>{children}</Button>
      {list.isFetchNextPageError && !isRedirecting(list.error) && (
        <p role="alert" className="mt-2 font-bold text-late">{messageFor(list.error)}</p>
      )}
    </div>
  );
}
