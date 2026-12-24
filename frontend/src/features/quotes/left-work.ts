import { dropWork, isQuoteWork, keepWork, loadQuoteWork, loadWork, type QuoteWork } from "./unsaved-work";

/**
 * Quotes whose form was closed while they were being saved. They wait apart from the form's own
 * draft, so that a new quote never starts from one that may be saved already. A save that worked
 * removes its quote here. One that failed gives it back to the form.
 *
 * Kept with the other drafts, so signing out removes them and a reload does not.
 */
const leftName = (name: string) => `${name}:left`;

/** The saves that have no answer yet, by request id. */
const sending = new Set<string>();
const listeners = new Set<() => void>();

const askBeforeClosing = (event: BeforeUnloadEvent) => event.preventDefault();

/** Until it ends, the browser asks before the tab is closed, also when the form is gone. */
export function startSending(requestId: string): void {
  sending.add(requestId);
  window.addEventListener("beforeunload", askBeforeClosing);
}

export function endSending(requestId: string): void {
  sending.delete(requestId);
  if (sending.size === 0) window.removeEventListener("beforeunload", askBeforeClosing);
  for (const listener of listeners) listener();
}

/** Calls back when a quote may have been given back. */
export function onReturn(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function all(userId: string, name: string): QuoteWork[] {
  const works = loadWork(userId, leftName(name));
  return Array.isArray(works) ? works.filter(isQuoteWork) : [];
}

function keepAll(userId: string, name: string, works: QuoteWork[]): void {
  if (works.length > 0) keepWork(userId, leftName(name), works);
  else dropWork(userId, leftName(name));
}

/** The quotes that were not saved, as far as this browser knows. The oldest first. */
export const returnedWork = (userId: string, name: string) =>
  all(userId, name).filter((work) => !sending.has(work.requestId));

export function addLeft(userId: string, name: string, work: QuoteWork): void {
  keepAll(userId, name, [...all(userId, name), work]);
}

export function dropLeft(userId: string, name: string, requestId: string): void {
  keepAll(userId, name, all(userId, name).filter((work) => work.requestId !== requestId));
}

/** The form closes. A draft that is on its way to the API leaves the form's own place. */
export function leaveForm(userId: string, name: string, requestId: string): void {
  if (!sending.has(requestId)) return;
  const work = loadQuoteWork(userId, name);
  if (work) addLeft(userId, name, work);
  dropWork(userId, name);
}

/** A document can have one quote only, so what else was typed for it is offered at that quote. */
export function moveLeft(userId: string, from: string, to: string): void {
  const works = all(userId, from);
  if (from === to || works.length === 0) return;
  keepAll(userId, to, [...all(userId, to), ...works]);
  keepAll(userId, from, []);
}
