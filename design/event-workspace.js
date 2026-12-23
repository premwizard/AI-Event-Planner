const byId = (id) => document.getElementById(id);
const stages = [...document.querySelectorAll(".track li")];
let current = 0;

function openTasks() {
  return document.querySelectorAll("#list input:not(:checked)").length;
}

function drawStages() {
  stages.forEach((stage, index) => {
    stage.classList.toggle("done", index < current);
    stage.toggleAttribute("aria-current", false);
    if (index === current) stage.setAttribute("aria-current", "step");
  });
  const next = stages[current + 1];
  byId("move-on").hidden = !next;
  byId("cancel").hidden = !next; // a completed event cannot be cancelled
  if (next) byId("move-on").textContent = `Move to ${next.textContent}`;
}

// Open tasks warn but never block, as the spec requires.
let onYes = () => {};
function askFirst(warning, yes, action) {
  byId("warning").textContent = warning;
  byId("yes").textContent = yes;
  byId("move").hidden = true;
  byId("confirm").hidden = false;
  byId("yes").focus();
  onYes = action;
}
function closeQuestion() {
  byId("confirm").hidden = true;
  byId("move").hidden = false;
  byId("move-on").focus();
}
function moveOn() {
  current += 1;
  drawStages();
}
byId("move-on").addEventListener("click", () => {
  const left = openTasks();
  if (left === 0) return moveOn();
  askFirst(left === 1 ? "1 task is still open." : `${left} tasks are still open.`, "Move anyway", moveOn);
});
byId("cancel").addEventListener("click", () => {
  askFirst("Cancel the Mehta wedding?", "Cancel event", () => {
    byId("cancelled").hidden = false;
    byId("cancel").hidden = byId("move-on").hidden = true;
  });
});
byId("yes").addEventListener("click", () => { onYes(); closeQuestion(); });
byId("no").addEventListener("click", closeQuestion);

byId("add").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = event.target.querySelector("input");
  if (!input.value.trim()) return;
  const row = document.createElement("li");
  row.innerHTML = '<span></span><label><input type="checkbox"></label>';
  row.querySelector("label").append(input.value.trim()); // append keeps typed text as text
  byId("list").append(row);
  input.value = "";
});

// Approval: nothing is saved until one of these is pressed.
function settle(message) {
  byId("wait").hidden = true;
  byId("waiting").hidden = true;
  byId("result").textContent = message;
  byId("result").hidden = false;
}
byId("approve").addEventListener("click", () => settle("Draft saved. Copy it from Green Fork Kitchen when you are ready to send."));
byId("reject").addEventListener("click", () => settle("Draft discarded."));
byId("edit").addEventListener("click", () => {
  byId("draft").readOnly = false;
  byId("draft").focus();
  byId("edit").hidden = true;
});
document.querySelector(".ask").addEventListener("submit", (event) => event.preventDefault());

// On small screens the assistant covers the page, so the page behind must leave the tab order.
function showAssistant(open) {
  byId("aside").classList.toggle("open", open);
  byId("main").inert = open;
  document.querySelector(".bar").inert = open;
  byId(open ? "shut" : "open").focus();
}
byId("open").addEventListener("click", () => showAssistant(true));
byId("shut").addEventListener("click", () => showAssistant(false));
byId("aside").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && byId("aside").classList.contains("open")) showAssistant(false);
});
const narrow = matchMedia("(max-width: 1100px)").matches;
if (narrow && (screenState !== "ready" || location.hash === "#assistant")) showAssistant(true);
