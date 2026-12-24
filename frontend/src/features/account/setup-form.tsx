"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { CheckedForm } from "@/components/checked-form";
import { LoadingLines } from "@/components/loading-lines";
import { PlainHeader } from "@/components/plain-header";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { apiFetch, type Schemas } from "@/lib/api";
import { fieldMessage, hasCode, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { safeReturnPath } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { useWorkspaceQuery, workspaceKey, type Workspace } from "@/lib/workspace";
import { AccountSheet, FormError } from "./account-sheet";
import { currencyOptions } from "./currencies";
import { QuotePreview } from "./quote-preview";
import { SignOutButton } from "./sign-out-button";

/** Asks for the two things nothing can work without. The rest has defaults in settings. */
export function SetupForm({ next }: { next?: string }) {
  const router = useRouter();
  const { session } = useSession();
  const userId = session.status === "signed-in" ? session.userId : undefined;
  const queryClient = useQueryClient();
  const existing = useWorkspaceQuery();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [currencies] = useState(currencyOptions);

  // Remembered, because the question is asked again each time the window regains focus, and the
  // form must not make way for "Loading" while someone is typing in it.
  const [needsSetup, setNeedsSetup] = useState(false);
  if (!needsSetup && hasCode(existing.error, "workspace_required")) setNeedsSetup(true);

  // Covers both a finished setup and an old link to this page. The key holds the new workspace
  // as soon as it is saved, so there is one way forward.
  const done = existing.data !== undefined;
  const returnTo = safeReturnPath(next);
  useEffect(() => {
    if (done) router.replace(returnTo);
  }, [done, returnTo, router]);

  const create = useMutation({
    mutationFn: (body: Schemas["WorkspaceCreate"]) =>
      // The API allows one workspace each, so a second try cannot make another.
      apiFetch<Workspace>("/workspaces", { method: "POST", body, repeatable: true }),
    onSuccess: (workspace) => queryClient.setQueryData(workspaceKey(userId), workspace),
    onError: (error) => {
      // Set up a moment ago in another tab. Loading it moves this page on.
      if (hasCode(error, "workspace_exists")) void existing.refetch();
    },
  });

  const business_name = name.trim();
  const nameMissing = attempt > 0 && !business_name && "Enter your business name";
  const currencyMissing = attempt > 0 && !currency && "Choose a currency";

  function handleSubmit() {
    if (business_name && currency) create.mutate({ business_name, currency });
    else setAttempt(attempt + 1);
  }

  const formError =
    create.isError && !isRedirecting(create.error) && !hasCode(create.error, "workspace_exists")
      ? messageFor(create.error)
      : null;

  const failed = existing.isError && !isRedirecting(existing.error);
  if (done || (!needsSetup && !failed)) {
    return (
      <>
        <PlainHeader name="" />
        <AccountSheet title="Your business"><LoadingLines label="Loading" rows={2} /></AccountSheet>
      </>
    );
  }
  if (!needsSetup) {
    return (
      <>
        <PlainHeader name="" />
        <AccountSheet title="Your business">
          <div role="alert" className="mb-6 text-lead">{messageFor(existing.error)}</div>
          <Button look="go" onClick={() => existing.refetch()}>Try again</Button>
        </AccountSheet>
      </>
    );
  }
  return (
    <>
      {/* The name takes its place in the top bar as it is typed. */}
      <PlainHeader name={name} />
      <AccountSheet title="Your business" aside={<QuotePreview name={name} currency={currency} />}>
        <CheckedForm attempt={attempt} serverError={create.error} onSubmit={handleSubmit}>
          <TextField
            label="Business name"
            name="business_name"
            autoComplete="organization"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={nameMissing || fieldMessage(create.error, "business_name")}
          />
          <SelectField
            label="Currency"
            name="currency"
            options={currencies}
            placeholder="Choose"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            hint="This cannot be changed later."
            error={currencyMissing || fieldMessage(create.error, "currency")}
          />
          {formError && <FormError>{formError}</FormError>}
          <Button type="submit" look="go" busy={create.isPending && "Saving"} className="w-full">
            Open my events
          </Button>
        </CheckedForm>
        <div className="mt-3"><SignOutButton>Use another account</SignOutButton></div>
      </AccountSheet>
    </>
  );
}
