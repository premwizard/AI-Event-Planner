/** What the screens get while no API is connected: an empty business that cannot be changed. */

import { ApiError } from "./api-error";
import type { components } from "./api-types";

const WORKSPACE: components["schemas"]["WorkspaceOut"] = {
  id: "preview",
  business_name: "Your business",
  currency: "INR",
  charge_kind: "markup",
  charge_value: "20.00",
  yearly_increase: "0.00",
  client_tax_rate: "0.00",
};
const LISTS = ["/events", "/events/overview", "/past-events"];

export const PREVIEW_LOGIN = { token: "", userId: "preview", email: "" };

export function previewError(): ApiError {
  return new ApiError(400, "preview", "This is a preview, so nothing can be saved yet.");
}

export function previewReply(path: string, method: string): unknown {
  const [name = ""] = path.split("?");
  if (method === "GET" && name === "/workspaces/me") return WORKSPACE;
  if (method === "GET" && LISTS.includes(name)) return { items: [], next_cursor: null };
  throw previewError();
}
