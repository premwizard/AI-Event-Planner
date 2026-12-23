"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useWorkspaceQuery, WorkspaceContext } from "@/lib/workspace";
import { SessionGate } from "./session-gate";

/** Wraps every page that needs a signed-in planner with a workspace. */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      <LoadedWorkspace>{children}</LoadedWorkspace>
    </SessionGate>
  );
}

function LoadedWorkspace({ children }: { children: ReactNode }) {
  const { data, error, refetch } = useWorkspaceQuery();

  // Checked before the error, so a failed refresh never hides a page that is in use.
  if (data) return <WorkspaceContext value={data}>{children}</WorkspaceContext>;
  if (error && !isRedirecting(error)) {
    return (
      <div className="py-s7">
        <Notice
          alert
          level={1}
          title="Your events did not load"
          actions={<Button look="go" onClick={() => refetch()}>Try again</Button>}
        >
          <p>Nothing has been lost. {messageFor(error)}</p>
        </Notice>
      </div>
    );
  }
  return (
    <div className="py-s7">
      <LoadingLines label="Loading" />
    </div>
  );
}
