import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NewPasswordForm } from "@/features/account/new-password-form";
import { fakeLogin, renderApp } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => router.replace.mockReset());

describe("NewPasswordForm", () => {
  it("names the account, saves the password and opens the app", async () => {
    const { auth, announce } = fakeLogin("ana");
    const update = vi
      .spyOn(auth, "updateUser")
      .mockResolvedValue({ data: {}, error: null } as never);
    renderApp(<NewPasswordForm />);
    act(() => announce("PASSWORD_RECOVERY", "ana"));

    expect(await screen.findByText("ana@example.test")).toBeVisible();
    await userEvent.type(screen.getByLabelText("New password"), "correct horse{Enter}");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
    expect(update).toHaveBeenCalledWith({ password: "correct horse" });
  });

  it("stays open when the session is renewed meanwhile", async () => {
    const { announce } = fakeLogin("ana");
    renderApp(<NewPasswordForm />);
    act(() => announce("PASSWORD_RECOVERY", "ana"));
    act(() => announce("TOKEN_REFRESHED", "ana"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(screen.getByLabelText("New password")).toBeVisible();
  });

  it.each([null, "ana"])("needs a reset link, whoever is signed in (%s)", async (userId) => {
    fakeLogin(userId);
    renderApp(<NewPasswordForm />);
    const link = await screen.findByRole("link", { name: "Send a new link" });
    expect(link).toHaveAttribute("href", "/sign-in?mode=reset");
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });
});
