/**
 * Deletes all Eventopia application data and Supabase Auth users.
 * Keeps `message_templates` and `platform_settings` (configuration, not mockup data).
 *
 * Usage: node scripts/reset-data.mjs --yes
 */
import 'dotenv/config';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

if (!process.argv.includes('--yes')) {
  console.error('Refusing to delete data without confirmation.');
  console.error('Run: node scripts/reset-data.mjs --yes');
  process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };

/* Child tables first; foreign keys are respected. */
const deletes = [
  ['evaluation_responses', 'id'],
  ['evaluation_forms', 'id'],
  ['certificate_templates', 'event_id'],
  ['invitations', 'id'],
  ['outbox_messages', 'id'],
  ['notifications', 'id'],
  ['activities', 'id'],
  ['content_reports', 'id'],
  ['announcements', 'id'],
  ['support_tickets', 'id'],
  ['registrations', 'id'],
  ['seat_tables', 'id'],
  ['tasks', 'id'],
  ['expenses', 'id'],
  ['reservations', 'id'],
  ['sessions', 'id'],
  ['events', 'id'],
  ['venues', 'id'],
  ['team_members', 'id'],
  ['users', 'id'],
];

for (const [table, column] of deletes) {
  const res = await fetch(`${url}/rest/v1/${table}?${column}=not.is.null`, {
    method: 'DELETE',
    headers: { ...headers, Prefer: 'return=minimal' },
  });

  if (res.ok || res.status === 204) {
    console.log(`cleared  ${table}`);
  } else {
    const text = await res.text();
    console.log(`FAILED   ${table} -> ${res.status} ${text.slice(0, 160)}`);
  }
}

/* Delete every Supabase Auth user. */
const users = [];
for (let page = 1; ; page += 1) {
  const res = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=100`, { headers });
  if (!res.ok) {
    console.log(`auth list failed: ${res.status}`);
    break;
  }
  const body = await res.json();
  const batch = body.users ?? [];
  users.push(...batch);
  if (batch.length < 100) break;
}

for (const user of users) {
  const res = await fetch(`${url}/auth/v1/admin/users/${user.id}`, {
    method: 'DELETE',
    headers,
  });
  console.log(`${res.ok ? 'deleted' : 'FAILED '}  auth user ${user.email ?? user.id}`);
}

console.log('');
console.log(`Done. Deleted ${users.length} auth user(s).`);
console.log('Kept: message_templates, platform_settings.');
