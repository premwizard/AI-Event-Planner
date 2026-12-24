"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { hasCode, mayHaveSaved } from "@/lib/api-error";
import type { Task } from "./task-list";

type TaskPage = Schemas["Page_TaskOut_"];
type NewTask = Schemas["TaskCreate"];
export type TaskChanges = Schemas["TaskUpdate"];

const PAGE_SIZE = 100;

/** Every page, because the run-up line only makes sense as a whole. */
async function fetchTasks(eventId: string, signal: AbortSignal): Promise<Task[]> {
  const tasks: Task[] = [];
  let cursor: string | null = null;
  do {
    const next: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const path = `/events/${eventId}/tasks?limit=${PAGE_SIZE}${next}`;
    const page: TaskPage = await apiFetch<TaskPage>(path, { signal });
    tasks.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return tasks;
}

export function useTasks(eventId: string) {
  return useQuery({
    queryKey: eventKeys.tasks(eventId),
    queryFn: ({ signal }) => fetchTasks(eventId, signal),
  });
}

function changeCache(client: QueryClient, eventId: string, change: (tasks: Task[]) => Task[]) {
  client.setQueryData<Task[]>(eventKeys.tasks(eventId), (tasks) => tasks && change(tasks));
}

function replaceTask(client: QueryClient, eventId: string, id: string, values: Partial<Task>) {
  changeCache(client, eventId, (tasks) =>
    tasks.map((task) => (task.id === id ? { ...task, ...values } : task)),
  );
}

/**
 * A refusal can mean the event was closed or the task deleted in another tab. After a lost reply
 * the planner is asked to check, so the list has to show what was really saved.
 */
function refreshAfterError(client: QueryClient, error: unknown) {
  if (hasCode(error, "event_closed") || hasCode(error, "task_not_found") || mayHaveSaved(error)) {
    void client.invalidateQueries({ queryKey: eventKeys.all });
  }
}

/** The events screen shows the next and late tasks. It is marked old and reloads when opened. */
function refreshOverview(client: QueryClient) {
  void client.invalidateQueries({ queryKey: eventKeys.all, refetchType: "none" });
}

/** Shows the tick at once, and takes it back if it could not be saved. */
export function useTickTask({ id, event_id: eventId }: Task) {
  const client = useQueryClient();
  const mutationKey = ["tick-task", eventId];
  return useMutation({
    mutationKey,
    // One at a time for each task, so the last tick is also the last one saved.
    scope: { id: `tick-${id}` },
    mutationFn: (done: boolean) =>
      apiFetch<Task>(`/tasks/${id}`, { method: "PATCH", body: { done } }),
    onMutate: async (done) => {
      // A list already on its way would undo the tick when it arrives.
      await client.cancelQueries({ queryKey: eventKeys.tasks(eventId) });
      replaceTask(client, eventId, id, { done });
    },
    onError: (error, done) => {
      replaceTask(client, eventId, id, { done: !done });
      refreshAfterError(client, error);
    },
    onSettled: () => {
      // While other ticks are being saved, a fresh list would not include them yet.
      if (client.isMutating({ mutationKey }) > 1) return;
      refreshOverview(client);
      void client.invalidateQueries({ queryKey: eventKeys.tasks(eventId) });
    },
  });
}

export function useSaveTask({ id, event_id: eventId }: Task) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (changes: TaskChanges) =>
      apiFetch<Task>(`/tasks/${id}`, { method: "PATCH", body: changes }),
    onSuccess: (task) => {
      replaceTask(client, eventId, id, task);
      refreshOverview(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}

export function useAddTask(eventId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NewTask) =>
      apiFetch<Task>(`/events/${eventId}/tasks`, { method: "POST", body }),
    onSuccess: (task) => {
      changeCache(client, eventId, (tasks) => [...tasks, task]);
      refreshOverview(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}

/** `onDeleted` runs before the task leaves the list, because its form leaves with it. */
export function useDeleteTask({ id, event_id: eventId }: Task, onDeleted: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(`/tasks/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      onDeleted();
      changeCache(client, eventId, (tasks) => tasks.filter((task) => task.id !== id));
      refreshOverview(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}

/** The API deletes for good, so undoing adds the same task again. */
export function useRestoreTask(eventId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ title, stage, due_date, done }: Task) => {
      const body: NewTask = { title, stage, due_date };
      const task = await apiFetch<Task>(`/events/${eventId}/tasks`, { method: "POST", body });
      if (!done) return task;
      const tick = { method: "PATCH", body: { done } } as const;
      // Once added, a failed tick must not look like a failed undo, or trying again would add two.
      return apiFetch<Task>(`/tasks/${task.id}`, tick).catch(() => task);
    },
    onSuccess: (task) => {
      changeCache(client, eventId, (tasks) => [...tasks, task]);
      refreshOverview(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}
