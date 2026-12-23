"""Signs a login token with the key that seed.py made."""

import time

import jwt

from tests.load import config


def make_token(user_id: str) -> str:
    claims = {"sub": user_id, "iss": config.ISSUER, "aud": config.AUDIENCE}
    claims["exp"] = int(time.time()) + 3600
    key = config.PRIVATE_KEY.read_bytes()
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": config.KEY_ID})
