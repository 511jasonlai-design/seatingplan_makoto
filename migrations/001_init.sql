create table app_settings (
  space text primary key check (space in ('production', 'preview')),
  data jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table people (
  space text not null check (space in ('production', 'preview')),
  id text not null,
  kind text not null check (kind in ('user', 'staff')),
  number integer,
  name text not null,
  active boolean not null default true,
  sample boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (space, id)
);

create index people_space_kind_idx on people (space, kind, active, number);

create table day_records (
  space text not null check (space in ('production', 'preview')),
  day date not null,
  data jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (space, day)
);
