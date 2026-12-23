import { describe, expect, it } from "vitest";
import { daysLate, foldTasks, LONG_LIST, runUp, sortTasks, type Task } from "@/features/tasks/task-list";

const TODAY = "2026-12-24";
const EVENT = "2027-04-17";

function task(id: string, changes: Partial<Task> = {}): Task {
  return {
    id, event_id: "e1", stage: "inquiry", title: id, due_date: null, done: false,
    created_at: "2026-12-01T00:00:00Z", ...changes,
  };
}
const none = new Set<string>();
const words = (entries: ReturnType<typeof runUp>["before"]) =>
  entries.map((entry) => (entry.kind === "today" ? "TODAY" : entry.task.id));

describe("sortTasks", () => {
  it("puts deadlines first, then undated tasks by stage, keeping ties in order", () => {
    const sorted = sortTasks([
      task("week", { stage: "event_week" }),
      task("ask"),
      task("second", { due_date: "2027-01-05" }),
      task("menu", { stage: "planning" }),
      task("also-ask"),
      task("first", { due_date: "2026-12-28", stage: "planning" }),
    ], none);
    expect(sorted.map((item) => item.id)).toEqual(["first", "second", "ask", "also-ask", "menu", "week"]);
  });
});

describe("daysLate", () => {
  it("counts only open tasks whose day is over", () => {
    expect(daysLate(task("a", { due_date: "2026-12-22" }), TODAY)).toBe(2);
    expect(daysLate(task("a", { due_date: TODAY }), TODAY)).toBe(0);
    expect(daysLate(task("a", { due_date: "2026-12-22", done: true }), TODAY)).toBe(0);
    expect(daysLate(task("a", { due_date: "2026-12-22" }), null)).toBe(0);
  });
});

describe("runUp", () => {
  it("marks today between what was due and what is ahead", () => {
    const { before, after } = runUp(
      [task("old", { due_date: "2026-12-22" }), task("now", { due_date: TODAY }), task("any")],
      EVENT,
      TODAY,
      none,
    );
    expect(words(before)).toEqual(["old", "TODAY", "now", "any"]);
    expect(after).toEqual([]);
  });

  it("marks today last when every deadline has passed", () => {
    const { before } = runUp([task("old", { due_date: "2026-12-22" })], EVENT, TODAY, none);
    expect(words(before)).toEqual(["old", "TODAY"]);
  });

  it("puts work due after the event behind the event day", () => {
    const { before, after } = runUp([task("invoice", { due_date: "2027-04-20" })], EVENT, TODAY, none);
    expect(words(before)).toEqual(["TODAY"]);
    expect(words(after)).toEqual(["invoice"]);
  });

  it("moves today and undated work past an event day that is over", () => {
    const { before, after } = runUp(
      [task("done", { due_date: "2026-12-10" }), task("late", { due_date: "2026-12-22" }), task("any")],
      "2026-12-20",
      TODAY,
      none,
    );
    expect(words(before)).toEqual(["done"]);
    expect(words(after)).toEqual(["late", "TODAY", "any"]);
  });

  it("names a stage once, on its first undated task", () => {
    const { before } = runUp(
      [task("dated", { due_date: "2027-01-05" }), task("a"), task("b"), task("c", { stage: "quoted" })],
      EVENT,
      TODAY,
      none,
    );
    const opening = before.filter((entry) => entry.kind === "task" && entry.opensStage);
    expect(words(opening)).toEqual(["a", "c"]);
  });

  it("keeps finished undated work behind today, but not a task ticked just now", () => {
    const tasks = [task("asked", { done: true }), task("ticked", { done: true }), task("open")];
    const old = new Set(["asked"]);
    const { before } = runUp(sortTasks(tasks, old), EVENT, TODAY, old);
    expect(words(before)).toEqual(["asked", "TODAY", "ticked", "open"]);
    // Work of the same stage lies on both sides, so both sides are named.
    expect(before.map((entry) => entry.kind === "task" && entry.opensStage)).toEqual([true, false, true, false]);
  });

  it("has no today on a closed event", () => {
    const { before } = runUp([task("a", { due_date: "2026-12-22" }), task("b")], EVENT, null, none);
    expect(words(before)).toEqual(["a", "b"]);
  });
});

describe("foldTasks", () => {
  const closed = { today: TODAY, showDone: false, showLater: false };

  it("leaves a normal list alone", () => {
    const tasks = [task("a", { done: true }), task("b")];
    const folded = foldTasks(tasks, { ...closed, doneAtStart: new Set(["a"]) });
    expect(folded).toEqual({ shown: tasks, done: 0, later: 0 });
  });

  it("hides old done tasks and far ones, but never a late one or one ticked just now", () => {
    const late = Array.from({ length: 18 }, (_, n) => task(`late${n}`, { due_date: "2026-12-20" }));
    const open = Array.from({ length: 20 }, (_, n) => task(`open${n}`, { done: n === 0 }));
    const tasks = [task("old", { done: true }), ...late, ...open];
    const folded = foldTasks(tasks, { ...closed, doneAtStart: new Set(["old"]) });
    expect(folded.done).toBe(1);
    expect(folded.later).toBe(20 - LONG_LIST);
    expect(folded.shown.slice(0, 19).map((item) => item.id)).toEqual([
      ...late.map((item) => item.id),
      "open0",
    ]);
    const opened = foldTasks(tasks, {
      ...closed, doneAtStart: new Set(["old"]), showDone: true, showLater: true,
    });
    expect(opened.shown).toHaveLength(tasks.length);
  });
});
