"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { fieldMessage, messageFor } from "@/lib/api-error";
import { ACTIVE_STAGES, STAGE_NAMES, type Stage } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { dateProblem, TITLE_LIMIT } from "./task-input";
import type { Task } from "./task-list";
import { useDeleteTask, useSaveTask, type TaskChanges } from "./task-queries";

const STAGE_OPTIONS = ACTIVE_STAGES.map((stage) => ({ value: stage, label: STAGE_NAMES[stage] }));

interface TaskEditorProps {
  task: Task;
  onSaved: () => void;
  onClose: () => void;
  onDeleted: () => void;
}

/** Takes the place of the task's row on the line. */
export function TaskEditor({ task, onSaved, onClose, onDeleted }: TaskEditorProps) {
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due_date ?? "");
  const [stage, setStage] = useState<Stage>(task.stage);
  const [problems, setProblems] = useState<{ title?: string; due?: string }>({});
  const save = useSaveTask(task);
  const remove = useDeleteTask(task);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || remove.isPending) return;
    const dueField = event.currentTarget.elements.namedItem("due_date") as HTMLInputElement;
    const titleField = event.currentTarget.elements.namedItem("title") as HTMLInputElement;
    const found = {
      title: title.trim() ? undefined : "Enter what needs doing",
      due: dateProblem(dueField),
    };
    setProblems(found);
    if (found.title) return titleField.focus();
    if (found.due) return dueField.focus();

    const changes: TaskChanges = {};
    if (title.trim() !== task.title) changes.title = title.trim();
    if (due !== (task.due_date ?? "")) changes.due_date = due || null;
    if (stage !== task.stage) changes.stage = stage;
    if (Object.keys(changes).length === 0) return onClose();
    save.mutate(changes, { onSuccess: onSaved });
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") onClose();
  }

  const error = save.error ?? remove.error;
  const titleError = problems.title ?? fieldMessage(save.error, "title");
  const dueError = problems.due ?? fieldMessage(save.error, "due_date");
  const formError = error && !isRedirecting(error) && !titleError && !dueError;

  return (
    <li className="border-y-2 border-ink bg-wash p-4">
      <form noValidate aria-label={`Edit ${task.title}`} onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
        <TextField
          label="Task"
          hideLabel
          name="title"
          autoFocus
          autoComplete="off"
          maxLength={TITLE_LIMIT}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          error={titleError}
        />
        <div className="mt-3 grid grid-cols-2 items-start gap-3">
          <TextField
            label="Due"
            name="due_date"
            type="date"
            value={due}
            onChange={(event) => setDue(event.target.value)}
            error={dueError}
          />
          <SelectField
            label="Stage"
            name="stage"
            options={STAGE_OPTIONS}
            value={stage}
            onChange={(event) => setStage(event.target.value as Stage)}
          />
        </div>
        {formError && <p role="alert" className="mt-3 font-bold text-late">{messageFor(error)}</p>}
        <div className="mt-3 flex items-center gap-4">
          <Button type="submit" busy={save.isPending && "Saving"}>Save</Button>
          <Button look="plain" onClick={onClose}>Close</Button>
          <Button
            look="plain"
            className="ml-auto text-late"
            busy={remove.isPending && "Deleting"}
            onClick={() => remove.mutate(undefined, { onSuccess: onDeleted })}
          >
            Delete
          </Button>
        </div>
      </form>
    </li>
  );
}
