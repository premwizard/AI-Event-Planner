/** Puts an event's tasks in the order they are worked through, on a line that ends at the event. */

import { daysUntil } from "@/lib/dates";
import { ACTIVE_STAGES } from "@/lib/event-names";
import type { Schemas } from "@/lib/api";

export type Task = Schemas["TaskOut"];

/** Longer lists start folded, so that late and next tasks stay close to the top. */
export const LONG_LIST = 12;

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

/** Done, with no date to say when it was due. Its place is behind today, not ahead. */
function isFinished(task: Task, doneAtStart: ReadonlySet<string>): boolean {
  return task.done && !task.due_date && doneAtStart.has(task.id);
}

/**
 * Finished work first, then by deadline, then undated tasks by stage. Ties keep the API's order,
 * oldest first. `doneAtStart` holds the tasks already done when the list opened, because one
 * ticked just now must not jump away.
 */
export function sortTasks(tasks: Task[], doneAtStart: ReadonlySet<string>): Task[] {
  const group = (task: Task) => (isFinished(task, doneAtStart) ? 0 : task.due_date ? 1 : 2);
  const compare = (a: Task, b: Task) => {
    if (group(a) !== group(b)) return group(a) - group(b);
    if (a.due_date && b.due_date) return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0;
    return ACTIVE_STAGES.indexOf(a.stage) - ACTIVE_STAGES.indexOf(b.stage);
  };
  return [...tasks].sort(compare);
}

export function daysLate(task: Task, today: string | null): number {
  if (!today || task.done || !task.due_date) return 0;
  return Math.max(0, -daysUntil(task.due_date, today));
}

interface FoldOptions {
  today: string | null;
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
 * Splits sorted tasks at the event day, and marks today among them. Undated tasks still
 * to do belong to whatever is ahead. `today` is null for a closed event, which has nothing ahead.
 */
export function runUp(
  tasks: Task[],
  eventDate: string,
  today: string | null,
  doneAtStart: ReadonlySet<string>,
): RunUp {
  const before: Entry[] = [];
  const after: Entry[] = [];
  const eventPassed = today !== null && eventDate < today;
  let lastStage: string | null = null;

  const isBehind = (task: Task) =>
    !today || isFinished(task, doneAtStart) || (task.due_date !== null && task.due_date < today);
  const side = (task: Task) => {
    if (task.due_date) return task.due_date <= eventDate ? before : after;
    return eventPassed && !isFinished(task, doneAtStart) ? after : before;
  };
  const markToday = () => (eventPassed ? after : before).push({ kind: "today" });

  let marked = today === null;
  for (const task of tasks) {
    const behind = isBehind(task);
    if (!marked && !behind) {
      markToday();
      marked = true;
      // A stage with work on both sides of today is named on both.
      lastStage = null;
    }
    const opensStage = !task.due_date && task.stage !== lastStage;
    if (!task.due_date) lastStage = task.stage;
    side(task).push({ kind: "task", task, daysLate: daysLate(task, today), behind, opensStage });
  }
  if (!marked) markToday();
  return { before, after };
}
