alter table app_settings add column if not exists location text not null default 'matsumae';
alter table app_settings drop constraint if exists app_settings_pkey;
alter table app_settings add primary key (space, location);

alter table people add column if not exists location text not null default 'matsumae';
alter table people drop constraint if exists people_pkey;
alter table people add primary key (space, location, id);

alter table day_records add column if not exists location text not null default 'matsumae';
alter table day_records drop constraint if exists day_records_pkey;
alter table day_records add primary key (space, location, day);

create table if not exists weekly_schedules (
  space text not null check (space in ('production', 'preview')),
  location text not null,
  data jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (space, location)
);
