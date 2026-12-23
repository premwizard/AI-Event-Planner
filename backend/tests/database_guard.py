from sqlalchemy.engine import make_url


def require_test_database(url: str) -> str:
    """Refuse any database that is not clearly disposable, so tests cannot damage real data."""
    parsed = make_url(url)
    # The driver lets this parameter replace the database named in the path.
    if "dbname" in parsed.query:
        raise RuntimeError("Refusing to run tests: remove the dbname parameter from the URL")
    name = parsed.database or ""
    if not name.endswith("_test"):
        raise RuntimeError(f"Refusing to run tests: database name '{name}' must end in _test")
    return url
