import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { AmountField } from "@/components/amount-field";
import { Figure } from "@/components/figure";
import type { Workspace } from "@/lib/workspace";
import { WorkspaceContext } from "@/lib/workspace";
import { useMoney } from "@/lib/use-money";
import { workspace } from "../helpers/fakes";

function inCurrency(currency: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <WorkspaceContext value={{ ...workspace, currency } as Workspace}>{children}</WorkspaceContext>;
  };
}

describe("useMoney", () => {
  it.each([
    ["INR", "1,45,000", "₹1,45,000"],
    ["GBP", "145,000", "£145,000"],
    ["CHF", "145,000", "CHF\u00a0145,000"],
  ])("groups for %s, with a symbol only when asked", (currency, plain, withSymbol) => {
    const { result } = renderHook(() => useMoney(), { wrapper: inCurrency(currency) });
    expect(result.current.format("145000.00")).toBe(plain);
    expect(result.current.formatWithSymbol("145000.00")).toBe(withSymbol);
  });

  it("groups by thousands where no workspace is loaded yet", () => {
    const { result } = renderHook(() => useMoney());
    expect(result.current.format("145000.50")).toBe("145,000.50");
  });

  it("reaches the shared figure and amount field", async () => {
    function Example() {
      const [text, setText] = useState("");
      return <AmountField label="Venue cost" value={text} onChange={setText} />;
    }
    render(
      <>
        <Figure value="145000.00" certainty="ink" />
        <Example />
      </>,
      { wrapper: inCurrency("INR") },
    );
    expect(screen.getByText("1,45,000")).toBeVisible();
    const field = screen.getByRole("textbox", { name: "Venue cost" });
    await userEvent.type(field, "250000");
    await userEvent.tab();
    expect(field).toHaveValue("2,50,000");
  });
});
