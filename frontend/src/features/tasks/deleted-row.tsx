"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { failureText } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { lineLook } from "./line";
import type { Task } from "./task-list";
import { useRestoreTask } from "./task-queries";

interface DeletedRowProps {
  task: Task;
  behind: boolean;
  onRestored: (task: Task) => void;
}

/** Holds the task's place, without a time limit, until the planner moves on. */
export function DeletedRow({ task, behind, onRestored }: DeletedRowProps) {
  const restore = useRestoreTask(task.event_id);
  const undo = useRef<HTMLButtonElement>(null);
  // The Delete button that was pressed is gone.
  useEffect(() => undo.current?.focus(), []);

  return (
    <li className={lineLook(behind)}>
      <div className="col-start-2 pl-9">
        <div className="flex min-h-12 items-center gap-4">
          <span role="status" className="min-w-0 truncate text-pencil">Deleted {task.title}</span>
          <Button
            ref={undo}
            look="plain"
            busy={restore.isPending && "Undoing"}
            onClick={() => restore.mutate(task, { onSuccess: onRestored })}
          >
            Undo
          </Button>
        </div>
        {restore.isError && !isRedirecting(restore.error) && (
          <p role="alert" className="pb-2 font-bold text-late">{failureText("Not restored.", restore.error)}</p>
        )}
      </div>
    </li>
  );
}
