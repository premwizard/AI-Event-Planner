"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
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
  const { session, retry } = useSession();
  const signedOut = session.status === "signed-out";

  useEffect(() => {
    if (signedOut) router.replace(signInPath(window.location.pathname + window.location.search));
  }, [signedOut, router]);

  if (session.status === "signed-in") return children;
  const Frame = standalone ? "main" : "div";
  const frameLook = classNames("py-s7", standalone && "px-gutter");
  if (session.status === "unreachable") {
    return (
      <Frame className={frameLook}>
        <Notice
          alert
          level={1}
          title="No connection"
          actions={<Button look="go" onClick={retry}>Try again</Button>}
        >
          <p>You are still signed in and nothing has been lost.</p>
        </Notice>
      </Frame>
    );
  }
  return (
    <Frame className={frameLook}>
      <LoadingLines label="Loading" />
    </Frame>
  );
}
