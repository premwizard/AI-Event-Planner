"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { PreviewBar } from "@/components/preview-bar";
import { createQueryClient } from "@/lib/query";
import { setupPath, SETUP_PATH, SIGN_IN_PATH, signInPath } from "@/lib/return-path";
import { SessionProvider } from "@/lib/session";
import { isPreview } from "@/lib/settings";

export function Providers({ children }: { children: ReactNode }) {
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
      {isPreview() && <PreviewBar />}
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
