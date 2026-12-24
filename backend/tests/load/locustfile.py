"""50 planners reading and editing their events while 10 others ask the assistant.

Started by run.py. It needs the login token and ids that seed.py writes.
"""

import json
import random
import sys
import uuid
from pathlib import Path

from locust import FastHttpUser, between, events, task

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tests.load import config  # noqa: E402

SEEDED = json.loads(config.SEED_FILE.read_text())
TOKEN = SEEDED["token"]


# Handed out one by one: two questions about the same event would be refused.
ASKERS = list(SEEDED["askers"])


class Planner(FastHttpUser):
    wait_time = between(*config.PAUSE_SECONDS)
    default_headers = {"Authorization": f"Bearer {TOKEN}"}

    # The weights add to 100: 80 are reads and 20 are saves.
    @task(30)
    def list_events(self):
        stage = random.choice(["", "", "?stage=planning", "?stage=booked"])
        self.client.get(f"/events{stage}", name="/events")

    @task(30)
    def open_event(self):
        event_id = random.choice(SEEDED["event_ids"])
        self.client.get(f"/events/{event_id}", name="/events/{id}")

    @task(20)
    def open_price(self):
        event_id = random.choice(SEEDED["active_event_ids"])
        self.client.get(f"/events/{event_id}/price", name="/events/{id}/price")

    @task(12)
    def tick_task(self):
        task_id = random.choice(SEEDED["task_ids"])
        body = {"done": random.random() < 0.5}
        self.client.patch(f"/tasks/{task_id}", json=body, name="/tasks/{id}")

    @task(8)
    def edit_event(self):
        event_id = random.choice(SEEDED["active_event_ids"])
        body = {"guest_count": random.randint(80, 400)}
        self.client.patch(f"/events/{event_id}", json=body, name="/events/{id}")


class Asker(FastHttpUser):
    """Keeps one answer streaming all the time."""

    fixed_count = config.ANSWERS
    # With none wanted, Locust would otherwise start some of them all the same.
    abstract = config.ANSWERS == 0
    wait_time = between(0, 1)

    def on_start(self):
        self.asker = ASKERS.pop()

    @task
    def ask(self):
        headers = {"Authorization": f"Bearer {self.asker['token']}"}
        body = {"question": "What is the deposit?", "request_id": str(uuid.uuid4())}
        path = f"/events/{self.asker['event_id']}/assistant/questions"
        with self.client.post(
            path, json=body, headers=headers, name="answers", catch_response=True
        ) as reply:
            # A failed answer also arrives with status 200.
            if reply.status_code != 200 or "event: done" not in (reply.text or ""):
                reply.failure(f"No answer: {reply.status_code}")


def judge(label: str, entry, limit: int) -> bool:
    """Print one result line and say whether it met the target."""
    p50 = entry.get_response_time_percentile(0.50) or 0
    p95 = entry.get_response_time_percentile(0.95) or 0
    # No requests at all would otherwise look like a very fast endpoint.
    met = entry.num_requests > 0 and entry.num_failures == 0 and p95 < limit
    print(
        f"{label:28}{entry.num_requests:>9}{entry.num_failures:>8}{p50:>8.0f}{p95:>8.0f}"
        f"{entry.max_response_time or 0:>8.0f}{limit:>9}   {'ok' if met else 'MISSED'}"
    )
    return met


@events.quitting.add_listener
def report(environment, **_):
    stats = environment.stats
    heading = f"\n{'endpoint':28}{'requests':>9}{'failed':>8}{'p50 ms':>8}{'p95 ms':>8}"
    print(heading + f"{'max ms':>8}{'limit ms':>9}")
    results = []
    answers = stats.entries.pop(("answers", "POST"), None)
    for (name, method), entry in sorted(stats.entries.items()):
        limit = config.READ_LIMIT_MS if method == "GET" else config.SAVE_LIMIT_MS
        results.append(judge(f"{method} {name}", entry, limit))

    total = stats.total
    low, high = config.PAUSE_SECONDS
    print(
        f"\n{config.USERS} users pausing {low} to {high} seconds between requests, "
        f"{total.total_rps:.1f} requests per second, "
        f"{total.num_requests} requests, {total.num_failures} failed."
    )
    # Five endpoints are expected; fewer means part of the mix never ran.
    passed = len(results) == 5 and all(results)
    if config.ANSWERS:
        done = answers.num_requests - answers.num_failures if answers else 0
        seconds = answers.median_response_time / 1000 if answers else 0
        print(f"{config.ANSWERS} answers at a time beside them: {done} done, {seconds:.1f} s each.")
        passed = passed and done > 0 and answers.num_failures == 0
    print("RESULT: targets met" if passed else "RESULT: TARGETS MISSED")
    environment.process_exit_code = 0 if passed else 1
