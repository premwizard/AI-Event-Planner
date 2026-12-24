import { QueryClientProvider } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountForm } from "@/features/account/account-form";
import { CompletionForm } from "@/features/event-workspace/completion-form";
import { EventForm } from "@/features/events/event-form";
import { PastEventForm } from "@/features/past-events/past-event-form";
import { SettingsForm } from "@/features/settings/settings-form";
import { AddTask } from "@/features/tasks/add-task";
import { TaskEditor } from "@/features/tasks/task-editor";
import { apiFetch } from "@/lib/api";
import { createQueryClient } from "@/lib/query";
import { SessionProvider } from "@/lib/session";
import { WorkspaceContext, type Workspace } from "@/lib/workspace";
import { eventWith, taskWith } from "../helpers/event-fakes";
import { fakeLogin, loginReply, workspace } from "../helpers/fakes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const none = () => {};
const box = document.createElement("div");
let root: Root | undefined;

function app(children: ReactNode) {
  const client = createQueryClient({ onLoginRequired: none, onWorkspaceRequired: none });
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <WorkspaceContext value={workspace as Workspace}>{children}</WorkspaceContext>
      </SessionProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  fakeLogin(null);
  vi.mocked(apiFetch).mockReset().mockResolvedValue(loginReply);
  document.body.append(box);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  box.remove();
});

it.each([
  ["sign in", <AccountForm key="" mode="sign-in" />],
  ["create account", <AccountForm key="" mode="sign-up" />],
  ["event", <EventForm key="" submitLabel="Save" onSubmit={none} />],
  ["settings", <SettingsForm key="" />],
  ["completion", <CompletionForm key="" event={eventWith()} price={undefined} quote={null} onClose={none} onCompleted={none} />],
  ["past event", <PastEventForm key="" onSubmit={none} error={null} busy={false} submitLabel="Save" otherAction={null} />],
  ["new task", <AddTask key="" eventId="e1" onAdded={none} />],
  ["task", <TaskEditor key="" task={taskWith("t")} onSaved={none} onClose={none} onDeleted={none} />],
])("the served %s form cannot put its fields in an address", (_name, form) => {
  // Only the HTML, as the browser has it before any script has run.
  box.innerHTML = renderToString(app(form));
  const served = box.querySelector("form")!;
  // For anything that sends the form without its button, such as a password manager.
  expect(served.method).toBe("post");
  // A disabled submit button also stops Enter, so the page stays and nothing typed is lost.
  const submit = served.querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(submit).toBeDisabled();
  expect(submit).not.toHaveAttribute("aria-disabled");
});

it("keeps what was typed before the scripts loaded, and can then send it", async () => {
  const problem = vi.spyOn(console, "error");
  const form = app(<AccountForm mode="sign-in" />);
  box.innerHTML = renderToString(form);
  box.querySelector<HTMLInputElement>("[name=email]")!.value = "ana@example.test";
  box.querySelector<HTMLInputElement>("[name=password]")!.value = "correct horse";

  await act(async () => void (root = hydrateRoot(box, form)));
  const button = screen.getByRole("button", { name: "Sign in" });
  expect(button).toBeEnabled();
  expect(screen.getByLabelText("Password")).toHaveValue("correct horse");
  await userEvent.click(button);
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  expect(vi.mocked(apiFetch).mock.calls[0]?.[1]?.body).toEqual({
    email: "ana@example.test",
    password: "correct horse",
  });
  expect(problem).not.toHaveBeenCalled();
});
