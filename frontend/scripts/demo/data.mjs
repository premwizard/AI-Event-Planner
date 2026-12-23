/** The demo planner's events. Amounts are in rupees and every date counts from today. */

export const PASSWORD = "demo-password";
export const READY_PLANNER = {
  email: "ready@demo.test",
  workspace: {
    business_name: "Juniper and Vale",
    currency: "INR",
    charge_kind: "markup",
    charge_value: "20",
    yearly_increase: "5",
    client_tax_rate: "18",
  },
};
export const NEW_PLANNER = {
  email: "new@demo.test",
  workspace: { business_name: "Saffron Lane Events", currency: "INR" },
};

const ALL = ["venue", "catering", "photography", "decor"];

/** days: until the event. tasks: [title, days until due]. quotes: how many to save. */
export const EVENTS = [
  ["Okonkwo Reyes wedding", "Ada Okonkwo", "wedding", 190, 9, "event_week", ALL, 1, [["Final headcount to the caterer", -2], ["Print the seating plan", 4]]],
  ["Farah wedding", "Leila Farah", "wedding", 210, -12, "event_week", ALL, 1, []],
  ["Mehta wedding", "Anika and Rohan Mehta", "wedding", 180, 114, "inquiry", [...ALL, "music"], 0, [["Compare catering quotes", -2], ["Choose a caterer", 4], ["Ask two photographers for quotes", 12]]],
  ["Hartley wedding", "Tom Hartley", "wedding", 200, 163, "quoted", ALL, 2, [["Follow up on the quote", 0]]],
  ["Bauer anniversary", "Greta Bauer", "other", 60, 50, "booked", ["venue", "catering"], 1, [["Menu tasting", 16], ["Choose the cake", 36]]],
  ["Castellano wedding", "Marco Castellano", "wedding", 220, 86, "planning", ALL, 1, [["Pay the florist deposit", 22], ["Book the shuttle", 41], ["Walk through the venue", 55], ["Confirm the menu", 72]]],
  ["Lindgren wedding", "Elsa Lindgren", "wedding", 170, 149, "booked", ALL, 1, [["Choose a photographer", 39], ["Send the invitations", 80]]],
  [
    "Venkataraman Subramaniam and Krishnamurthy Balasubramanian families' three-day wedding celebration at the lake palace",
    "Lakshmi Venkataraman Subramaniam", "wedding", 420, 128, "quoted", [...ALL, "music", "other"], 1,
    [["Visit the lake palace", -5], ["Agree the ferry times", 18]],
  ],
  ["Northwind annual dinner", "Northwind Traders", "corporate", 150, 31, "planning", ["venue", "catering", "music"], 1, [["Approve the stage plan", 6]]],
  ["Iyer sixtieth birthday", "Suresh Iyer", "birthday", 80, 24, "booked", ["venue", "catering", "decor"], 1, [["Order the garlands", -1]]],
  ["Contoso product launch", "Contoso", "corporate", 600, 70, "inquiry", ["venue", "catering", "decor"], 0, []],
  ["Das naming ceremony", "Priya Das", "other", 45, 210, "inquiry", ["catering", "music"], 0, [["Call back about the date", 2]]],
].map(([name, client_name, event_type, guest_count, days, stage, needed_categories, quotes, tasks]) => ({
  event: { name, client_name, event_type, guest_count, needed_categories },
  days,
  stage,
  quotes,
  tasks,
}));

const WEDDINGS = [
  "Rao", "Kapoor", "Fernandes", "Nair", "Sethi", "Pillai", "Bose", "Khanna", "Menon", "Joshi",
  "Chopra", "Reddy", "Dutta", "Shetty", "Malhotra", "Thomas", "Gupta", "Ahmed", "Verma", "Kulkarni",
];

/**
 * Thirty finished events, uneven on purpose. Weddings of about 200 guests have plenty of history,
 * photography only two examples, music none, and dinners and birthdays very few.
 */
export function pastEvents() {
  const weddings = WEDDINGS.map((family, index) => {
    const guests = 150 + ((index * 37) % 110);
    const costs = {
      venue: 380_000 + ((index * 53_000) % 190_000),
      catering: guests * (1_150 + ((index * 70) % 420)),
      decor: 160_000 + ((index * 31_000) % 120_000),
      ...(index < 2 && { photography: 140_000 + index * 35_000 }),
    };
    return past(`${family} wedding`, "wedding", guests, 40 + index * 45, costs);
  });
  const dinners = [140, 160, 90, 85, 95].map((guests, index) =>
    past(`Company dinner ${index + 1}`, "corporate", guests, 60 + index * 130, {
      venue: 210_000 + index * 18_000,
      catering: guests * (1_300 + index * 60),
    }),
  );
  const birthdays = [70, 75, 85, 90, 40].map((guests, index) =>
    past(`Birthday party ${index + 1}`, "birthday", guests, 75 + index * 110, {
      venue: 60_000 + index * 9_000,
      catering: guests * (850 + index * 45),
      ...(index < 2 && { decor: 38_000 + index * 11_500 }),
    }),
  );
  return [...weddings, ...dinners, ...birthdays];
}

function past(name, event_type, guest_count, daysAgo, costs) {
  const total = Object.values(costs).reduce((sum, cost) => sum + cost, 0);
  // Every seventh or so has no recorded price, as real history does.
  const charged_amount = daysAgo % 7 === 0 ? null : String(Math.round(total * 1.2));
  const amounts = Object.fromEntries(Object.entries(costs).map(([key, cost]) => [key, String(cost)]));
  return { days: -daysAgo, event: { name, event_type, guest_count, charged_amount, costs: amounts } };
}
