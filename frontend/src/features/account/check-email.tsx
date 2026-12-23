"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { TextLink } from "@/components/text-link";
import { accountMessage, requestPasswordReset, resendConfirmation } from "./account-actions";
import { AccountSheet, FormError } from "./account-sheet";

interface CheckEmailProps {
  email: string;
  reason: "sign-up" | "reset";
  signInHref: string;
  onBack?: () => void;
}

/** Says the same thing whether or not the address has an account. */
export function CheckEmail({ email, reason, signInHref, onBack }: CheckEmailProps) {
  const message = useRef<HTMLDivElement>(null);
  const again = useMutation({
    mutationFn: () => (reason === "reset" ? requestPasswordReset(email) : resendConfirmation(email)),
  });

  // The form that had focus is gone, so focus moves to what replaced it and is read out.
  useEffect(() => message.current?.focus(), []);

  return (
    <AccountSheet title="Check your email">
      <div ref={message} tabIndex={-1} className="space-y-3 text-lead outline-none">
        {reason === "reset" ? (
          <p>
            If <b className="break-words">{email}</b> has an account, a link to choose a new
            password is on its way.
          </p>
        ) : (
          <p>
            Open the link sent to <b className="break-words">{email}</b> to finish. No email? You
            may already have an account.
          </p>
        )}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button busy={again.isPending && "Sending"} onClick={() => again.mutate()}>
          Send it again
        </Button>
        <TextLink look="plain" href={signInHref} onClick={onBack}>
          Sign in
        </TextLink>
      </div>
      <div className="mt-3" aria-live="polite">
        {again.isSuccess && <p>Asked for another email. It can take a few minutes.</p>}
      </div>
      {again.isError && <FormError>{accountMessage(again.error)}</FormError>}
    </AccountSheet>
  );
}
