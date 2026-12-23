import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Link from "next/link";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changesFrom, checkDraft, draftFrom, isUnsaved } from "@/features/settings/settings-draft";
import { SettingsForm } from "@/features/settings/settings-form";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { WorkspaceContext, type Workspace } from "@/lib/workspace";
import { fakeLogin, renderApp, workspace as saved } from "../helpers/fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const workspace = saved as Workspace;
const reply = vi.mocked(apiFetch);
const box = (name: string) => screen.getByRole("textbox", { name });
const save = () => userEvent.click(screen.getByRole("button", { name: "Save settings" }));

async function retype(name: string, text: string) {
  await userEvent.clear(box(name));
  await userEvent.type(box(name), text);
}

function renderSettings() {
  return renderApp(
    <WorkspaceContext value={workspace}>
      <Link href="/events">Events</Link>
      <SettingsForm />
    </WorkspaceContext>,
  );
}

beforeEach(() => {
  reply.mockReset();
  fakeLogin("ana");
});

describe("settings values", () => {
  const draft = draftFrom(workspace);

  it("sends the kind and value of a charge together, and nothing unchanged", () => {
    const { values } = checkDraft({ ...draft, charges: { ...draft.charges, markup: "25" } });
    expect(changesFrom(workspace, values!)).toEqual({ charge_kind: "markup", charge_value: "25.00" });
  });

  it("writes a fee the way the currency is written, and reads it back unchanged", () => {
    const rupees = { ...workspace, currency: "INR", charge_kind: "flat_fee" as const, charge_value: "145000.00" };
    const filled = draftFrom(rupees);
    expect(filled.charges.flat_fee).toBe("1,45,000");
    expect(isUnsaved(rupees, filled)).toBe(false);
  });

  it("limits percentages the way the API does", () => {
    const markup = { ...draft, charges: { ...draft.charges, markup: "1,000" } };
    expect(checkDraft(markup).problems.charge_value).toBeUndefined();
    const share = { ...draft, charge_kind: "percent_fee" as const, charges: { ...draft.charges, percent_fee: "101" } };
    expect(checkDraft(share).problems.charge_value).toBe("Enter 100 or less");
    expect(checkDraft({ ...draft, client_tax_rate: "" }).problems.client_tax_rate).toBeDefined();
  });
});

describe("SettingsForm", () => {
  it("saves only what changed", async () => {
    reply.mockResolvedValue({ ...workspace, client_tax_rate: "18.00" });
    renderSettings();
    await retype("Client tax", "18");
    await save();
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(reply).toHaveBeenCalledWith("/workspaces/me", {
      method: "PATCH",
      body: { client_tax_rate: "18.00" },
    });
  });

  it("never carries a percentage over into a fee", async () => {
    renderSettings();
    expect(box("Markup, percent")).toHaveValue("20");
    await userEvent.click(screen.getByRole("radio", { name: /Flat fee/ }));
    expect(box("Flat fee")).toHaveValue("");
    await save();
    expect(box("Flat fee")).toHaveFocus();
    expect(reply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: /Markup/ }));
    expect(box("Markup, percent")).toHaveValue("20");
  });

  it("puts a refusal on its field", async () => {
    const details = [{ field: "body.charge_value", message: "Must be at most 1000" }];
    reply.mockRejectedValue(new ApiError(422, "validation_error", "Not valid", details));
    renderSettings();
    await retype("Markup, percent", "30");
    await save();
    await waitFor(() => expect(box("Markup, percent")).toHaveFocus());
    expect(box("Markup, percent")).toHaveAccessibleDescription("Must be at most 1000");
  });

  it("shows the currency without offering to change it", () => {
    renderSettings();
    expect(screen.getByText(/\(GBP\)/)).toBeVisible();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("asks before a link throws away changes, and only then", async () => {
    const followed = vi.fn((event: Event) => event.preventDefault());
    renderSettings();
    const link = screen.getByRole("link", { name: "Events" });
    link.addEventListener("click", followed);
    await userEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(1);

    await userEvent.type(box("Business name"), " Ltd");
    await userEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(box("Business name")).toHaveValue("Juniper and Vale Ltd");

    await userEvent.click(link);
    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(followed).toHaveBeenCalledTimes(2);
  });

  it("asks before signing out with changes, and before the tab closes", async () => {
    const { auth } = fakeLogin("ana");
    const signOut = vi.spyOn(auth, "signOut").mockResolvedValue({ error: null });
    renderSettings();
    await userEvent.type(box("Business name"), " Ltd");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });
});
