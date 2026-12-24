import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { PriceScreen } from "@/features/pricing/price-screen";
import type { PriceUpdate, QuoteSummary } from "@/features/pricing/pricing-queries";
import { networkError, ApiError } from "@/lib/api-error";
import { fakeLogin, renderApp } from "../../helpers/fakes";
import { fakeApi, later, priceFor, quote } from "./fake-api";
import { catering, event, EVENT_ID, music, price, typed, venue } from "./price-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const DRAFT = "draft:ana:price:e1";
beforeEach(() => {
  sessionStorage.clear();
  router.push.mockReset();
});

async function open(userId = "ana") {
  const login = fakeLogin(userId);
  const view = renderApp(<WorkspaceGate><PriceScreen eventId={EVENT_ID} /></WorkspaceGate>);
  await screen.findByRole("heading", { name: "Client price" });
  return { ...view, ...login };
}
const field = (name: string) => screen.getByRole("textbox", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => userEvent.click(button(name));
async function retype(name: string, text: string) {
  await userEvent.clear(field(name));
  await userEvent.type(field(name), text);
}
const opened = (id: string) =>
  waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith(`/quotes/${id}/print?event=e1`));

describe("saving", () => {
  it("saves the price, then the quote for the total on screen, then opens it", async () => {
    const api = fakeApi();
    api.handlers["POST /price/preview"] = (body: PriceUpdate) => priceFor(price(), body, "15072.00");
    api.handlers["PUT /price"] = (body: PriceUpdate) =>
      (api.state.price = priceFor(price(), body, "15072.00"));
    await open();
    await retype("Venue cost", "5000");
    await screen.findByText("15,072");
    await press("Save client quote");
    await opened("q1");
    const writes = api.calls.filter(({ method, path }) => method !== "GET" && !path.endsWith("preview"));
    expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(["PUT /price", "POST /client-quotes"]);
    expect(writes[0]?.body).toMatchObject({ overrides: { venue: "5000.00" } });
    expect(writes[1]?.body).toEqual({ expected_total: "15072.00" });
    expect(sessionStorage.getItem(DRAFT)).toBeNull();
  });

  it("makes one quote from a double click", async () => {
    const api = fakeApi();
    await open();
    await userEvent.dblClick(button("Save client quote"));
    await opened("q1");
    expect(api.made("PUT /price")).toHaveLength(1);
    expect(api.made("POST /client-quotes")).toHaveLength(1);
  });

  it("keeps the saved price when the quote fails, and reuses a quote whose reply was lost", async () => {
    const api = fakeApi();
    const create = api.handlers["POST /client-quotes"]!;
    api.handlers["POST /client-quotes"] = (body, call) => {
      create(body, call);
      throw networkError();
    };
    await open();
    await press("Save client quote");
    expect(await screen.findByText(/The price is saved, but the client quote is not ready/)).toBeVisible();
    expect(router.push).not.toHaveBeenCalled();
    await press("Save client quote");
    await opened("q1");
    expect(api.made("POST /client-quotes")).toHaveLength(1);
  });

  it("asks again when the first try never reached the server", async () => {
    const api = fakeApi();
    api.state.quotes = [quote(1)];
    const create = api.handlers["POST /client-quotes"]!;
    api.handlers["POST /client-quotes"] = () => { throw new ApiError(503, "server_busy", "The server is busy."); };
    await open();
    await press("Save client quote");
    await screen.findByText(/The server is busy/);
    api.handlers["POST /client-quotes"] = create;
    await press("Save client quote");
    await opened("q2");
  });

  it("shows a price that changed under the planner and lets them save again", async () => {
    const api = fakeApi();
    const create = api.handlers["POST /client-quotes"]!;
    api.handlers["POST /client-quotes"] = () => {
      api.state.price = price({ known_total: "15500.00" });
      throw new ApiError(409, "price_changed", "The price has changed");
    };
    await open();
    await press("Save client quote");
    expect(await screen.findByText("The price has just changed. Check it, then save again.")).toBeVisible();
    expect(await screen.findByText("15,500")).toBeVisible();
    api.handlers["POST /client-quotes"] = create;
    await press("Save client quote");
    await opened("q1");
    expect(api.made("POST /client-quotes").at(-1)?.body).toEqual({ expected_total: "15500.00" });
  });

  it("lets the API explain a total that is too large to send", async () => {
    const total = "78000000000.00";
    const api = fakeApi({ price: price({ known_total: total }) });
    api.handlers["POST /client-quotes"] = () => {
      throw new ApiError(409, "price_too_large", "The total must be at most 9999999999.99");
    };
    await open();
    await press("Save client quote");
    expect(await screen.findByText(/The total must be at most/)).toBeVisible();
    expect(api.made("POST /client-quotes")[0]?.body).toEqual({});
  });

  it("keeps what was typed while the save was running", async () => {
    const api = fakeApi();
    const reply = later<QuoteSummary>();
    api.handlers["POST /client-quotes"] = () => reply.reply;
    await open();
    await press("Save client quote");
    await retype("Venue cost", "5100");
    reply.send(quote(1));
    await opened("q1");
    expect(sessionStorage.getItem(DRAFT)).toContain("5100");
  });
});

describe("unsaved numbers", () => {
  it("survive an expired login, for the same person only", async () => {
    fakeApi();
    const first = await open();
    await retype("Venue cost", "5000");
    first.unmount();
    const other = await open("ben");
    expect(field("Venue cost")).toHaveValue("4,800");
    other.unmount();
    await open();
    expect(field("Venue cost")).toHaveValue("5000");
  });

  it("can be discarded, and the discard undone", async () => {
    fakeApi();
    await open();
    await retype("Venue cost", "5000");
    await press("Discard changes");
    expect(field("Venue cost")).toHaveValue("4,800");
    expect(sessionStorage.getItem(DRAFT)).toBeNull();
    await press("Undo discard");
    expect(field("Venue cost")).toHaveValue("5,000");
  });

  it.each([
    ["Keep my numbers", "5,000", "5000.00"],
    ["Use the saved price", "4,900", "4900.00"],
  ])("ask what to do when the saved price changed: %s", async (choice, shown, sent) => {
    const api = fakeApi();
    await open();
    await retype("Venue cost", "5000");
    await userEvent.tab();
    api.state.price = price({ lines: [typed("venue", "4900.00"), catering] });
    await press("Save client quote");
    expect(await screen.findByText("The saved price has changed")).toBeVisible();
    expect(api.made("PUT /price")).toHaveLength(0);
    await press("Choose a price");
    expect(screen.getByRole("alert")).toHaveFocus();

    await press(choice);
    expect(screen.queryByText("The saved price has changed")).not.toBeInTheDocument();
    expect(field("Venue cost")).toHaveValue(shown);
    await press("Save client quote");
    await opened("q1");
    expect(api.made("PUT /price")[0]?.body).toMatchObject({ overrides: { venue: sent } });
  });

  it("do not trigger sign-in again when a login expires in the middle of typing", async () => {
    const api = fakeApi();
    api.handlers["POST /price/preview"] = () => { throw new ApiError(401, "invalid_login", "Sign in again"); };
    const { onLoginRequired, announce } = await open();
    await retype("Venue cost", "5000");
    await waitFor(() => expect(onLoginRequired).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    act(() => announce(null));
    expect(sessionStorage.getItem(DRAFT)).toContain("5000");
  });
});

describe("not needed", () => {
  /** The API drops the line and its typed amount together. */
  function withMusic(musicLine: typeof music) {
    const api = fakeApi({
      event: event({ needed_categories: ["venue", "music"] }),
      price: price({ lines: [venue, musicLine] }),
    });
    api.handlers["PATCH "] = ({ needed_categories }: { needed_categories: string[] }) => {
      const has = needed_categories.includes("music");
      api.state.event = event({ needed_categories: needed_categories as never });
      api.state.price = price({ lines: has ? [venue, music] : [venue] });
      return api.state.event;
    };
    return api;
  }

  it("removes the category, moves focus to the undo, and puts it back", async () => {
    const api = withMusic(music);
    await open();
    await press("Not needed");
    expect(await screen.findByRole("button", { name: "Add it back" })).toHaveFocus();
    expect(api.made("PATCH ")[0]?.body).toEqual({ needed_categories: ["venue"] });
    expect(button("Save client quote")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Not needed" })).not.toBeInTheDocument();

    await press("Add it back");
    await waitFor(() => expect(field("Music cost")).toHaveFocus());
    expect(api.made("PATCH ")[1]?.body).toEqual({ needed_categories: ["venue", "music"] });
    expect(api.made("PUT /price")).toHaveLength(0);
  });

  it("restores a typed amount together with its category, without a false conflict", async () => {
    const api = withMusic(typed("music", "900.00"));
    await open();
    await retype("Venue cost", "5000");
    await userEvent.clear(field("Music cost"));
    await press("Not needed");
    await userEvent.click(await screen.findByRole("button", { name: "Add it back" }));
    expect(await screen.findByRole("textbox", { name: "Music cost" })).toHaveValue("900.00");
    expect(api.made("PUT /price")[0]?.body).toMatchObject({ overrides: { venue: "4800.00", music: "900.00" } });
    expect(field("Venue cost")).toHaveValue("5,000");
    expect(screen.queryByText("The saved price has changed")).not.toBeInTheDocument();
  });

  it("loads the event again after a lost reply, and still offers the way back", async () => {
    const api = withMusic(music);
    const remove = api.handlers["PATCH "]!;
    api.handlers["PATCH "] = (body, call) => {
      remove(body, call);
      throw new ApiError(0, "timeout", "It may have been saved.", [], true);
    };
    await open();
    await press("Not needed");
    expect(await screen.findByRole("button", { name: "Add it back" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("It may have been saved.");
  });

  it("is not offered for the last category", async () => {
    fakeApi({ event: event({ needed_categories: ["music"] }), price: price({ lines: [music], known_total: null }) });
    await open();
    expect(screen.queryByRole("button", { name: "Not needed" })).not.toBeInTheDocument();
  });
});

describe("earlier client quotes", () => {
  it("can be opened again, and more are loaded on request", async () => {
    const api = fakeApi();
    api.handlers["GET /client-quotes"] = () => ({ items: [quote(2)], next_cursor: "more" });
    await open();
    const list = within(await screen.findByRole("region", { name: "Client quotes" }));
    expect(list.getByRole("link", { name: "Quote 2" })).toHaveAttribute("href", "/quotes/q2/print?event=e1");
    api.handlers["GET /client-quotes"] = () => ({ items: [quote(1)], next_cursor: null });
    await press("Older quotes");
    expect(await list.findByRole("link", { name: "Quote 1" })).toBeVisible();
    expect(list.queryByRole("button")).not.toBeInTheDocument();
  });

  it("are not mentioned before there is one", async () => {
    fakeApi();
    await open();
    expect(screen.queryByText("Client quotes")).not.toBeInTheDocument();
  });
});
