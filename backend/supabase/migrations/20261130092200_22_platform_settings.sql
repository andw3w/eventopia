-- ============================================================================
-- 22 · platform_settings  (single row, id = 'platform')
-- ============================================================================

create table platform_settings (
  id                  text primary key default 'platform',
  hero_eyebrow        text not null default 'events this season',
  hero_subtitle       text not null default '',
  featured_event_ids  uuid[] not null default '{}',
  disabled_categories event_category[] not null default '{}',
  policies            jsonb not null default '{}'::jsonb,
  integrations        jsonb not null default '[]'::jsonb,
  updated_at          timestamptz not null default now(),

  constraint platform_settings_singleton check (id = 'platform')
);

create trigger platform_settings_set_updated_at
  before update on platform_settings
  for each row execute function set_updated_at();
