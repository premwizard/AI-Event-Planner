import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError, hasCode } from "./api-error";

const MAX_RETRIES = 2;

interface Redirects {
  onLoginRequired: () => void;
  onWorkspaceRequired: () => void;
}

/**
 * Every API call goes through this client, by useQuery or useMutation, so the two failures
 * that mean "go to another page" are handled here once and never by a screen.
 */
export function createQueryClient({ onLoginRequired, onWorkspaceRequired }: Redirects) {
  function onError(error: unknown) {
    if (error instanceof ApiError && error.status === 401) onLoginRequired();
    if (hasCode(error, "workspace_required")) onWorkspaceRequired();
  }

  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < MAX_RETRIES && couldRecover(error),
        staleTime: 30_000,
        // By default queries wait silently while offline. Planners should see an error instead.
        networkMode: "always",
      },
      mutations: { networkMode: "always" },
    },
  });
}

/** True for errors that already lead to another page, so screens keep their loading state. */
export function isRedirecting(error: unknown): boolean {
  return (error instanceof ApiError && error.status === 401) || hasCode(error, "workspace_required");
}

function couldRecover(error: unknown): boolean {
  // After a timeout the planner has already waited long enough to be told.
  if (!(error instanceof ApiError) || error.code === "timeout") return false;
  return error.status === 0 || error.status >= 500;
}
