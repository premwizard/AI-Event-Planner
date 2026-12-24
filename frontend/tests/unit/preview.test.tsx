import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/app/providers";
import { AccountForm } from "@/features/account/account-form";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { apiFetch } from "@/lib/api";
import { useWorkspace } from "@/lib/workspace";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function BusinessName() {
  return <h1>{useWorkspace().business_name}</h1>;
}

const request = vi.fn();
beforeEach(() => {
  localStorage.clear();
  router.replace.mockReset();
  request.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "");
});

describe("the app before it is set up", () => {
  it("shows its screens and says that nothing is saved", async () => {
    render(<Providers><WorkspaceGate><BusinessName /></WorkspaceGate></Providers>);
    expect(await screen.findByRole("heading", { name: "Your business" })).toBeVisible();
    expect(screen.getByText(/^Preview\./)).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("has empty lists, refuses changes and sends nothing", async () => {
    const empty = { items: [], next_cursor: null };
    expect(await apiFetch("/events/overview?today=2027-01-01")).toEqual(empty);
    expect(await apiFetch("/past-events?limit=50")).toEqual(empty);
    await expect(apiFetch("/events", { method: "POST", body: {} })).rejects.toThrow(/preview/);
    expect(request).not.toHaveBeenCalled();
  });

  it("shows the sign-in screen, which explains that it cannot work yet", async () => {
    render(<Providers><AccountForm mode="sign-in" /></Providers>);
    await userEvent.type(screen.getByRole("textbox", { name: "Email" }), "ana@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/preview/);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
