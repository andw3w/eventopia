-- ============================================================================
-- 03 · events
-- ============================================================================

create table events (
  id                    uuid primary key default gen_random_uuid(),
  title                 text not null,
  description           text not null default '',
  category              event_category not null,
  poster                text,
  date                  date not null,
  start_time            time not null,
  end_time              time not null,
  venue_id              uuid not null references venues (id) on delete restrict,
  organizer_id          uuid not null references users (id) on delete restrict,
  organizer_name        text not null default '',
  organizer_contact     text not null default '',
  max_participants      integer not null default 0 check (max_participants >= 0),
  registration_deadline date,
  requirements          text[] not null default '{}',
  slug                  text not null unique,
  invite_expiry_hours   integer not null default 168 check (invite_expiry_hours > 0),
  questions             text[] not null default '{}',
  status                event_status not null default 'draft',
  access                event_access not null default 'application',
  featured              boolean not null default false,
  budget                numeric(12, 2) not null default 0 check (budget >= 0),
  budget_plan           jsonb not null default '{}'::jsonb,
  days                  integer not null default 1 check (days >= 1),
  tags                  interest[] not null default '{}',
  prices                jsonb not null default '{}'::jsonb,
  vip_seats             integer not null default 0 check (vip_seats >= 0),
  tagline               text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint event_end_after_start check (end_time > start_time)
);

create trigger events_set_updated_at
  before update on events
  for each row execute function set_updated_at();

create index events_organizer_idx on events (organizer_id);
create index events_venue_idx     on events (venue_id);
create index events_status_idx    on events (status);
create index events_date_idx      on events (date);
create index events_category_idx  on events (category);
create index events_public_idx    on events (status, date) where status = 'published';
