import type { Schemas } from "@/lib/api";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import type { Workspace } from "@/lib/workspace";

export type ChargeKind = Schemas["ChargeKind"];
export type SettingsChanges = Schemas["WorkspaceUpdate"];

/** The form as typed. Each way of charging keeps its own text, because 20 percent is not a fee of 20. */
export interface SettingsDraft {
  business_name: string;
  charge_kind: ChargeKind;
  charges: Record<ChargeKind, string>;
  yearly_increase: string;
  client_tax_rate: string;
}

export type SettingsField = "business_name" | "charge_value" | "yearly_increase" | "client_tax_rate";
export type SettingsProblems = Partial<Record<SettingsField, string>>;

export const SETTINGS_FIELDS: SettingsField[] = [
  "business_name",
  "charge_value",
  "yearly_increase",
  "client_tax_rate",
];

export const BUSINESS_NAME_LIMIT = 120;

export function draftFrom(workspace: Workspace): SettingsDraft {
  const charges = { markup: "", flat_fee: "", percent_fee: "" };
  charges[workspace.charge_kind] = formatMoney(workspace.charge_value, workspace.currency, {
    symbol: false,
  });
  return {
    business_name: workspace.business_name,
    charge_kind: workspace.charge_kind,
    charges,
    yearly_increase: formatMoney(workspace.yearly_increase),
    client_tax_rate: formatMoney(workspace.client_tax_rate),
  };
}

type Values = Required<{ [Field in keyof SettingsChanges]: NonNullable<SettingsChanges[Field]> }>;

/** The values ready to send, or what is wrong with each field. */
export function checkDraft(draft: SettingsDraft): { values?: Values; problems: SettingsProblems } {
  const problems: SettingsProblems = {};
  const name = draft.business_name.trim();
  if (!name) problems.business_name = "Enter your business name";

  const typed = draft.charges[draft.charge_kind];
  const charge = parseMoneyInput(typed);
  problems.charge_value =
    draft.charge_kind === "flat_fee"
      ? charge === null ? "Enter an amount like 1,500" : undefined
      : percentProblem(typed, draft.charge_kind === "markup" ? 1000 : 100);
  problems.yearly_increase = percentProblem(draft.yearly_increase, 100);
  problems.client_tax_rate = percentProblem(draft.client_tax_rate, 100);

  const increase = parseMoneyInput(draft.yearly_increase);
  const tax = parseMoneyInput(draft.client_tax_rate);
  const failed = Object.values(problems).some(Boolean);
  if (failed || charge === null || increase === null || tax === null) return { problems };
  const values: Values = {
    business_name: name,
    charge_kind: draft.charge_kind,
    charge_value: charge,
    yearly_increase: increase,
    client_tax_rate: tax,
  };
  return { values, problems };
}

function percentProblem(text: string, limit: number): string | undefined {
  const value = parseMoneyInput(text);
  if (value === null) return "Enter a percentage, or 0";
  // A percentage is not money, so comparing it as a number is safe.
  return Number(value) > limit ? `Enter ${formatMoney(String(limit))} or less` : undefined;
}

/** Only what differs from the saved workspace, so another open tab is not overwritten. */
export function changesFrom(workspace: Workspace, values: Values): SettingsChanges {
  const fields = Object.keys(values) as (keyof Values)[];
  const changed = fields.filter((field) => values[field] !== workspace[field]);
  // The limit on the charge depends on its kind, so the two always travel together.
  const charge = changed.some((field) => field.startsWith("charge_"));
  const sent = fields.filter(
    (field) => changed.includes(field) || (charge && field.startsWith("charge_")),
  );
  return Object.fromEntries(sent.map((field) => [field, values[field]]));
}

/**
 * The draft after a save. A field that still reads as it was sent takes the saved value, which
 * can hold another tab's change. Anything typed while the save was running stays.
 */
export function refill(draft: SettingsDraft, sent: SettingsDraft, workspace: Workspace): SettingsDraft {
  const fresh = draftFrom(workspace);
  const keep = (field: "business_name" | "yearly_increase" | "client_tax_rate") =>
    draft[field] === sent[field] ? fresh[field] : draft[field];
  // A value means nothing without its kind, so the two are taken or kept together.
  const { charge_kind: kind } = draft;
  const sameCharge = kind === sent.charge_kind && draft.charges[kind] === sent.charges[kind];
  const saved = workspace.charge_kind;
  return {
    business_name: keep("business_name"),
    charge_kind: sameCharge ? saved : kind,
    charges: sameCharge ? { ...draft.charges, [saved]: fresh.charges[saved] } : draft.charges,
    yearly_increase: keep("yearly_increase"),
    client_tax_rate: keep("client_tax_rate"),
  };
}

/** Whether leaving now would lose something, including text that cannot be saved yet. */
export function isUnsaved(workspace: Workspace, draft: SettingsDraft): boolean {
  const { values } = checkDraft(draft);
  return !values || Object.keys(changesFrom(workspace, values)).length > 0;
}
