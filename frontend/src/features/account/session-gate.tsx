"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { LoadingLines } from "@/components/loading-lines";
import { classNames } from "@/lib/class-names";
import { signInPath } from "@/lib/return-path";
import { useSession } from "@/lib/session";

interface SessionGateProps {
  children: ReactNode;
  /** For pages whose layout has no main element or margins of its own. */
  standalone?: boolean;
}

/** Shows its children only to a signed-in planner. Others go to sign-in and come back here. */
export function SessionGate({ children, standalone = false }: SessionGateProps) {
  const router = useRouter();
  const { session } = useSession();
  const signedOut = session.status === "signed-out";

  useEffect(() => {
    if (signedOut) router.replace(signInPath(window.location.pathname + window.location.search));
  }, [signedOut, router]);

  if (session.status === "signed-in") return children;
  const Frame = standalone ? "main" : "div";
  return (
    <Frame className={classNames("py-s7", standalone && "px-gutter")}>
      <LoadingLines label="Loading" />
    </Frame>
  );
}
