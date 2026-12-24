import { focusManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SetupForm } from "@/features/account/setup-form";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { fakeLogin, noWorkspace, renderApp, workspace } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

type Reply = () => Promise<unknown>;

function answer({ load, create }: { load: Reply; create?: Reply }) {
  vi.mocked(apiFetch)
    .mockReset()
    .mockImplementation(((_path, options) =>
      options?.method === "POST" ? create?.() : load()) as typeof apiFetch);
}
const missing: Reply = () => Promise.reject(noWorkspace());

async function fillIn() {
  await userEvent.type(await screen.findByRole("textbox", { name: "Business name" }), " Juniper ");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Currency" }), "INR");
  await userEvent.click(screen.getByRole("button", { name: "Open my events" }));
}

beforeEach(() => {
  router.replace.mockReset();
  fakeLogin("ana");
});

describe("SetupForm", () => {
  it("creates the workspace and moves on", async () => {
    answer({ load: missing, create: () => Promise.resolve(workspace) });
    renderApp(<SetupForm next="/settings" />);
    await fillIn();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/settings"));
    expect(apiFetch).toHaveBeenCalledWith("/workspaces", {
      method: "POST",
      body: { business_name: "Juniper", currency: "INR" },
      repeatable: true,
    });
  });

  it("asks for what is missing and never picks a currency by itself", async () => {
    answer({ load: missing });
    renderApp(<SetupForm />);
    await userEvent.type(await screen.findByRole("textbox", { name: "Business name" }), "Juniper");
    await userEvent.click(screen.getByRole("button", { name: "Open my events" }));
    const currency = screen.getByRole("combobox", { name: "Currency" });
    await waitFor(() => expect(currency).toHaveFocus());
    expect(currency).toHaveAccessibleDescription(/Choose a currency/);
  });

  it("shows a refusal and keeps the answers", async () => {
    const details = [{ field: "body.business_name", message: "Too long" }];
    const refused = new ApiError(422, "validation_error", "Some values are not valid", details);
    answer({ load: missing, create: () => Promise.reject(refused) });
    renderApp(<SetupForm />);
    await fillIn();
    expect(await screen.findByText("Some values are not valid")).toBeVisible();
    const name = screen.getByRole("textbox", { name: "Business name" });
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription("Too long");
    expect(name).toHaveValue(" Juniper ");
  });

  it("keeps the form and the cursor when the window is left and returned to", async () => {
    answer({ load: missing });
    renderApp(<SetupForm />);
    const name = await screen.findByRole("textbox", { name: "Business name" });
    await userEvent.type(name, "Juniper");

    let finish = () => {};
    answer({ load: () => new Promise((_resolve, reject) => (finish = () => reject(noWorkspace()))) });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(name).toHaveFocus();
    await act(async () => finish());
    expect(name).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(name).toHaveValue("Juniper");
    focusManager.setFocused(undefined);
  });

  it("offers another try when the first answer never came", async () => {
    const lost = new ApiError(500, "server_error", "The server had a problem.");
    answer({ load: () => Promise.reject(lost) });
    renderApp(<SetupForm />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem.");
    answer({ load: missing });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("textbox", { name: "Business name" })).toBeVisible();
  });

  it("moves on when another tab finished the setup first", async () => {
    let load = missing;
    answer({
      load: () => load(),
      create: () => {
        load = () => Promise.resolve(workspace);
        return Promise.reject(new ApiError(409, "workspace_exists", "You already have one"));
      },
    });
    renderApp(<SetupForm />);
    await fillIn();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
  });

  it("sends a planner who is already set up away", async () => {
    answer({ load: () => Promise.resolve(workspace) });
    renderApp(<SetupForm next="/settings" />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/settings"));
  });
});
