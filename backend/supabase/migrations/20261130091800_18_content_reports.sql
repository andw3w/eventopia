-- ============================================================================
-- 18 · content_reports  (moderation queue)
-- ============================================================================

create table content_reports (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references events (id) on delete cascade,
  reason         report_reason not null,
  details        text not null default '',
  reporter_email citext,
  created_at     timestamptz not null default now(),
  status         report_status not null default 'open',
  resolution     text,
  handled_by     uuid references users (id) on delete set null,
  handled_at     timestamptz
);

create index content_reports_status_idx on content_reports (status, created_at desc);
create index content_reports_event_idx  on content_reports (event_id);
