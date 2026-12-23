import { vi } from "vitest";
import { apiFetch, type ApiOptions } from "@/lib/api";
import { workspace } from "../../helpers/fakes";
import { event, EVENT_ID, price } from "./price-fakes";
import type { EventOut, PriceOut, PriceUpdate, QuoteSummary } from "@/features/pricing/pricing-queries";

interface Call {
  method: string;
  path: string;
  body: unknown;
  signal?: AbortSignal;
}
type Handler = (body: never, call: Call) => unknown;

export const quote = (version: number, total = "14832.00"): QuoteSummary => ({
  id: `q${version}`,
  version,
  total,
  created_at: "2026-12-24T12:00:00Z",
});

/**
 * Stands in for the API. Tests change `state` or replace one handler, such as "POST /preview".
 * Needs `vi.mock("@/lib/api")` in the test file.
 */
export function fakeApi(start: { event?: EventOut; price?: PriceOut } = {}) {
  const state = {
    workspace,
    event: start.event ?? event(),
    price: start.price ?? price(),
    quotes: [] as QuoteSummary[],
  };
  const calls: Call[] = [];
  const handlers: Record<string, Handler> = {
    "GET /workspaces/me": () => state.workspace,
    "GET ": () => state.event,
    "PATCH ": (body: Partial<EventOut>) => (state.event = { ...state.event, ...body }),
    "GET /price": () => state.price,
    "PUT /price": (body: PriceUpdate) => (state.price = priceFor(state.price, body)),
    "POST /price/preview": (body: PriceUpdate) => priceFor(state.price, body),
    "GET /client-quotes": () => ({ items: state.quotes, next_cursor: null }),
    "POST /client-quotes": () => {
      const saved = quote(state.quotes.length + 1, state.price.total ?? "");
      state.quotes = [saved, ...state.quotes];
      return saved;
    },
  };
  vi.mocked(apiFetch).mockImplementation(async (path: string, options: ApiOptions = {}) => {
    const { method = "GET", body, signal } = options;
    const short = path.replace(`/events/${EVENT_ID}`, "").replace(/\?.*/, "");
    const call = { method, path: short, body, signal };
    calls.push(call);
    const handler = handlers[`${method} ${short}`];
    if (!handler) throw new Error(`No fake for ${method} ${short}`);
    return handler(body as never, call) as never;
  });
  const made = (name: string) => calls.filter((call) => `${call.method} ${call.path}` === name);
  return { state, handlers, calls, made };
}

/** Marks the typed lines. Totals come from the test, as only the API may work them out. */
export function priceFor(current: PriceOut, body: PriceUpdate, total?: string): PriceOut {
  const lines = current.lines.map((line) => {
    const amount = body.overrides[line.category];
    if (amount === undefined) return line;
    return { ...line, basis: "override" as const, amount: String(amount) };
  });
  return price({
    ...current,
    lines,
    charge_kind: body.charge_kind,
    charge_value: String(body.charge_value),
    known_total: total ?? current.known_total,
  });
}

/** A reply the test sends when it chooses to. */
export function later<T>() {
  let send!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const reply = new Promise<T>((resolve, reject) => {
    send = resolve;
    fail = reject;
  });
  return { reply, send, fail };
}
