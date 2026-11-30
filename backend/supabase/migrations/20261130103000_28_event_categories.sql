-- Replace the legacy event categories while preserving existing events and
-- platform category preferences.

alter table events
  alter column category type text using category::text;

alter table platform_settings
  alter column disabled_categories drop default,
  alter column disabled_categories type text[] using disabled_categories::text[];

update events
set category = case category
  when 'Summit' then 'Conferences & Conventions'
  when 'Gala' then 'Team-Building & Appreciation Events'
  when 'Forum' then 'Board, Shareholder & Networking Events'
  when 'Concert' then 'Product Launches'
  when 'Masterclass' then 'Workshops & Training'
  when 'Salon' then 'Board, Shareholder & Networking Events'
  when 'Workshop' then 'Workshops & Training'
  when 'Retreat' then 'Team-Building & Appreciation Events'
  else category
end;

update platform_settings as settings
set disabled_categories = coalesce(
  (
    select array_agg(distinct case category
      when 'Summit' then 'Conferences & Conventions'
      when 'Gala' then 'Team-Building & Appreciation Events'
      when 'Forum' then 'Board, Shareholder & Networking Events'
      when 'Concert' then 'Product Launches'
      when 'Masterclass' then 'Workshops & Training'
      when 'Salon' then 'Board, Shareholder & Networking Events'
      when 'Workshop' then 'Workshops & Training'
      when 'Retreat' then 'Team-Building & Appreciation Events'
      else category
    end)
    from unnest(settings.disabled_categories) as old_categories(category)
  ),
  '{}'::text[]
);

drop type event_category;

create type event_category as enum (
  'Conferences & Conventions',
  'Trade Shows & Exhibitions',
  'Workshops & Training',
  'Product Launches',
  'Team-Building & Appreciation Events',
  'Board, Shareholder & Networking Events'
);

alter table events
  alter column category type event_category using category::event_category;

alter table platform_settings
  alter column disabled_categories type event_category[] using disabled_categories::event_category[],
  alter column disabled_categories set default '{}'::event_category[];
