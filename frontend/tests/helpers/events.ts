import type { OverviewItem } from "@/features/events/event-groups";

/** The day every events test takes place on. */
export const TODAY = "2026-12-24";

export function overviewItem(values: Partial<OverviewItem> & { id: string }): OverviewItem {
  return {
    name: `Event ${values.id}`,
    client_name: "Client",
    event_type: "wedding",
    guest_count: 120,
    event_date: "2027-04-17",
    stage: "booked",
    needed_categories: ["venue"],
    charge_kind: "markup",
    charge_value: "20.00",
    charged_amount: null,
    costs: {},
    created_at: "2026-12-01T10:00:00Z",
    needs_attention: false,
    next_task: null,
    open_task_dates: [],
    late_count: 0,
    latest_quote_total: null,
    ...values,
  };
}
