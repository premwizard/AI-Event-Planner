"""Fill the load database and make the signing key the load test logs in with.

Run in backend/:  uv run python tests/load/seed.py
Safe to run again: the database is emptied first, so it must be a disposable one.
"""

import asyncio
import json
import os
import random
import sys
import uuid
from pathlib import Path

import jwt
from alembic import command
from alembic.config import Config
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

# Run as a plain script, Python would only look for imports in this folder.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from app.core.event_loop import new_event_loop  # noqa: E402
from tests.load import config  # noqa: E402
from tests.load.seed_data import build_workspace  # noqa: E402

# The first one is the workspace under test. The rest make filtering by workspace matter:
# without them every index would look equally good.
MAIN_EVENTS = 1000
OTHER_WORKSPACES = 4
OTHER_EVENTS = 500


def require_load_database(url: str) -> str:
    """Refuse any database that is not clearly disposable, because it is about to be emptied."""
    parsed = make_url(url)
    # Either parameter can point the driver at a database other than the one in the path.
    if {"dbname", "service"} & set(parsed.query):
        raise SystemExit("Refusing to seed: remove the dbname or service parameter from the URL")
    name = parsed.database or ""
    if not name.endswith("_load"):
        raise SystemExit(f"Refusing to seed: database name '{name}' must end in _load")
    return url


def create_database(url: str) -> None:
    target = make_url(url)
    # CREATE DATABASE has to be sent from another database, outside a transaction.
    engine = create_engine(target.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with engine.connect() as connection:
        query = text("SELECT 1 FROM pg_database WHERE datname = :name")
        if not connection.scalar(query, {"name": target.database}):
            connection.exec_driver_sql(f'CREATE DATABASE "{target.database}"')
    engine.dispose()


def migrate(url: str) -> None:
    settings = Config(str(config.BACKEND / "alembic.ini"))
    settings.attributes["database_url"] = url
    command.upgrade(settings, "head")


async def fill(url: str) -> dict:
    """Return the ids the load test will ask for, all from the main workspace."""
    # A fixed seed gives the same mix every run, so two runs can be compared.
    chooser = random.Random(2026)
    owner = uuid.uuid4()
    engine = create_async_engine(url)
    async with engine.begin() as connection:
        await connection.execute(text("TRUNCATE workspaces CASCADE"))

    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        ids = await build_workspace(session, owner, "Asha Events", MAIN_EVENTS, chooser)
        for number in range(OTHER_WORKSPACES):
            name = f"Other planner {number + 1}"
            await build_workspace(session, uuid.uuid4(), name, OTHER_EVENTS, chooser)

    # Without fresh statistics the planner guesses, and the first run measures the guesses.
    async with engine.connect() as connection:
        autocommit = await connection.execution_options(isolation_level="AUTOCOMMIT")
        await autocommit.exec_driver_sql("VACUUM ANALYZE")
    await engine.dispose()
    return {"user_id": str(owner)} | ids


def write_private(path, data: bytes) -> None:
    """Readable by this user only, from the moment the file exists."""
    path.unlink(missing_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
        file.write(data)


def write_keys() -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    write_private(config.PRIVATE_KEY, private)
    public = jwt.algorithms.ECAlgorithm.to_jwk(key.public_key(), as_dict=True)
    public |= {"kid": config.KEY_ID, "use": "sig", "alg": "ES256"}
    config.PUBLIC_KEYS.write_text(json.dumps({"keys": [public]}))


def main() -> None:
    url = require_load_database(config.DATABASE_URL)
    create_database(url)
    migrate(url)
    config.WORK_DIR.mkdir(mode=0o700, exist_ok=True)
    seeded = asyncio.run(fill(url), loop_factory=new_event_loop)
    write_keys()
    config.SEED_FILE.write_text(json.dumps(seeded))
    others = OTHER_WORKSPACES * OTHER_EVENTS
    print(f"Seeded {MAIN_EVENTS} events in the main workspace and {others} in others.")
    print(f"Signing key and ids are in {config.WORK_DIR}")


if __name__ == "__main__":
    main()
