import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { PriceScreen } from "@/features/pricing/price-screen";
import type { PriceOut, PriceUpdate } from "@/features/pricing/pricing-queries";
import { ApiError } from "@/lib/api-error";
import { fakeLogin, renderApp } from "../../helpers/fakes";
import { fakeApi, later, priceFor } from "./fake-api";
import { catering, event, EVENT_ID, line, music, price, typed, venue } from "./price-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

beforeEach(() => sessionStorage.clear());

async function open(userId = "ana") {
  fakeLogin(userId);
  const view = renderApp(<WorkspaceGate><PriceScreen eventId={EVENT_ID} /></WorkspaceGate>);
  await screen.findByRole("heading", { name: "Client price" });
  return view;
}
const field = (name: string) => screen.getByRole("textbox", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const row = (name: string) => within(screen.getByRole("region", { name }));
async function retype(name: string, text: string) {
  await userEvent.clear(field(name));
  await userEvent.type(field(name), text);
}

describe("the lines", () => {
  it("say where each amount came from", async () => {
    fakeApi({ price: price({ lines: [venue, catering, music] }) });
    await open();
    expect(field("Venue cost")).toHaveValue("4,800");
    expect(field("Venue cost")).toHaveAccessibleDescription(/Your number/);
    expect(field("Catering cost")).toHaveAccessibleDescription("42 a guest, middle of 3 past events");
    expect(field("Music cost")).toHaveAccessibleDescription(/No past events to go on/);
  });

  it("open the past events behind an estimate", async () => {
    fakeApi();
    await open();
    await userEvent.click(row("Catering").getByRole("button", { name: "3 past events" }));
    const table = row("Catering").getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Paid a guest" })).toBeVisible();
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Shah wedding16038");
  });

  it("warn about an estimate from few events", async () => {
    const thin = line("music", { ...catering, category: "music", per_guest: null, match_count: 1, low_confidence: true });
    fakeApi({ price: price({ lines: [thin] }) });
    await open();
    expect(row("Music").getByText("Low confidence")).toBeVisible();
    expect(row("Music").getByText(/From only/)).toBeVisible();
  });

  it("say when a chosen quote does not state its tax", async () => {
    const chosen = (category: "music" | "decor", tax_not_stated?: boolean) =>
      line(category, { basis: "selected_quote", amount: "900.00", vendors: ["Raga"], tax_not_stated });
    fakeApi({ price: price({ lines: [chosen("music", true), chosen("decor")] }) });
    await open();
    expect(row("Music").getByText("Tax not stated")).toBeVisible();
    expect(row("Decor").queryByText("Tax not stated")).not.toBeInTheDocument();
  });

  it("offer the way back from a typed number and return focus to the field", async () => {
    const api = fakeApi({ price: price({ lines: [catering] }) });
    api.handlers["POST /price/preview"] = (body: PriceUpdate) =>
      priceFor(price({ lines: [catering] }), body);
    await open();
    await retype("Catering cost", "8000");
    await userEvent.click(await screen.findByRole("button", { name: "Go back to 7,560" }));
    expect(field("Catering cost")).toHaveValue("7,560");
    expect(field("Catering cost")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Discard changes" })).not.toBeInTheDocument();
  });
});

describe("the live total", () => {
  it("shows the API's reply to what was typed, after one request", async () => {
    const api = fakeApi();
    api.handlers["POST /price/preview"] = (body: PriceUpdate) => priceFor(price(), body, "15072.00");
    await open();
    await retype("Venue cost", "5,000");
    expect(await screen.findByText("15,072")).toBeVisible();
    const typedRequests = api.made("POST /price/preview").filter(({ body }) =>
      "venue" in (body as PriceUpdate).overrides);
    expect(typedRequests.at(-1)?.body).toEqual({
      charge_kind: "markup",
      charge_value: "20.00",
      overrides: { venue: "5000.00" },
    });
  });

  it("never lets an older reply replace a newer total, and never drops to nothing", async () => {
    const api = fakeApi();
    const slow = later<PriceOut>();
    let slowSignal: AbortSignal | undefined;
    api.handlers["POST /price/preview"] = (body: PriceUpdate, { signal }) => {
      if (body.overrides.venue === "5000.00") {
        slowSignal = signal;
        return slow.reply;
      }
      return priceFor(price(), body, body.overrides.venue === "6000.00" ? "16272.00" : "14832.00");
    };
    await open();
    await retype("Venue cost", "5000");
    await waitFor(() => expect(slowSignal).toBeDefined());
    expect(screen.getByText("14,832")).toBeVisible();

    await retype("Venue cost", "6000");
    expect(await screen.findByText("16,272")).toBeVisible();
    expect(slowSignal?.aborted).toBe(true);
    slow.send(price({ known_total: "15072.00" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText("16,272")).toBeVisible();
    expect(screen.queryByText("15,072")).not.toBeInTheDocument();
  });

  it("keeps the last total when a reply fails, and says so", async () => {
    const api = fakeApi();
    api.handlers["POST /price/preview"] = () => {
      throw new ApiError(422, "validation_error", "Some values are not valid");
    };
    await open();
    await retype("Venue cost", "5000");
    expect(await screen.findByText(/The price is not up to date/)).toBeVisible();
    expect(screen.getByText("14,832")).toBeVisible();
  });
});

describe("gaps", () => {
  it("name what the total leaves out and lead the main button there", async () => {
    fakeApi({ price: price({ lines: [venue, catering, music] }) });
    await open();
    expect(screen.getByText("Without music")).toBeVisible();
    expect(screen.getByText("14,832")).toBeVisible();
    await userEvent.click(button("Add music cost"));
    expect(field("Music cost")).toHaveFocus();
  });

  it("treat unreadable text as a gap without guessing", async () => {
    const api = fakeApi();
    await open();
    await retype("Venue cost", "4.800");
    await userEvent.click(button("Check venue cost"));
    expect(field("Venue cost")).toHaveFocus();
    expect(screen.getByText("Without venue")).toBeVisible();
    expect(api.made("PUT /price")).toHaveLength(0);
  });

  it("never show zero when nothing is known", async () => {
    fakeApi({ price: price({ lines: [music], known_cost: null, known_charge: null, known_total: null }) });
    await open();
    expect(screen.getByText("No price yet")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("include the charge", async () => {
    fakeApi();
    await open();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Your charge" }), "Flat fee");
    expect(field("Flat fee")).toHaveValue("");
    await userEvent.click(button("Enter your charge"));
    expect(field("Flat fee")).toHaveFocus();
  });
});

describe("tax and yearly increase", () => {
  const taxed = { client_tax_rate: "7.50", yearly_increase: "5.00" };

  it("appear only where they apply", async () => {
    const api = fakeApi();
    await open();
    expect(screen.queryByText(/^Tax/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a year/)).not.toBeInTheDocument();
    expect(api.made("POST /price/preview").every(({ body }) => Object.keys((body as PriceUpdate).overrides).length === 0)).toBe(true);
  });

  it("are shown with the API's amounts", async () => {
    const older = { id: "Shah wedding", name: "Shah wedding", guest_count: 160, year: 2025, charged_amount: null };
    const api = fakeApi({ price: price({ tax: "1112.40", similar_events: [older] }) });
    Object.assign(api.state, { workspace: { ...api.state.workspace, ...taxed } });
    await open();
    expect(screen.getByText("Tax 7.5%")).toBeVisible();
    expect(screen.getByText("1,112.40")).toBeVisible();
    expect(screen.getByText("Past prices raised 5% a year")).toBeVisible();
  });
});

describe("a closed event", () => {
  it("shows its price without fields, buttons or errors", async () => {
    sessionStorage.setItem("draft:ana:price:e1", JSON.stringify({
      base: "old", choices: { kind: "markup", charge: "30", amounts: { venue: "9" } },
    }));
    const api = fakeApi({
      event: event({ stage: "completed" }),
      price: price({ lines: [typed("venue", "4800.00"), catering, music] }),
    });
    await open();
    expect(screen.getByText("Completed")).toBeVisible();
    expect(screen.getByText("4,800")).toBeVisible();
    expect(screen.getByText("Markup 20%")).toBeVisible();
    expect(screen.getByText("No amount")).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save|Not needed|Add/ })).not.toBeInTheDocument();
    expect(api.made("POST /price/preview")).toHaveLength(0);
  });

  it("turns read-only when it was closed elsewhere while typing", async () => {
    const api = fakeApi();
    await open();
    api.state.event = event({ stage: "cancelled" });
    api.handlers["POST /price/preview"] = () => {
      throw new ApiError(409, "event_closed", "This event is cancelled and can no longer be changed");
    };
    await retype("Venue cost", "5000");
    expect(await screen.findByText("Cancelled")).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("loading and failing", () => {
  it("explains a failure and recovers", async () => {
    const api = fakeApi();
    const working = api.handlers["GET /price"]!;
    api.handlers["GET /price"] = () => { throw new ApiError(409, "price_unavailable", "This event cannot be priced."); };
    fakeLogin("ana");
    renderApp(<WorkspaceGate><PriceScreen eventId={EVENT_ID} /></WorkspaceGate>);
    expect(await screen.findByRole("alert")).toHaveTextContent("This event cannot be priced.");
    api.handlers["GET /price"] = working;
    await userEvent.click(button("Try again"));
    expect(await screen.findByText("14,832")).toBeVisible();
  });

  it("says when there is no such event", async () => {
    const api = fakeApi();
    api.handlers["GET "] = () => { throw new ApiError(404, "event_not_found", "Event not found"); };
    fakeLogin("ana");
    renderApp(<WorkspaceGate><PriceScreen eventId={EVENT_ID} /></WorkspaceGate>);
    expect(await screen.findByRole("heading", { name: "Event not found" })).toBeVisible();
  });
});
