import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Link from "next/link";
import { beforeEach, expect, it, vi } from "vitest";
import { eventKeys } from "@/features/events/event-queries";
import { NewEvent } from "@/features/events/new-event";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { TODAY } from "../helpers/events";
import { fakeLogin, renderApp } from "../helpers/fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const list = eventKeys.overview(TODAY);
const name = () => screen.getByRole("textbox", { name: "Event name" });
const press = (label: string) => userEvent.click(screen.getByRole("button", { name: label }));

function open() {
  const view = renderApp(
    <>
      <Link href="/events">Events</Link>
      <NewEvent />
    </>,
  );
  const followed = vi.fn((event: Event) => event.preventDefault());
  const link = screen.getByRole("link", { name: "Events" });
  link.addEventListener("click", followed);
  // The list as the planner saw it before coming here.
  view.client.setQueryData(list, { pages: [], pageParams: [] });
  return { ...view, followed, leave: () => userEvent.click(link) };
}

async function fillIn() {
  await userEvent.type(name(), "Mehta wedding");
  await userEvent.type(screen.getByRole("textbox", { name: "Client name" }), "Asha");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "Wedding");
  await userEvent.type(screen.getByLabelText("Date"), "2099-04-17");
  await userEvent.type(screen.getByRole("textbox", { name: "Guests" }), "180");
  await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
}

beforeEach(() => {
  router.push.mockReset();
  vi.mocked(apiFetch).mockReset();
  fakeLogin("ana");
});

it("asks before a link throws away a half-filled event", async () => {
  const { followed, leave } = open();
  await userEvent.type(name(), "Mehta");
  await leave();
  expect(followed).not.toHaveBeenCalled();
  await press("Keep editing");
  expect(name()).toHaveValue("Mehta");
  await leave();
  await press("Leave");
  expect(followed).toHaveBeenCalledTimes(1);
});

it("lets go of an empty form without asking", async () => {
  const { followed, leave } = open();
  await userEvent.type(name(), "M");
  await userEvent.clear(name());
  await leave();
  expect(followed).toHaveBeenCalledTimes(1);
});

it("marks the list of events as old once the event is added, and lets the planner go", async () => {
  vi.mocked(apiFetch).mockResolvedValue({ id: "new" });
  const { client, followed, leave } = open();
  await fillIn();
  await press("Add event");
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/new"));
  expect(client.getQueryState(list)?.isInvalidated).toBe(true);
  await leave();
  expect(followed).toHaveBeenCalledTimes(1);
});

it("marks the list as old when the reply was lost, because the planner is told to check it", async () => {
  vi.mocked(apiFetch).mockRejectedValue(new ApiError(0, "timeout", "Check first.", [], true));
  const { client } = open();
  await fillIn();
  await press("Add event");
  expect(await screen.findByRole("alert")).toHaveTextContent("Check first.");
  expect(client.getQueryState(list)?.isInvalidated).toBe(true);
});
