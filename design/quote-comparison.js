const byId = (id) => document.getElementById(id);
const guests = 180;
const estimate = 7560; // 42 a guest, the past-event median
const otherCosts = 4800 + 1700; // venue quote and photography estimate
const markup = 0.2;

const parts = ["Dinner", "Canapés", "Desserts", "Serving staff", "Tableware", "Delivery"];
const vendors = [
  { name: "Saffron Table", lines: { Dinner: 5220, Canapés: 720, "Serving staff": 900, Tableware: 360, Delivery: 100 },
    tax: 365, deposit: 1533, depositRate: "20%", ends: "8 Jan", headcount: "14 days before" },
  { name: "Green Fork Kitchen", lines: { Dinner: 4680, Desserts: 540, "Serving staff": 960, Tableware: 540, Delivery: 120 },
    tax: null, deposit: 3420, depositRate: "50%", highDeposit: true, ends: "28 Dec", endsSoon: "in 4 days", headcount: "30 days before", early: true },
  { name: "Mithai House", lines: { Desserts: 720, Delivery: 80 }, dessertsOnly: true,
    tax: 40, deposit: 420, depositRate: "50%", highDeposit: true, ends: "31 Jan", headcount: "7 days before" },
];
for (const vendor of vendors) {
  vendor.total = Object.values(vendor.lines).reduce((sum, amount) => sum + amount, 0) + (vendor.tax || 0);
}

const mark = (text) => `<span class="mark">${text}</span>`;
const cell = (content, gone) => `<div role="cell" class="${gone ? "gone" : ""}">${content}</div>`;
const row = (label, cells) => `<div role="row"><div role="rowheader">${label}</div>${cells.join("")}</div>`;

function heading(vendor, index) {
  const why = vendor.tax === null ? mark("Tax not stated") : vendor.dessertsOnly ? "Desserts only" : "";
  return `<div role="columnheader" class="pick"><label>
    <span class="vendor"><input type="checkbox" value="${index}">${vendor.name}</span>
    <span class="total">${money(vendor.total)}</span><span class="why">${why}</span></label></div>`;
}
function partCell(vendor, part) {
  const amount = vendor.lines[part];
  return amount === undefined ? cell("<span>Not included</span>", true) : cell(`<b>${money(amount)}</b>`);
}
function againstPast(vendor) {
  if (vendor.dessertsOnly) return cell('<span class="quiet">Nothing to compare</span>');
  const gap = vendor.total - estimate;
  return cell(`<b>${money(Math.abs(gap))} ${gap < 0 ? "less" : "more"}</b>`);
}

const table = byId("table");
table.style.setProperty("--vendors", vendors.length);
table.innerHTML = [
  `<div role="row" class="section"><div role="columnheader"><span class="sr">Vendor</span></div>${vendors.map(heading).join("")}</div>`,
  row("A guest", vendors.map((one) => cell(`<b>${(one.total / guests).toFixed(2)}</b>`))),
  row("Against past events <small>42 a guest</small>", vendors.map(againstPast)),
  ...parts.map((part) => row(part, vendors.map((one) => partCell(one, part)))),
  row("Tax", vendors.map((one) => one.tax === null ? cell(mark("Not stated")) : cell(`<b>${money(one.tax)}</b>`))),
  row("Deposit", vendors.map((one) => cell(`<b>${money(one.deposit)}</b> <small>${one.highDeposit ? mark(one.depositRate) : one.depositRate}</small>`))),
  row("Offer ends", vendors.map((one) => cell(`<b>${one.ends}</b>${one.endsSoon ? ` <small>${mark(one.endsSoon)}</small>` : ""}`))),
  row("Final headcount", vendors.map((one) => cell(one.early ? mark(one.headcount) : one.headcount))),
].join("");

function update() {
  const boxes = [...table.querySelectorAll(".pick input")];
  const chosen = vendors.filter((_, index) => boxes[index].checked);
  const catering = chosen.length ? chosen.reduce((sum, one) => sum + one.total, 0) : estimate;
  const cost = otherCosts + catering;
  const price = cost * (1 + markup);

  // Selection shades the full column, not only the checkbox
  for (const line of table.querySelectorAll('[role="row"]')) {
    [...line.querySelectorAll('[role="cell"]')].forEach((one, index) => one.classList.toggle("on", boxes[index].checked));
  }
  // Estimates stay in pencil until a quote replaces them
  const show = (id, now, before) => {
    const was = chosen.length ? `<s><span class="sr">was </span>${money(before)}</s>` : "";
    const firm = id === "catering" && chosen.length > 0; // cost and price still hold the photography estimate
    byId(id).innerHTML = `${was}<span class="${firm ? "" : "pencil"}">${money(now)}</span>`;
  };
  show("catering", catering, estimate);
  show("cost", cost, otherCosts + estimate);
  show("price", price, (otherCosts + estimate) * (1 + markup));

  // Two vendors are fine, paying twice for the same thing usually is not
  const twice = parts.filter((part) => part !== "Delivery" && chosen.filter((one) => one.lines[part]).length > 1);
  byId("overlap").innerHTML = twice.length ? mark(`Paid twice: ${twice.join(", ").toLowerCase()}`) : "";
  byId("use").textContent = chosen.length > 1 ? `Use these ${chosen.length} quotes` : chosen.length ? `Use ${chosen[0].name}` : "Choose a vendor";
}
table.addEventListener("change", update);
byId("use").addEventListener("click", () => {
  const first = table.querySelector(".pick input");
  if (table.querySelector(".pick input:checked")) location.href = "event-workspace.html";
  else first.focus();
});
// ?pick=0,2 opens with vendors already chosen
for (const index of (new URLSearchParams(location.search).get("pick") || "").split(",").filter(Boolean)) {
  table.querySelectorAll(".pick input")[index].checked = true;
}
update();
