import { useQueries } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/app/providers";
import { apiFetch } from "@/lib/api";
import { fakeLogin } from "../helpers/fakes";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** Several requests at once, as a real screen makes. */
function Screen({ requests }: { requests: number }) {
  const results = useQueries({
    queries: Array.from({ length: requests }, (_, index) => ({
      queryKey: ["request", index],
      queryFn: () => apiFetch(`/events/${index}`),
    })),
  });
  return <p>failed: {results.filter((result) => result.isError).length}</p>;
}

function apiAnswers(status: number, code: string) {
  vi.stubGlobal("fetch", async () => {
    return new Response(JSON.stringify({ error: { code, message: "No" } }), { status });
  });
}

async function failAt(address: string, requests: number) {
  window.history.replaceState(null, "", address);
  render(<Providers><Screen requests={requests} /></Providers>);
  expect(await screen.findByText(`failed: ${requests}`)).toBeVisible();
}

beforeEach(() => {
  router.replace.mockReset();
  fakeLogin("ana");
});

describe("Providers", () => {
  it.each([1, 4])("sends %i refused requests to one sign-in address", async (requests) => {
    apiAnswers(401, "invalid_login");
    await failAt("/events/42/price?tab=music", requests);
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const addresses = new Set(router.replace.mock.calls.map(([address]) => address));
    expect([...addresses]).toEqual([
      "/sign-in?next=%2Fevents%2F42%2Fprice%3Ftab%3Dmusic&expired=1",
    ]);
  });

  it("sends a planner without a workspace to setup and back", async () => {
    apiAnswers(404, "workspace_required");
    await failAt("/settings?a=1", 1);
    expect(router.replace.mock.calls).toEqual([["/setup?next=%2Fsettings%3Fa%3D1"]]);
  });

  it.each([
    [401, "invalid_login", "/sign-in?next=%2Fsettings"],
    [404, "workspace_required", "/setup?next=%2Fsettings"],
  ])("stays put on a %i when already on the right page", async (status, code, address) => {
    apiAnswers(status, code);
    await failAt(address, 2);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("leaves other failures to the screen", async () => {
    apiAnswers(403, "forbidden");
    await failAt("/events", 1);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
