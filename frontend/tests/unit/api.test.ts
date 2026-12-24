import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { getLogin } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({ getLogin: vi.fn() }));

const fetchMock = vi.fn<typeof fetch>();

function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

async function failure(request: Promise<unknown>): Promise<ApiError> {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(getLogin).mockReset().mockReturnValue({ token: "token-1", userId: "ana", email: "" });
});

describe("apiFetch", () => {
  it("sends the token and JSON to the API address only", async () => {
    reply(201, { id: "w1" });
    const result = await apiFetch("/workspaces", { method: "POST", body: { currency: "GBP" } });

    expect(result).toEqual({ id: "w1" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.test/workspaces");
    expect(init).toMatchObject({ method: "POST", body: '{"currency":"GBP"}' });
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer token-1");
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("lets the browser describe an uploaded file", async () => {
    reply(201, { imported: 0 });
    const form = new FormData();
    form.set("file", new File(["name"], "past.csv"));
    await apiFetch("/past-events/import", { method: "POST", body: form });

    const init = fetchMock.mock.calls[0]![1];
    expect(init?.body).toBe(form);
    expect(new Headers(init?.headers).has("content-type")).toBe(false);
  });

  it.each(["https://evil.example/x", "@evil.example", ".evil.example/x"])(
    "refuses to send the token to %s",
    async (path) => {
      await expect(apiFetch(path)).rejects.toThrow(/must start with/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("passes on the API's own error", async () => {
    const details = [{ field: "body.currency", message: "Not a currency" }];
    reply(422, {
      error: { code: "validation_error", message: "Some values are not valid", details },
    });
    expect(await failure(apiFetch("/workspaces"))).toMatchObject({
      status: 422,
      code: "validation_error",
      message: "Some values are not valid",
      details,
    });
  });

  it("asks for sign-in without calling the API when nobody is signed in", async () => {
    vi.mocked(getLogin).mockReturnValue(null);
    expect(await failure(apiFetch("/events"))).toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains a lost connection", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const error = await failure(apiFetch("/events"));
    expect(error).toMatchObject({ status: 0, code: "network_error" });
    expect(error.message).toMatch(/connection/);
  });

  it("handles an error page that is not from the API", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<h1>Bad gateway</h1>", { status: 502 }));
    const error = await failure(apiFetch("/events"));
    expect(error).toMatchObject({ status: 502, code: "unexpected_reply", details: [] });
    expect(error.message).not.toMatch(/gateway/);
  });

  it("does not pass off an unreadable success as data", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<h1>Hello</h1>", { status: 200 }));
    expect(await failure(apiFetch("/events"))).toMatchObject({ code: "unexpected_reply" });
  });

  it("returns nothing for an empty reply", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await apiFetch("/tasks/1", { method: "DELETE" })).toBeUndefined();
  });

  it("gives up on a server that never answers, sooner or later as asked", async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const limit = vi.spyOn(AbortSignal, "timeout");
    expect(await failure(apiFetch("/events", { timeoutMs: 5 }))).toMatchObject({
      status: 0,
      code: "timeout",
      message: expect.stringMatching(/try again/),
    });
    limit.mockClear();
    const controller = new AbortController();
    const request = apiFetch("/events", { signal: controller.signal });
    await vi.waitFor(() => expect(limit).toHaveBeenCalledWith(20_000));
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reports a cancelled request as cancelled, not as a lost connection", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async (_url, init) => {
      controller.abort();
      throw init?.signal?.reason;
    });
    const request = apiFetch("/events", { signal: controller.signal });
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });
});
