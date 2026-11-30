-- ============================================================================
-- 14 · evaluation_responses
-- ============================================================================

create table evaluation_responses (
  id           uuid primary key default gen_random_uuid(),
  form_id      uuid not null references evaluation_forms (id) on delete cascade,
  event_id     uuid not null references events (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  answers      jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),

  unique (form_id, user_id)
);

create index evaluation_responses_event_idx on evaluation_responses (event_id);
create index evaluation_responses_user_idx  on evaluation_responses (user_id);
