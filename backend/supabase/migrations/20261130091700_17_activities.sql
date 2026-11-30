-- ============================================================================
-- 17 · activities  (audit trail)
-- ============================================================================

create table activities (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references users (id) on delete set null,
  type       activity_type not null default 'system',
  message    text not null,
  created_at timestamptz not null default now()
);

create index activities_created_idx on activities (created_at desc);
create index activities_actor_idx   on activities (actor_id);
