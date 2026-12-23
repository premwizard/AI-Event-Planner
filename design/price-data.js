// Sample data. In the product every number here comes from the pricing service.
const guests = 180;
const pastEvents = [
  { name: "Rao wedding", when: "Sep 2025", guests: 200, venue: 5100, catering: 46, charged: 17200 },
  { name: "Lindqvist wedding", when: "Jun 2025", guests: 150, venue: 4200, catering: 43, charged: 12800 },
  { name: "Okafor wedding", when: "May 2026", guests: 160, venue: 4500, catering: 41, photography: 1500, charged: 15100 },
  { name: "Shah wedding", when: "Nov 2025", guests: 210, venue: 4900, catering: 38, photography: 1900, charged: 17700 },
];

// "source" says where the number came from. It decides ink or pencil and the words beside it.
const categories = [
  { key: "venue", name: "Venue", amount: 4800, source: "quote", vendor: "The Orchard House" },
  { key: "catering", name: "Catering", perGuest: true, source: "past", quotes: 3 },
  { key: "photography", name: "Photography", source: "past" },
  { key: "music", name: "Music", source: "none" },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function pastFor(category) {
  // ?state=new shows the screen for a planner with no history
  if (screenState === "new") return [];
  return pastEvents.filter((event) => event[category.key] !== undefined);
}

function estimate(category) {
  const past = pastFor(category);
  if (past.length === 0) return null;
  return median(past.map((event) => event[category.key])) * (category.perGuest ? guests : 1);
}
