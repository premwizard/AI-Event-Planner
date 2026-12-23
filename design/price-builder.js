const byId = (id) => document.getElementById(id);

for (const category of categories) {
  if (category.source === "past") category.amount = estimate(category);
  if (category.amount == null) { category.amount = null; category.source = "none"; }
}

// Draws past values as dots. Returns a function that moves this event's bar.
function drawStrip(holder, values, suffix = "") {
  if (values.length === 0) { holder.innerHTML = ""; return () => {}; }
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * 0.45;
  const place = (value) => ((value - low + pad) / (high - low + pad * 2)) * 100;
  const dots = values.map((value) => `<i class="dot" style="left:${place(value)}%"></i>`).join("");
  holder.innerHTML = `<i class="span" style="left:${place(low)}%;right:${100 - place(high)}%"></i>${dots}
    <span class="tick" style="left:${place(low)}%">${money(low)}</span>
    <span class="tick" style="left:${place(high)}%">${money(high)}${suffix}</span><i class="this"></i>`;
  const bar = holder.querySelector(".this");
  return (value) => {
    bar.hidden = value === null;
    if (value === null) return;
    const at = place(value);
    bar.style.left = `${Math.max(0, Math.min(100, at))}%`;
    bar.className = at > 100 ? "this over high" : at < 0 ? "this over low" : "this";
  };
}

function basisFor(category) {
  const past = pastFor(category);
  const count = past.length;
  const show = `<button class="plain" type="button" data-do="proof" aria-expanded="${Boolean(category.open)}">${count} past event${count === 1 ? "" : "s"}</button>`;
  if (category.source === "unneeded") return `<p>Not needed</p><button class="plain" type="button" data-do="restore">Add it back</button>`;
  if (category.source === "quote") return `<p><a href="quote-review.html">${category.vendor}</a>, chosen quote</p>${count ? show : ""}`;
  const old = category.key === "venue" ? 4800 : estimate(category);
  const undo = old === null ? "" : `<button class="plain" type="button" data-do="undo">Go back to ${money(old)}</button>`;
  if (category.source === "typed") return `<p>Your number</p>${undo}`;
  if (category.source === "none") return `<p>${undo || "No past events to go on"}</p><button class="alt" type="button" data-do="unneeded">Not needed</button>`;
  if (count < 3) return `<p><span class="mark">Low confidence</span></p><p>Middle of only ${show}</p>`;
  const rate = category.perGuest ? `${money(category.amount / guests)} a guest, middle of ` : "Middle of ";
  return `<p>${rate}${show}</p>${category.quotes ? `<a href="quote-comparison.html">Use a quote instead</a>` : ""}`;
}

function proofFor(category) {
  const rows = pastFor(category).map((event) => `<tr><td>${event.name}</td><td>${event.when}</td>
    <td>${event.guests}</td><td>${money(event[category.key])}</td></tr>`).join("");
  return `<table><thead><tr><th>Event</th><th><span class="sr">Month</span></th><th>Guests</th>
    <th>${category.perGuest ? "Paid a guest" : "Paid"}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

for (const category of categories) {
  const line = document.createElement("section");
  line.className = "line";
  line.innerHTML = `<h2>${category.name}</h2><div class="strip"></div>
    <div class="amount"><input class="field" inputmode="decimal" autocomplete="off" aria-label="${category.name} cost" aria-describedby="basis-${category.key}"></div>
    <div class="basis" id="basis-${category.key}"></div><div class="proof" hidden></div>`;
  byId("lines").append(line);
  const values = pastFor(category).map((event) => event[category.key]);
  category.line = line;
  category.input = line.querySelector("input");
  category.input.value = category.amount === null ? "" : money(category.amount);
  category.moveBar = drawStrip(line.querySelector(".strip"), values, category.perGuest ? " a guest" : "");
  line.querySelector(".proof").innerHTML = proofFor(category);

  category.input.addEventListener("input", () => {
    const amount = readAmount(category.input.value);
    const blank = category.input.value.trim() === "";
    category.input.setAttribute("aria-invalid", String(amount === null && !blank));
    category.amount = amount;
    category.source = blank ? "none" : "typed";
    drawAll();
  });
  category.input.addEventListener("blur", () => {
    if (category.amount !== null) category.input.value = money(category.amount);
  });
  line.addEventListener("click", (event) => {
    const action = event.target.dataset.do;
    if (!action) return;
    if (action === "proof") category.open = !category.open;
    if (action === "unneeded") category.source = "unneeded";
    if (action === "restore") category.source = "none";
    if (action === "undo") {
      const wasQuote = category.key === "venue";
      category.source = wasQuote ? "quote" : "past";
      category.amount = wasQuote ? 4800 : estimate(category);
      category.input.value = money(category.amount);
      category.input.setAttribute("aria-invalid", "false");
    }
    drawAll();
    (line.querySelector("[data-do]") || category.input).focus(); // redrawing replaced the pressed button
  });
}

const chargedBefore = screenState === "new" ? [] : pastEvents.map((event) => event.charged);
const moveClientBar = drawStrip(byId("client-strip"), chargedBefore, " charged before");

// Low and high ends use past events only where no quote or typed number has settled the cost.
function costRange() {
  let low = 0;
  let high = 0;
  for (const category of categories) {
    if (category.source === "past") {
      const values = pastFor(category).map((event) => event[category.key] * (category.perGuest ? guests : 1));
      low += Math.min(...values);
      high += Math.max(...values);
    } else if (category.source !== "unneeded") {
      low += category.amount || 0;
      high += category.amount || 0;
    }
  }
  return { low, high };
}

function drawAll() {
  for (const category of categories) {
    category.input.classList.toggle("soft", category.source === "past");
    category.input.classList.toggle("none", category.source === "none");
    category.input.hidden = category.source === "unneeded";
    category.line.querySelector(".basis").innerHTML = basisFor(category);
    category.line.querySelector(".proof").hidden = !category.open;
    category.moveBar(category.amount === null ? null : category.amount / (category.perGuest ? guests : 1));
  }
  const cost = categories.reduce((sum, one) => sum + (one.source === "unneeded" ? 0 : one.amount || 0), 0);
  const rate = readAmount(byId("charge").value);
  const kind = byId("charge-kind").value;
  const charge = Math.round((kind === "flat" ? rate || 0 : cost * (rate || 0) / 100) * 100) / 100;
  const missing = categories.find((one) => one.source !== "unneeded" && one.amount === null);
  const { low, high } = costRange();

  byId("cost").textContent = money(cost);
  const range = low === high ? "" : `Range ${money(low)} to ${money(high)}`;
  byId("range").textContent = missing ? `Without ${missing.name.toLowerCase()}. ${range}` : range;
  // A total is only as firm as its softest line
  const soft = Boolean(missing) || categories.some((one) => one.source === "past");
  byId("cost").classList.toggle("pencil", soft);
  byId("price").classList.toggle("pencil", soft);
  byId("charge-amount").textContent = money(charge);
  byId("charge-note").textContent = kind === "markup" ? "Not shown to the client" : "Shown to the client as a planning fee";
  byId("unit").hidden = kind === "flat";
  byId("price").textContent = money(cost + charge);
  moveClientBar(cost > 0 ? cost + charge : null);
  byId("save").textContent = missing ? `Add ${missing.name.toLowerCase()} cost` : rate === null ? "Enter your charge" : "Save client quote";
  return { missing, rate, kind, charge, price: cost + charge };
}

byId("charge").addEventListener("input", drawAll);
byId("charge-kind").addEventListener("change", () => {
  const kind = byId("charge-kind").value;
  byId("charge").value = kind === "flat" ? "2,500" : "20";
  byId("charge").setAttribute("aria-label", { markup: "Markup, percent", flat: "Flat fee", percent: "Fee, percent" }[kind]);
  drawAll();
});
byId("save").addEventListener("click", () => {
  const { missing, rate, kind, charge, price } = drawAll();
  if (missing) return missing.input.focus();
  if (rate === null) return byId("charge").focus();
  const wanted = categories.filter((one) => one.source !== "unneeded").map((one) => one.key);
  const query = new URLSearchParams({ price, services: wanted.join(",") });
  if (kind !== "markup") query.set("fee", charge); // a fee is shown to the client, markup never is
  location.href = `client-quote-print.html?${query}`;
});

// Announce the new price once typing pauses, not on every key.
let wait;
byId("main").addEventListener("input", () => {
  clearTimeout(wait);
  wait = setTimeout(() => { byId("spoken").textContent = `Client price ${byId("price").textContent}`; }, 700);
});
drawAll();
