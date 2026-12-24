import { formatMoney } from "@/lib/money";
import { useMoney } from "@/lib/use-money";
import { useWorkspace } from "@/lib/workspace";
import type { ComparedQuote } from "./quote-api";

/**
 * Amounts of a quote. One in another currency names it on every amount, because the figures
 * beside it are in the workspace's. The code and not the symbol: "$" is many currencies.
 */
export function useQuoteMoney() {
  const { currency: own } = useWorkspace();
  const { format } = useMoney();
  const isForeign = (quote: ComparedQuote) => Boolean(quote.currency) && quote.currency !== own;
  return {
    own,
    isForeign,
    /** It says "$", for example. Null and not missing, which is a reply from before this field. */
    isUnclear: (quote: ComparedQuote) => quote.currency === null,
    formatFor: (quote: ComparedQuote, amount: string) =>
      isForeign(quote)
        ? `${quote.currency}\u00a0${formatMoney(amount, quote.currency ?? undefined, { symbol: false })}`
        : format(amount),
  };
}
