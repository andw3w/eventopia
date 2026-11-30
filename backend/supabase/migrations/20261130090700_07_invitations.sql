-- ============================================================================
-- 07 · invitations  (RSVP links)
-- 1:1 with registrations. Only the SHA-256 hash of the link token is stored;
-- the raw token exists once, in the outbox message returned to the organizer.
-- ============================================================================

create table invitations (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique references registrations (id) on delete cascade,
  event_id        uuid not null references events (id) on delete cascade,
  guest_id        uuid not null references users (id) on delete cascade,
  token_hash      text unique,                  -- null for migrated rows without a live link
  issued_at       timestamptz not null default now(),
  expires_at      timestamptz not null,
  opened_at       timestamptz,
  response        invitation_response,
  responded_at    timestamptz,
  revoked_at      timestamptz,
  send_count      integer not null default 1 check (send_count > 0),
  migrated        boolean not null default false,
  direct          boolean not null default false,

  constraint invitation_expires_after_issue check (expires_at >= issued_at)
);

create index invitations_event_idx on invitations (event_id);
create index invitations_guest_idx on invitations (guest_id);
create index invitations_live_idx  on invitations (token_hash)
  where revoked_at is null;
