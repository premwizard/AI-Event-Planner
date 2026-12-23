import pytest

from tests.database_guard import require_test_database


def test_test_database_is_accepted():
    url = "postgresql+psycopg:///event_planner_test"
    assert require_test_database(url) == url


@pytest.mark.parametrize(
    "url", ["postgresql+psycopg:///event_planner", "postgresql+psycopg://db.test"]
)
def test_other_databases_are_refused(url):
    with pytest.raises(RuntimeError, match="_test"):
        require_test_database(url)


def test_query_parameter_cannot_redirect_to_another_database():
    with pytest.raises(RuntimeError, match="dbname"):
        require_test_database("postgresql+psycopg:///event_planner_test?dbname=event_planner")
