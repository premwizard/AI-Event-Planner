"""Prints the backend's OpenAPI document without starting a server or reading its .env file."""

import json

from app.main import create_app
from app.core.settings import Settings

# Only the shape of the API is read, so nothing connects to these addresses.
settings = Settings(
    database_url="postgresql://unused.test/unused",
    cors_origins=["https://unused.test"],
    auth_issuer="https://unused.test",
    auth_jwks_url="https://unused.test/keys",
)
print(json.dumps(create_app(settings).openapi()))
