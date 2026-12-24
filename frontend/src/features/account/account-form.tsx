"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { TextField } from "@/components/text-field";
import { TextLink } from "@/components/text-link";
import { safeReturnPath, SIGN_IN_PATH, withReturn } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { isPreview } from "@/lib/settings";
import { accountProblem, signIn, signUp } from "./account-actions";
import { AccountSheet, FormError } from "./account-sheet";

export type AccountMode = "sign-in" | "sign-up";

const WORDS = {
  "sign-in": { title: "Sign in", button: "Sign in", busy: "Signing in" },
  "sign-up": { title: "Create account", button: "Create account", busy: "Creating account" },
};

interface AccountFormProps {
  mode: AccountMode;
  /** From the address bar, so it is checked again before use. */
  next?: string;
  /** The API refused the login, so an old session in this browser must not skip the form. */
  expired?: boolean;
}

/** One form for both modes, so an email typed in one is still there in the next. */
export function AccountForm({ mode, next, expired = false }: AccountFormProps) {
  const router = useRouter();
  const { session } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [attempt, setAttempt] = useState(0);

  const returnTo = safeReturnPath(next);
  // In a preview everyone counts as signed in, but this screen should still be there to look at.
  const skipForm = session.status === "signed-in" && !expired && !isPreview();
  useEffect(() => {
    if (skipForm) router.replace(returnTo);
  }, [skipForm, returnTo, router]);

  const submit = useMutation({
    mutationFn: () => {
      const credentials = { email: email.trim(), password };
      return mode === "sign-in" ? signIn(credentials) : signUp(credentials);
    },
    // A planner without a workspace is sent on to setup from there.
    onSuccess: () => router.replace(returnTo),
  });

  const emailError = /^\S+@\S+$/.test(email.trim()) ? undefined : "Enter your email address";
  const passwordError = !password ? "Enter a password" : undefined;

  const problem = submit.isError ? accountProblem(submit.error) : null;

  function handleSubmit() {
    if (emailError || passwordError) setAttempt(attempt + 1);
    else submit.mutate();
  }

  function errorAt(field: "email" | "password", missing: string | undefined) {
    if (attempt > 0 && missing) return missing;
    return problem?.field === field ? problem.message : undefined;
  }

  function keepTyped(typed: FormData) {
    setEmail((now) => now || String(typed.get("email") ?? ""));
    setPassword((now) => now || String(typed.get("password") ?? ""));
  }

  function startOver() {
    setAttempt(0);
    submit.reset();
  }

  const linkTo = (target: AccountMode) =>
    withReturn(SIGN_IN_PATH, returnTo, {
      ...(target !== "sign-in" && { mode: target }),
      ...(expired && { expired: "1" }),
    });

  const words = WORDS[mode];
  const other = mode === "sign-in" ? "sign-up" : "sign-in";
  return (
    <AccountSheet title={words.title}>
      <CheckedForm
        attempt={attempt}
        serverError={submit.error}
        onSubmit={handleSubmit}
        onTypedEarly={keepTyped}
      >
        {expired && mode === "sign-in" && <p>Sign in again to carry on where you were.</p>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errorAt("email", emailError)}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errorAt("password", passwordError)}
        />
        {problem && !problem.field && <FormError>{problem.message}</FormError>}
        <Button type="submit" look="go" busy={submit.isPending && words.busy} className="w-full">
          {words.button}
        </Button>
      </CheckedForm>
      <nav aria-label="Account" className="mt-3">
        <TextLink look="plain" href={linkTo(other)} onClick={startOver}>
          {mode === "sign-in" ? "Create account" : "Sign in instead"}
        </TextLink>
      </nav>
    </AccountSheet>
  );
}
