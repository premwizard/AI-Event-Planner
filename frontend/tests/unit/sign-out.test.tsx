import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutButton } from "@/features/account/sign-out-button";
import { draftKey } from "@/lib/session";
import { fakeLogin, renderApp } from "../helpers/fakes";

const draft = draftKey("ana", "price:42");

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem(draft, "4800.00");
  sessionStorage.setItem("something-else", "kept");
});

function setUp(error: Error | null) {
  const login = fakeLogin("ana");
  const signOut = vi.spyOn(login.auth, "signOut").mockResolvedValue({ error } as never);
  renderApp(<SignOutButton />);
  return { ...login, signOut };
}
const press = () => userEvent.click(screen.getByRole("button", { name: "Sign out" }));

describe("signing out", () => {
  it("ends the session in this browser only, and removes unsaved drafts", async () => {
    const { signOut } = setUp(null);
    await press();
    await waitFor(() => expect(sessionStorage.getItem(draft)).toBeNull());
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(sessionStorage.getItem("something-else")).toBe("kept");
  });

  it("keeps drafts and says so when it did not work", async () => {
    setUp(new AuthRetryableFetchError("Failed to fetch", 0));
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent(/No connection/);
    expect(sessionStorage.getItem(draft)).toBe("4800.00");
  });

  it("keeps drafts when a login merely expires", async () => {
    const { announce } = setUp(null);
    act(() => announce("SIGNED_OUT", null));
    expect(sessionStorage.getItem(draft)).toBe("4800.00");
  });
});
