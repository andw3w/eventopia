/**
 * Table-existence check using the anon key.
 * 42501 = table exists but the role has no grant; 42P01 = table missing.
 */
import 'dotenv/config';

const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const headers = { apikey: anon, Authorization: `Bearer ${anon}` };

const tables = [
  'users', 'rsvp_guests', 'venues', 'events', 'sessions', 'seat_tables', 'registrations',
  'invitations', 'outbox_messages', 'reservations', 'expenses', 'team_members',
  'tasks', 'evaluation_forms', 'evaluation_responses', 'certificate_templates',
  'notifications', 'activities', 'content_reports', 'announcements',
  'message_templates', 'support_tickets', 'platform_settings',
];

let missing = 0;

for (const table of tables) {
  const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers });
  const text = await res.text();
  let code = '';
  try {
    code = JSON.parse(text).code ?? '';
  } catch {
    /* ignore */
  }

  if (res.ok) {
    console.log(`READABLE      ${table.padEnd(24)} ${text === '[]' ? '0 rows visible' : 'rows visible'}`);
  } else if (code === '42501') {
    console.log(`EXISTS        ${table.padEnd(24)} exists, no grant for anon`);
  } else if (code === '42P01') {
    missing += 1;
    console.log(`MISSING       ${table.padEnd(24)} table does not exist`);
  } else {
    console.log(`UNKNOWN       ${table.padEnd(24)} ${res.status} ${text.slice(0, 120)}`);
  }
}

console.log('');
console.log(missing === 0 ? 'All 22 tables exist.' : `${missing} table(s) missing.`);
