"use client";

import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { apiFetch, type Schemas } from "./api";
import { useSession } from "./session";

export type Workspace = Schemas["WorkspaceOut"];

export function workspaceKey(userId: string | undefined) {
  return ["workspace", userId] as const;
}

/** The signed-in planner's workspace, for screens that must also cope without one. */
export function useWorkspaceQuery() {
  const { session } = useSession();
  const userId = session.status === "signed-in" ? session.userId : undefined;
  return useQuery({
    queryKey: workspaceKey(userId),
    queryFn: ({ signal }) => apiFetch<Workspace>("/workspaces/me", { signal }),
    enabled: userId !== undefined,
  });
}

export const WorkspaceContext = createContext<Workspace | null>(null);

/** The workspace inside WorkspaceGate, where it is always loaded. */
export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace needs a WorkspaceGate above it");
  return workspace;
}
