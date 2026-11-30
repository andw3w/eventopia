-- ============================================================================
-- 24 · seed (optional demo data, idempotent)
-- Staff rows are created WITHOUT auth_user_id. Create the matching Supabase
-- Auth users, then link them:
--   update users set auth_user_id = '<auth uid>' where email = 'ines@aureliahouse.com';
-- ============================================================================

insert into users (id, name, email, role, department, job_title, admin_level, review, interests)
values
  ('00000000-0000-4000-8000-000000000001', 'Ines Duarte',  'ines@aureliahouse.com',  'admin',     'Aurelia House', 'Platform owner',  'owner',   null,        '{Design,Executive}'),
  ('00000000-0000-4000-8000-000000000002', 'Daniel Okafor','daniel@aureliahouse.com','organizer', 'Aurelia House', 'Head of events',  null,      'approved',  '{AI & Tech,Executive}'),
  ('00000000-0000-4000-8000-000000000003', 'Mara Lindqvist','mara@lumenstudio.co',  'participant','Lumen Studio', 'Principal architect', null,   null,        '{Design,Sustainability}')
on conflict do nothing;

insert into venues (id, name, building, location, type, capacity, facilities, description, hourly_rate, status, hue, seating, level, plan)
values
  ('00000000-0000-4000-8000-000000000011', 'The Glass Hall', 'East Wing', 'Ground floor', 'Hall', 320,
   '{Ceiling speakers,LED wall,Wireless mics ×8,Garden terrace access}', 'A double-height glasshouse for keynotes and dinners.', 480, 'available', 38, 'Theatre', 'Ground', '{"x":8,"y":10,"w":40,"h":26}'),
  ('00000000-0000-4000-8000-000000000012', 'Mezzanine Salon', 'Main House', 'First floor', 'Mezzanine', 80,
   '{Baby grand piano,Bar,Parlour seating}', 'An intimate salon above the courtyard.', 210, 'available', 12, 'Cabaret', 'First', '{"x":54,"y":12,"w":24,"h":18}')
on conflict do nothing;

insert into events (id, title, description, category, date, start_time, end_time, venue_id, organizer_id,
                    organizer_name, organizer_contact, max_participants, registration_deadline, slug,
                    status, access, featured, budget, budget_plan, tags, prices, vip_seats, tagline)
values
  ('00000000-0000-4000-8000-000000000021', 'Nordic Architecture & Design Summit',
   'Two days on light, timber and the art of restraint.', 'Summit', current_date + 14, '09:00', '18:00',
   '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002',
   'Daniel Okafor', 'events@aureliahouse.com', 300, current_date + 10, 'nordic-architecture-summit',
   'published', 'application', true, 120000, '{"Venue":48000,"Catering":36000,"Production/AV":31000,"Speakers":52000,"Marketing":18000}',
   '{Design,Sustainability}', '{"general":980,"vip":2150,"speaker":0}', 40, 'Light, timber and the art of restraint'),
  ('00000000-0000-4000-8000-000000000022', 'Founders'' Breakfast Salon',
   'Coffee, candour and capital for early-stage founders.', 'Salon', current_date + 5, '07:30', '10:00',
   '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000002',
   'Daniel Okafor', 'events@aureliahouse.com', 40, current_date + 3, 'founders-breakfast-salon',
   'published', 'invite', false, 12000, '{"Venue":3600,"Catering":4200,"Production/AV":900,"Speakers":2500,"Marketing":1200}',
   '{Executive,AI & Tech}', '{"general":120,"vip":260,"speaker":0}', 12, 'Coffee, candour and capital')
on conflict do nothing;

insert into sessions (id, event_id, title, track, venue_id, date, start_time, end_time, speaker, speaker_role, description, capacity, attended, kind)
values
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000021', 'Opening keynote: Quiet buildings', 'Main', '00000000-0000-4000-8000-000000000011', current_date + 14, '09:30', '10:15', 'Elin Sørensen', 'Principal, Nordlys Studio', 'Why restraint is the hardest material.', 300, 0, 'keynote'),
  ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000021', 'Timber at scale', 'Craft', '00000000-0000-4000-8000-000000000012', current_date + 14, '11:00', '12:00', 'Jonas Berg', 'Structural engineer', 'Mass timber without the compromise.', 80, 0, 'talk')
on conflict do nothing;

insert into team_members (id, name, role, email)
values
  ('00000000-0000-4000-8000-000000000041', 'Clara Fischer', 'Creative lead', 'clara@aureliahouse.com'),
  ('00000000-0000-4000-8000-000000000042', 'Jonas Berg', 'Production & AV', 'jonas@aureliahouse.com'),
  ('00000000-0000-4000-8000-000000000043', 'Maya Rahman', 'Guest experience & check-in', 'maya@aureliahouse.com')
on conflict do nothing;

insert into tasks (id, event_id, title, assignee_id, priority, deadline, status)
values
  ('00000000-0000-4000-8000-000000000051', '00000000-0000-4000-8000-000000000021', 'Finalise main-stage run of show', '00000000-0000-4000-8000-000000000042', 'high', current_date + 2, 'in_progress'),
  ('00000000-0000-4000-8000-000000000052', '00000000-0000-4000-8000-000000000021', 'Print VIP lanyards', '00000000-0000-4000-8000-000000000041', 'medium', current_date + 4, 'todo')
on conflict do nothing;

insert into message_templates (kind, name, subject, body)
values
  ('application_received', 'Application received', 'We have your application for {{event}}', 'Hi {{name}}, thank you for applying to {{event}}. We will review it shortly.'),
  ('decision_approved',    'Application approved',  'You are approved for {{event}}',       'Hi {{name}}, good news — your place at {{event}} is approved.'),
  ('decision_rejected',    'Application update',    'An update on your {{event}} application', 'Hi {{name}}, unfortunately we cannot offer you a place at {{event}}.'),
  ('invitation',           'You are invited',       'Your invitation to {{event}}',          'Hi {{name}}, you are invited to {{event}}. Confirm here: {{link}}'),
  ('reminder',             'RSVP reminder',         'A reminder about {{event}}',            'Hi {{name}}, please confirm your place at {{event}}: {{link}}'),
  ('link_resent',          'Your fresh link',       'A new link for {{event}}',              'Hi {{name}}, here is a fresh RSVP link for {{event}}: {{link}}'),
  ('rsvp_confirmed',       'RSVP confirmed',        'You are confirmed for {{event}}',       'Hi {{name}}, your place at {{event}} is confirmed. Your pass: {{link}}'),
  ('announcement',         'Announcement',          '{{subject}}',                           '{{body}}')
on conflict do nothing;

insert into platform_settings (id, hero_eyebrow, hero_subtitle, featured_event_ids, policies, integrations)
values ('platform', 'events this season', 'Discover and host memorable events — from intimate dinners to community celebrations.',
        '{00000000-0000-4000-8000-000000000021}',
        '{"requireOrganizerReview":true,"maxCapacity":1500,"allowInviteOnly":true,"reportAutoHide":3,"guestDataRetentionDays":365}',
        '[{"id":"email","name":"Transactional email","description":"Deliver invitations and RSVP links.","enabled":true}]')
on conflict do nothing;
