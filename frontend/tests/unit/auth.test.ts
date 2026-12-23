import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { getAccessToken, getSupabase } from "@/lib/auth";

function answer(session: { access_token: string } | null, error: Error | null = null) {
  const result = { data: { session }, error };
  vi.spyOn(getSupabase().auth, "getSession").mockResolvedValue(result as never);
}

describe("getAccessToken", () => {
  it("returns the current token", async () => {
    answer({ access_token: "token-1" });
    expect(await getAccessToken()).toBe("token-1");
  });

  it("returns null when signed out or when the login can no longer be renewed", async () => {
    answer(null);
    expect(await getAccessToken()).toBeNull();
    answer(null, new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found"));
    expect(await getAccessToken()).toBeNull();
  });

  it("does not mistake a lost connection for being signed out", async () => {
    answer(null, new AuthRetryableFetchError("Failed to fetch", 0));
    await expect(getAccessToken()).rejects.toMatchObject({ code: "network_error" });
  });
});
