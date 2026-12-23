"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { createQueryClient } from "@/lib/query";
import { setupPath, SETUP_PATH, SIGN_IN_PATH, signInPath } from "@/lib/return-path";
import { SessionProvider } from "@/lib/session";
import { getSettings, SettingsError } from "@/lib/settings";
import { SettingsProblem } from "./settings-problem";

export function Providers({ children }: { children: ReactNode }) {
  const problem = findSettingsProblem();
  if (problem) return <SettingsProblem problem={problem} />;
  return <ConnectedProviders>{children}</ConnectedProviders>;
}

function ConnectedProviders({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [queryClient] = useState(() => {
    // Several requests can fail together. Once on the page they lead to, there is nothing to do.
    const leaveTo = (page: string, pathFor: (current: string) => string) => () => {
      const { pathname, search } = window.location;
      if (pathname !== page) router.replace(pathFor(pathname + search));
    };
    return createQueryClient({
      onLoginRequired: leaveTo(SIGN_IN_PATH, (current) => signInPath(current, { expired: true })),
      onWorkspaceRequired: leaveTo(SETUP_PATH, setupPath),
    });
  });

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

function findSettingsProblem(): string | null {
  try {
    getSettings();
    return null;
  } catch (error) {
    if (error instanceof SettingsError) return error.message;
    throw error;
  }
}
