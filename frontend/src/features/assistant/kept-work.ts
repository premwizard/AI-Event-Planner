"use client";

import { useCallback, useEffect, useState } from "react";
import { keepWork, loadText } from "@/features/quotes/unsaved-work";
import { useSession } from "@/lib/session";
import type { MessageContent, TaskContent } from "./assistant-api";

/** A question on its way, or one whose answer never arrived. */
export interface Asked {
  question: string;
  /** The same for every try, so that a lost reply does not ask twice. */
  requestId: string;
  /** Known once the server has stored the question. */
  runId: string | null;
  /** The runs that were there before, to recognise the new one when `runId` never arrived. */
  known: string[];
}

export type Edit = TaskContent | MessageContent;

interface Work {
  typed: string;
  asked: Asked | null;
  /** Suggestions as the planner changed them, by proposal. */
  edits: Record<string, Edit>;
}

const NOTHING: Work = { typed: "", asked: null, edits: {} };

export type KeptWork = Work & { change: (change: (work: Work) => Partial<Work>) => void };

/** Everything typed in the panel. It survives a reload, an expired login and a look at a source. */
export function useKeptWork(eventId: string): KeptWork {
  const { session } = useSession();
  const userId = session.status === "signed-in" ? session.userId : null;
  const name = `assistant:${eventId}`;
  const [work, setWork] = useState(() => load(userId ?? "", name));

  useEffect(() => {
    // Signing out has just cleared the drafts of this person.
    if (!userId) return;
    const empty = !work.typed && !work.asked && Object.keys(work.edits).length === 0;
    keepWork(userId, name, empty ? null : JSON.stringify(work));
  }, [userId, name, work]);

  const change = useCallback(
    (make: (work: Work) => Partial<Work>) => setWork((old) => ({ ...old, ...make(old) })),
    [],
  );
  return { ...work, change };
}

function load(userId: string, name: string): Work {
  try {
    const saved = JSON.parse(loadText(userId, name) || "null") as Partial<Work> | null;
    const asked = saved?.asked;
    return {
      typed: typeof saved?.typed === "string" ? saved.typed : "",
      asked: asked?.question && asked.requestId && Array.isArray(asked.known) ? asked : null,
      edits: saved?.edits ?? {},
    };
  } catch {
    return NOTHING;
  }
}

export function withoutEdit(edits: Work["edits"], id: string): Work["edits"] {
  return Object.fromEntries(Object.entries(edits).filter(([key]) => key !== id));
}
