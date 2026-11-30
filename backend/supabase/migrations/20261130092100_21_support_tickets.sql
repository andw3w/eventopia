-- ============================================================================
-- 21 · support_tickets  (no FK to users: guests may not have an account)
-- ============================================================================

create table support_tickets (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  email      citext not null,
  role       support_role not null default 'guest',
  subject    text not null,
  body       text not null default '',
  status     ticket_status not null default 'open',
  priority   ticket_priority not null default 'normal',
  created_at timestamptz not null default now(),
  replies    jsonb not null default '[]'::jsonb   -- [{ by, body, at }]
);

create index support_tickets_status_idx on support_tickets (status, created_at desc);
create index support_tickets_email_idx  on support_tickets (email);
