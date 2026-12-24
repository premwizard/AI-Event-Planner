import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { TextLink } from "@/components/text-link";
import { useQuotes } from "@/features/quotes/quote-api";
import { TypeQuote } from "@/features/quotes/type-quote";
import { networkError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { page, quoteWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  sessionStorage.clear();
});

const LIST = "GET /events/e1/vendor-quotes";
const field = (name: string) => screen.findByLabelText(name);
const drafts = () => Object.keys(sessionStorage).filter((name) => name.startsWith("draft:ana:"));

function List() {
  return <p>{useQuotes("e1").data?.items.length} quotes</p>;
}

/** A list that is always open, and a form that closes as if another page had opened. */
function Pages() {
  const [typing, setTyping] = useState(true);
  return (
    <>
      <TextLink href="/settings">Settings</TextLink>
      <button onClick={() => setTyping(false)}>Next page</button>
      {typing && <TypeQuote eventId="e1" />}
      <List />
    </>
  );
}

/** Presses save, and leaves the reply to the test. */
async function saving() {
  let answer: (error?: Error) => void = () => {};
  const reply = new Promise((resolve, reject) => {
    answer = (error) => (error ? reject(error) : resolve(quoteWith()));
  });
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "POST /events/e1/vendor-quotes": () => reply,
    [LIST]: page([]),
  });
  renderInWorkspace(<Pages />);
  await userEvent.type(await field("Vendor"), "Saffron");
  await userEvent.click(await screen.findByRole("button", { name: "Finish later" }));
  await screen.findByRole("button", { name: "Saving" });
  return { api, answer: (error?: Error) => answer(error), leave: () => userEvent.click(screen.getByRole("button", { name: "Next page" })) };
}

it("asks nothing while the quote is being saved, and asks again when that failed", async () => {
  const { answer } = await saving();
  const left = vi.fn((event: MouseEvent) => event.preventDefault());
  document.body.addEventListener("click", left);
  await userEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(left).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  answer(networkError());
  await screen.findByRole("alert");
  await userEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
  expect(left).toHaveBeenCalledTimes(1);
  document.body.removeEventListener("click", left);
});

it("leaves the planner where they went, and shows the quote there", async () => {
  const { api, answer, leave } = await saving();
  await leave();
  const before = api.sent(LIST).length;
  answer();
  await waitFor(() => expect(api.sent(LIST).length).toBeGreaterThan(before));
  expect(router.push).not.toHaveBeenCalled();
  expect(drafts()).toEqual([]);
});

it("keeps what was typed when saving failed after the planner left", async () => {
  const { answer, leave } = await saving();
  await leave();
  answer(networkError());
  await new Promise((resolve) => setTimeout(resolve));
  expect(drafts()).toHaveLength(1);
  cleanup();
  renderInWorkspace(<TypeQuote eventId="e1" />);
  expect(await field("Vendor")).toHaveValue("Saffron");
});
