/** Invented quotes and papers for one event, so that comparing, searching and asking have something to work on. */

export const PAPERS_FOR = "Mehta wedding";

const line = (description, service, amount) => ({ description, category: "catering", service, amount });

/** Both already checked by the planner. expires: days from today. */
export const QUOTES = [
  {
    vendor_name: "Green Fork Kitchen",
    total: "285000",
    tax_included: "yes",
    deposit: "142500",
    expires: 21,
    terms: "Half in advance, the rest a week before the event.",
    items: [line("Vegetarian dinner for 180", "food", "252000"), line("Waiters", "staff", "33000")],
  },
  {
    vendor_name: "Saffron Table",
    total: "312000",
    tax_included: "yes",
    deposit: "78000",
    expires: 9,
    terms: "A quarter in advance. Free tasting for four.",
    items: [
      line("Dinner for 180", "food", "243000"),
      line("Dessert table", "desserts", "36000"),
      line("Waiters", "staff", "33000"),
    ],
  },
];

export const PAPERS = [
  {
    name: "Orchard House agreement.txt",
    kind: "contract",
    text: `ORCHARD HOUSE HIRE AGREEMENT

1. Hire
The hall and the garden are hired from 9 am to 11 pm on the day of the event. Setting up may begin at 7 am if this is agreed a week before.
Each extra hour costs Rs. 12,000.

2. Payment
A deposit of Rs. 1,45,000 is due when this agreement is signed.
The rest must reach us 14 days before the event.

3. Cancellation
If the client cancels more than 90 days before the event, the deposit is returned less Rs. 10,000.
If the client cancels later, half of the hire fee is kept.

4. Food and drink
The client may choose any licensed caterer.
Clients may bring their own wine. Corkage is Rs. 600 a bottle.

5. Music
Amplified music in the garden ends at 10 pm. Indoors it may go on until 11 pm.

6. Damage
A security sum of Rs. 50,000 is returned within 10 days if nothing is damaged. Candles must stand in glass holders.
`,
  },
  {
    name: "Call with Anika.txt",
    kind: "note",
    text: `CALL WITH ANIKA

Food
Vegetarian only. Two guests are allergic to nuts, so the desserts must be free of them.

Ceremony
The ceremony is in the garden at 5 pm. If it rains, it moves into the hall.

Wishes
Marigolds rather than roses. No fireworks, because of the horses next door.
`,
  },
];
