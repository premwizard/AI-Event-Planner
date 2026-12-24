import type { ReactNode } from "react";
import { vi } from "vitest";
import type { EventRecord, Price } from "@/features/event-workspace/event-api";
import type { Task } from "@/features/tasks/task-list";
import { apiFetch, type ApiOptions } from "@/lib/api";
import { WorkspaceContext, type Workspace } from "@/lib/workspace";
import { fakeLogin, renderApp, workspace } from "./fakes";

export const TODAY = "2026-12-24";

export function eventWith(changes: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "e1",
    name: "Mehta wedding",
    client_name: "Anika Mehta",
    event_type: "wedding",
    guest_count: 180,
    event_date: "2027-04-17",
    stage: "inquiry",
    needed_categories: ["venue", "catering"],
    cost_categories: changes.needed_categories ?? ["venue", "catering"],
    charge_kind: "markup",
    charge_value: "20.00",
    charged_amount: null,
    costs: {},
    created_at: "2026-12-01T00:00:00Z",
    ...changes,
  };
}

export function lineWith(changes: Partial<Price["lines"][number]>): Price["lines"][number] {
  return {
    category: "venue", amount: "145000.00", low: null, high: null, basis: "past_events",
    match_count: 4, low_confidence: false, per_guest: null, evidence: [], past_amount: null,
    vendors: [], tax_not_stated: false, ...changes,
  };
}

export function priceWith(changes: Partial<Price> = {}): Price {
  return {
    lines: [lineWith({}), lineWith({ category: "catering", amount: "7560.00", basis: "override" })],
    cost: "152560.00", cost_low: null, cost_high: null, fee: "0.00", subtotal: "183072.00",
    tax: "0.00", total: "183072.00", complete: true, missing: [], known_cost: "152560.00",
    known_charge: "183072.00", known_total: "183072.00", charge_kind: "markup",
    charge_value: "20.00", similar_events: [], ...changes,
  };
}

export function taskWith(id: string, changes: Partial<Task> = {}): Task {
  return {
    id, event_id: "e1", stage: "inquiry", title: id, due_date: null, done: false,
    created_at: "2026-12-01T00:00:00Z", ...changes,
  };
}

type Answer = (body: unknown) => unknown;

/** Answers calls such as "GET /events/e1". Give a function to look at the body or to refuse. */
export function fakeApi(answers: Record<string, unknown>) {
  const calls: { call: string; body: unknown }[] = [];
  vi.mocked(apiFetch)
    .mockReset()
    .mockImplementation((async (path: string, { method = "GET", body }: ApiOptions = {}) => {
      const call = `${method} ${path.split("?")[0]}`;
      calls.push({ call, body });
      if (!(call in answers)) throw new Error(`No fake answer for ${call}`);
      const answer = answers[call];
      return typeof answer === "function" ? (answer as Answer)(body) : answer;
    }) as typeof apiFetch);
  return { sent: (call: string) => calls.filter((made) => made.call === call).map((made) => made.body) };
}

/** Rupees, because their grouping (1,45,000) is the one that is easy to get wrong. */
export function renderInWorkspace(children: ReactNode) {
  fakeLogin("ana");
  const value = { ...workspace, currency: "INR" } as Workspace;
  return renderApp(<WorkspaceContext value={value}>{children}</WorkspaceContext>);
}
