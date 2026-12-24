"use client";

import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/button";
import { messageFor } from "@/lib/api-error";
import { signOut } from "./account-actions";
import { FormError } from "./account-sheet";

/** Signing out sends the planner to sign-in, because SessionGate notices the change. */
export function SignOutButton({ children = "Sign out" }: { children?: string }) {
  const leave = useMutation({ mutationFn: signOut });
  return (
    <div>
      <Button look="plain" busy={leave.isPending && "Signing out"} onClick={() => leave.mutate()}>
        {children}
      </Button>
      {leave.isError && <FormError>{messageFor(leave.error)}</FormError>}
    </div>
  );
}
