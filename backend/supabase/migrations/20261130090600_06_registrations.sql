-- ============================================================================
-- 06 · registrations
-- One row = one person's application/ticket for one event.
-- ============================================================================

create table registrations (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references events (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,   -- guest record
  status           registration_status not null default 'pending',
  reference        text not null unique,
  source           registration_source not null default 'public',
  answers          jsonb not null default '{}'::jsonb,
  needs            text,
  consent_at       timestamptz,
  registered_at    timestamptz not null default now(),
  decided_at       timestamptz,
  ticket_code      text not null unique,
  tier             ticket_tier not null default 'general',
  amount           numeric(12, 2) not null default 0 check (amount >= 0),
  manual           boolean not null default false,
  checked_in_at    timestamptz,
  check_in_method  checkin_method,
  note             text,
  rsvp             rsvp_state,
  table_id         uuid references seat_tables (id) on delete set null,

  constraint checkin_method_requires_timestamp
    check (check_in_method is null or checked_in_at is not null)
);

-- A guest may only hold one pending/approved application per event.
create unique index registrations_one_active_per_guest
  on registrations (event_id, user_id)
  where status in ('pending', 'approved');

create index registrations_event_status_idx on registrations (event_id, status);
create index registrations_user_idx         on registrations (user_id);
create index registrations_table_idx        on registrations (table_id);
create index registrations_checked_in_idx   on registrations (event_id, checked_in_at)
  where checked_in_at is not null;
