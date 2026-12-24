import type { EventOut, PriceLineDetail, PriceOut } from "@/features/pricing/pricing-queries";

export const EVENT_ID = "e1";

export function line(category: PriceLineDetail["category"], more: Partial<PriceLineDetail> = {}) {
  return {
    category,
    amount: null,
    low: null,
    high: null,
    basis: "missing",
    match_count: 0,
    low_confidence: false,
    per_guest: null,
    evidence: [],
    past_amount: null,
    vendors: [],
    ...more,
  } as PriceLineDetail;
}

export function typed(category: PriceLineDetail["category"], amount: string) {
  return line(category, { basis: "override", amount, low: amount, high: amount });
}

function evidence(name: string, amount: string, perGuest: string | null = null) {
  return { event_id: name, name, guest_count: 160, amount, per_guest: perGuest };
}

export const venue = typed("venue", "4800.00");
export const catering = line("catering", {
  basis: "past_events",
  amount: "7560.00",
  low: "6840.00",
  high: "8280.00",
  match_count: 3,
  per_guest: "42.00",
  evidence: [
    evidence("Shah wedding", "6840.00", "38.00"),
    evidence("Okafor wedding", "7560.00", "42.00"),
    evidence("Rao wedding", "8280.00", "46.00"),
  ],
});
export const music = line("music");

/** Totals are given, not added up: the screen must show what the API says. */
export function price(more: Partial<PriceOut> = {}): PriceOut {
  const lines = more.lines ?? [venue, catering];
  const total = more.known_total === undefined ? "14832.00" : more.known_total;
  const missing = lines.filter((one) => one.basis === "missing").map((one) => one.category);
  const complete = missing.length === 0;
  return {
    cost: complete ? "12360.00" : null,
    cost_low: complete ? "11640.00" : null,
    cost_high: complete ? "13080.00" : null,
    fee: complete ? "0.00" : null,
    subtotal: complete ? total : null,
    tax: complete ? "0.00" : null,
    total: complete ? total : null,
    known_cost: "12360.00",
    known_charge: "2472.00",
    known_total: total,
    charge_kind: "markup",
    charge_value: "20.00",
    similar_events: [],
    ...more,
    lines,
    missing,
    complete,
  };
}

export function event(more: Partial<EventOut> = {}): EventOut {
  return {
    id: EVENT_ID,
    name: "Mehta wedding",
    client_name: "Anika Mehta",
    event_type: "wedding",
    guest_count: 180,
    event_date: "2027-04-17",
    stage: "quoted",
    needed_categories: ["venue", "catering"],
    charge_kind: "markup",
    charge_value: "20.00",
    charged_amount: null,
    costs: {},
    created_at: "2026-12-01T10:00:00Z",
    ...more,
  };
}
