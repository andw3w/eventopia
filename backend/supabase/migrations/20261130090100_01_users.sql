-- ============================================================================
-- 01 · users
-- Mirrors the app's single User entity:
--   admin / organizer  -> real accounts (auth_user_id -> Supabase Auth)
--   participant        -> guest record created by a public application (no login)
-- ============================================================================

create table users (
  id               uuid primary key default gen_random_uuid(),
  auth_user_id     uuid unique references auth.users (id) on delete set null,
  name             text not null,
  email            citext not null unique,
  role             user_role not null default 'participant',
  department       text not null default '',
  job_title        text,
  interests        interest[] not null default '{}',
  student_id       text,
  phone            text,
  bio              text,
  avatar           text,                       -- data URL or remote URL
  status           account_status not null default 'active',
  admin_level      admin_level,
  review           organizer_review,
  suspended_reason text,
  joined_at        timestamptz not null default now(),
  last_active_at   timestamptz not null default now(),

  constraint admin_level_only_for_admins check (admin_level is null or role = 'admin'),
  constraint review_only_for_organizers  check (review is null or role = 'organizer')
);

create index users_role_idx   on users (role);
create index users_status_idx on users (status);

comment on column users.auth_user_id is
  'Links a staff row to Supabase Auth. NULL for guest records (participants never sign in).';
