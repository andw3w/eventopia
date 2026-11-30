-- ============================================================================
-- 13 · evaluation_forms
-- ============================================================================

create table evaluation_forms (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references events (id) on delete cascade,
  title      text not null,
  intro      text not null default '',
  questions  jsonb not null default '[]'::jsonb,   -- [{ id, type, label, options?, required }]
  published  boolean not null default false,
  created_at timestamptz not null default now()
);

create index evaluation_forms_event_idx on evaluation_forms (event_id);
