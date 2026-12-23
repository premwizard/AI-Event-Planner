"use client";

import { AuthError } from "@supabase/supabase-js";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { TextField } from "@/components/text-field";
import { TextLink } from "@/components/text-link";
import { safeReturnPath, SIGN_IN_PATH, withReturn } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { accountProblem, requestPasswordReset, signIn, signUp } from "./account-actions";
import { AccountSheet, FormError } from "./account-sheet";
import { CheckEmail } from "./check-email";

export type AccountMode = "sign-in" | "sign-up" | "reset";

const WORDS = {
  "sign-in": { title: "Sign in", button: "Sign in", busy: "Signing in" },
  "sign-up": { title: "Create account", button: "Create account", busy: "Creating account" },
  reset: { title: "Reset password", button: "Email me a link", busy: "Sending" },
};

interface EmailSent {
  mode: AccountMode;
  reason: "sign-up" | "reset";
}

interface AccountFormProps {
  mode: AccountMode;
  /** From the address bar, so it is checked again before use. */
  next?: string;
  /** The API refused the login, so an old session in this browser must not skip the form. */
  expired?: boolean;
}

/** One form for all three modes, so an email typed in one is still there in the next. */
export function AccountForm({ mode, next, expired = false }: AccountFormProps) {
  const router = useRouter();
  const { session } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Tied to the mode it happened in, so moving to another mode shows that mode's form at once.
  const [emailSent, setEmailSent] = useState<EmailSent | null>(null);

  const returnTo = safeReturnPath(next);
  // An expired reset link leads to the reset form, even while someone is signed in.
  const skipForm = session.status === "signed-in" && !expired && mode !== "reset";
  useEffect(() => {
    if (skipForm) router.replace(returnTo);
  }, [skipForm, returnTo, router]);

  const submit = useMutation({
    mutationFn: async () => {
      const credentials = { email: email.trim(), password };
      if (mode === "reset") {
        await requestPasswordReset(credentials.email);
        return "check-email";
      }
      if (mode === "sign-in") await signIn(credentials);
      else if (!(await signUp(credentials))) return "check-email";
      return "signed-in";
    },
    onSuccess: (result) => {
      // A planner without a workspace is sent on to setup from there.
      if (result === "signed-in") router.replace(returnTo);
      else showEmailSent(mode === "reset" ? "reset" : "sign-up");
    },
    onError: (error) => {
      const unconfirmed = error instanceof AuthError && error.code === "email_not_confirmed";
      if (unconfirmed) showEmailSent("sign-up");
    },
  });

  const emailError = /^\S+@\S+$/.test(email.trim()) ? undefined : "Enter your email address";
  const passwordError = mode !== "reset" && !password ? "Enter a password" : undefined;

  const problem = submit.isError ? accountProblem(submit.error) : null;

  function handleSubmit() {
    if (emailError || passwordError) setAttempt(attempt + 1);
    else submit.mutate();
  }

  function errorAt(field: "email" | "password", missing: string | undefined) {
    if (attempt > 0 && missing) return missing;
    return problem?.field === field ? problem.message : undefined;
  }

  function showEmailSent(reason: EmailSent["reason"]) {
    setAttempt(0);
    setEmailSent({ mode, reason });
  }

  function startOver() {
    setAttempt(0);
    setEmailSent(null);
    submit.reset();
  }

  const linkTo = (target: AccountMode) =>
    withReturn(SIGN_IN_PATH, returnTo, {
      ...(target !== "sign-in" && { mode: target }),
      ...(expired && { expired: "1" }),
    });

  if (emailSent?.mode === mode) {
    return (
      <CheckEmail
        email={email.trim()}
        reason={emailSent.reason}
        signInHref={linkTo("sign-in")}
        // From another mode the link itself brings up the form.
        onBack={mode === "sign-in" ? startOver : undefined}
      />
    );
  }

  const words = WORDS[mode];
  return (
    <AccountSheet title={words.title}>
      <CheckedForm attempt={attempt} serverError={submit.error} onSubmit={handleSubmit}>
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
        {mode !== "reset" && (
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={errorAt("password", passwordError)}
          />
        )}
        {problem && !problem.field && <FormError>{problem.message}</FormError>}
        <Button type="submit" look="go" busy={submit.isPending && words.busy} className="w-full">
          {words.button}
        </Button>
      </CheckedForm>
      <nav aria-label="Account" className="mt-3 flex flex-wrap justify-between gap-x-6">
        {mode !== "sign-in" && (
          <TextLink look="plain" href={linkTo("sign-in")} onClick={startOver}>Sign in instead</TextLink>
        )}
        {mode === "sign-in" && (
          <>
            <TextLink look="plain" href={linkTo("sign-up")} onClick={startOver}>Create account</TextLink>
            <TextLink look="plain" href={linkTo("reset")} onClick={startOver}>Forgot password</TextLink>
          </>
        )}
      </nav>
    </AccountSheet>
  );
}
