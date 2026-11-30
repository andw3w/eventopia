-- ============================================================================
-- 04 · sessions  (multi-track agenda)
-- ============================================================================

create table sessions (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events (id) on delete cascade,
  title        text not null,
  track        text not null default 'Main',
  venue_id     uuid not null references venues (id) on delete restrict,
  date         date not null,
  start_time   time not null,
  end_time     time not null,
  speaker      text not null default '',
  speaker_role text,
  description  text not null default '',
  capacity     integer not null default 0 check (capacity >= 0),
  attended     integer not null default 0 check (attended >= 0),
  kind         session_kind not null default 'talk',

  constraint session_end_after_start check (end_time > start_time),
  constraint session_attended_within_capacity check (attended <= capacity)
);

create index sessions_event_idx on sessions (event_id);
create index sessions_venue_idx on sessions (venue_id);
create index sessions_date_idx  on sessions (event_id, date, start_time);
