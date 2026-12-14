"""Share a PostgreSQL URL between SQLAlchemy migrations and the async API."""

from sqlalchemy.engine import URL, make_url


def migration_url(value: str) -> URL:
    url = make_url(value)
    if url.drivername not in {
        "postgresql",
        "postgresql+psycopg2",
        "postgresql+asyncpg",
    }:
        raise ValueError("DATABASE_URL must use a supported PostgreSQL driver")
    if "ssl" in url.query:
        url = url.update_query_dict(
            {"sslmode": url.query["ssl"]}
        ).difference_update_query(["ssl"])
    return url.set(drivername="postgresql+psycopg2")


def async_dsn(value: str) -> str:
    # Replace only the scheme to preserve percent-encoded credentials and options.
    scheme, sep, rest = value.partition("://")
    if not sep or scheme not in {
        "postgresql",
        "postgresql+psycopg2",
        "postgresql+asyncpg",
    }:
        raise ValueError("DATABASE_URL must use a supported PostgreSQL driver")
    return "postgresql://" + rest
