// Shows one state of a screen: events.html?state=empty. No value means the normal screen.
const screenState = new URLSearchParams(location.search).get("state") || "ready";
for (const part of document.querySelectorAll("[data-state]")) {
  part.hidden = !part.dataset.state.split(" ").includes(screenState);
}

// Whole amounts stay whole; pennies appear only when they exist.
function money(value) {
  const digits = Number.isInteger(Math.round(value * 100) / 100) ? 0 : 2;
  return value.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Accepts "1,700" as typed. Returns null for blank or unreadable text, never a guess.
function readAmount(text) {
  const cleaned = text.replaceAll(",", "").trim();
  return /^\d+(\.\d{1,2})?$/.test(cleaned) ? Number(cleaned) : null;
}
