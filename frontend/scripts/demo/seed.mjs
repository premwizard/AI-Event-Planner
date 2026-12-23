/** Fills the demo through the real API, so the data always obeys the real rules. */
import { PUBLIC_KEY } from "../../tests/fake-auth/server.mjs";
import { EVENTS, NEW_PLANNER, PASSWORD, pastEvents, READY_PLANNER } from "./data.mjs";

/** Stands in for the planner's own numbers where history has nothing to offer. */
const TYPED_AMOUNT = "85000";

/** Accounts live in the fake login's memory, so they are made again on every start. */
export async function createLogins(settings) {
  for (const { email } of [READY_PLANNER, NEW_PLANNER]) {
    await authCall(settings, "signup", email, [200, 422]);
  }
}

/** Does nothing when the data is already there. */
export async function seed(settings) {
  const ready = await connect(settings, READY_PLANNER.email);
  if (await ready.has("/workspaces/me")) return false;
  await ready.post("/workspaces", READY_PLANNER.workspace);
  for (const { days, event } of pastEvents()) {
    await ready.post("/past-events", { ...event, event_date: dayFromToday(days) });
  }
  for (const item of EVENTS) await addEvent(ready, item);

  const fresh = await connect(settings, NEW_PLANNER.email);
  if (!(await fresh.has("/workspaces/me"))) await fresh.post("/workspaces", NEW_PLANNER.workspace);
  return true;
}

async function addEvent(api, { event, days, stage, quotes, tasks }) {
  const saved = await api.post("/events", { ...event, event_date: dayFromToday(days) });
  const path = `/events/${saved.id}`;
  const stages = ["inquiry", "quoted", "booked", "planning", "event_week"];
  const { items } = await api.get(`${path}/tasks`);
  for (const task of items) {
    const behind = stages.indexOf(task.stage) < stages.indexOf(stage);
    if (behind) await api.patch(`/tasks/${task.id}`, { done: true });
  }
  if (stage !== "inquiry") await api.post(`${path}/stage`, { stage });
  for (const [title, due] of tasks) {
    await api.post(`${path}/tasks`, { title, due_date: dayFromToday(due) });
  }
  for (let version = 0; version < quotes; version += 1) {
    const price = await api.get(`${path}/price`);
    await api.put(`${path}/price`, {
      // The second quote of an event is the cheaper one the client asked for.
      charge_kind: price.charge_kind,
      charge_value: version === 0 ? price.charge_value : "15",
      overrides: Object.fromEntries(price.missing.map((category) => [category, TYPED_AMOUNT])),
    });
    await api.post(`${path}/client-quotes`);
  }
}

async function connect(settings, email) {
  const { access_token } = await authCall(settings, "token?grant_type=password", email, [200]);
  const call = async (method, path, body) => {
    const response = await fetch(settings.apiUrl + path, {
      method,
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    }
    return response.json();
  };
  return {
    get: (path) => call("GET", path),
    post: (path, body) => call("POST", path, body),
    put: (path, body) => call("PUT", path, body),
    patch: (path, body) => call("PATCH", path, body),
    async has(path) {
      const headers = { Authorization: `Bearer ${access_token}` };
      const response = await fetch(settings.apiUrl + path, { headers });
      if (response.status !== 404 && !response.ok) throw new Error(`${path}: ${response.status}`);
      return response.ok;
    },
  };
}

async function authCall({ authUrl }, path, email, accepted) {
  const response = await fetch(`${authUrl}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!accepted.includes(response.status)) throw new Error(`Fake login: ${response.status}`);
  return response.json();
}

function dayFromToday(days) {
  const date = new Date();
  // Noon keeps the day right when the clocks change in between.
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}
