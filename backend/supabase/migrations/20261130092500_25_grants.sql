-- ============================================================================
-- 25 · grants
-- RLS policies decide WHICH rows a role may touch; GRANTs decide whether the
-- role may touch the table at all. Both are required.
-- Without this file, anon/authenticated get "permission denied" (42501) even
-- when a permissive RLS policy exists.
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Public catalogue (RLS still limits anon to published rows).
grant select on public.events, public.sessions, public.venues, public.platform_settings to anon;

-- Signed-in users: own profile, notifications and registrations.
grant select on public.events, public.sessions, public.venues, public.platform_settings,
                public.users, public.notifications, public.registrations
  to authenticated;

grant update on public.users, public.notifications to authenticated;

-- The Node API uses the service role and needs full access.
grant all privileges on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Future tables created in this schema inherit the same rules.
alter default privileges in schema public grant select on tables to anon;
alter default privileges in schema public grant select on tables to authenticated;
alter default privileges in schema public grant update on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
