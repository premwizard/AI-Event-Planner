"use client";

import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import type { useLeaveWarning } from "./use-leave-warning";

interface LeaveDialogProps {
  leaving: ReturnType<typeof useLeaveWarning>;
  /** What will be lost. */
  description: string;
}

/** The question useLeaveWarning waits for. */
export function LeaveDialog({ leaving, description }: LeaveDialogProps) {
  return (
    <Dialog
      open={leaving.asking}
      onOpenChange={(open) => !open && leaving.stay()}
      title="Leave without saving?"
      description={description}
      actions={
        <>
          <Button look="go" onClick={leaving.stay}>Keep editing</Button>
          <Button look="plain" onClick={leaving.confirm}>Leave</Button>
        </>
      }
    />
  );
}
