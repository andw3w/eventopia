/**
 * Read-only database health check.
 * Usage: npm run db:check
 * Prints table counts, auth users and seed rows. Never prints keys.
 */
import 'dotenv/config';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const roleOf = (jwt) => {
  const parts = jwt.split('.');
  if (parts.length !== 3) return 'not-a-jwt';
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? 'unknown';
  } catch {
    return 'unreadable';
  }
};

const role = roleOf(key);
console.log(`Project host: ${new URL(url).host}`);
console.log(`Service key role: ${role}`);

if (role !== 'service_role') {
  console.log('');
  console.log('WARNING: SUPABASE_SERVICE_ROLE_KEY is not a service_role key.');
  console.log('The API cannot bypass RLS or call auth.admin with it.');
  console.log('Replace it in .env with Project Settings -> API -> service_role secret.');
}

console.log('');

const headers = { apikey: key, Authorization: `Bearer ${key}` };

const rest = async (path, extra = {}) => {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { ...headers, ...extra } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { res, body };
};

const tables = [
  'users',
  'rsvp_guests',
  'venues',
  'events',
  'sessions',
  'seat_tables',
  'registrations',
  'invitations',
  'outbox_messages',
  'reservations',
  'expenses',
  'team_members',
  'tasks',
  'evaluation_forms',
  'evaluation_responses',
  'certificate_templates',
  'notifications',
  'activities',
  'content_reports',
  'announcements',
  'message_templates',
  'support_tickets',
  'platform_settings',
];

let missing = 0;
let denied = 0;
let errors = 0;

for (const table of tables) {
  const { res, body } = await rest(`${table}?select=*&limit=1`, {
    Prefer: 'count=exact',
    Range: '0-0',
  });

  const range = res.headers.get('content-range');
  const total = range?.includes('/') ? Number(range.split('/')[1]) : Array.isArray(body) ? body.length : 0;

  if (res.ok) {
    console.log(`OK        ${table.padEnd(24)} ${Number.isFinite(total) ? total : 0} rows`);
    continue;
  }

  const code = typeof body === 'object' && body ? body.code : undefined;
  const message = typeof body === 'object' && body ? body.message : String(body).slice(0, 80);

  if (code === '42P01') {
    missing += 1;
    console.log(`MISSING   ${table.padEnd(24)} table does not exist`);
  } else if (code === '42501' || res.status === 401 || res.status === 403) {
    denied += 1;
    console.log(`NO GRANT  ${table.padEnd(24)} exists, but this role cannot read it`);
  } else {
    errors += 1;
    console.log(`ERROR     ${table.padEnd(24)} ${res.status} ${code ?? ''} ${message ?? ''}`.trim());
  }
}

console.log('');

const authRes = await fetch(`${url}/auth/v1/admin/users?page=1&per_page=5`, { headers });
const authBody = await authRes.json().catch(() => ({}));

if (!authRes.ok) {
  console.log(`Auth admin: ERROR — ${authBody.code ?? authBody.message ?? authRes.status}`);
} else {
  const users = authBody.users ?? [];
  console.log(`Auth users: ${users.length} shown (total ${authBody.total ?? 'unknown'})`);
  for (const user of users) {
    console.log(`  - ${user.email ?? '(no email)'} | confirmed: ${Boolean(user.email_confirmed_at)} | id: ${user.id}`);
  }
}

const { res: platformRes, body: platform } = await rest(
  'platform_settings?select=id,hero_eyebrow,updated_at&id=eq.platform',
);
if (!platformRes.ok) {
  console.log(`Platform row: ERROR — ${platform?.code ?? platformRes.status}`);
} else {
  console.log(`Platform row: ${platform?.[0] ? `present (updated ${platform[0].updated_at})` : 'missing'}`);
}

const { res: eventsRes, body: events } = await rest(
  'events?select=id,title,status,date&order=date.asc&limit=5',
);
if (!eventsRes.ok) {
  console.log(`Sample events: ERROR — ${events?.code ?? eventsRes.status}`);
} else if (!events?.length) {
  console.log('Sample events: none');
} else {
  console.log('Sample events:');
  for (const event of events) console.log(`  - ${event.date} | ${String(event.status).padEnd(9)} | ${event.title}`);
}

console.log('');
if (missing === 0 && denied === 0 && errors === 0) {
  console.log('RESULT: all 22 tables are reachable with the current key.');
} else {
  const parts = [];
  if (missing) parts.push(`${missing} missing`);
  if (denied) parts.push(`${denied} not readable`);
  if (errors) parts.push(`${errors} errored`);
  console.log(`RESULT: ${parts.join(', ')}.`);
  if (role !== 'service_role') {
    console.log('Use the service_role key in .env, then rerun.');
  } else {
    console.log('Run migration 25_grants.sql, then rerun.');
  }
}
