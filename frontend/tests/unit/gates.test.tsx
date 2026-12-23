import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { useWorkspace } from "@/lib/workspace";
import { fakeLogin, noWorkspace, renderApp, sessionFor, workspace } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

function BusinessName() {
  return <p>{useWorkspace().business_name}</p>;
}
const page = <WorkspaceGate><BusinessName /></WorkspaceGate>;

beforeEach(() => {
  router.replace.mockReset();
  vi.mocked(apiFetch).mockReset().mockResolvedValue(workspace);
  window.history.replaceState(null, "", "/events/42/price?tab=music");
});

describe("WorkspaceGate", () => {
  it("shows the page once the workspace has loaded", async () => {
    fakeLogin("ana");
    renderApp(page);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(await screen.findByText("Juniper and Vale")).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor to sign in and back to the same page", async () => {
    fakeLogin(null);
    renderApp(page);
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        "/sign-in?next=%2Fevents%2F42%2Fprice%3Ftab%3Dmusic",
      ),
    );
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("treats a missing workspace as the next step, not as an error", async () => {
    fakeLogin("ana");
    vi.mocked(apiFetch).mockRejectedValue(noWorkspace());
    const { onWorkspaceRequired } = renderApp(page);
    await waitFor(() => expect(onWorkspaceRequired).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("explains a failure and recovers from it", async () => {
    fakeLogin("ana");
    vi.mocked(apiFetch).mockRejectedValue(new ApiError(503, "server_busy", "The server is busy."));
    renderApp(page);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server is busy.");

    vi.mocked(apiFetch).mockResolvedValue(workspace);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Juniper and Vale")).toBeVisible();
  });

  it("keeps a planner with no connection on the page", async () => {
    const { getSession } = fakeLogin("ana");
    getSession.mockResolvedValueOnce({
      data: { session: null },
      error: new AuthRetryableFetchError("Failed to fetch", 0),
    });
    renderApp(page);
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection");
    expect(router.replace).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Juniper and Vale")).toBeVisible();
  });

  it("forgets everything on sign-out, before anyone else signs in", async () => {
    const { announce } = fakeLogin("ana");
    const { client } = renderApp(page);
    await screen.findByText("Juniper and Vale");
    client.setQueryData(["events"], ["Ana's event"]);

    act(() => announce("SIGNED_OUT", null));
    expect(client.getQueryData(["events"])).toBeUndefined();
    expect(screen.queryByText("Juniper and Vale")).not.toBeInTheDocument();

    let answer: (value: unknown) => void = () => {};
    vi.mocked(apiFetch).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    act(() => announce("SIGNED_IN", "ben"));
    expect(screen.queryByText("Juniper and Vale")).not.toBeInTheDocument();
    await act(async () => answer({ ...workspace, business_name: "Ben's Parties" }));
    expect(await screen.findByText("Ben's Parties")).toBeVisible();
    expect(client.getQueryData(["events"])).toBeUndefined();
  });

  it("never shows one person's data to the next", async () => {
    const { announce, getSession } = fakeLogin("ana");
    const { client } = renderApp(page);
    await screen.findByText("Juniper and Vale");
    client.setQueryData(["events"], ["Ana's event"]);

    vi.mocked(apiFetch).mockResolvedValue({ ...workspace, business_name: "Ben's Parties" });
    getSession.mockResolvedValue({ data: { session: sessionFor("ben") }, error: null } as never);
    act(() => announce("SIGNED_IN", "ben"));

    expect(await screen.findByText("Ben's Parties")).toBeVisible();
    expect(client.getQueryData(["events"])).toBeUndefined();
  });

  it("keeps loaded data when only the token was renewed", async () => {
    const { announce } = fakeLogin("ana");
    const { client } = renderApp(page);
    await screen.findByText("Juniper and Vale");
    client.setQueryData(["events"], ["Ana's event"]);
    act(() => announce("TOKEN_REFRESHED", "ana"));
    expect(client.getQueryData(["events"])).toEqual(["Ana's event"]);
  });
});
