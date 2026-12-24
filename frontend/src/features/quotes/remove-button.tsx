"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { failureText } from "@/lib/api-error";

interface RemoveButtonProps {
  /** Says what goes, when other things on the page can be removed too. */
  label?: ReactNode;
  title: string;
  description: string;
  pending: boolean;
  error: unknown;
  onRemove: () => void;
}

/** Asks once, because the uploaded file goes too and cannot be brought back. */
export function RemoveButton({ label = "Remove", title, description, pending, error, onRemove }: RemoveButtonProps) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button look="plain" className="ml-auto" onClick={() => setAsking(true)}>{label}</Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={title}
        description={description}
        actions={
          <>
            <Button look="go" busy={pending && "Removing"} onClick={onRemove}>Remove</Button>
            <Button look="plain" onClick={() => setAsking(false)}>Keep it</Button>
          </>
        }
      >
        {Boolean(error) && <p role="alert" className="font-bold text-late">{failureText("Not removed.", error)}</p>}
      </Dialog>
    </>
  );
}
