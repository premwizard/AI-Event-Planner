import { describe, expect, it, vi } from "vitest";
import { clearLogin, getLogin, onLoginChange, saveLogin } from "@/lib/auth";

const ana = { token: "token-1", userId: "ana", email: "ana@example.test" };

describe("the saved login", () => {
  it("is there until it is cleared", () => {
    saveLogin(ana);
    expect(getLogin()).toEqual(ana);
    clearLogin();
    expect(getLogin()).toBeNull();
  });

  it.each(["not json", "{}", "null", '"text"'])("ignores %s in its place", (value) => {
    localStorage.setItem("login", value);
    expect(getLogin()).toBeNull();
  });

  it("tells listeners about changes here and in other tabs, until they stop", () => {
    const listener = vi.fn();
    const stop = onLoginChange(listener);
    saveLogin(ana);
    window.dispatchEvent(new StorageEvent("storage", { key: "login" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    clearLogin();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
