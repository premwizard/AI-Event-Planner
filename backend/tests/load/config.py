"""Values shared by the seed script, the load test and the runner."""

import os
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]

# Its own database, because seeding deletes everything in it.
DATABASE_URL = os.environ.get("LOAD_DATABASE_URL", "postgresql+psycopg:///event_planner_load")

# The signing key and the ids to request. Outside the repository, so neither can be committed.
WORK_DIR = Path(tempfile.gettempdir()) / "event-planner-load"
PRIVATE_KEY = WORK_DIR / "private.pem"
PUBLIC_KEYS = WORK_DIR / "jwks.json"
SEED_FILE = WORK_DIR / "seed.json"
API_LOG = WORK_DIR / "api.log"

# Only the API reads these two. A .test host can never resolve to a real service.
ISSUER = "http://auth.test/auth/v1"
AUDIENCE = "authenticated"
KEY_ID = "load-key"

# Everything is bound to this address, so nothing is reachable from another machine.
HOST = "127.0.0.1"

USERS = 50
SPAWN_RATE = 10  # users started per second
SECONDS = int(os.environ.get("LOAD_SECONDS", "60"))  # measured time, after every user has started
PAUSE_SECONDS = (1, 3)  # how long a planner looks at a screen before the next request
API_WORKERS = 2

# The 95th percentile must stay below these, in milliseconds.
READ_LIMIT_MS = 200
SAVE_LIMIT_MS = 300
