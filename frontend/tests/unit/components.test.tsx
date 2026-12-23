import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/button";
import { DayBlock } from "@/components/day-block";
import { Dialog } from "@/components/dialog";
import { Figure } from "@/components/figure";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";

const pathname = vi.hoisted(() => ({ current: "/events" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

beforeEach(() => {
  pathname.current = "/events";
});

describe("Button", () => {
  it("works from the keyboard and never submits a form by accident", async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn();
    render(<form onSubmit={onSubmit}><Button onClick={onClick}>New event</Button></form>);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "New event" })).toHaveFocus();
    await userEvent.keyboard("{Enter} ");
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps focus while busy, but cannot send twice", async () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const form = (busy: string | false) => (
      <form onSubmit={onSubmit}>
        <input aria-label="Name" />
        <Button type="submit" busy={busy}>Save</Button>
      </form>
    );
    const { rerender } = render(form(false));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    rerender(form("Saving"));

    const button = screen.getByRole("button", { name: "Saving" });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("TextLink", () => {
  it("is a link even when it looks like a button", () => {
    render(<TextLink look="go" href="/events/1/price">Finish the price</TextLink>);
    const link = screen.getByRole("link", { name: "Finish the price" });
    expect(link).toHaveAttribute("href", "/events/1/price");
  });
});

describe("Dialog", () => {
  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Cancel event</Button>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="Cancel this event?"
          description="Its tasks are kept."
          actions={<Button onClick={() => setOpen(false)}>Keep event</Button>}
        />
      </>
    );
  }

  it("is named, holds focus, and gives it back on Escape", async () => {
    render(<Example />);
    const opener = screen.getByRole("button", { name: "Cancel event" });
    await userEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Cancel this event?" });
    expect(dialog).toHaveAccessibleDescription("Its tasks are kept.");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe("Dialog opened by something that never had focus", () => {
  // Safari does not focus a button when it is clicked.
  it("returns to the page content instead of losing its place", async () => {
    const dialog = (open: boolean) => (
      <main id="main" tabIndex={-1}>
        <Dialog open={open} onOpenChange={() => {}} title="Sure?" actions={<Button>Yes</Button>} />
      </main>
    );
    const { rerender } = render(dialog(true));
    expect(await screen.findByRole("dialog")).toBeVisible();
    rerender(dialog(false));
    await waitFor(() => expect(document.getElementById("main")).toHaveFocus());
  });
});

describe("AppHeader", () => {
  it("marks the current page, including the pages below it", () => {
    pathname.current = "/events/42/price";
    render(<AppHeader businessName="Juniper and Vale" />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Juniper and Vale",
      "Events",
      "Past events",
      "Settings",
    ]);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent("Events");
  });

  it("does not leave an unnamed link while the name loads", () => {
    render(<AppHeader />);
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });
});

describe("pieces that show data", () => {
  it("gives a day its machine-readable date", () => {
    render(<DayBlock day="2027-04-17" />);
    expect(screen.getByText("17 Apr")).toHaveAttribute("datetime", "2027-04-17");
  });

  it("says when a figure is an estimate, for those who cannot see the dots", () => {
    const { container, rerender } = render(<Figure value="16872.00" certainty="pencil" />);
    expect(container).toHaveTextContent(/^16,872 estimate$/);
    rerender(<Figure value="16872.00" certainty="ink" />);
    expect(container).toHaveTextContent(/^16,872$/);
  });

  it("announces loading and failures", () => {
    render(
      <>
        <LoadingLines label="Loading events" />
        <Notice alert title="Events did not load">Nothing has been lost.</Notice>
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading events");
    expect(screen.getByRole("alert")).toHaveTextContent("Events did not load");
  });
});
