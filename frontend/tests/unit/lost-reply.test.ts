import { beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "@/features/account/account-actions";
import { pricingApi } from "@/features/pricing/pricing-queries";
import { apiFetch, type ApiOptions } from "@/lib/api";
import { ApiError, failureText } from "@/lib/api-error";
import { getLogin } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({ getLogin: vi.fn(), saveLogin: vi.fn() }));

const fetchMock = vi.fn<typeof fetch>();
const page = (status: number) => async () => new Response("<h1>Oops</h1>", { status });
const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
const silent: typeof fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

const CHECK_FIRST = /may have been saved.*Check before trying again/;
const failure = (request: Promise<unknown>) => request.catch((error: unknown) => error as ApiError);
const send = (options: ApiOptions) => failure(apiFetch("/events", { timeoutMs: 5, ...options }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(getLogin).mockReturnValue({ token: "token-1", userId: "ana", email: "" });
});

describe("a reply that never came", () => {
  it.each([
    ["the server is slow", silent],
    ["the connection drops", dropped],
    ["something else answers for the server", page(502)],
    ["the reply cannot be read", page(200)],
  ])("does not invite saving twice when %s", async (_when, answer) => {
    fetchMock.mockImplementation(answer);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect(await send({ method })).toMatchObject({
        message: expect.stringMatching(CHECK_FIRST),
        mayHaveSaved: true,
      });
    }
    const read = await send({});
    expect(read).toMatchObject({ mayHaveSaved: false, message: expect.stringMatching(/try again/) });
    expect(read).not.toMatchObject({ message: expect.stringMatching(/saved/) });
  });

  it("knows that nothing was saved when the request was turned away", async () => {
    fetchMock.mockImplementation(page(413));
    expect(await send({ method: "POST" })).toMatchObject({ mayHaveSaved: false });
  });

  it("simply asks for another try where repeating does no harm", async () => {
    fetchMock.mockImplementation(dropped);
    const body = { charge_kind: "markup", charge_value: "20.00", overrides: {} } as const;
    const requests = [
      send({ method: "POST", repeatable: true }),
      failure(pricingApi.preview("e1", body)),
      failure(signIn({ email: "ana@example.test", password: "secret" })),
    ];
    for (const error of await Promise.all(requests)) {
      expect(error).toMatchObject({ mayHaveSaved: false });
    }
  });
});

describe("failureText", () => {
  it("claims that nothing was saved only when that is known", () => {
    expect(failureText("Not saved.", new ApiError(503, "busy", "Try later."))).toBe("Not saved. Try later.");
    const unsure = new ApiError(0, "timeout", "It may have been saved.", [], true);
    expect(failureText("Not saved.", unsure)).toBe("It may have been saved.");
  });
});
