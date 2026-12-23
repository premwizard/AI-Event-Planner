import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { getSupabase } from "@/lib/auth";
import { createQueryClient } from "@/lib/query";
import { SessionProvider } from "@/lib/session";

type AuthListener = (event: string, session: unknown) => void;

export function sessionFor(userId: string) {
  return { access_token: `token-${userId}`, user: { id: userId, email: `${userId}@example.test` } };
}

/** Replaces only the calls that would reach the login service. */
export function fakeLogin(userId: string | null) {
  const { auth } = getSupabase();
  const listeners = new Set<AuthListener>();
  const getSession = vi.spyOn(auth, "getSession").mockResolvedValue({
    data: { session: userId ? sessionFor(userId) : null },
    error: null,
  } as never);
  vi.spyOn(auth, "onAuthStateChange").mockImplementation(((listener: AuthListener) => {
    listeners.add(listener);
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
  }) as never);
  const announce = (event: string, id: string | null) =>
    listeners.forEach((listener) => listener(event, id ? sessionFor(id) : null));
  return { auth, getSession, announce };
}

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
