-- ============================================================================
-- 05 · seat_tables  (event seating plan)
-- ============================================================================

create table seat_tables (
  id       uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  name     text not null,
  seats    integer not null default 8 check (seats > 0),
  shape    table_shape not null default 'round',
  x        numeric(6, 2) not null default 0,
  y        numeric(6, 2) not null default 0,

  unique (event_id, name)
);

create index seat_tables_event_idx on seat_tables (event_id);
