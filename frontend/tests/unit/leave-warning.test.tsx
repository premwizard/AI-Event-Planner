import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LeaveDialog } from "@/features/settings/leave-dialog";
import { useLeaveWarning } from "@/features/settings/use-leave-warning";

const traverseTo = vi.fn();
let navigation: EventTarget;

beforeEach(() => {
  traverseTo.mockReset();
  navigation = Object.assign(new EventTarget(), { traverseTo });
  Object.assign(window, { navigation });
});
afterEach(() => {
  delete (window as { navigation?: unknown }).navigation;
});

function Page({ unsaved }: { unsaved: boolean }) {
  return <LeaveDialog leaving={useLeaveWarning(unsaved)} description="It will be lost." />;
}

/** Says whether the browser may go on, as it would after the Back button. */
function goBack(navigationType = "traverse"): boolean {
  const event = Object.assign(new Event("navigate", { cancelable: true }), {
    navigationType,
    destination: { key: "previous", sameDocument: true },
  });
  let allowed = true;
  act(() => void (allowed = navigation.dispatchEvent(event)));
  return allowed;
}

it("holds the Back button until the planner decides", async () => {
  render(<Page unsaved />);
  expect(goBack()).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(traverseTo).not.toHaveBeenCalled();

  expect(goBack()).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Leave" }));
  expect(traverseTo).toHaveBeenCalledExactlyOnceWith("previous");
  // The browser announces the confirmed way back too. It must not be asked about again.
  expect(goBack()).toBe(true);
});

it("lets Back through when nothing is unsaved, and does not hold the app's own moves", () => {
  const { rerender } = render(<Page unsaved={false} />);
  expect(goBack()).toBe(true);
  rerender(<Page unsaved />);
  expect(goBack("push")).toBe(true);
});
