# Eventopia backend

Node.js + Express API on **Supabase Postgres**. It implements the data model inferred from the
frontend (`src/types/index.ts`, `src/store/data.ts`, `src/data/migrateV6.ts`) as real tables,
then exposes the main flows over HTTP.

> The React app uses this API for staff sign-in, organizer registration, and password recovery. Supabase
> Auth tokens stay in HttpOnly cookies; other workspace features may still use localStorage.

## Folder map

```
backend/
├─ supabase/migrations/      one SQL file per table, in dependency order
├─ src/
│  ├─ index.ts               Express app + route mounting
│  ├─ env.ts                 validated environment variables
│  ├─ types.ts               row shapes
│  ├─ lib/
│  │  ├─ supabase.ts         service-role + anon clients
│  │  ├─ http.ts             ApiError, async wrapper, zod parse
│  │  ├─ ids.ts              references, ticket codes, tokens, slugs
│  │  └─ services.ts         mail, notifications, activity, capacity, access
│  ├─ middleware/
│  │  ├─ auth.ts             Supabase session cookie -> users row, role guard
│  │  └─ error.ts            404 + error handler
│  └─ routes/                public, events, registrations, invitations, …
├─ .env.example
├─ package.json
└─ tsconfig.json
```

## 1. Create the database

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the migrations **in filename order**. Either:
   - **SQL editor:** paste each file from `supabase/migrations/` and run it (00 → 27), or
   - **CLI:** `supabase link --project-ref <ref>` then `supabase db push`.
3. Copy **Project Settings → API** values into `.env`:

```bash
cp .env.example .env
# fill SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
```

`SUPABASE_SERVICE_ROLE_KEY` is server-only. Never put it in the Vite app.
It must be the **`service_role` secret** — not the anon key. Both are long JWT strings and
easy to mix up; `npm run db:check` prints the role claim so you can confirm.
The anon key is also used only by the backend for user-scoped Supabase Auth operations; do not put it in a frontend env file.

Verify the database:

```bash
npm run db:check    # table counts, auth users, seed rows
npm run db:tables   # table existence using the anon key
```

## 2. Create staff logins

Supabase Auth owns passwords; the `users` table owns the profile and role. Public organizer registration
creates a confirmed Auth account and its linked profile through `/api/auth/register`. It does not send an
email verification message. Users can sign in immediately with the password they chose.

Organizers can register at `/signup` and choose the password they will keep. To create an admin, add
their user in **Authentication → Users → Add user** and set a password they choose (not a temporary one).
Then link that Auth user to an admin profile in `public.users` using its Auth UUID. For an existing seeded
profile, update `auth_user_id`; for a new profile, insert the row with `role = 'admin'` and an appropriate
`admin_level` (`moderator` for a regular admin; reserve `owner` for the platform owner).

Passwords are stored and verified by Supabase Auth, not in RSVP tables. Organizer signup creates a staff
profile in `public.users` so events can reference their organizer; it does not create an RSVP guest,
registration, or invitation. RSVP records are created only by the RSVP/application flows.

## 2a. Guest accounts for emailed invitations

When an organizer invites a guest (directly, by reminder, by re-invite, or with a fresh link), the backend
creates a Supabase Auth account for that guest and emails its **username (email) and a generated temporary
password** together with the private RSVP link. The plaintext password is never stored in the database;
`rsvp_guests` only records `auth_user_id`, `password_temporary` and `credentials_sent_at`.

- The guest stays in `rsvp_guests`; `users` remains staff-only (migration 26). Guest credentials are for
  future guest sign-in and for the password field on the RSVP page — there is no guest login screen yet.
- Opening the RSVP link shows a **Replace your temporary password** form. It calls `POST /api/rsvp/:token/password`,
  authorized by the private RSVP token, and clears `password_temporary`. Once cleared, later reminders and
  fresh links deliberately do **not** include credentials, so they can never reset a password the guest chose.
- If the email already belongs to a staff account (or another guest account), sending the invitation fails
  with `409` instead of overwriting that account's password.
- Set `APP_URL` to the public frontend origin so the RSVP link in the email resolves, and configure Gmail SMTP
  below. Without Gmail credentials `assertEmailDeliveryConfigured()` rejects the invitation before any
  account is created.

The backend sends password recovery links to `${APP_URL}/forgot-password`. Add that URL (for local
development, `http://localhost:5173/forgot-password`) to **Authentication → URL Configuration → Redirect
URLs** in Supabase. Password-recovery messages are sent by Supabase Auth, so configure its SMTP provider
separately from the backend Gmail SMTP settings used for RSVP invitations. Organizer signup does not
send email, so the signup email should be one the organizer controls; ownership is not verified.

To link an existing profile:

```sql
update users
set auth_user_id = '<auth-user-uuid>'
where email = 'daniel@aureliahouse.com';
```

For a new admin profile, use the Auth UUID shown in Supabase Dashboard. Replace the sample values and
run this in Supabase's SQL Editor:

```sql
insert into public.users (auth_user_id, name, email, role, department, admin_level, status, review)
values ('<auth-user-uuid>', 'Admin Name', 'admin@example.com', 'admin', 'Eventopia', 'moderator', 'active', null)
on conflict (email) do update set
  auth_user_id = excluded.auth_user_id,
  name = excluded.name,
  role = 'admin',
  department = excluded.department,
  admin_level = 'moderator',
  status = 'active',
  review = null;
```

Use `admin_level = 'owner'` only for the platform owner. A regular admin can use `moderator`.

The optional `backend/scripts/create-account.mjs` helper generates and prints a temporary password when
`--password` is omitted. For accounts that should choose their own permanent password, use the Supabase
Dashboard flow above instead. The helper also resets the password of an existing Auth account, so avoid
running it for an existing email unless you intend to reset access.

Guests (`role = 'participant'`) never get an auth user. They are created by
`POST /api/public/events/:id/apply` and reach their data through the RSVP token or
the application reference.

## 3. Run

```bash
npm install
npm run dev        # tsx watch, http://localhost:4000
npm run typecheck  # tsc --noEmit
npm run build && npm start
```

Health check: `GET http://localhost:4000/health`.

## 3a. Deploy the API to Vercel

Create a **second** Vercel project from the same Git repository with **Root Directory = `backend`**.
`backend/vercel.json` builds `src/vercel.ts` with `@vercel/node` and routes every request to the Express app.
`src/index.ts` remains the local/dev entry point and is the only place that calls `listen()`.

Set these in the backend project's Production environment (never in the frontend project):

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Project URL from Supabase Settings → API |
| `SUPABASE_ANON_KEY` | anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role secret — server-side only |
| `APP_URL` | `https://<your-frontend>.vercel.app` (used for RSVP links and password resets) |
| `CORS_ORIGINS` | That exact frontend origin; do **not** use `*` in Production |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Gmail App Password used for invitation email |

After deployment, `GET https://<your-backend>.vercel.app/health` should return JSON. In the **frontend**
project set `VITE_API_URL=https://<your-backend>.vercel.app` and redeploy — without it the browser bundle
defaults to `http://localhost:5173` and falls back to the localStorage demo. Keep `APP_URL`, `CORS_ORIGINS`
and Supabase Auth redirect URLs pointing at the final frontend domain. Cookies are set with
`HttpOnly; Secure; SameSite=None` in production, so the frontend must call the API with `credentials: 'include'`
(which the app already does).

## 4. Send real RSVP email

Event invitations and RSVP confirmations are sent through Gmail SMTP. Enable 2-Step Verification on
the Google account, then create an App Password in Google Account security settings. Configure these
values in `backend/.env` and restart the API:

```env
GMAIL_USER=your-account@gmail.com
GMAIL_APP_PASSWORD=your-16-character-app-password
APP_URL=https://your-public-frontend.example
```

Use the App Password, not your normal Google password. Gmail sends with the authenticated account as
the sender. `APP_URL` must be the public frontend URL that guests can open (for example
`https://eventopia.app`); `http://localhost:5173` only works on the computer running the app and will
not open from a recipient's phone. Invitation emails are HTML with an inline event poster when one is
available, plus a plain-text fallback. Keep these credentials only in the backend, never in the
frontend. Without both Gmail settings,
invitation and acceptance requests report an explicit configuration error. Gmail has sending limits,
so it may not suit high-volume events. Browser-only demo accounts continue to use the local
simulated inbox.

All authenticated calls use the HttpOnly session cookie issued by `/api/auth/login` (or `/api/auth/register`).
The frontend never receives Supabase tokens and sends `credentials: 'include'`; there is no `Authorization`
header in the app. The middleware also accepts a bearer token for server-to-server callers.

## API map

### Public (no token)


| Method | Path | Purpose |
|---|---|---|
| GET | `/api/public/events` | Published catalogue (`category`, `q`, `featured`, paging) + aggregate capacity counts |
| GET | `/api/public/events/:slug` | Event + venue + agenda + aggregate capacity counts |
| POST | `/api/public/events/:id/apply` | Guest application (creates guest record) |
| GET | `/api/public/status/:reference?email=…` | Application status by `EVT-XXXXXX` **and** the applicant's email |
| GET | `/api/public/pass/:regId?code=…` | What a phone sees when it scans a guest's pass QR (aggregate RSVP facts only) |
| POST | `/api/public/status/:reference/withdraw` | Guest withdraws their own application (`{ email }`) |
| POST | `/api/public/reports` | Report a public event |
| POST | `/api/public/support-tickets` | Contact support |

### RSVP (no token)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/rsvp/:token` | Look up an invitation (marks it opened) |
| POST | `/api/rsvp/:token` | Accept or decline (`{ response }`) |

### Signed-in profile

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | Current profile + unread count |
| PATCH | `/api/me` | Update own profile |

### Events (admin / organizer)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/events` | Own events (admin: all) |
| POST | `/api/events` | Create |
| GET | `/api/events/:id` | Detail + sessions + expenses + tables |
| PATCH | `/api/events/:id` | Update |
| DELETE | `/api/events/:id` | Delete (cascades) |
| POST | `/api/events/:id/publish` | Toggle draft/published |
| GET/POST | `/api/events/:id/sessions` | Agenda |
| PATCH/DELETE | `/api/events/sessions/:sessionId` | Edit/remove a session |

### Registrations & attendance

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/events/:eventId/registrations` | Applications (`status`, paging) |
| POST | `/api/events/:eventId/registrations` | Manual registration |
| PATCH | `/api/registrations/:id/decision` | Approve/reject |
| POST | `/api/registrations/bulk-decision` | Bulk approve/reject |
| POST | `/api/registrations/:id/cancel` | Cancel |
| POST | `/api/registrations/:id/check-in` | Check in (`method`) |
| POST | `/api/registrations/:id/undo-check-in` | Undo |
| POST | `/api/check-in/scan` | Scan a pass URL (`/p/:id?c=…`), `EVENTOPIA|regId|code`, or a bare code. Returns the outcome plus guest/event context |

### Invitations

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/registrations/:id/invitation` | Issue/rotate an RSVP link |
| POST | `/api/events/:eventId/invitations` | Directly invite a guest by name and email |
| POST | `/api/invitations/:id/revoke` | Revoke |

### Venues, budget, tasks, evaluations, certificates

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/venues` | List/create venues |
| PATCH/DELETE | `/api/venues/:id` | Update/delete |
| GET | `/api/venues/reservations/list` | Reservations (own; admin all) |
| POST | `/api/venues/reservations` | Request a booking (overlap check) |
| PATCH | `/api/venues/reservations/:id/status` | Admin approves/rejects |
| GET/POST | `/api/events/:eventId/expenses` | Ledger + totals |
| PATCH/DELETE | `/api/expenses/:id` | Edit/remove |
| PATCH | `/api/events/:eventId/budget` | Set budget/plan |
| GET/POST | `/api/team` | Crew directory |
| GET/POST | `/api/events/:eventId/tasks` | Task board |
| PATCH/DELETE | `/api/tasks/:id` | Edit/remove |
| GET/POST | `/api/events/:eventId/forms` | Evaluation forms |
| PATCH/DELETE | `/api/forms/:id` | Edit/remove |
| GET | `/api/events/:eventId/responses` | Responses |
| POST | `/api/forms/:id/responses` | Guest submits with `reference` |
| GET/PUT | `/api/events/:eventId/certificate-template` | Template |
| POST | `/api/events/:eventId/certificates/notify` | Notify eligible attendees |

### Notifications & admin

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/notifications` | Own feed |
| POST | `/api/notifications/:id/read` | Mark one read |
| POST | `/api/notifications/read-all` | Mark all read |
| DELETE | `/api/notifications/:id` | Delete |
| GET/PATCH | `/api/admin/reports…` | Moderation queue |
| GET/POST/PATCH/DELETE | `/api/admin/announcements…` | Broadcasts |
| POST | `/api/admin/announcements/:id/send` | Fan out notifications |
| GET/PUT | `/api/admin/templates…` | Email templates |
| GET/PATCH/POST | `/api/admin/tickets…` | Support inbox + replies |
| GET/PATCH | `/api/admin/platform` | Landing content + policies |
| GET/PATCH | `/api/admin/users…` | Accounts, roles, suspensions |
| GET | `/api/admin/audit` | Activity log |
| GET | `/api/admin/stats` | Dashboard counters |

## Design notes

- **Request bodies use `snake_case`**, matching the SQL columns (the frontend uses camelCase;
  a mapping layer is the next step if you want to reuse the existing types directly).
- **`users` is staff-only** (admin/organizer, each linked to Supabase Auth). Guests created by applications and RSVP live in `rsvp_guests`; registrations, invitations, outbox messages, notifications and evaluation responses reference that table.
- **RSVP tokens** are generated in Node; only `sha256(token)` is stored. The raw token appears
  once in the API response and in `outbox_messages.link`.
- **RSVP rules match the frontend:** expiry is the event setting (default 168 h) capped at
  24 h before doors; accepting a declined place re-checks capacity; declining releases the seat.
- **Check-in** requires `status = 'approved'` and `rsvp` null/accepted, rejects duplicates,
  and increments the currently running session's headcount.
- **RLS is enabled** on every table. The API uses the service role (bypasses RLS); direct
  Supabase-client access is limited to published events, venues, platform settings, and the
  signed-in user's own rows.
- **Email:** backend invitation and RSVP confirmation messages are sent through Gmail SMTP and then
  recorded in `outbox_messages`. Browser-only demo messages remain local.

## Not implemented yet

Payments/Stripe, file uploads to Supabase Storage (posters/avatars are
data URLs today), refresh-token rotation on the client, rate limiting, and automated tests.

## Troubleshooting

**`permission denied for table ...` / code `42501`**
The table exists but the role has no table-level grant. Run migration `25_grants.sql`.
RLS policies control *rows*; grants control *table access* — both are required.

**`User not allowed` / `not_admin` from auth**
`SUPABASE_SERVICE_ROLE_KEY` is the anon key. Copy the `service_role` secret from
Project Settings → API, paste it into `.env`, and restart.

**All tables reported as missing**
If the error code is `42501`, they are not missing — they are unreadable. Run
`npm run db:tables` to distinguish `42P01` (missing) from `42501` (no grant).
