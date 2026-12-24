import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountForm } from "@/features/account/account-form";
import { apiFetch } from "@/lib/api";
import { ApiError, networkError } from "@/lib/api-error";
import { getLogin } from "@/lib/auth";
import { useSession } from "@/lib/session";
import { fakeLogin, loginReply, renderApp } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

function SessionStatus() {
  return <p>session: {useSession().session.status}</p>;
}

const NEXT = "/events/42/price";

async function fillIn(password: string) {
  await userEvent.type(screen.getByRole("textbox", { name: "Email" }), "ana@example.test");
  await userEvent.type(screen.getByLabelText("Password"), password);
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  router.replace.mockReset();
  vi.mocked(apiFetch).mockReset().mockResolvedValue(loginReply);
});

describe("signing in", () => {
  it("returns to the page the planner came from", async () => {
    fakeLogin(null);
    renderApp(<AccountForm mode="sign-in" next={NEXT} />);
    await fillIn("correct horse{Enter}");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(NEXT));
    const body = { email: "ana@example.test", password: "correct horse" };
    expect(apiFetch).toHaveBeenCalledWith(
      "/auth/sign-in",
      expect.objectContaining({ method: "POST", body, anonymous: true }),
    );
    expect(getLogin()).toMatchObject({ token: "token-ana", userId: "ana" });
  });

  it("never follows a return address outside the app", async () => {
    fakeLogin("ana");
    renderApp(<AccountForm mode="sign-in" next="//evil.example" />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
  });

  it("asks again when the API refused a login this browser still holds", async () => {
    fakeLogin("ana");
    renderApp(<><AccountForm mode="sign-in" next={NEXT} expired /><SessionStatus /></>);
    expect(screen.getByText(/Sign in again/)).toBeVisible();
    // Before the check is over nothing could have redirected, whatever the form does.
    expect(await screen.findByText("session: signed-in")).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError(400, "wrong_credentials", "That email and password do not match"), /do not match/],
    [networkError(), /Check your connection/],
  ])("explains a failure and keeps the email", async (error, words) => {
    fakeLogin(null);
    vi.mocked(apiFetch).mockRejectedValue(error);
    renderApp(<AccountForm mode="sign-in" />);
    await fillIn("wrong");
    await press("Sign in");
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("ana@example.test");
  });

  it("moves to the first field that needs attention", async () => {
    fakeLogin(null);
    renderApp(<AccountForm mode="sign-in" />);
    await press("Sign in");
    const email = screen.getByRole("textbox", { name: "Email" });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription("Enter your email address");
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

describe("creating an account", () => {
  async function signUp(error?: ApiError) {
    fakeLogin(null);
    if (error) vi.mocked(apiFetch).mockRejectedValue(error);
    renderApp(<AccountForm mode="sign-up" />);
    await fillIn("abc");
    await press("Create account");
  }

  it("goes straight in", async () => {
    await signUp();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
  });

  it("explains a refused password at the field, which gets focus", async () => {
    const details = [{ field: "body.password", message: "Use at least 8 characters." }];
    await signUp(new ApiError(422, "validation_error", "Some values are not valid", details));
    const password = screen.getByLabelText("Password");
    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toHaveAccessibleDescription(/at least 8/);
  });

  it("says at the email that it already has an account", async () => {
    await signUp(new ApiError(409, "email_taken", "Taken"));
    const email = screen.getByRole("textbox", { name: "Email" });
    await waitFor(() => expect(email).toHaveAccessibleDescription(/already has an account/));
  });
});
