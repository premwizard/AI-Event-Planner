"use client";

import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/button";
import { accountMessage, signOut } from "./account-actions";
import { FormError } from "./account-sheet";

/** Signing out sends the planner to sign-in, because SessionGate notices the change. */
export function SignOutButton({ children = "Sign out" }: { children?: string }) {
  const leave = useMutation({ mutationFn: signOut });
  return (
    <div>
      <Button look="plain" busy={leave.isPending && "Signing out"} onClick={() => leave.mutate()}>
        {children}
      </Button>
      {leave.isError && <FormError>{accountMessage(leave.error)}</FormError>}
    </div>
  );
}
