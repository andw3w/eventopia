-- ============================================================================
-- 23 · row-level security
-- The Node API talks to Postgres with the SERVICE ROLE, which bypasses RLS.
-- These policies exist so the Supabase client (anon key) can safely read the
-- public surface and each signed-in user can touch only their own rows.
-- Sensitive tables (registrations, invitations, outbox, admin data) have no
-- policies on purpose: only the service role can read/write them.
-- ============================================================================

alter table users                 enable row level security;
alter table venues                enable row level security;
alter table events                enable row level security;
alter table sessions              enable row level security;
alter table seat_tables           enable row level security;
alter table registrations         enable row level security;
alter table invitations           enable row level security;
alter table outbox_messages       enable row level security;
alter table reservations          enable row level security;
alter table expenses              enable row level security;
alter table team_members          enable row level security;
alter table tasks                 enable row level security;
alter table evaluation_forms      enable row level security;
alter table evaluation_responses  enable row level security;
alter table certificate_templates enable row level security;
alter table notifications         enable row level security;
alter table activities            enable row level security;
alter table content_reports       enable row level security;
alter table announcements         enable row level security;
alter table message_templates     enable row level security;
alter table support_tickets       enable row level security;
alter table platform_settings     enable row level security;

-- Public catalogue ---------------------------------------------------------
create policy "public reads published events"
  on events for select to anon, authenticated
  using (status = 'published');

create policy "public reads sessions of published events"
  on sessions for select to anon, authenticated
  using (exists (select 1 from events e where e.id = sessions.event_id and e.status = 'published'));

create policy "public reads venues"
  on venues for select to anon, authenticated
  using (true);

create policy "public reads platform settings"
  on platform_settings for select to anon, authenticated
  using (true);

-- Signed-in people ---------------------------------------------------------
create policy "users read own row"
  on users for select to authenticated
  using (auth_user_id = auth.uid());

create policy "users update own profile"
  on users for update to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

create policy "users read own notifications"
  on notifications for select to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()));

create policy "users update own notifications"
  on notifications for update to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()))
  with check (user_id in (select id from users where auth_user_id = auth.uid()));

create policy "users read own registrations"
  on registrations for select to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()));

-- Organizers manage the events they own ------------------------------------
create policy "organizers read own events"
  on events for select to authenticated
  using (organizer_id in (select id from users where auth_user_id = auth.uid()));

create policy "organizers read registrations for own events"
  on registrations for select to authenticated
  using (exists (
    select 1 from events e
    join users u on u.id = e.organizer_id
    where e.id = registrations.event_id and u.auth_user_id = auth.uid()
  ));
