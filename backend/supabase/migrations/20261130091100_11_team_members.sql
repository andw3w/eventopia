-- ============================================================================
-- 11 · team_members  (internal crew — not sign-in accounts)
-- ============================================================================

create table team_members (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  role       text not null default '',
  email      citext unique,
  created_at timestamptz not null default now()
);
