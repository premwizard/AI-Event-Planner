import type { Schemas } from "@/lib/api";
import { CATEGORIES, CATEGORY_NAMES, type Category } from "@/lib/event-names";

export type Service = Schemas["Service"];

export const SERVICE_NAMES: Record<Service, string> = {
  hire: "Hire",
  furniture: "Furniture",
  food: "Food",
  desserts: "Desserts",
  drinks: "Drinks",
  staff: "Staff",
  tableware: "Tableware",
  photos: "Photos",
  video: "Video",
  albums: "Albums",
  flowers: "Flowers",
  lighting: "Lighting",
  styling: "Styling",
  performance: "Performance",
  sound: "Sound",
  delivery: "Delivery",
  other: "Other",
};

/** The same lists as SERVICES in the backend, which refuses any other pair. */
const SERVICES: Record<Category, Service[]> = {
  venue: ["hire", "furniture", "staff"],
  catering: ["food", "desserts", "drinks", "staff", "tableware"],
  photography: ["photos", "video", "albums"],
  decor: ["flowers", "lighting", "styling", "furniture"],
  music: ["performance", "sound", "lighting"],
  other: [],
};

const inSeveral = (service: Service) =>
  Object.values(SERVICES).filter((services) => services.includes(service)).length > 1;

/** Says the category too when the service alone could belong to several. */
function label(category: Category, service: Service): string {
  const name = CATEGORY_NAMES[category];
  if (service === "other") return category === "other" ? "Other" : `Other ${name.toLowerCase()}`;
  const shared = service === "delivery" || inSeveral(service);
  return shared && category !== "other"
    ? `${name} ${SERVICE_NAMES[service].toLowerCase()}`
    : SERVICE_NAMES[service];
}

/** One choice sets both, so a line needs one control and not two. */
export const purposeOf = (category: Category, service: Service) => `${category}:${service}`;

export function readPurpose(purpose: string): { category: Category | null; service: Service | null } {
  const [category, service] = purpose.split(":");
  return { category: (category || null) as Category | null, service: (service || null) as Service | null };
}

export const PURPOSES = CATEGORIES.flatMap((category) =>
  [...SERVICES[category], "delivery" as const, "other" as const].map((service) => ({
    value: purposeOf(category, service),
    label: label(category, service),
    group: CATEGORY_NAMES[category],
  })),
);
