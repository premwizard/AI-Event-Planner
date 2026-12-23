"use client";

import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { useWorkspaceQuery } from "@/lib/workspace";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { data: workspace } = useWorkspaceQuery();
  return (
    <>
      <a
        href="#main"
        className="absolute -top-20 left-gutter z-20 bg-page p-2 underlined focus:top-2"
      >
        Skip to content
      </a>
      <AppHeader businessName={workspace?.business_name} />
      <main id="main" tabIndex={-1} className="px-gutter pb-s7 outline-none">
        <WorkspaceGate>{children}</WorkspaceGate>
      </main>
    </>
  );
}
