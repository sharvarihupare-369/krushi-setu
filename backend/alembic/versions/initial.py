from alembic import op

revision = "001"
down_revision = None


def upgrade() -> None:
    for statement in """
create table jurisdictions(id serial primary key,district text,taluka text unique);
create table users(id serial primary key,name text,email text unique,password_hash text,role text,j int references jurisdictions,active boolean default true);
create table sessions(token text primary key,uid int references users,expires timestamptz);
create table farmers(id text primary key,name text,village text,category text);
create table scheme_rules(version text primary key,scheme text,config jsonb);
create table applications(id text primary key, farmer text references farmers,j int references jurisdictions, rule text references scheme_rules,status text,assigned int references users,land numeric,area numeric,survey text,crop text,cost numeric(14,2),recommended numeric(14,2),created date,deadline date,target text,version int default 1,updated timestamptz default now());
create index queue on applications(j,status,assigned);
create index due on applications(deadline);
create index received on applications(created);
create table documents(id uuid primary key default gen_random_uuid(),app text references applications,kind text,key text,mime text,hash text,state text default 'pending',fields jsonb,actor int references users,verified timestamptz,unique(app,kind));
create table eligibility_checks(app text references applications,actor int references users,results jsonb,created timestamptz default now());
create table pre_sanctions(app text primary key references applications,actor int references users,issued date,remarks text,proposal jsonb);
create table invoices(app text primary key references applications,number text,issued date,dealer text,amount numeric(14,2),area numeric,actor int references users);
create table inspections(app text primary key references applications,actor int references users,answers jsonb,observations text,visited date,location jsonb,report text,submitted timestamptz);
create table inspection_photos(id uuid primary key default gen_random_uuid(),app text references applications,key text,mime text,created timestamptz default now());
create table decisions(app text references applications,actor int references users,action text,reason text,target text,amount numeric,created timestamptz default now());
create table history(id bigserial primary key,app text references applications,actor int references users,action text,previous text,status text,remarks text,details jsonb,created timestamptz default now());
create index timeline on history(app,created);
create table ai_usage(id bigserial primary key,app text references applications,feature text,model text,tokens_in int,tokens_out int,ms int,cost numeric,hit boolean,success boolean,created timestamptz default now());
create table ai_cache(hash text primary key,app text references applications,result jsonb,created timestamptz default now())
""".split(";"):
        op.execute(statement)
