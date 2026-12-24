import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { clearLogin, saveLogin } from "@/lib/auth";
import { createQueryClient } from "@/lib/query";
import { SessionProvider } from "@/lib/session";

const loginOf = (userId: string) => ({
  token: `token-${userId}`,
  userId,
  email: `${userId}@example.test`,
});

/** Starts with this person signed in. The returned function changes who it is, or signs out. */
export function fakeLogin(userId: string | null) {
  const announce = (id: string | null) => (id ? saveLogin(loginOf(id)) : clearLogin());
  announce(userId);
  return { announce };
}

/** The API's reply to signing in or up. */
export const loginReply = {
  token: "token-ana",
  expires_at: "2027-01-01T00:00:00Z",
  user_id: "ana",
  email: "ana@example.test",
};

export function renderApp(children: ReactNode) {
  const onLoginRequired = vi.fn();
  const onWorkspaceRequired = vi.fn();
  const client = createQueryClient({ onLoginRequired, onWorkspaceRequired });
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
  const view = render(
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>,
  );
  return { ...view, client, onLoginRequired, onWorkspaceRequired };
}

export const workspace = {
  id: "w1",
  business_name: "Juniper and Vale",
  currency: "GBP",
  charge_kind: "markup",
  charge_value: "20.00",
  yearly_increase: "0.00",
  client_tax_rate: "0.00",
};

export const noWorkspace = () =>
  new ApiError(404, "workspace_required", "Create your workspace first");
