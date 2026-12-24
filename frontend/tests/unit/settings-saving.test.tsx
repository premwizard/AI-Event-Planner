import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsForm } from "@/features/settings/settings-form";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { WorkspaceContext, type Workspace } from "@/lib/workspace";
import { fakeLogin, renderApp, workspace as saved } from "../helpers/fakes";
import { heardOnFocus } from "../helpers/heard";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const workspace = saved as Workspace;
const reply = vi.mocked(apiFetch);
const box = (name: string) => screen.getByRole("textbox", { name });
const save = () => userEvent.click(screen.getByRole("button", { name: "Save settings" }));
const bodies = () => reply.mock.calls.map(([, options]) => options?.body);

async function retype(name: string, text: string) {
  await userEvent.clear(box(name));
  if (text) await userEvent.type(box(name), text);
}

const open = () =>
  renderApp(<WorkspaceContext value={workspace}><SettingsForm /></WorkspaceContext>);

beforeEach(() => {
  reply.mockReset();
  fakeLogin("ana");
});

describe("another tab's changes", () => {
  it("appear after a save and are not undone by the next one", async () => {
    const theirs = {
      ...workspace, business_name: "Juniper", charge_kind: "flat_fee", charge_value: "1500.00",
    };
    reply.mockResolvedValue({ ...theirs, client_tax_rate: "18.00" });
    open();
    await retype("Client tax", "18");
    await save();
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(box("Business name")).toHaveValue("Juniper");
    expect(box("Flat fee")).toHaveValue("1,500");

    await retype("Yearly increase", "5");
    await save();
    await waitFor(() => expect(bodies()).toEqual([{ client_tax_rate: "18.00" }, { yearly_increase: "5.00" }]));
  });

  it("do not replace what is typed while the save is running", async () => {
    let finish: (workspace: unknown) => void = () => {};
    reply.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    open();
    await retype("Client tax", "18");
    await save();
    await userEvent.type(box("Business name"), " Ltd");
    await retype("Markup, percent", "25");
    await act(async () =>
      finish({ ...workspace, client_tax_rate: "18.00", yearly_increase: "3.00", charge_value: "30.00" }),
    );
    await waitFor(() => expect(box("Yearly increase")).toHaveValue("3"));
    expect(box("Business name")).toHaveValue("Juniper and Vale Ltd");
    expect(box("Markup, percent")).toHaveValue("25");
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });
});

it("marks prices that are already loaded as old, because tax is part of them", async () => {
  reply.mockResolvedValue({ ...workspace, client_tax_rate: "18.00" });
  const { client } = open();
  client.setQueryData(["events", "price", "e1"], { total: "100.00" });
  await retype("Client tax", "18");
  await save();
  await screen.findByText("Saved");
  expect(client.getQueryState(["events", "price", "e1"])?.isInvalidated).toBe(true);
});

describe("a field that needs attention", () => {
  it("gets focus with its error already in place", async () => {
    open();
    await retype("Client tax", "");
    const heard = heardOnFocus(box("Client tax"));
    await save();
    expect(box("Client tax")).toHaveFocus();
    expect(heard()).toContain("Enter a percentage, or 0");
  });

  it("does the same for a refusal, and speaks when focus is already there", async () => {
    const details = [{ field: "body.charge_value", message: "Must be at most 1000" }];
    reply.mockImplementation(async () => {
      throw new ApiError(422, "validation_error", "Not valid", details);
    });
    open();
    await retype("Markup, percent", "30");
    const heard = heardOnFocus(box("Markup, percent"));
    await save();
    await waitFor(() => expect(box("Markup, percent")).toHaveFocus());
    expect(heard()).toContain("Must be at most 1000");

    await userEvent.type(box("Markup, percent"), "0{Enter}");
    await waitFor(() =>
      expect(document.querySelector('[aria-live="assertive"]')).toHaveTextContent("Must be at most 1000"),
    );
  });
});
