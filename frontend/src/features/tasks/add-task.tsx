"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { failureText, fieldMessage } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { isRedirecting } from "@/lib/query";
import { lineLook } from "./line";
import { dateProblem, TITLE_LIMIT } from "./task-input";
import type { Task } from "./task-list";
import { useAddTask } from "./task-queries";

interface AddTaskProps {
  eventId: string;
  onAdded: (task: Task) => void;
}

/** One line at the end of the list. The date and the button appear once there is a task. */
export function AddTask({ eventId, onAdded }: AddTaskProps) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [dueError, setDueError] = useState<string>();
  const titleField = useRef<HTMLInputElement>(null);
  const add = useAddTask(eventId);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || add.isPending) return;
    const dueField = event.currentTarget.elements.namedItem("due_date") as HTMLInputElement;
    const problem = dateProblem(dueField);
    setDueError(problem);
    if (problem) return dueField.focus();
    add.mutate(
      { title: title.trim(), due_date: due || null },
      {
        onSuccess: (task) => {
          setTitle("");
          setDue("");
          // Ready for the next one: lists are usually typed in one go.
          titleField.current?.focus();
          onAdded(task);
        },
      },
    );
  }

  const error = fieldMessage(add.error, "title") ?? fieldMessage(add.error, "due_date");
  return (
    <form method="post" noValidate onSubmit={handleSubmit} className={lineLook(false)}>
      <div className="col-start-2 pb-4 pl-9">
        <input
          ref={titleField}
          name="title"
          aria-label="New task"
          placeholder="Add a task"
          autoComplete="off"
          maxLength={TITLE_LIMIT}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="min-h-12 w-full border-b border-edge bg-transparent placeholder:text-pencil placeholder:opacity-100 hover:border-ink"
        />
        {/* Always in the form, so a date survives the task text being cleared and retyped. */}
        <div className={classNames("mt-3 flex items-end gap-3", !title.trim() && "hidden")}>
          <div className="min-w-0 flex-1">
            <TextField
              label="Due"
              name="due_date"
              type="date"
              value={due}
              onChange={(event) => setDue(event.target.value)}
              error={dueError}
            />
          </div>
          <Button type="submit" busy={add.isPending && "Adding"}>Add</Button>
        </div>
        {add.isError && !isRedirecting(add.error) && (
          <p role="alert" className="mt-2 font-bold text-late">
            {error ? `Not added. ${error}` : failureText("Not added.", add.error)}
          </p>
        )}
      </div>
    </form>
  );
}
