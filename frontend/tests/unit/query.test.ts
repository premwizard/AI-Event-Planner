import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { createQueryClient } from "@/lib/query";

function setUp() {
  const onLoginRequired = vi.fn();
  const onWorkspaceRequired = vi.fn();
  const client = createQueryClient({ onLoginRequired, onWorkspaceRequired });
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
  return { client, onLoginRequired, onWorkspaceRequired };
}

function rejectWith(error: ApiError) {
  return vi.fn().mockRejectedValue(error);
}

describe("createQueryClient", () => {
  it("leads a refused login to sign-in, for loading and for saving", async () => {
    const { client, onLoginRequired, onWorkspaceRequired } = setUp();
    const queryFn = rejectWith(new ApiError(401, "invalid_login", "Sign in again"));
    await expect(client.fetchQuery({ queryKey: ["a"], queryFn })).rejects.toThrow();
    expect(onLoginRequired).toHaveBeenCalledTimes(1);

    const save = client.getMutationCache().build(client, { mutationFn: queryFn });
    await expect(save.execute(undefined)).rejects.toThrow();
    expect(onLoginRequired).toHaveBeenCalledTimes(2);
    expect(onWorkspaceRequired).not.toHaveBeenCalled();
  });

  it("leads a planner without a workspace to setup", async () => {
    const { client, onLoginRequired, onWorkspaceRequired } = setUp();
    const queryFn = rejectWith(new ApiError(404, "workspace_required", "Create one first"));
    await expect(client.fetchQuery({ queryKey: ["a"], queryFn })).rejects.toThrow();
    expect(onWorkspaceRequired).toHaveBeenCalledTimes(1);
    expect(onLoginRequired).not.toHaveBeenCalled();
  });

  it("tries again only when trying again could help", async () => {
    const { client } = setUp();
    const run = async (error: ApiError) => {
      const queryFn = rejectWith(error);
      const options = client.defaultQueryOptions({ queryKey: [error.code], queryFn });
      const query = client.getQueryCache().build(client, options);
      await query.fetch().catch(() => undefined);
      return queryFn.mock.calls.length;
    };
    expect(await run(new ApiError(404, "not_found", ""))).toBe(1);
    expect(await run(new ApiError(503, "server_busy", ""))).toBe(3);
    expect(await run(new ApiError(0, "network_error", ""))).toBe(3);
    // Three waits of twenty seconds would look like a frozen page.
    expect(await run(new ApiError(0, "timeout", ""))).toBe(1);
  });
});
