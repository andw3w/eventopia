-- ============================================================================
-- 26 · rsvp_guests  ( guests out of `users` )
--
-- `users` becomes STAFF ONLY (admin / organizer, each linked to Supabase Auth).
-- Everyone who attends via an application or RSVP lives in `rsvp_guests`.
-- ============================================================================

create extension if not exists citext;

create table if not exists rsvp_guests (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  email        citext not null unique,
  department   text not null default '',
  job_title    text,
  interests    interest[] not null default '{}',
  student_id   text,
  phone        text,
  bio          text,
  avatar       text,
  status       account_status not null default 'active',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table rsvp_guests enable row level security;
grant all privileges on rsvp_guests to service_role;

-- ---------------------------------------------------------------- backfill
-- Keep the same ids so every existing link can be repointed with a straight UPDATE.
insert into rsvp_guests (
  id, name, email, department, job_title, interests, student_id, phone, bio, avatar,
  status, created_at, updated_at
)
select id, name, email, department, job_title, interests, student_id, phone, bio, avatar,
       'active', joined_at, last_active_at
from users
where role = 'participant'
on conflict (email) do nothing;

-- ---------------------------------------------------------------- registrations
-- The old RLS policy references registrations.user_id; drop it before the column goes.
drop policy if exists "users read own registrations" on registrations;

alter table registrations add column if not exists guest_id uuid;

update registrations r
   set guest_id = u.id
  from users u
 where u.id = r.user_id and u.role = 'participant';

update registrations r
   set guest_id = g.id
  from rsvp_guests g
  join users u on u.email = g.email
 where r.user_id = u.id and r.guest_id is null;

alter table registrations alter column guest_id set not null;
alter table registrations add constraint registrations_guest_id_fkey
  foreign key (guest_id) references rsvp_guests (id) on delete cascade;

drop index if exists registrations_one_active_per_guest;
create unique index registrations_one_active_per_guest
  on registrations (event_id, guest_id)
  where status in ('pending', 'approved');

drop index if exists registrations_user_idx;
create index registrations_guest_idx on registrations (guest_id);

alter table registrations drop column user_id;

-- ---------------------------------------------------------------- invitations
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'invitations'::regclass and contype = 'f' and confrelid = 'users'::regclass
  loop
    execute format('alter table invitations drop constraint %I', c.conname);
  end loop;
end $$;

update invitations i
   set guest_id = g.id
  from rsvp_guests g
  join users u on u.email = g.email
 where i.guest_id = u.id;

alter table invitations add constraint invitations_guest_id_fkey
  foreign key (guest_id) references rsvp_guests (id) on delete cascade;

-- ---------------------------------------------------------------- outbox_messages
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'outbox_messages'::regclass and contype = 'f' and confrelid = 'users'::regclass
  loop
    execute format('alter table outbox_messages drop constraint %I', c.conname);
  end loop;
end $$;

update outbox_messages o
   set guest_id = g.id
  from rsvp_guests g
  join users u on u.email = g.email
 where o.guest_id = u.id;

update outbox_messages
   set guest_id = null
 where guest_id is not null
   and not exists (select 1 from rsvp_guests g where g.id = outbox_messages.guest_id);

alter table outbox_messages add constraint outbox_messages_guest_id_fkey
  foreign key (guest_id) references rsvp_guests (id) on delete set null;

-- ---------------------------------------------------------------- notifications
-- user_id stays for staff; guest notifications move to guest_id.
alter table notifications add column if not exists guest_id uuid;

update notifications n
   set guest_id = g.id
  from rsvp_guests g
  join users u on u.email = g.email
 where n.user_id = u.id;

update notifications n
   set user_id = null
 where n.user_id is not null
   and not exists (select 1 from users u where u.id = n.user_id);

alter table notifications alter column user_id drop not null;
alter table notifications add constraint notifications_guest_id_fkey
  foreign key (guest_id) references rsvp_guests (id) on delete cascade;
create index notifications_guest_idx on notifications (guest_id, created_at desc);

-- ---------------------------------------------------------------- evaluation_responses
alter table evaluation_responses add column if not exists guest_id uuid;

update evaluation_responses e
   set guest_id = g.id
  from rsvp_guests g
  join users u on u.email = g.email
 where e.user_id = u.id;

alter table evaluation_responses alter column guest_id set not null;

do $$
declare c record;
begin
  for c in
    select oid, conname from pg_constraint
     where conrelid = 'evaluation_responses'::regclass and contype = 'u'
  loop
    if pg_get_constraintdef(c.oid) like '%user_id%' then
      execute format('alter table evaluation_responses drop constraint %I', c.conname);
    end if;
  end loop;
end $$;

drop index if exists evaluation_responses_user_idx;
create index evaluation_responses_guest_idx on evaluation_responses (guest_id);
create unique index evaluation_responses_one_per_guest
  on evaluation_responses (form_id, guest_id);

alter table evaluation_responses drop column user_id;

-- ---------------------------------------------------------------- remove guest rows from users
-- activities.actor_id already has ON DELETE SET NULL, so it becomes null for guest actions.
delete from users where role = 'participant';

-- Staff-only from now on: prevent any future guest record from landing in `users`.
alter table users add constraint users_staff_only check (role in ('admin', 'organizer'));
alter table users alter column role set default 'organizer';

-- Staff still need their own notifications/registrations readable by RLS.
drop policy if exists "users read own notifications" on notifications;
create policy "users read own notifications"
  on notifications for select to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()));

drop policy if exists "users update own notifications" on notifications;
create policy "users update own notifications"
  on notifications for update to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()))
  with check (user_id in (select id from users where auth_user_id = auth.uid()));
