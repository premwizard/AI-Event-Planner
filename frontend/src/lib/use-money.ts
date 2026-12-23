"use client";

import { useContext, useMemo } from "react";
import { formatMoney } from "./money";
import { WorkspaceContext } from "./workspace";

interface MoneyFormat {
  /** For screens inside the app: "1,45,000" in a rupee workspace, "145,000" in others. */
  format: (value: string) => string;
  /** For anything a client reads: "₹1,45,000". */
  formatWithSymbol: (value: string) => string;
}

/** Writes amounts the way the workspace's currency is written. */
export function useMoney(): MoneyFormat {
  // Read directly, because shared components also appear on pages without a workspace yet.
  const currency = useContext(WorkspaceContext)?.currency;
  return useMemo(
    () => ({
      format: (value) => formatMoney(value, currency, { symbol: false }),
      formatWithSymbol: (value) => formatMoney(value, currency),
    }),
    [currency],
  );
}
