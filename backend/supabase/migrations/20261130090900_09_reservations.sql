-- ============================================================================
-- 09 · reservations  (venue bookings)
-- ============================================================================

create table reservations (
  id           uuid primary key default gen_random_uuid(),
  venue_id     uuid not null references venues (id) on delete cascade,
  event_id     uuid references events (id) on delete set null,
  requested_by uuid references users (id) on delete set null,
  title        text not null,
  date         date not null,
  start_time   time not null,
  end_time     time not null,
  attendees    integer not null default 0 check (attendees >= 0),
  notes        text,
  status       reservation_status not null default 'pending',
  created_at   timestamptz not null default now(),

  constraint reservation_end_after_start check (end_time > start_time)
);

create index reservations_venue_date_idx on reservations (venue_id, date);
create index reservations_status_idx     on reservations (status);
create index reservations_event_idx      on reservations (event_id);
