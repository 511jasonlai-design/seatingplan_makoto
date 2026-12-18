alter table accounts add column if not exists role text not null default 'user';

update accounts
set role = 'admin'
where id = (
  select id from accounts order by created_at asc, id asc limit 1
)
and not exists (select 1 from accounts where role = 'admin');

alter table accounts drop constraint if exists accounts_role_check;
alter table accounts add constraint accounts_role_check check (role in ('admin', 'user'));

create table if not exists login_failures (
  username_key text not null,
  ip text not null,
  attempted_at timestamptz not null default now()
);

create index if not exists login_failures_user_idx on login_failures (username_key, attempted_at);
create index if not exists login_failures_ip_idx on login_failures (ip, attempted_at);
