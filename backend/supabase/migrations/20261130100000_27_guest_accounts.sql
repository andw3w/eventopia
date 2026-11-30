-- ============================================================================
-- 27 · guest accounts for emailed invitations
--
-- Invited guests get a real Supabase Auth account so the credentials in the
-- invitation email are valid. The guest profile stays in rsvp_guests — staff
-- accounts remain the only rows in `users` (see migration 26).
--
-- SUPERSEDED by migration 29: the temporary-password flow was removed and the
-- columns added below are dropped again. Kept here as a historical record.
-- ============================================================================

alter table rsvp_guests add column if not exists auth_user_id uuid unique
  references auth.users (id) on delete set null;

alter table rsvp_guests add column if not exists password_temporary boolean not null default false;
alter table rsvp_guests add column if not exists credentials_sent_at timestamptz;

grant all privileges on rsvp_guests to service_role;

comment on column rsvp_guests.auth_user_id is
  'Supabase Auth account created when an RSVP invitation with credentials is sent.';
comment on column rsvp_guests.password_temporary is
  'True until the guest replaces the emailed temporary password from their RSVP link.';
