import type { Schemas } from "./api";

export type Stage = Schemas["Stage"];
export type EventType = Schemas["EventType"];
export type Category = Schemas["Category"];

/** The API's fixed choices in the words planners read, in the order they are offered. */
export const STAGE_NAMES: Record<Stage, string> = {
  inquiry: "Inquiry",
  quoted: "Quoted",
  booked: "Booked",
  planning: "Planning",
  event_week: "Event week",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** The stages with work still to do, in order. An event moves freely among them. */
export const ACTIVE_STAGES: Stage[] = ["inquiry", "quoted", "booked", "planning", "event_week"];

export const EVENT_TYPE_NAMES: Record<EventType, string> = {
  wedding: "Wedding",
  corporate: "Corporate",
  birthday: "Birthday",
  other: "Other",
};

export const CATEGORY_NAMES: Record<Category, string> = {
  venue: "Venue",
  catering: "Catering",
  photography: "Photography",
  decor: "Decor",
  music: "Music",
  other: "Other",
};

export const CATEGORIES = Object.keys(CATEGORY_NAMES) as Category[];

/** Before booking, the date and the price are only pencilled in. */
export function isBooked(stage: Stage): boolean {
  return stage !== "inquiry" && stage !== "quoted" && stage !== "cancelled";
}
