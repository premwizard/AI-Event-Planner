import { failureText } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import type { QuoteSummary } from "./quote-api";
import type { Choices } from "./use-choices";

const CLAIM = "Your choice was not saved.";

/** Named, because several choices can be on their way and any of them can fail. */
export function ChoiceFailures({ failed, quotes }: { failed: Choices["failed"]; quotes: QuoteSummary[] }) {
  return Object.entries(failed)
    .filter(([, error]) => !isRedirecting(error))
    .map(([id, error]) => {
      const name = quotes.find((quote) => quote.id === id)?.vendor_name;
      return (
        <p key={id} role="alert" className="mt-4 font-bold text-late [overflow-wrap:anywhere]">
          {name && `${name}: `}
          {failureText(CLAIM, error)}
        </p>
      );
    });
}
