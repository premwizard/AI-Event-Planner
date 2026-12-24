import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useToday } from "@/lib/use-today";

const Today = () => <p>{useToday()}</p>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59, 30));
});
afterEach(() => vi.useRealTimers());

it("changes at midnight, every night", () => {
  render(<Today />);
  expect(screen.getByText("2026-12-24")).toBeVisible();
  act(() => vi.advanceTimersByTime(31_000));
  expect(screen.getByText("2026-12-25")).toBeVisible();
  act(() => vi.advanceTimersByTime(24 * 60 * 60 * 1000));
  expect(screen.getByText("2026-12-26")).toBeVisible();
});

// Timers stand still while a computer sleeps, so coming back has to check as well.
it.each([
  ["the window gets focus", () => window.dispatchEvent(new Event("focus"))],
  ["the tab is shown", () => document.dispatchEvent(new Event("visibilitychange"))],
])("notices a new day when %s", (_when, comeBack) => {
  render(<Today />);
  vi.setSystemTime(new Date(2026, 11, 27, 9, 0));
  act(() => void comeBack());
  expect(screen.getByText("2026-12-27")).toBeVisible();
});

it("stops its timer with the last screen that uses it", () => {
  const { unmount } = render(<Today />);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
