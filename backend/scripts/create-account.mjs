/**
 * Creates a staff account: Supabase Auth user + linked public.users row.
 *
 * Usage:
 *   node scripts/create-account.mjs --name "Your Name" --email you@example.com --password "Secret123!" --role admin
 *   node scripts/create-account.mjs --name "Your Name" --email you@example.com --role organizer
 *
 * Omit --password to generate one (printed once).
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const name = arg('name')?.trim();
const email = arg('email')?.trim().toLowerCase();
const role = (arg('role') ?? 'admin').trim();
const providedPassword = arg('password');

if (!name || !email) {
  console.error('Usage: node scripts/create-account.mjs --name "Your Name" --email you@example.com [--password "..."] [--role admin|organizer]');
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Invalid email address.');
  process.exit(1);
}
if (!['admin', 'organizer'].includes(role)) {
  console.error('Role must be admin or organizer.');
  process.exit(1);
}

const password = providedPassword || `Evt!${randomBytes(9).toString('base64url')}`;
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

/* 1. Create (or update) the Supabase Auth user. */
let authId;
let authExisted = false;

const createRes = await fetch(`${url}/auth/v1/admin/users`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  }),
});
const createBody = await createRes.json();

if (createRes.ok) {
  authId = createBody.id;
} else if (createBody.code === 'email_exists' || /already/i.test(createBody.msg ?? createBody.message ?? '')) {
  const listRes = await fetch(`${url}/auth/v1/admin/users?page=1&per_page=1000`, { headers });
  const list = await listRes.json();
  const found = (list.users ?? []).find((u) => (u.email ?? '').toLowerCase() === email);
  if (!found) {
    console.error('Auth user exists but could not be found.');
    process.exit(1);
  }
  authId = found.id;
  authExisted = true;

  const updateRes = await fetch(`${url}/auth/v1/admin/users/${authId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ password, email_confirm: true, user_metadata: { name } }),
  });
  if (!updateRes.ok) {
    console.error('Could not update the existing auth user:', await updateRes.text());
    process.exit(1);
  }
} else {
  console.error('Could not create the auth user:', createBody.msg ?? createBody.message ?? createRes.status);
  process.exit(1);
}

/* 2. Link / create the profile row. */
const findRes = await fetch(`${url}/rest/v1/users?email=eq.${encodeURIComponent(email)}&select=*`, {
  headers,
});
const existingRows = await findRes.json();
const existing = existingRows[0];

let adminLevel = existing?.admin_level ?? null;
if (role === 'admin' && !adminLevel) {
  const adminsRes = await fetch(`${url}/rest/v1/users?role=eq.admin&select=id&limit=1`, { headers });
  const admins = await adminsRes.json();
  adminLevel = admins.length === 0 ? 'owner' : 'moderator';
}

const profile = {
  auth_user_id: authId,
  name,
  email,
  role,
  department: existing?.department ?? 'Eventopia',
  status: 'active',
  admin_level: role === 'admin' ? adminLevel : null,
  review: role === 'organizer' ? 'approved' : null,
};

let profileRes;
if (existing) {
  profileRes = await fetch(`${url}/rest/v1/users?id=eq.${existing.id}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify(profile),
  });
} else {
  profileRes = await fetch(`${url}/rest/v1/users`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify(profile),
  });
}

if (!profileRes.ok) {
  console.error('Could not save the profile row:', await profileRes.text());
  process.exit(1);
}

const profileRow = (await profileRes.json())[0];

console.log('');
console.log('Account ready');
console.log(`  name:     ${profileRow.name}`);
console.log(`  email:    ${profileRow.email}`);
console.log(`  role:     ${profileRow.role}${profileRow.admin_level ? ` (${profileRow.admin_level})` : ''}`);
console.log(`  user id:  ${profileRow.id}`);
console.log(`  auth id:  ${profileRow.auth_user_id}`);
console.log(`  auth:     ${authExisted ? 'existing user updated' : 'new user created'}`);
if (!providedPassword) {
  console.log('');
  console.log(`  temporary password: ${password}`);
  console.log('  (printed once — change it after signing in)');
}
