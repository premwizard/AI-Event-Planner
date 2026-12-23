import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountForm } from "@/features/account/account-form";
import { useSession } from "@/lib/session";
import { fakeLogin, renderApp, sessionFor } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function SessionStatus() {
  return <p>session: {useSession().session.status}</p>;
}

const NEXT = "/events/42/price";
const problem = (code: string, status = 400) => new AuthApiError("internal wording", status, code);

async function fillIn(password?: string) {
  await userEvent.type(screen.getByRole("textbox", { name: "Email" }), "ana@example.test");
  if (password) await userEvent.type(screen.getByLabelText("Password"), password);
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => router.replace.mockReset());

describe("signing in", () => {
  it("returns to the page the planner came from", async () => {
    const { auth } = fakeLogin(null);
    const signIn = vi
      .spyOn(auth, "signInWithPassword")
      .mockResolvedValue({ data: { session: sessionFor("ana") }, error: null } as never);
    renderApp(<AccountForm mode="sign-in" next={NEXT} />);
    await fillIn("correct horse{Enter}");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(NEXT));
    expect(signIn).toHaveBeenCalledWith({ email: "ana@example.test", password: "correct horse" });
  });

  it("never follows a return address outside the app", async () => {
    fakeLogin("ana");
    renderApp(<AccountForm mode="sign-in" next="//evil.example" />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
  });

  it("asks again when the API refused a login this browser still holds", async () => {
    fakeLogin("ana");
    renderApp(
      <>
        <AccountForm mode="sign-in" next={NEXT} expired />
        <SessionStatus />
      </>,
    );
    expect(screen.getByText(/Sign in again/)).toBeVisible();
    // Before the check is over nothing could have redirected, whatever the form does.
    expect(await screen.findByText("session: signed-in")).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("explains a wrong password in our own words and keeps the email", async () => {
    const { auth } = fakeLogin(null);
    vi.spyOn(auth, "signInWithPassword").mockResolvedValue({
      data: { user: null, session: null },
      error: problem("invalid_credentials"),
    } as never);
    renderApp(<AccountForm mode="sign-in" />);
    await fillIn("wrong");
    await press("Sign in");
    expect(await screen.findByRole("alert")).toHaveTextContent(/do not match/);
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("ana@example.test");
  });

  it("moves to the first field that needs attention", async () => {
    const { auth } = fakeLogin(null);
    const signIn = vi.spyOn(auth, "signInWithPassword");
    renderApp(<AccountForm mode="sign-in" />);
    await press("Sign in");
    const email = screen.getByRole("textbox", { name: "Email" });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription("Enter your email address");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("offers the confirmation email again when it was never opened", async () => {
    const { auth } = fakeLogin(null);
    vi.spyOn(auth, "signInWithPassword").mockResolvedValue({
      data: { user: null, session: null },
      error: problem("email_not_confirmed"),
    } as never);
    const resend = vi.spyOn(auth, "resend").mockResolvedValue({ data: {}, error: null } as never);
    renderApp(<AccountForm mode="sign-in" />);
    await fillIn("correct horse");
    await press("Sign in");
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
    await press("Send it again");
    expect(await screen.findByText(/Asked for another email/)).toBeVisible();
    expect(resend).toHaveBeenCalledWith(
      expect.objectContaining({ type: "signup", email: "ana@example.test" }),
    );
  });
});

describe("creating an account", () => {
  async function signUpWith(session: unknown) {
    const { auth } = fakeLogin(null);
    vi.spyOn(auth, "signUp").mockResolvedValue({ data: { session }, error: null } as never);
    renderApp(<AccountForm mode="sign-up" />);
    await fillIn("correct horse");
    await press("Create account");
  }

  it("goes straight in when no confirmation is needed", async () => {
    await signUpWith(sessionFor("ana"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events"));
  });

  it("says where the confirmation went", async () => {
    await signUpWith(null);
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
    expect(screen.getByText("ana@example.test")).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("a password the login service refuses", () => {
  it("is explained at the field, which gets focus", async () => {
    const { auth } = fakeLogin(null);
    const weak = new AuthApiError("Password should be at least 6 characters.", 422, "weak_password");
    vi.spyOn(auth, "signUp").mockResolvedValue({ data: { session: null }, error: weak } as never);
    renderApp(<AccountForm mode="sign-up" />);
    await fillIn("abc");
    await press("Create account");
    const password = screen.getByLabelText("Password");
    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toHaveAccessibleDescription(/at least 6/);
  });
});

describe("resetting a password", () => {
  it("is open to someone who is signed in, as an expired link leads here", async () => {
    fakeLogin("ana");
    renderApp(
      <>
        <AccountForm mode="reset" />
        <SessionStatus />
      </>,
    );
    await screen.findByText("session: signed-in");
    expect(router.replace).not.toHaveBeenCalled();
  });

  async function resetWith(error: Error | null) {
    const { auth } = fakeLogin(null);
    vi.spyOn(auth, "resetPasswordForEmail").mockResolvedValue({ data: {}, error } as never);
    const { container } = renderApp(<AccountForm mode="reset" />);
    await fillIn();
    await press("Email me a link");
    return container;
  }

  it("answers the same for known, unknown and rate-limited addresses", async () => {
    const answers: string[] = [];
    // The service sends these errors only for addresses that do have an account.
    const errors = [
      null,
      problem("over_email_send_rate_limit", 429),
      problem("unexpected_failure", 500),
    ];
    for (const error of errors) {
      const container = await resetWith(error);
      await screen.findByRole("heading", { name: "Check your email" });
      answers.push(container.textContent);
      container.remove();
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/If ana@example.test has an account/);
  });

  it("still says when there was no connection", async () => {
    await resetWith(new AuthRetryableFetchError("Failed to fetch", 0));
    expect(await screen.findByRole("alert")).toHaveTextContent(/No connection/);
  });
});
