import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskSection } from "@/features/tasks/task-section";
import type { Task } from "@/features/tasks/task-list";
import { ApiError } from "@/lib/api-error";
import { fakeApi, renderInWorkspace, taskWith } from "../helpers/event-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));

let saved: Task[];
const list = () => ({ items: saved, next_cursor: null });
const show = (closed = false) =>
  renderInWorkspace(<TaskSection eventId="e1" eventDate="2027-04-17" closed={closed} />);
const box = (name: string) => screen.findByRole("checkbox", { name });
const openEditor = async (title: string) =>
  userEvent.click(await screen.findByRole("button", { name: new RegExp(`^${title}.*edit$`) }));

beforeEach(() => {
  saved = [
    taskWith("Confirm guests", { due_date: "2026-12-22" }),
    taskWith("Choose a caterer", { due_date: "2026-12-28" }),
  ];
});

describe("ticking", () => {
  it("shows at once, before the API has answered", async () => {
    let finish = () => {};
    const api = fakeApi({
      "GET /events/e1/tasks": list,
      "PATCH /tasks/Confirm guests": () => new Promise<void>((resolve) => (finish = resolve)),
    });
    show();
    expect(await screen.findByText("2 days late")).toBeVisible();
    await userEvent.click(await box("Confirm guests"));
    expect(await box("Confirm guests")).toBeChecked();
    expect(screen.queryByText("2 days late")).not.toBeInTheDocument();
    saved = saved.map((task) => ({ ...task, done: task.id === "Confirm guests" }));
    finish();
    expect(api.sent("PATCH /tasks/Confirm guests")).toEqual([{ done: true }]);
    await waitFor(() => expect(api.sent("GET /events/e1/tasks").length).toBeGreaterThan(1));
    expect(await box("Confirm guests")).toBeChecked();
  });

  it("goes back and says why when it was not saved", async () => {
    fakeApi({
      "GET /events/e1/tasks": list,
      "PATCH /tasks/Choose a caterer": () => {
        throw new ApiError(0, "network_error", "No reply from the server.");
      },
    });
    show();
    await userEvent.click(await box("Choose a caterer"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved. No reply from the server.");
    expect(await box("Choose a caterer")).not.toBeChecked();
  });

  it("does not say so when the reply was lost, as the tick may be saved", async () => {
    fakeApi({
      "GET /events/e1/tasks": list,
      "PATCH /tasks/Choose a caterer": () => {
        throw new ApiError(0, "timeout", "It may have been saved.", [], true);
      },
    });
    show();
    await userEvent.click(await box("Choose a caterer"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^It may have been saved\.$/);
  });
});

describe("changing the list", () => {
  it("adds a task with its date and is ready for the next one", async () => {
    const api = fakeApi({
      "GET /events/e1/tasks": list,
      "POST /events/e1/tasks": () => taskWith("Book music", { due_date: "2027-01-05" }),
    });
    show();
    const field = await screen.findByRole("textbox", { name: "New task" });
    await userEvent.type(field, " Book music ");
    await userEvent.type(screen.getByLabelText("Due"), "2027-01-05");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await box("Book music")).toBeInTheDocument();
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    expect(api.sent("POST /events/e1/tasks")).toEqual([{ title: "Book music", due_date: "2027-01-05" }]);
  });

  it("sends only what was changed, and a cleared date as none", async () => {
    const api = fakeApi({
      "GET /events/e1/tasks": list,
      "PATCH /tasks/Choose a caterer": () => taskWith("Choose a caterer", { stage: "quoted" }),
    });
    show();
    await openEditor("Choose a caterer");
    await userEvent.clear(screen.getAllByLabelText("Due")[0]!);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Stage" }), "quoted");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument());
    expect(api.sent("PATCH /tasks/Choose a caterer")).toEqual([{ due_date: null, stage: "quoted" }]);
    expect(screen.getByRole("button", { name: /^Choose a caterer/ })).toHaveFocus();
  });

  it("closes on Escape without saving", async () => {
    const api = fakeApi({ "GET /events/e1/tasks": list });
    show();
    await openEditor("Choose a caterer");
    await userEvent.type(screen.getByRole("textbox", { name: "Task" }), " now{Escape}");
    expect(await box("Choose a caterer")).toBeInTheDocument();
    expect(api.sent("PATCH /tasks/Choose a caterer")).toEqual([]);
  });

  it("deletes, then undoes by adding the same task again", async () => {
    saved = [taskWith("Call", { due_date: "2026-12-28", done: true, stage: "quoted" })];
    const api = fakeApi({
      "GET /events/e1/tasks": list,
      "DELETE /tasks/Call": undefined,
      "POST /events/e1/tasks": () => taskWith("new-id", { title: "Call", stage: "quoted" }),
      "PATCH /tasks/new-id": () => taskWith("new-id", { title: "Call", stage: "quoted", done: true }),
    });
    show();
    await openEditor("Call");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(undo).toHaveFocus();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.click(undo);
    expect(await box("Call")).toBeChecked();
    expect(api.sent("POST /events/e1/tasks")).toEqual([
      { title: "Call", stage: "quoted", due_date: "2026-12-28" },
    ]);
  });
});

describe("long and closed lists", () => {
  it("folds a long list and opens it on request", async () => {
    saved = Array.from({ length: 40 }, (_, n) => taskWith(`Task ${n}`, { done: n < 10 }));
    fakeApi({ "GET /events/e1/tasks": list });
    show();
    expect(await screen.findAllByRole("checkbox")).toHaveLength(12);
    await userEvent.click(screen.getByRole("button", { name: "Show 10 done" }));
    await userEvent.click(screen.getByRole("button", { name: "Show 18 later" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(40);
  });

  it("loads every page", async () => {
    let page = 0;
    fakeApi({
      "GET /events/e1/tasks": () => {
        page += 1;
        return { items: [taskWith(`Page ${page}`)], next_cursor: page === 1 ? "more" : null };
      },
    });
    show();
    expect(await box("Page 1")).toBeInTheDocument();
    expect(await box("Page 2")).toBeInTheDocument();
  });

  it("is a plain record once the event is closed", async () => {
    fakeApi({ "GET /events/e1/tasks": list });
    show(true);
    const row = (await screen.findByText("Confirm guests")).closest("li")!;
    expect(within(row).getByText(/not done/)).toBeInTheDocument();
    expect(screen.queryByText(/late|Today/)).not.toBeInTheDocument();
    for (const role of ["button", "checkbox", "textbox"]) {
      expect(screen.queryByRole(role)).not.toBeInTheDocument();
    }
  });

  it("offers another try when the tasks do not load", async () => {
    let fails = true;
    fakeApi({
      "GET /events/e1/tasks": () => {
        if (fails) throw new ApiError(409, "odd", "Busy.");
        return list();
      },
    });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("The tasks did not load. Busy.");
    fails = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await box("Confirm guests")).toBeInTheDocument();
  });
});
