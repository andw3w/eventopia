-- ============================================================================
-- 08 · outbox_messages  (simulated email; nothing leaves the server yet)
-- ============================================================================

create table outbox_messages (
  id              uuid primary key default gen_random_uuid(),
  kind            outbox_kind not null,
  to_email        citext not null,
  to_name         text not null default '',
  guest_id        uuid references users (id) on delete set null,
  event_id        uuid references events (id) on delete set null,
  registration_id uuid references registrations (id) on delete set null,
  subject         text not null,
  body            text not null,
  link            text,
  created_at      timestamptz not null default now()
);

create index outbox_created_idx      on outbox_messages (created_at desc);
create index outbox_event_idx        on outbox_messages (event_id);
create index outbox_guest_idx        on outbox_messages (guest_id);
create index outbox_registration_idx on outbox_messages (registration_id);
