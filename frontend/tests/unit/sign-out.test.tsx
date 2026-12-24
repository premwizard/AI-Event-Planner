import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutButton } from "@/features/account/sign-out-button";
import { apiFetch } from "@/lib/api";
import { networkError } from "@/lib/api-error";
import { getLogin } from "@/lib/auth";
import { draftKey } from "@/lib/session";
import { fakeLogin, renderApp } from "../helpers/fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
const draft = draftKey("ana", "price:42");

beforeEach(() => {
  vi.mocked(apiFetch).mockReset().mockResolvedValue(undefined);
  sessionStorage.clear();
  sessionStorage.setItem(draft, "4800.00");
  sessionStorage.setItem("something-else", "kept");
});

function setUp() {
  const login = fakeLogin("ana");
  renderApp(<SignOutButton />);
  return login;
}
const press = () => userEvent.click(screen.getByRole("button", { name: "Sign out" }));

describe("signing out", () => {
  it("ends the login at the API and here, and removes unsaved drafts", async () => {
    setUp();
    await press();
    await waitFor(() => expect(getLogin()).toBeNull());
    expect(apiFetch).toHaveBeenCalledWith("/auth/sign-out", expect.objectContaining({ method: "POST" }));
    expect(sessionStorage.getItem(draft)).toBeNull();
    expect(sessionStorage.getItem("something-else")).toBe("kept");
  });

  it("works without a connection, so nobody stays signed in on a shared computer", async () => {
    vi.mocked(apiFetch).mockRejectedValue(networkError());
    setUp();
    await press();
    await waitFor(() => expect(getLogin()).toBeNull());
    expect(sessionStorage.getItem(draft)).toBeNull();
  });

  it("keeps drafts when a login merely expires", () => {
    const { announce } = setUp();
    act(() => announce(null));
    expect(sessionStorage.getItem(draft)).toBe("4800.00");
  });
});
