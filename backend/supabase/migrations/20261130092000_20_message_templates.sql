-- ============================================================================
-- 20 · message_templates  (editable email templates, one per outbox kind)
-- ============================================================================

create table message_templates (
  id         uuid primary key default gen_random_uuid(),
  kind       outbox_kind not null unique,
  name       text not null,
  subject    text not null,
  body       text not null,
  updated_at timestamptz not null default now()
);

create trigger message_templates_set_updated_at
  before update on message_templates
  for each row execute function set_updated_at();
