import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
from alembic import command
from alembic.config import Config
from cryptography.hazmat.primitives.asymmetric import ec
from httpx import ASGITransport, AsyncClient
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import delete
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import create_engine, create_session_factory, get_session
from app.core.event_loop import new_event_loop
from app.core.settings import Settings
from app.main import create_app
from app.models.workspace import Workspace
from tests.database_guard import require_test_database
from tests.factories import create_event, event_data


def pytest_asyncio_loop_factories(config, item):
    """Run tests on the same event loop as the API."""
    return {"api": new_event_loop}


class TestEnvironment(BaseSettings):
    """Reads only the test database, so tests never pick up DATABASE_URL by accident."""

    __test__ = False
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    test_database_url: str


@pytest.fixture(scope="session")
def database_url() -> str:
    return require_test_database(TestEnvironment().test_database_url)


@pytest.fixture(scope="session")
def migrated_database(database_url) -> str:
    """Apply the real migrations, so a broken migration fails the tests."""
    config = Config("alembic.ini")
    config.attributes["database_url"] = database_url
    command.upgrade(config, "head")
    return database_url


# Generated per run, so no key is ever stored in the project.
SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())
JWKS = {
    "keys": [
        jwt.algorithms.ECAlgorithm.to_jwk(SIGNING_KEY.public_key(), as_dict=True)
        | {"kid": "test-key", "use": "sig", "alg": "ES256"}
    ]
}


def make_token(user_id, *, key=SIGNING_KEY, algorithm="ES256", kid="test-key", **claims) -> str:
    """A login token as Supabase would sign it. A claim set to None is left out."""
    payload = {
        "sub": str(user_id),
        "iss": "http://auth.test/auth/v1",
        "aud": "authenticated",
        "exp": datetime.now(UTC) + timedelta(minutes=5),
    } | claims
    payload = {name: value for name, value in payload.items() if value is not None}
    return jwt.encode(payload, key, algorithm=algorithm, headers={"kid": kid})


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def make_settings(database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=database_url,
        cors_origins=["http://allowed.test"],
        auth_issuer="http://auth.test/auth/v1",
        auth_jwks_url="http://auth.test/auth/v1/jwks",
    )


@pytest.fixture(autouse=True)
def day_of_the_event(monkeypatch):
    """Finishing an event looks at the date. This is the day of the one event_data makes."""
    monkeypatch.setattr("app.services.events.utc_today", lambda: date(2027, 3, 20))


@pytest.fixture
def valid_env(monkeypatch, database_url):
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("CORS_ORIGINS", "http://allowed.test")
    monkeypatch.setenv("AUTH_ISSUER", "http://auth.test/auth/v1")
    monkeypatch.setenv("AUTH_JWKS_URL", "http://auth.test/auth/v1/jwks")


@pytest.fixture
def settings(migrated_database) -> Settings:
    return make_settings(migrated_database)


@pytest.fixture
async def session_factory(settings) -> async_sessionmaker[AsyncSession]:
    """Sessions inside one outer transaction that is always rolled back.

    A commit in the code under test only releases a savepoint.
    """
    engine = create_engine(settings)
    async with engine.connect() as connection:
        transaction = await connection.begin()
        factory = create_session_factory(connection, settings)
        factory.configure(join_transaction_mode="create_savepoint")
        yield factory
        await transaction.rollback()
    await engine.dispose()


@pytest.fixture
async def session(session_factory):
    async with session_factory() as session:
        yield session


@pytest.fixture
def app(settings, session_factory):
    application = create_app(settings)

    async def test_session():
        async with session_factory() as session:
            yield session

    application.dependency_overrides[get_session] = test_session
    # Only the network fetch is replaced; caching and verification stay real.
    application.state.signing_keys.client.fetch_data = lambda: JWKS
    return application


def client_for(application, headers: dict[str, str] | None = None) -> AsyncClient:
    transport = ASGITransport(app=application)
    return AsyncClient(transport=transport, base_url="http://api.test", headers=headers)


@pytest.fixture
async def client(app):
    async with client_for(app) as client:
        yield client
    await app.state.engine.dispose()


@pytest.fixture
async def client_with_dead_database(database_url):
    # A reserved host name that never resolves stands in for an unreachable server.
    dead_url = make_url(database_url).set(host="database.test", port=1, query={})
    application = create_app(make_settings(dead_url.render_as_string(hide_password=False)))
    async with client_for(application) as client:
        yield client
    await application.state.engine.dispose()


@pytest.fixture
def good_auth() -> dict[str, str]:
    return bearer(make_token(uuid.uuid4()))


@pytest.fixture
def bad_auth():
    def headers(kind: str) -> dict[str, str]:
        user = uuid.uuid4()
        if kind == "missing":
            return {}
        an_hour_ago = datetime.now(UTC) - timedelta(hours=1)
        changes = {
            "expired": {"exp": an_hour_ago},
            "wrong_issuer": {"iss": "http://other.test/auth/v1"},
            "wrong_audience": {"aud": "anon"},
            "wrong_key": {"key": OTHER_KEY},
        }[kind]
        return bearer(make_token(user, **changes))

    return headers


@pytest.fixture
async def new_user_client(app):
    """Signed in, but without a workspace yet."""
    async with client_for(app, bearer(make_token(uuid.uuid4()))) as client:
        yield client
    await app.state.engine.dispose()


async def planner_for(app, business_name: str):
    async with client_for(app, bearer(make_token(uuid.uuid4()))) as client:
        body = {"business_name": business_name, "currency": "INR"}
        (await client.post("/workspaces", json=body)).raise_for_status()
        yield client
    await app.state.engine.dispose()


@pytest.fixture
async def planner_client(app):
    async for client in planner_for(app, "Asha Events"):
        yield client


@pytest.fixture
async def other_planner_client(app):
    async for client in planner_for(app, "Bright Occasions"):
        yield client


@pytest.fixture
async def real_planner(app):
    """A planner whose requests use separate connections and really commit.

    The usual fixtures share one connection, where two requests cannot wait on each
    other. Everything made here is deleted afterwards, also when the test fails.
    """
    app.dependency_overrides.clear()
    user_id = uuid.uuid4()
    try:
        async with client_for(app, bearer(make_token(user_id))) as client:
            body = {"business_name": "Race", "currency": "INR"}
            (await client.post("/workspaces", json=body)).raise_for_status()
            yield client
    finally:
        async with app.state.sessions() as session:
            await session.execute(delete(Workspace).where(Workspace.owner_user_id == user_id))
            await session.commit()
        await app.state.engine.dispose()


@pytest.fixture
async def client_with_dead_jwks(settings):
    # A reserved host name that never resolves stands in for an unreachable key service.
    dead = settings.model_copy(update={"auth_jwks_url": "http://keys.test/jwks"})
    application = create_app(dead)
    async with client_for(application) as client:
        yield client
    await application.state.engine.dispose()


@pytest.fixture
def event_body() -> dict:
    return event_data()


@pytest.fixture
async def event(planner_client):
    """An event owned by planner_client."""
    created = await create_event(planner_client)
    return SimpleNamespace(id=created["id"])


@pytest.fixture
async def thirty_events(planner_client):
    for number in range(30):
        await create_event(planner_client, name=f"Event {number}")
