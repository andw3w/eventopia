-- ============================================================================
-- Eventopia · migration 00 — extensions and enum types
-- Run order matters: this file must be applied before every table migration.
-- ============================================================================

create extension if not exists pgcrypto;   -- gen_random_uuid()
create extension if not exists citext;     -- case-insensitive emails

-- People -------------------------------------------------------------------
create type user_role          as enum ('admin', 'organizer', 'participant');
create type admin_level        as enum ('owner', 'moderator', 'analyst');
create type organizer_review   as enum ('pending', 'approved', 'flagged');
create type account_status     as enum ('active', 'suspended');
create type interest           as enum ('Design', 'Sustainability', 'AI & Tech', 'Executive');

-- Events -------------------------------------------------------------------
create type event_category     as enum ('Summit', 'Gala', 'Forum', 'Concert', 'Masterclass', 'Salon', 'Workshop', 'Retreat');
create type event_status       as enum ('draft', 'published', 'cancelled');
create type event_access       as enum ('application', 'invite');
create type ticket_tier        as enum ('general', 'vip', 'speaker');
create type session_kind       as enum ('keynote', 'talk', 'panel', 'workshop', 'break', 'performance', 'dining');

-- Registrations / guest journey -------------------------------------------
create type registration_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type registration_source as enum ('public', 'manual', 'seed', 'migrated');
create type rsvp_state          as enum ('invited', 'accepted', 'declined');
create type checkin_method      as enum ('camera', 'simulated', 'manual', 'code');
create type invitation_response as enum ('accepted', 'declined');
create type outbox_kind         as enum (
  'application_received', 'decision_approved', 'decision_rejected',
  'invitation', 'reminder', 'link_resent', 'rsvp_confirmed', 'announcement'
);

-- Venues / operations ------------------------------------------------------
create type venue_type         as enum ('Hall', 'Pavilion', 'Mezzanine', 'Atrium');
create type venue_status       as enum ('available', 'maintenance');
create type seating_style      as enum ('Theatre', 'Banquet', 'Cabaret', 'Gallery standing');
create type table_shape        as enum ('round', 'long');
create type reservation_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type expense_category   as enum ('Venue', 'Catering', 'Production/AV', 'Speakers', 'Marketing');
create type task_status        as enum ('todo', 'in_progress', 'completed');
create type priority           as enum ('low', 'medium', 'high');
create type question_type      as enum ('rating', 'choice', 'text');
create type certificate_style  as enum ('classic', 'modern', 'minimal');

-- System / admin -----------------------------------------------------------
create type notification_type as enum (
  'registration', 'approval', 'rejection', 'reminder', 'schedule', 'venue',
  'announcement', 'ticket', 'attendance', 'evaluation', 'certificate',
  'capacity', 'budget', 'system'
);
create type activity_type as enum (
  'event', 'registration', 'attendance', 'user', 'venue', 'budget',
  'task', 'evaluation', 'certificate', 'system'
);
create type report_reason         as enum ('misleading', 'inappropriate', 'spam', 'safety', 'other');
create type report_status         as enum ('open', 'reviewing', 'resolved', 'dismissed');
create type announcement_audience as enum ('all', 'organizers', 'admins');
create type announcement_status   as enum ('draft', 'scheduled', 'sent');
create type ticket_status         as enum ('open', 'pending', 'closed');
create type ticket_priority       as enum ('low', 'normal', 'high');
create type support_role          as enum ('organizer', 'guest');

-- Shared trigger: keep updated_at honest on every table that has it.
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
