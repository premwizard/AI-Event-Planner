import asyncio
import base64
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt import PyJWKClientConnectionError
from jwt.algorithms import RSAAlgorithm

from tests.conftest import JWKS, SIGNING_KEY, bearer, make_token


async def get_me(client, headers):
    return await client.get("/workspaces/me", headers=headers)


def assert_refused(response):
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_login"
    assert response.headers["www-authenticate"] == "Bearer"


def count_fetches(app, keys=JWKS, fail=False) -> list:
    calls = []

    def fetch():
        calls.append(1)
        if fail:
            raise PyJWKClientConnectionError("down")
        return keys

    app.state.signing_keys.client.fetch_data = fetch
    return calls


@pytest.mark.parametrize(
    "bad", ["missing", "expired", "wrong_issuer", "wrong_audience", "wrong_key"]
)
async def test_bad_login_is_401(client, bad_auth, bad):
    assert_refused(await get_me(client, bad_auth(bad)))


@pytest.mark.parametrize(
    "claims",
    [{"sub": None}, {"sub": "someone"}, {"exp": None}, {"iss": None}, {"aud": None}],
)
async def test_missing_or_malformed_claims_are_401(client, claims):
    token = make_token(uuid.uuid4(), **claims)
    assert_refused(await get_me(client, bearer(token)))


@pytest.mark.parametrize("claim,direction", [("exp", -1), ("nbf", 1), ("iat", 1)])
async def test_a_clock_may_be_a_few_seconds_off(client, claim, direction):
    def token(seconds: int) -> str:
        moment = datetime.now(UTC) + timedelta(seconds=direction * seconds)
        return make_token(uuid.uuid4(), **{claim: moment})

    accepted = await get_me(client, bearer(token(7)))
    assert accepted.json()["error"]["code"] == "workspace_required"
    assert_refused(await get_me(client, bearer(token(13))))


@pytest.mark.parametrize("header", ["Bearer not-a-token", "Bearer", "Basic abc"])
async def test_unreadable_authorization_is_401(client, header):
    assert_refused(await get_me(client, {"Authorization": header}))


def unsigned_token(header: dict) -> str:
    parts = [header, {"sub": str(uuid.uuid4())}]
    encoded = [base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") for p in parts]
    return ".".join([*encoded, ""])


@pytest.mark.parametrize("algorithm", ["none", "HS256", "RS256", None])
async def test_other_algorithms_are_401(client, algorithm):
    token = unsigned_token({"alg": algorithm, "kid": "test-key"})
    assert_refused(await get_me(client, bearer(token)))


async def test_token_signed_with_a_shared_secret_is_401(client):
    # The classic forgery: sign with the public key and claim a symmetric algorithm.
    # PyJWT refuses to build such a token, so it is assembled by hand.
    public = SIGNING_KEY.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    message = unsigned_token({"alg": "HS256", "kid": "test-key"}).rstrip(".")
    signature = hmac.new(public, message.encode(), "sha256").digest()
    token = f"{message}.{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"
    assert_refused(await get_me(client, bearer(token)))


async def test_rs256_is_accepted(app, client):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
    count_fetches(app, {"keys": [jwk | {"kid": "rsa", "alg": "RS256"}]})
    token = make_token(uuid.uuid4(), key=key, algorithm="RS256", kid="rsa")
    response = await get_me(client, bearer(token))
    assert response.json()["error"]["code"] == "workspace_required"


async def test_unknown_key_ids_do_not_refetch_each_time(app, client):
    calls = count_fetches(app)
    for number in range(5):
        token = make_token(uuid.uuid4(), kid=f"made-up-{number}")
        assert_refused(await get_me(client, bearer(token)))
    assert len(calls) == 1


async def test_key_service_down_is_503(client_with_dead_jwks, good_auth):
    r = await get_me(client_with_dead_jwks, good_auth)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "login_unavailable")


async def test_outage_is_not_retried_by_every_request(app, client, good_auth):
    calls = count_fetches(app, fail=True)
    for _ in range(3):
        assert (await get_me(client, good_auth)).status_code == 503
    assert len(calls) == 1


async def test_cached_keys_survive_an_outage(app, client, good_auth):
    await get_me(client, good_auth)
    calls = count_fetches(app, fail=True)
    # Make the cached keys look old so a refresh is attempted and fails.
    app.state.signing_keys.fetched_at -= 600
    app.state.signing_keys.tried_at -= 600
    r = await get_me(client, good_auth)
    await asyncio.wait([app.state.signing_keys.task])
    assert (r.status_code, len(calls)) == (404, 1)


async def test_token_is_never_logged(client, bad_auth, caplog, capsys):
    headers = bad_auth("wrong_key")
    await get_me(client, headers)
    token = headers["Authorization"].split()[1]
    output = capsys.readouterr()
    assert token not in output.out + output.err + caplog.text


async def test_outage_log_names_the_cause_and_never_the_token(app, client, good_auth, caplog):
    count_fetches(app, fail=True)
    # The second reply comes from the hold-off, and must still say why.
    for _ in range(2):
        await get_me(client, good_auth)
    logged = [record for record in caplog.records if record.message == "login_unavailable"]
    assert [record.error for record in logged] == ["PyJWKClientConnectionError"] * 2
    assert good_auth["Authorization"].split()[1] not in str([vars(r) for r in caplog.records])
