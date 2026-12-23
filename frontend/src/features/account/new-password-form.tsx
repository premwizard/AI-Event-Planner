"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { LoadingLines } from "@/components/loading-lines";
import { TextField } from "@/components/text-field";
import { TextLink } from "@/components/text-link";
import { HOME_PATH, SIGN_IN_PATH } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { accountProblem, savePassword } from "./account-actions";
import { AccountSheet, FormError } from "./account-sheet";

/** The page behind the link in a reset email. Opening a valid link signs the planner in. */
export function NewPasswordForm() {
  const router = useRouter();
  const { session, retry } = useSession();
  const [password, setPassword] = useState("");
  const [attempt, setAttempt] = useState(0);
  const save = useMutation({
    mutationFn: () => savePassword(password),
    onSuccess: () => router.replace(HOME_PATH),
  });

  if (session.status === "loading") {
    return <AccountSheet title="New password"><LoadingLines label="Checking your link" rows={2} /></AccountSheet>;
  }
  if (session.status === "unreachable") {
    return (
      <AccountSheet title="No connection">
        <p role="alert" className="mb-6 text-lead">Your link has not been used yet.</p>
        <Button look="go" onClick={retry}>Try again</Button>
      </AccountSheet>
    );
  }
  // Being signed in is not enough: an unlocked computer must not be a way to take an account.
  // Once saving has worked the link is used up, and the page is about to change.
  if (session.status !== "signed-in" || !(session.recovering || save.isSuccess)) {
    return (
      <AccountSheet title="Link expired">
        <p className="mb-6 text-lead">Each link works once and for a short time.</p>
        <TextLink look="go" href={`${SIGN_IN_PATH}?mode=reset`}>Send a new link</TextLink>
      </AccountSheet>
    );
  }

  const problem = save.isError ? accountProblem(save.error) : null;
  const missing = attempt > 0 && !password ? "Enter a password" : undefined;
  return (
    <AccountSheet title="New password">
      {session.email && <p className="mb-4 break-words">{session.email}</p>}
      <CheckedForm
        attempt={attempt}
        serverError={save.error}
        onSubmit={() => (password ? save.mutate() : setAttempt(attempt + 1))}
      >
        <TextField
          label="New password"
          hideLabel
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={missing ?? (problem?.field === "password" ? problem.message : undefined)}
        />
        {problem && !problem.field && <FormError>{problem.message}</FormError>}
        <Button type="submit" look="go" busy={save.isPending && "Saving"} className="w-full">
          Save password
        </Button>
      </CheckedForm>
    </AccountSheet>
  );
}
