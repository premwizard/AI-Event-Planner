"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { TextField } from "@/components/text-field";
import { SignOutButton } from "@/features/account/sign-out-button";
import { apiFetch } from "@/lib/api";
import { fieldMessage, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { useSession } from "@/lib/session";
import { useWorkspace, workspaceKey, type Workspace } from "@/lib/workspace";
import { ChargePicker } from "./charge-picker";
import { PercentRow } from "./percent-row";
import {
  BUSINESS_NAME_LIMIT,
  changesFrom,
  checkDraft,
  draftFrom,
  isUnsaved,
  SETTINGS_FIELDS,
  type SettingsChanges,
  type SettingsDraft,
  type SettingsField,
} from "./settings-draft";
import { LEAVES_PAGE, useLeaveWarning } from "./use-leave-warning";

export function SettingsForm() {
  const { session } = useSession();
  const userId = session.status === "signed-in" ? session.userId : undefined;
  const queryClient = useQueryClient();
  // What the form was filled from. A refresh in the background must not count as an edit.
  const [saved, setSaved] = useState(useWorkspace());
  const [draft, setDraft] = useState(() => draftFrom(saved));
  const [checked, setChecked] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const save = useMutation({
    mutationFn: (body: SettingsChanges) =>
      apiFetch<Workspace>("/workspaces/me", { method: "PATCH", body }),
    onSuccess: (workspace) => {
      queryClient.setQueryData(workspaceKey(userId), workspace);
      // The yearly increase and tax are part of every price that is already loaded.
      void queryClient.invalidateQueries();
      setSaved(workspace);
      setJustSaved(true);
    },
  });

  const { values, problems } = checkDraft(draft);
  const unsaved = isUnsaved(saved, draft);
  const leaving = useLeaveWarning(unsaved);

  function problemWith(field: SettingsField): string | undefined {
    return (checked ? problems[field] : undefined) ?? fieldMessage(save.error, field);
  }

  function change(next: Partial<SettingsDraft>) {
    setDraft((current) => ({ ...current, ...next }));
    setJustSaved(false);
    // The refusal was about the old values.
    if (save.isError) save.reset();
  }

  function focusField(field: SettingsField | undefined) {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  }

  useEffect(() => {
    focusField(SETTINGS_FIELDS.find((field) => fieldMessage(save.error, field)));
  }, [save.error]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!values) return focusField(SETTINGS_FIELDS.find((field) => problems[field]));
    if (unsaved) save.mutate(changesFrom(saved, values));
    else setJustSaved(true);
  }

  const onAField = SETTINGS_FIELDS.some((field) => fieldMessage(save.error, field));
  const currencyName = new Intl.DisplayNames("en", { type: "currency" }).of(saved.currency);

  return (
    <div className="max-w-[560px]">
      <form ref={form} noValidate onSubmit={handleSubmit}>
        <TextField
          label="Business name"
          name="business_name"
          autoComplete="organization"
          maxLength={BUSINESS_NAME_LIMIT}
          value={draft.business_name}
          onChange={(event) => change({ business_name: event.target.value })}
          error={problemWith("business_name")}
        />
        <dl className="mt-4 mb-s6">
          <dt className="font-bold">Currency</dt>
          <dd>{currencyName} ({saved.currency}). This cannot be changed.</dd>
        </dl>

        <ChargePicker
          kind={draft.charge_kind}
          values={draft.charges}
          onKindChange={(charge_kind) => change({ charge_kind })}
          onValueChange={(text) => change({ charges: { ...draft.charges, [draft.charge_kind]: text } })}
          error={problemWith("charge_value")}
        />

        <div className="mt-s6 border-t-2 border-ink">
          <PercentRow
            label="Yearly increase"
            hint="Raises past costs for each year since"
            name="yearly_increase"
            value={draft.yearly_increase}
            onChange={(text) => change({ yearly_increase: text })}
            error={problemWith("yearly_increase")}
          />
          <PercentRow
            label="Client tax"
            hint="Added to what the client pays"
            name="client_tax_rate"
            value={draft.client_tax_rate}
            onChange={(text) => change({ client_tax_rate: text })}
            error={problemWith("client_tax_rate")}
          />
        </div>

        {save.isError && !onAField && !isRedirecting(save.error) && (
          <p role="alert" className="mt-4 font-bold text-late">{messageFor(save.error)}</p>
        )}
        <div className="mt-6 flex items-center gap-4">
          <Button type="submit" look="go" busy={save.isPending && "Saving"}>Save settings</Button>
          <p role="status">{justSaved && !unsaved && "Saved"}</p>
        </div>
      </form>

      <div {...LEAVES_PAGE} className="mt-s6 border-t border-rule pt-3">
        <SignOutButton />
      </div>

      <Dialog
        open={leaving.asking}
        onOpenChange={(open) => !open && leaving.stay()}
        title="Leave without saving?"
        description="Your changes to settings will be lost."
        actions={
          <>
            <Button look="go" onClick={leaving.stay}>Keep editing</Button>
            <Button look="plain" onClick={leaving.confirm}>Leave</Button>
          </>
        }
      />
    </div>
  );
}
