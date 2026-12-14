"""Keep original filenames for uploaded documents."""

from alembic import op

revision = "004"
down_revision = "003"


def upgrade() -> None:
    op.execute("alter table documents add column filename text")


def downgrade() -> None:
    op.execute("alter table documents drop column filename")
