import pytest

from app.database_url import async_dsn, migration_url


@pytest.mark.parametrize(
    "scheme", ["postgresql", "postgresql+psycopg2", "postgresql+asyncpg"]
)
def test_driver_selection(scheme: str) -> None:
    rest = "user:p%40ss%2Fword@localhost:5432/demo?sslmode=require"
    url = f"{scheme}://{rest}"
    assert async_dsn(url) == "postgresql://" + rest
    migration = migration_url(url)
    assert migration.drivername == "postgresql+psycopg2"
    assert migration.password == "p@ss/word"
    assert migration.query["sslmode"] == "require"


def test_socket_url() -> None:
    url = "postgresql+psycopg2:///demo?host=/tmp&port=5459"
    assert migration_url(url).query["host"] == "/tmp"
    assert async_dsn(url) == "postgresql:///demo?host=/tmp&port=5459"
