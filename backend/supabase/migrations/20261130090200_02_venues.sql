-- ============================================================================
-- 02 · venues
-- ============================================================================

create table venues (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  building    text not null default '',
  location    text not null default '',
  type        venue_type not null default 'Hall',
  capacity    integer not null default 0 check (capacity >= 0),
  facilities  text[] not null default '{}',
  description text not null default '',
  hourly_rate numeric(12, 2) not null default 0 check (hourly_rate >= 0),
  status      venue_status not null default 'available',
  hue         integer not null default 0,
  partner     boolean not null default false,
  plan        jsonb,                          -- { x, y, w, h } on the 100x64 floor-plan grid
  seating     seating_style,
  level       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger venues_set_updated_at
  before update on venues
  for each row execute function set_updated_at();

create index venues_status_idx on venues (status);
