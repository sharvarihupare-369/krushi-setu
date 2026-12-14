import os

from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from alembic import context
from app.database_url import migration_url


def run() -> None:
    engine = create_engine(
        migration_url(os.environ["DATABASE_URL"]), poolclass=NullPool
    )
    with engine.connect() as connection:
        context.configure(connection=connection)
        with context.begin_transaction():
            context.run_migrations()


run()
