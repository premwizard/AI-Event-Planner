/** Puts an event's tasks in the order they are worked through, on a line that ends at the event. */

import { daysUntil } from "@/lib/dates";
import { ACTIVE_STAGES } from "@/lib/event-names";
import type { Schemas } from "@/lib/api";

export type Task = Schemas["TaskOut"];

/** Longer lists start folded, so that late and next tasks stay close to the top. */
export const LONG_LIST = 15;

export type Entry =
  | { kind: "today" }
  | {
      kind: "task";
      task: Task;
      /** Days past the deadline. 0 when the task is not late. */
      daysLate: number;
      /** The line is solid behind today and dotted ahead. */
      behind: boolean;
      /** The first undated task of a stage names the stage, where others show their date. */
      opensStage: boolean;
    };

/** By deadline, then undated ones by stage. Ties keep the API's order, which is oldest first. */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.due_date && b.due_date) return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0;
    if (a.due_date) return -1;
    if (b.due_date) return 1;
    return ACTIVE_STAGES.indexOf(a.stage) - ACTIVE_STAGES.indexOf(b.stage);
  });
}

export function daysLate(task: Task, today: string | null): number {
  if (!today || task.done || !task.due_date) return 0;
  return Math.max(0, -daysUntil(task.due_date, today));
}

interface FoldOptions {
  today: string | null;
  /** Tasks already done when the list opened. One ticked just now must not vanish. */
  doneAtStart: ReadonlySet<string>;
  showDone: boolean;
  showLater: boolean;
}

export interface FoldedTasks {
  shown: Task[];
  /** How many tasks each fold holds, whether it is open or not. 0 means there is no fold. */
  done: number;
  later: number;
}

/** Takes sorted tasks. Late tasks are never folded away. */
export function foldTasks(tasks: Task[], options: FoldOptions): FoldedTasks {
  const { today, doneAtStart, showDone, showLater } = options;
  const long = tasks.length > LONG_LIST;
  const isOldDone = (task: Task) => long && task.done && doneAtStart.has(task.id);
  const current = tasks.filter((task) => !isOldDone(task));

  let room = LONG_LIST;
  const later = new Set(current.filter((task) => daysLate(task, today) === 0 && room-- <= 0));
  return {
    shown: tasks.filter((task) => (showDone || !isOldDone(task)) && (showLater || !later.has(task))),
    done: tasks.length - current.length,
    later: later.size,
  };
}

export interface RunUp {
  before: Entry[];
  after: Entry[];
}

/**
 * Splits sorted tasks at the event day, and marks today among them. Undated tasks belong to
 * whatever is still ahead. `today` is null for a closed event, which has nothing ahead.
 */
export function runUp(tasks: Task[], eventDate: string, today: string | null): RunUp {
  const before: Entry[] = [];
  const after: Entry[] = [];
  const eventPassed = today !== null && eventDate < today;
  let lastStage: string | null = null;

  const isBehind = (task: Task) => !today || (task.due_date !== null && task.due_date < today);
  const side = (task: Task) => {
    if (task.due_date) return task.due_date <= eventDate ? before : after;
    return eventPassed ? after : before;
  };
  const markToday = () => (eventPassed ? after : before).push({ kind: "today" });

  let marked = today === null;
  for (const task of tasks) {
    const behind = isBehind(task);
    if (!marked && !behind) {
      markToday();
      marked = true;
    }
    const opensStage = !task.due_date && task.stage !== lastStage;
    if (!task.due_date) lastStage = task.stage;
    side(task).push({ kind: "task", task, daysLate: daysLate(task, today), behind, opensStage });
  }
  if (!marked) markToday();
  return { before, after };
}
