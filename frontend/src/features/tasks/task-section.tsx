"use client";

import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useToday } from "@/lib/use-today";
import { TaskLine } from "./task-line";
import { useTasks } from "./task-queries";

interface TaskSectionProps {
  eventId: string;
  eventDate: string;
  /** Completed or cancelled: the tasks are shown as they were left. */
  closed: boolean;
}

export function TaskSection({ eventId, eventDate, closed }: TaskSectionProps) {
  const today = useToday();
  const { data: tasks, error, refetch, isFetching } = useTasks(eventId);

  // An imported past event never had tasks, so there is nothing to say about them.
  if (closed && tasks?.length === 0) return null;
  return (
    <section aria-labelledby="tasks">
      <h2 id="tasks">Tasks</h2>
      {tasks ? (
        <TaskLine
          eventId={eventId}
          eventDate={eventDate}
          tasks={tasks}
          today={closed ? null : today}
        />
      ) : error && !isRedirecting(error) ? (
        <div role="alert" className="mt-4 border-t-2 border-ink pt-4">
          <p className="mb-3">The tasks did not load. {messageFor(error)}</p>
          <Button busy={isFetching && "Loading"} onClick={() => refetch()}>Try again</Button>
        </div>
      ) : (
        <div className="mt-4"><LoadingLines label="Loading tasks" rows={4} /></div>
      )}
    </section>
  );
}
