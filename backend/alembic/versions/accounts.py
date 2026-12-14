"""Officer approval and administrative history."""

from alembic import op

revision = "002"
down_revision = "001"


def upgrade() -> None:
    for statement in """
    alter table users add column requested_role text, add column employee_id text unique,
      add column mobile text, add column account_status text not null default 'approved',
      add column approved_by int references users, add column approved_at timestamptz,
      add column rejection_reason text, add column version int not null default 1;
    update users set requested_role=role,account_status=case when active then 'approved' else 'inactive' end;
    alter table users add constraint valid_access check (
      (account_status='approved' and active and role is not null) or
      (account_status='inactive' and not active) or
      (account_status in ('pending','rejected') and not active and role is null)
    );
    create table account_events(
      id bigserial primary key,subject int not null references users, actor int references users,
      action text not null, role text, j int references jurisdictions, reason text,
      version int not null, created timestamptz not null default now(),unique(subject,version))
    """.split(";"):
        op.execute(statement)
