const byId = (id) => document.getElementById(id);
const categories = ["Venue", "Catering", "Photography", "Decor", "Music", "Other"];
const lines = [
  { text: "Seasonal dinner, two courses", amount: 4680, source: 0 },
  { text: "Dessert table", amount: 540, source: 1 },
  { text: "Waiting staff", amount: 960, source: 2 },
  { text: "Plates, glassware and cutlery", amount: 540, source: 3 },
  { text: "Delivery and collection", amount: 120, source: 4 },
];

function addLine(line, after) {
  const row = document.createElement("div");
  row.className = "item";
  row.innerHTML = `<input class="field" aria-label="Item" data-for="line-${line.source}">
    <select class="field" aria-label="Category" data-for="line-${line.source}">
      ${categories.map((name) => `<option${name === "Catering" ? " selected" : ""}>${name}</option>`).join("")}</select>
    <input class="field cost" aria-label="Amount" inputmode="decimal" data-for="line-${line.source}">
    <button class="plain" type="button" aria-label="Split ${line.text}">Split</button>`;
  const [text, amount] = row.querySelectorAll("input");
  text.value = line.text; // set as a value: quote text is untrusted and never becomes markup
  amount.value = line.amount === null ? "" : money(line.amount);
  row.querySelector("button").addEventListener("click", () => {
    // The planner divides a package price; the app never guesses the shares
    const extra = addLine({ text: line.text, amount: null, source: line.source }, row);
    extra.querySelector("select").value = "Other";
    check();
    amount.focus();
    amount.select();
  });
  if (after) after.after(row);
  else byId("items").append(row);
  return row;
}
lines.forEach((line) => addLine(line));

function check() {
  const amounts = [...document.querySelectorAll(".cost")].map((input) => readAmount(input.value));
  const sum = amounts.reduce((total, amount) => total + (amount || 0), 0);
  const tax = readAmount(byId("tax").value);
  const total = readAmount(byId("total").value);
  const gap = Math.round((sum + (tax || 0) - (total || 0)) * 100) / 100;
  const unread = amounts.includes(null);
  const parts = tax ? "Lines and tax" : "Lines";

  let verdict = `<span>${parts} add up to ${money(sum + (tax || 0))}</span>`;
  if (unread) verdict = `<span class="mark">One line needs an amount</span>`;
  else if (total === null) verdict = `<span class="mark">Enter the quote total</span>`;
  else if (gap !== 0) verdict = `<span class="late">${parts} are ${money(Math.abs(gap))} ${gap > 0 ? "over" : "under"} the quote total</span>`;
  byId("verdict").innerHTML = verdict;
  byId("tax-pair").classList.toggle("blank", tax === null);
  return !unread && total !== null && gap === 0;
}

// Light up the words in the original that a field came from.
function light(key) {
  document.querySelectorAll(".lit").forEach((one) => one.classList.remove("lit"));
  const origin = document.querySelector(`[data-src="${key}"]`);
  if (!origin) return;
  origin.classList.add("lit");
  const pane = byId("source");
  const offset = origin.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  if (offset < 20 || offset > pane.clientHeight - 60) {
    pane.scrollTop += offset - pane.clientHeight / 3; // moves only the document pane
  }
}
const form = byId("fields");
form.addEventListener("focusin", (event) => light(event.target.dataset.for));
form.addEventListener("input", check);

// The other direction: click the original to reach its field.
byId("source").addEventListener("click", (event) => {
  const origin = event.target.closest("[data-src]");
  if (origin) form.querySelector(`[data-for="${origin.dataset.src}"]`)?.focus();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (check()) location.href = "quote-comparison.html";
  else ([...document.querySelectorAll(".cost")].find((input) => readAmount(input.value) === null) || byId("total")).focus();
});
check();
// ?focus=line-2 opens with one field already being checked
const wanted = new URLSearchParams(location.search).get("focus");
if (wanted && screenState === "ready") form.querySelector(`[data-for="${wanted}"]`)?.focus();
