import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { checkDraft, draftFrom, type EventDetails } from "@/features/events/event-details";
import { EventForm } from "@/features/events/event-form";
import { ApiError } from "@/lib/api-error";
import { heardOnFocus } from "../helpers/heard";

const details: EventDetails = {
  name: "Mehta wedding",
  client_name: "Asha Mehta",
  event_type: "wedding",
  event_date: "2099-04-17",
  guest_count: 180,
  needed_categories: ["venue", "catering"],
};

const box = (name: string) => screen.getByRole("textbox", { name });
const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

describe("checkDraft", () => {
  const guests = (guest_count: string) => checkDraft({ ...draftFrom(details), guest_count });

  it("reads grouped guest counts and refuses anything that is not a whole number", () => {
    expect(guests("1,200").details?.guest_count).toBe(1200);
    expect(guests("1,00,000").details?.guest_count).toBe(100000);
    for (const text of ["", "0", "-5", "12.5", "about 90", "1,000,001"]) {
      expect(guests(text).problems.guest_count, text).toBeDefined();
    }
  });

  it("refuses years the API does not take", () => {
    const check = (event_date: string) => checkDraft({ ...draftFrom(details), event_date }).problems;
    expect(check("0027-04-17").event_date).toBe("Check the year");
    expect(check("12027-04-17").event_date).toBe("Check the year");
    expect(check("2027-04-17").event_date).toBeUndefined();
  });
});

describe("EventForm", () => {
  it("asks for everything that is missing and goes to the first gap", async () => {
    const onSubmit = vi.fn();
    render(<EventForm submitLabel="Save" onSubmit={onSubmit} />);
    await userEvent.type(box("Event name"), "Mehta wedding");
    await save();
    expect(box("Client name")).toHaveFocus();
    expect(box("Client name")).toHaveAccessibleDescription("Enter who the event is for");
    expect(screen.getByRole("group", { name: "What it needs" })).toHaveAccessibleDescription(
      "Choose at least one",
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends exactly the details the API takes", async () => {
    const onSubmit = vi.fn();
    render(<EventForm submitLabel="Save" onSubmit={onSubmit} />);
    await userEvent.type(box("Event name"), " Mehta wedding ");
    await userEvent.type(box("Client name"), "Asha Mehta");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "Wedding");
    await userEvent.type(screen.getByLabelText("Date"), "2099-04-17");
    await userEvent.type(box("Guests"), "180");
    await userEvent.click(screen.getByRole("checkbox", { name: "Catering" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
    await save();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(details, details);
  });

  it("starts from an existing event", async () => {
    const onSubmit = vi.fn();
    render(<EventForm initial={details} submitLabel="Save" onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
    await save();
    expect(onSubmit).toHaveBeenCalledWith(
      { ...details, needed_categories: ["catering"] },
      { needed_categories: ["catering"] },
    );
  });

  it("names what the planner changed, not what changed elsewhere meanwhile", async () => {
    const onSubmit = vi.fn();
    const props = { submitLabel: "Save", onSubmit };
    const { rerender } = render(<EventForm {...props} initial={details} />);
    await userEvent.type(box("Guests"), "0");
    // Ticked in another order than the form's own, which is not a change.
    await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
    rerender(<EventForm {...props} initial={{ ...details, name: "Renamed in another tab" }} />);
    await save();
    expect(onSubmit.mock.calls[0]?.[1]).toEqual({ guest_count: 1800 });
  });

  it("goes to a field only once its error can be read out", async () => {
    const props = { submitLabel: "Save", onSubmit: vi.fn() };
    const { rerender } = render(<EventForm {...props} initial={{ ...details, name: "" }} />);
    const heard = heardOnFocus(box("Event name"));
    await save();
    expect(heard()).toBe("Enter a name for the event");

    await userEvent.type(box("Event name"), "Mehta");
    const heardGuests = heardOnFocus(box("Guests"));
    const refusal = [{ field: "body.guest_count", message: "Too many guests" }];
    rerender(<EventForm {...props} error={new ApiError(422, "validation_error", "No", refusal)} />);
    expect(heardGuests()).toBe("Too many guests");
  });

  it("speaks when focus is already on the list that has the error", async () => {
    render(<EventForm initial={{ ...details, needed_categories: [] }} submitLabel="Save" onSubmit={vi.fn()} />);
    await save();
    expect(screen.getByRole("checkbox", { name: "Venue" })).toHaveFocus();
    // Enter in a checkbox sends the form.
    await userEvent.keyboard("{Enter}");
    expect(document.querySelector('[aria-live="assertive"]')).toHaveTextContent("Choose at least one");
  });

  it("puts the API's messages on their fields until those are changed", async () => {
    const refusal = new ApiError(422, "validation_error", "Some values are not valid", [
      { field: "body.guest_count", message: "Too many guests" },
      { field: "body.client_name", message: "This needs readable text" },
    ]);
    const props = { initial: details, submitLabel: "Save", onSubmit: vi.fn() };
    const { rerender } = render(<EventForm {...props} />);
    rerender(<EventForm {...props} error={refusal} />);
    expect(box("Client name")).toHaveFocus();
    expect(box("Client name")).toHaveAccessibleDescription("This needs readable text");
    expect(box("Guests")).toHaveAccessibleDescription("Too many guests");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await userEvent.type(box("Client name"), "!");
    expect(box("Client name")).not.toHaveAccessibleDescription();
    expect(box("Guests")).toHaveAccessibleDescription("Too many guests");
  });

  it("shows a failure that belongs to no field and keeps the answers", () => {
    const error = new ApiError(503, "server_busy", "The server is busy. Please try again");
    render(<EventForm initial={details} submitLabel="Save" onSubmit={vi.fn()} error={error} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The server is busy");
    expect(box("Event name")).toHaveValue("Mehta wedding");
  });

  it("points out a day that has passed without refusing it", async () => {
    const onSubmit = vi.fn();
    const past = { ...details, event_date: "2020-01-01" };
    render(<EventForm initial={past} submitLabel="Save" onSubmit={onSubmit} />);
    expect(screen.getByLabelText("Date")).toHaveAccessibleDescription("This day has passed.");
    await save();
    expect(onSubmit).toHaveBeenCalledWith(past, {});
  });
});
