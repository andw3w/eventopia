-- ============================================================================
-- 12 · tasks
-- ============================================================================

create table tasks (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events (id) on delete cascade,
  title       text not null,
  description text,
  assignee_id uuid references team_members (id) on delete set null,
  priority    priority not null default 'medium',
  deadline    date,
  status      task_status not null default 'todo',
  created_at  timestamptz not null default now()
);

create index tasks_event_idx    on tasks (event_id);
create index tasks_assignee_idx on tasks (assignee_id);
create index tasks_status_idx   on tasks (event_id, status);
