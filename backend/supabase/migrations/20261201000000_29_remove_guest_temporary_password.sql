-- ============================================================================
-- 29 · remove the guest temporary-password feature
--
-- Migration 27 gave invited guests a Supabase Auth account and emailed them a
-- generated temporary password. That flow has been removed: guests respond
-- through their private RSVP link only. This migration drops the columns that
-- existed solely to support the temporary password, so they can no longer be
-- created, read or reset.
-- ============================================================================

alter table rsvp_guests drop column if exists password_temporary;
alter table rsvp_guests drop column if exists credentials_sent_at;
alter table rsvp_guests drop column if exists auth_user_id;
