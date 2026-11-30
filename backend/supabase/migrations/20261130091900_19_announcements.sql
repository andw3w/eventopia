-- ============================================================================
-- 19 · announcements  (platform broadcasts)
-- ============================================================================

create table announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  body          text not null default '',
  audience      announcement_audience not null default 'all',
  status        announcement_status not null default 'draft',
  scheduled_for timestamptz,
  sent_at       timestamptz,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),

  constraint announcement_scheduled_needs_date
    check (status <> 'scheduled' or scheduled_for is not null)
);

create index announcements_status_idx on announcements (status, created_at desc);
