import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImportScreen } from "@/features/past-events/import-screen";
import { problemsByRow } from "@/features/past-events/import-problems";
import { ApiError, type ErrorDetail } from "@/lib/api-error";
import { fakeApi, renderInWorkspace } from "../helpers/event-fakes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const CALL = "POST /past-events/import";
const csv = (name = "past.csv", text = "name\n") => new File([text], name, { type: "text/csv" });
const choose = (file: File) => userEvent.upload(screen.getByLabelText("CSV file"), file, { applyAccept: false });
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const refuse = (status: number, code: string, message: string, details: ErrorDetail[] = []) => () => {
  throw new ApiError(status, code, message, details);
};
const imported = {
  id: "p1", name: "Sharma wedding", event_type: "wedding", guest_count: 120,
  event_date: "2025-02-10", charged_amount: null, costs: { venue: "145000.00" },
};

async function importFile() {
  await choose(csv());
  await press("Import events");
}

describe("ImportScreen", () => {
  it("sends the file only when asked, then shows what was saved", async () => {
    const api = fakeApi({ [CALL]: { imported: 1, skipped: [], events: [imported] } });
    renderInWorkspace(<ImportScreen />);
    await choose(csv());
    expect(screen.getByText("past.csv")).toBeVisible();
    expect(api.sent(CALL)).toEqual([]);
    await press("Import events");
    expect(await screen.findByRole("heading", { name: "1 event imported" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Sharma wedding" })).toBeVisible();
    const sent = (api.sent(CALL)[0] as FormData).get("file") as File;
    expect(sent.name).toBe("past.csv");
    expect(screen.queryByText(/already here/)).not.toBeInTheDocument();
  });

  it("says plainly which rows were already there", async () => {
    const skipped = [
      { row: 3, name: "Rao wedding", event_date: "2025-03-01" },
      { row: 4, name: "Nair wedding", event_date: "2025-04-01" },
    ];
    fakeApi({ [CALL]: { imported: 1, skipped, events: [imported] } });
    renderInWorkspace(<ImportScreen />);
    await importFile();
    const words = await screen.findByText("2 events were already here, so they were left alone");
    await userEvent.click(words);
    expect(screen.getByText("Rao wedding").closest("li")).toHaveTextContent("Row 3Rao wedding1 Mar 2025");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not call a file with nothing new a failure", async () => {
    const skipped = [{ row: 2, name: "Rao wedding", event_date: "2025-03-01" }];
    fakeApi({ [CALL]: { imported: 0, skipped, events: [] } });
    renderInWorkspace(<ImportScreen />);
    await importFile();
    expect(await screen.findByRole("heading", { name: "Nothing new to import" })).toBeVisible();
    expect(screen.getByText("1 event was already here, so it was left alone")).toBeVisible();
    expect(screen.getByText("Rao wedding")).toBeVisible();
  });

  it("lists every problem by row and column, and takes a corrected file at once", async () => {
    const details = [
      { row: 2, column: "event_date", message: "Enter a real date." },
      { row: 2, column: "guest_count", message: "Guest count must be a whole number." },
      { row: 7, column: "row", message: "This row has more values than there are columns." },
    ];
    let answer: unknown = refuse(422, "invalid_csv", "Nothing was imported. Fix the problems listed.", details);
    fakeApi({ [CALL]: () => (typeof answer === "function" ? answer() : answer) });
    renderInWorkspace(<ImportScreen />);
    await importFile();
    expect(await screen.findByRole("heading", { name: "Nothing was imported" })).toHaveFocus();
    const second = screen.getByText("Row 2").closest("li")!;
    expect(within(second).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "event_dateEnter a real date.",
      "guest_countGuest count must be a whole number.",
    ]);
    expect(within(screen.getByText("Row 7").closest("li")!).getByRole("listitem")).toHaveTextContent(/^This row has more/);
    expect(screen.getByRole("button", { name: "Choose corrected file" })).toBeVisible();

    answer = { imported: 1, skipped: [], events: [imported] };
    await importFile();
    expect(await screen.findByRole("heading", { name: "1 event imported" })).toBeVisible();
  });

  it.each([
    [413, "request_too_large", "Request body too large"],
    [413, "file_too_large", "The file is larger"],
  ])("explains a refused size (%s %s) in plain words", async (status, code, message) => {
    fakeApi({ [CALL]: refuse(status, code, message) });
    renderInWorkspace(<ImportScreen />);
    await importFile();
    expect(await screen.findByRole("alert")).toHaveTextContent("This file is over 1 MB. Split it into smaller files");
  });

  it("does not claim that nothing was saved when no answer came, and keeps the file", async () => {
    let answer: unknown = refuse(0, "timeout", "The server took too long to answer.");
    fakeApi({ [CALL]: () => (typeof answer === "function" ? answer() : answer) });
    renderInWorkspace(<ImportScreen />);
    await importFile();
    expect(await screen.findByRole("heading", { name: "The import did not finish" })).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(/will not be added twice/);
    answer = { imported: 1, skipped: [], events: [imported] };
    await press("Try again");
    expect(await screen.findByRole("heading", { name: "1 event imported" })).toBeVisible();
  });

  it("refuses a workbook and a large file without sending them", async () => {
    const api = fakeApi({});
    renderInWorkspace(<ImportScreen />);
    await choose(csv("past.xlsx"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Save it as CSV first");
    await choose(csv("big.csv", "x".repeat(1024 * 1024 + 1)));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This file is over 1 MB"));
    expect(screen.queryByRole("button", { name: "Import events" })).not.toBeInTheDocument();
    expect(api.sent(CALL)).toEqual([]);
  });

  it("asks for the file again when it was changed after being chosen", async () => {
    const api = fakeApi({});
    renderInWorkspace(<ImportScreen />);
    const file = csv();
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(new DOMException("changed", "NotReadableError"));
    await choose(file);
    await press("Import events");
    expect(await screen.findByRole("alert")).toHaveTextContent("The file has changed since you chose it.");
    expect(api.sent(CALL)).toEqual([]);
  });
});

describe("problemsByRow", () => {
  it("has nothing to list for other errors", () => {
    expect(problemsByRow(new ApiError(413, "file_too_large", "Too large"))).toEqual([]);
    expect(problemsByRow(new Error("odd"))).toEqual([]);
  });
});
