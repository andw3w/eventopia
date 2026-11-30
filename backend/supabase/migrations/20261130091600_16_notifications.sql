-- ============================================================================
-- 16 · notifications
-- ============================================================================

create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users (id) on delete cascade,
  type       notification_type not null default 'system',
  title      text not null,
  message    text not null default '',
  created_at timestamptz not null default now(),
  read       boolean not null default false,
  link       text
);

create index notifications_user_idx on notifications (user_id, created_at desc);
create index notifications_unread_idx on notifications (user_id)
  where read = false;
