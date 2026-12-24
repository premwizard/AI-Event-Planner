"""Values shared by the seed script, the load test and the runner."""

import os
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]

# Its own database, because seeding deletes everything in it.
DATABASE_URL = os.environ.get("LOAD_DATABASE_URL", "postgresql+psycopg:///event_planner_load")

# The login token and the ids to request. Outside the repository, so neither can be committed.
WORK_DIR = Path(tempfile.gettempdir()) / "event-planner-load"
SEED_FILE = WORK_DIR / "seed.json"
API_LOG = WORK_DIR / "api.log"

# Everything is bound to this address, so nothing is reachable from another machine.
HOST = "127.0.0.1"

USERS = 50
# Planners who ask the assistant one question after the other, beside the 50.
ANSWERS = int(os.environ.get("LOAD_ANSWERS", "10"))
# Between two words of the stand-in for the model, so that an answer takes about 7 seconds.
WORD_SECONDS = 0.1
SPAWN_RATE = 10  # users started per second
SECONDS = int(os.environ.get("LOAD_SECONDS", "60"))  # measured time, after every user has started
PAUSE_SECONDS = (1, 3)  # how long a planner looks at a screen before the next request
API_WORKERS = 2

# The 95th percentile must stay below these, in milliseconds.
READ_LIMIT_MS = 200
SAVE_LIMIT_MS = 300
