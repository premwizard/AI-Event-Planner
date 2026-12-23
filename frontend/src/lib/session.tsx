"use client";

import type { User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getSignedInUser, getSupabase } from "./auth";

/** Who is signed in. Never holds the token, which only supabase-js and apiFetch touch. */
export type SessionState =
  | { status: "loading" | "signed-out" | "unreachable" }
  | {
      status: "signed-in";
      userId: string;
      email?: string;
      /** True after opening the link in a password reset email, until the password is saved. */
      recovering: boolean;
    };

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
  /** Checks again, for the "unreachable" state. */
  retry: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<SessionState>({ status: "loading" });
  const lastUserId = useRef<string | null>(null);
  const recovering = useRef(false);

  const setUser = useCallback(
    (user: Pick<User, "id" | "email"> | null) => {
      const userId = user?.id ?? null;
      // One person's events must never flash up for the next person on the same computer.
      if (lastUserId.current && lastUserId.current !== userId) queryClient.clear();
      lastUserId.current = userId;
      setSession(
        user
          ? { status: "signed-in", userId: user.id, email: user.email, recovering: recovering.current }
          : { status: "signed-out" },
      );
    },
    [queryClient],
  );

  const check = useCallback(() => {
    getSignedInUser()
      // supabase-js reports an opened reset link one step after the session is ready. Waiting for
      // it keeps the new password page from first saying that the link has expired.
      .then((user) => new Promise<typeof user>((resolve) => setTimeout(() => resolve(user))))
      .then(setUser, () => setSession({ status: "unreachable" }));
  }, [setUser]);

  useEffect(() => {
    const { data } = getSupabase().auth.onAuthStateChange((event, current) => {
      // The first event reports a lost connection as signed out, so check() handles the start.
      if (event === "INITIAL_SESSION") return;
      if (event === "PASSWORD_RECOVERY") recovering.current = true;
      if (event === "USER_UPDATED" || event === "SIGNED_OUT") recovering.current = false;
      setUser(current?.user ?? null);
    });
    check();
    return () => data.subscription.unsubscribe();
  }, [check, setUser]);

  const retry = useCallback(() => {
    setSession({ status: "loading" });
    check();
  }, [check]);

  return <SessionContext value={{ session, retry }}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession needs a SessionProvider above it");
  return value;
}
