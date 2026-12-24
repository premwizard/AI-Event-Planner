"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getLogin, onLoginChange } from "./auth";

/** Who is signed in. Never holds the token, which only auth.ts and apiFetch touch. */
export type SessionState =
  | { status: "loading" | "signed-out" }
  | { status: "signed-in"; userId: string; email: string };

const DRAFT_PREFIX = "draft:";

/**
 * The session storage key for unsaved work, such as draftKey(userId, "price:42"). Drafts survive
 * an expired login and are removed when the planner signs out on purpose. The user id keeps one
 * person's draft from the next.
 */
export function draftKey(userId: string, name: string): string {
  return `${DRAFT_PREFIX}${userId}:${name}`;
}

/** Works by name, so it also finds drafts of screens that are not loaded at the moment. */
export function clearDrafts(): void {
  const names = Object.keys(sessionStorage).filter((name) => name.startsWith(DRAFT_PREFIX));
  for (const name of names) sessionStorage.removeItem(name);
}

interface SessionValue {
  session: SessionState;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<SessionState>({ status: "loading" });
  const lastUserId = useRef<string | null>(null);

  // The login is only in the browser, so the server and the first render show "loading".
  useEffect(() => {
    function read() {
      const login = getLogin();
      const userId = login?.userId ?? null;
      // One person's events must never flash up for the next person on the same computer.
      if (lastUserId.current && lastUserId.current !== userId) queryClient.clear();
      lastUserId.current = userId;
      setSession(
        login
          ? { status: "signed-in", userId: login.userId, email: login.email }
          : { status: "signed-out" },
      );
    }
    read();
    return onLoginChange(read);
  }, [queryClient]);

  return <SessionContext value={{ session }}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession needs a SessionProvider above it");
  return value;
}
