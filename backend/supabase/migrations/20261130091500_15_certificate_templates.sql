-- ============================================================================
-- 15 · certificate_templates  (1:1 with an event; event_id is the PK)
-- ============================================================================

create table certificate_templates (
  event_id           uuid primary key references events (id) on delete cascade,
  title              text not null default 'Certificate of Attendance',
  subtitle           text not null default '',
  body               text not null default '',
  signatory1         text not null default '',
  signatory1_title   text not null default '',
  signatory2         text not null default '',
  signatory2_title   text not null default '',
  style              certificate_style not null default 'classic',
  require_evaluation boolean not null default false
);
