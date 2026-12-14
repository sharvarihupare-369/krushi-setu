"""Directory controls and officer preferences."""

from alembic import op

revision = "003"
down_revision = "002"


def upgrade() -> None:
    op.execute(
        "alter table applications add column officer_intake boolean not null default false"
    )
    op.execute(
        "alter table jurisdictions add column intake_enabled boolean not null default true, add column version integer not null default 1"
    )
    op.execute(
        "alter table users add column language text check(language in ('mr','en')), add column reminders boolean not null default true, add column preference_version integer not null default 1"
    )
