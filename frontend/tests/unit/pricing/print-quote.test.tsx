import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PrintQuote } from "@/features/pricing/print-quote";
import type { QuotePrint } from "@/features/pricing/pricing-queries";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { fakeLogin, renderApp } from "../../helpers/fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const saved: QuotePrint = {
  business_name: "Juniper and Vale",
  client_name: "Anika and Rohan Mehta",
  event_name: "Mehta wedding",
  event_date: "2027-04-17",
  guest_count: 1200,
  currency: "INR",
  services: ["venue", "catering", "other"],
  planning_fee: null,
  tax: "0.00",
  total: "1687200.00",
  version: 2,
  created_at: "2026-12-24T12:00:00Z",
};

function open(more: Partial<QuotePrint> = {}, eventId: string | null = "e1") {
  fakeLogin("ana");
  vi.mocked(apiFetch).mockReset().mockResolvedValue({ ...saved, ...more });
  renderApp(<PrintQuote quoteId="q2" eventId={eventId} />);
  return screen.findByRole("heading", { name: "Mehta wedding" });
}

describe("PrintQuote", () => {
  it("shows only what the client may see, from the print reply alone", async () => {
    await open();
    expect(screen.getByText("17 April 2027")).toBeVisible();
    expect(screen.getByText("For Anika and Rohan Mehta, 1,200 guests")).toBeVisible();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Venue", "Catering", "Other services",
    ]);
    expect(screen.getByText("₹16,87,200")).toBeVisible();
    expect(screen.queryByText(/fee|tax/i)).not.toBeInTheDocument();
    expect(vi.mocked(apiFetch).mock.calls.map(([path]) => path)).toEqual(["/client-quotes/q2/print"]);
  });

  it("adds a fee and tax when there are any", async () => {
    await open({ planning_fee: "2500.00", tax: "300.50" });
    expect(screen.getByText("Planning fee, included below")).toBeVisible();
    expect(screen.getByText("₹2,500")).toBeVisible();
    expect(screen.getByText("Tax, included below")).toBeVisible();
    expect(screen.getByText("₹300.50")).toBeVisible();
  });

  it("prints under a useful file name and leads back to the price", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await open();
    expect(document.title).toBe("Mehta wedding, quote 2, Juniper and Vale");
    await userEvent.click(screen.getByRole("button", { name: "Print or save PDF" }));
    expect(print).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Back to price" })).toHaveAttribute("href", "/events/e1/price");
  });

  it("still has a way back without the event in the address", async () => {
    await open({}, null);
    expect(screen.getByRole("link", { name: "Back to events" })).toHaveAttribute("href", "/events");
  });

  it("says when there is no such quote", async () => {
    fakeLogin("ana");
    vi.mocked(apiFetch).mockReset().mockRejectedValue(new ApiError(404, "client_quote_not_found", "No"));
    renderApp(<PrintQuote quoteId="q9" eventId={null} />);
    expect(await screen.findByRole("heading", { name: "Quote not found" })).toBeVisible();
  });
});
