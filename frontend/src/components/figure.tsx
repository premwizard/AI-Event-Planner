"use client";

import { classNames } from "@/lib/class-names";
import { formatMoney } from "@/lib/money";
import { useMoney } from "@/lib/use-money";

interface FigureProps {
  /** An amount as the API sends it, such as "4800.00". */
  value: string;
  /** ink: agreed. pencil: an estimate, or a total that contains one. */
  certainty: "ink" | "pencil";
  size?: "body" | "sum" | "price";
  /** Only for pages a client sees. Inside the app every amount is in one currency. */
  currency?: string;
}

const SIZES = {
  body: "",
  sum: "text-[1.25rem]",
  price: "font-narrow text-price leading-[1.1] tracking-[-0.02em]",
};

export function Figure({ value, certainty, size = "body", currency }: FigureProps) {
  const { format } = useMoney();
  const estimate = certainty === "pencil";
  return (
    <span className="whitespace-nowrap">
      <span
        className={classNames(
          estimate && size === "body" ? "font-medium" : "font-bold",
          estimate && "pencil",
          // The dots grow with the figure, or they would be lost under the largest one.
          estimate && size === "price" && "decoration-[3px] underline-offset-[10px] max-aside:underline-offset-[6px]",
          SIZES[size],
        )}
      >
        {currency ? formatMoney(value, currency) : format(value)}
      </span>
      {estimate && <span className="sr-only"> estimate</span>}
    </span>
  );
}
