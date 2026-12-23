import pytest
from pydantic import ValidationError

from app.core.settings import Settings


@pytest.mark.parametrize(
    "url",
    [
        "https://project.example.com/jwks",
        "http://localhost:54321/jwks",
        "http://127.0.0.1/jwks",
        "http://auth.test/jwks",
    ],
)
def test_safe_key_service_addresses(valid_env, url):
    assert Settings(_env_file=None, auth_jwks_url=url).auth_jwks_url == url


@pytest.mark.parametrize(
    "url",
    [
        "http://project.example.com/jwks",
        "http://localhost.example.com/jwks",
        "http://example.com/.test",
        "ftp://auth.test/jwks",
        "project.example.com/jwks",
        # The part before @ is a user name; the request goes to what follows it.
        "http://localhost@evil.com/jwks",
        "http://localhost:80@evil.com/jwks",
        # Parsers disagree about these, so the host checked may not be the host called.
        "http://evil.com\\@localhost/jwks",
        "https://evil.com\\.example.com/jwks",
        "http://evil%2ecom.test/jwks",
        "https://evil%2ecom/jwks",
    ],
)
def test_plain_http_to_another_host_is_refused(valid_env, url):
    with pytest.raises(ValidationError, match="auth_jwks_url"):
        Settings(_env_file=None, auth_jwks_url=url)
