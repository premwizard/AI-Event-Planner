"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { DayBlock } from "@/components/day-block";
import { AddTask } from "./add-task";
import { DeletedRow } from "./deleted-row";
import { lineLook, ROW } from "./line";
import { TaskEditor } from "./task-editor";
import { foldTasks, runUp, sortTasks, type Entry, type Task } from "./task-list";
import { ClosedTaskRow, TaskRow } from "./task-row";

interface TaskLineProps {
  eventId: string;
  eventDate: string;
  tasks: Task[];
  /** Null once the event is closed: nothing can change and nothing is late. */
  today: string | null;
}

/** The run-up: every task sits on a line that ends at the event day. */
export function TaskLine({ eventId, eventDate, tasks, today }: TaskLineProps) {
  const [doneAtStart] = useState(() => new Set(tasks.filter((task) => task.done).map((task) => task.id)));
  const [showDone, setShowDone] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<Task | null>(null);
  const [added, setAdded] = useState("");

  // The deleted task can still be in the list for a moment, so it is taken out before it goes in.
  const all = sortTasks(
    deleted ? [...tasks.filter((task) => task.id !== deleted.id), deleted] : tasks,
    doneAtStart,
  );
  const { shown, done, later } = foldTasks(all, { today, doneAtStart, showDone, showLater });
  const { before, after } = runUp(shown, eventDate, today, doneAtStart);
  const eventPassed = today !== null && eventDate < today;

  /** A new or changed task must be seen, even if its place is in the folded part. */
  function showChanged(id: string) {
    setEditingId(null);
    setFocusId(id);
    setShowLater(true);
  }

  function row(entry: Entry): ReactNode {
    if (entry.kind === "today") {
      return (
        <li
          key="today"
          className="my-1 border-b-2 border-ink pb-[3px] font-narrow text-[1.0625rem] leading-[1.2] font-bold"
        >
          Today
        </li>
      );
    }
    const { task, behind } = entry;
    if (today === null) return <ClosedTaskRow key={task.id} entry={entry} />;
    if (task.id === deleted?.id) {
      const restored = (copy: Task) => {
        setDeleted(null);
        showChanged(copy.id);
      };
      return <DeletedRow key={task.id} task={task} behind={behind} onRestored={restored} />;
    }
    if (task.id === editingId) {
      const remove = () => {
        setEditingId(null);
        setDeleted(task);
      };
      const close = () => {
        setEditingId(null);
        setFocusId(task.id);
      };
      return (
        <TaskEditor
          key={task.id}
          task={task}
          onSaved={() => showChanged(task.id)}
          onClose={close}
          onDeleted={remove}
        />
      );
    }
    const edit = () => {
      setDeleted(null);
      setEditingId(task.id);
    };
    return <TaskRow key={task.id} entry={entry} onEdit={edit} focused={task.id === focusId} />;
  }

  const laterFold = later > 0 && (
    <Fold behind={false} open={showLater} onToggle={setShowLater}>
      {showLater ? "Show fewer" : `Show ${later} later`}
    </Fold>
  );
  const add = today !== null && (
    <AddTask
      eventId={eventId}
      onAdded={(task) => {
        setDeleted(null);
        setShowLater(true);
        setAdded(task.title);
      }}
    />
  );

  return (
    <div className="mt-4 border-t-2 border-ink pt-1">
      {done > 0 && (
        <Fold behind open={showDone} onToggle={setShowDone}>
          {showDone ? `Hide ${done} done` : `Show ${done} done`}
        </Fold>
      )}
      {before.length > 0 && <ol>{before.map(row)}</ol>}
      {!eventPassed && laterFold}
      {!eventPassed && add}
      <div className={ROW}>
        <span className="col-start-2 -ml-5">
          <DayBlock day={eventDate} past={today === null || eventPassed} />
        </span>
      </div>
      {after.length > 0 && <ol>{after.map(row)}</ol>}
      {eventPassed && laterFold}
      {eventPassed && add}
      <p role="status" className="sr-only">{added && `Added ${added}`}</p>
    </div>
  );
}

interface FoldProps {
  behind: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}

/** One line that stands in for many. It stays when opened, so focus stays too. */
function Fold({ behind, open, onToggle, children }: FoldProps) {
  return (
    <div className={lineLook(behind)}>
      <div className="col-start-2 pl-9">
        <Button look="plain" className="min-h-12" aria-expanded={open} onClick={() => onToggle(!open)}>
          {children}
        </Button>
      </div>
    </div>
  );
}
