create table if not exists staff_duties (
  space text not null check (space in ('production', 'preview')),
  location text not null,
  person_id text not null,
  weekday smallint not null,
  status text not null default '',
  start_time text not null default '',
  end_time text not null default '',
  updated_at timestamptz not null default now(),
  primary key (space, location, person_id, weekday),
  constraint staff_duties_weekday check (weekday between 1 and 5),
  constraint staff_duties_person_fk
    foreign key (space, location, person_id)
    references people (space, location, id)
    on delete cascade
);
