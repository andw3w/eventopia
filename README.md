# Eventopia — Event Management Studio

Eventopia is a browser-based event management studio. New workspaces start empty: create an organizer account,
add a venue, then create and publish events. Organizers can invite guests to private RSVP links or review public
applications and send RSVP invitations when approving them.

Staff sign-in, organizer registration, and password recovery are handled by Supabase Auth through the backend.
Authenticated API requests use HttpOnly session cookies; the frontend does not receive Supabase tokens or passwords.
Real email delivery requires Gmail SMTP credentials configured on the backend.

Design language: **editorial botanical luxury**. A Forest sidebar sits on an Ivory canvas, with Sage hairlines and
Champagne accents. Headings use a serif display face (Fraunces), the UI uses Inter, and IDs, budgets and counters
use JetBrains Mono with tabular figures.

---

## Quick start

Requirements: **Node 18+** (tested on Node 20) and npm 9+.

```bash
npm install
npm run dev          # http://localhost:5173  (add -- --host to test on a phone on the same Wi-Fi)
npm run build        # type-check + production build into dist/
npm run preview      # serve the production build locally
```

## Deploy to Vercel

Deploy the frontend and API as **two Vercel projects** from the same Git repository. The frontend is a static
Vite app; the backend is an Express service. Do not put backend secrets in the frontend project.

1. Push this project to a private GitHub repository, then import it into Vercel as the **frontend** project.
   Keep the Root Directory as `.`. The included `vercel.json` only supplies rewrites (client-side routes to
   `index.html`, plus `/api/*` and `/health` passthrough). It deliberately does **not** set a build command —
   a root `buildCommand` would also be applied to the backend project from the same repository. Vercel
   auto-detects Vite (`npm run build`); set the frontend project's Build Command to `npm run build:spa` in
   the dashboard if you prefer the faster SPA-only build.
2. In the frontend Vercel project's Environment Variables, set `VITE_API_URL` to the backend project's HTTPS
   origin (for example `https://eventopia-api.vercel.app`), with **no `/api` suffix and no trailing slash**.
   This is baked into the bundle at build time — leaving it unset embeds `http://localhost:5173`, which makes
   every API call fail in visitors' browsers and silently falls back to the localStorage demo. Redeploy after
   changing it.
3. Create a second Vercel project from the same repository for the **backend**. Set its Root Directory to
   `backend`. The API has two Vercel entry points: `backend/vercel.json` builds `backend/src/vercel.ts`, and
   `backend/api/index.ts` is auto-detected by the Express preset. Both export the same app from
   `backend/src/app.ts` and never call `listen()`. Local `npm run dev` / `npm start` still use
   `backend/src/index.ts`. Leave Build Command as None in the dashboard.
4. Add these variables to the backend project's Production environment:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_URL` — the frontend's HTTPS origin, no trailing slash, e.g. `https://eventopia-tau.vercel.app`
   - `CORS_ORIGINS` — that exact same frontend origin (do **not** use `*` in Production)
   - `GMAIL_USER` and `GMAIL_APP_PASSWORD` — the 16-character Gmail App Password used for invitation email delivery
5. Deploy the backend, then the frontend. Set `APP_URL` and `CORS_ORIGINS` to the final frontend domain and
   redeploy the backend if you used a temporary domain during setup. Keep `CORS_ORIGINS` restricted to trusted
   frontend origins in Production; add Preview origins separately if you need authenticated preview testing.
6. Confirm the backend is healthy at `https://YOUR-BACKEND.vercel.app/health`. It must return JSON
   (`{"ok":true,"service":"eventopia-api",...}`); if it returns the Eventopia HTML page, the request is still
   being caught by the frontend's SPA rewrite. Check the Vercel function logs if it fails; missing or invalid
   backend environment variables prevent startup.
7. After redeploying the frontend, confirm its JS bundle no longer contains `localhost:5173`, and add
   `https://eventopia-tau.vercel.app/forgot-password` to Supabase Auth's allowed redirect URLs.

Before using the deployed app, confirm that the Supabase migrations through `28_event_categories.sql` have been
applied to the intended Supabase project. Set Supabase Auth's Site URL and allowed redirect URLs to the deployed
frontend domain as well. Never add `SUPABASE_SERVICE_ROLE_KEY` or the Gmail App Password to the frontend project.

For Supabase staff sign-in and backend event/invitation features, copy `.env.example` to `.env.local` and set the
project URL, anon key, and API URL. The default `VITE_API_URL=http://localhost:5173` points the browser at the same origin as the app; Vite proxies
`/api` to the backend on `localhost:4000`. Set `VITE_API_URL=/api` if you want a purely relative URL behind a
forwarded/tunnel host (then no `localhost` appears in the browser at all).
Configure Gmail SMTP and the public RSVP link URL on the backend as described in
[backend/README.md](./backend/README.md). Never put the backend service-role key or Gmail App Password in the frontend environment.

**Offline / projector ready:** fonts, icons and illustrations are all bundled locally, so the app needs no internet after install.
For client-side routing on a static host, serve `index.html` for unknown paths (Netlify: `/* /index.html 200`).

## Getting started in Eventopia

1. Choose **Sign up** and create an organizer account.
2. Open **Venues & providers** and add a venue.
3. Open **Events → Create event**, complete the form and publish.
4. Choose **Invite only** to invite guests directly, or accept applications and approve guests.
5. Manage invitations and RSVP responses from **Invitations & RSVP**.
6. Guests can answer from their private RSVP link without creating an account.

## Feature map

| Sidebar group | Pages |
|---|---|
| **Overview** | Bento dashboard (KPIs, velocity, live QR pulse, AI recommendations, venue capacity, budget allocation, agenda) |
| **Core Ops** | Events (grid/list + 3-step wizard) · Master Schedule (multi-day, multi-track) · Attendees & Check-in · Attendance (headcount by event and session, arrival rate, manual check-in/out) |
| **Intelligence** | Venue & Floor Plan (Conservatory Hall, Sage Pavilion, Champagne Mezzanine, Courtyard Atrium) · Budget ledger · Reports & Analytics |
| **Experience** | QR Ticket & Scanner (simulator, code entry, camera) · Digital Passes · Mobile Companion Sync |
| **Studio** (organizer) | Tasks & team · Evaluations · Certificates (PDF) · AI Planning Assistant · Calendar · Venue bookings |
| **Participant** | Home · Browse · For You · Digital Passes · My Schedule (starred sessions, .ics export) · Registrations · Attendance · Evaluations · Certificates |

**Always available:**
- ⌘K command palette.
- Notification drawer, grouped into Registrations, Capacity, Budget and Schedule, with unread badges and *mark all read*.
- Toasts.
- AI Concierge chat with quick chips that query live state.
- Guided demo.
- Dark mode, plus Compact density, text size and high-contrast settings.

**Ticket tiers:**
- **General**.
- **VIP Champagne Pass**: seat-limited, with a champagne foil pass.
- **Speaker**: complimentary and always needs approval.

## Colour system

| Token | Hex | Use |
|---|---|---|
| Forest | `#254832` | Sidebar, primary buttons, headings accents |
| Ivory | `#FAF5EE` | Canvas |
| Sage | `#9DAD91` | Hairlines (35% alpha), tints (14%), secondary series |
| Champagne | `#C4AD85` | Active indicators, glows, VIP/AI badges, progress, focus |
| Ink | `#182E20` | Body text |
| Gold (text-safe champagne) | `#7D6234` | Small champagne-toned text on light surfaces (5.3:1) |
| Surfaces | `#FDFBF7` / `#F3EFE6` | Cards and wells |

**Contrast:**
- Forest on Ivory is 9.4:1; Ink on Ivory is 13.3:1.
- Champagne on Forest is 4.7:1.
- Champagne is never used for small text on Ivory. Gold is used instead.
- Dark mode swaps in deep-forest surfaces with champagne CTAs. High-contrast mode overrides both.

Tokens live in `src/styles/index.css` as CSS variables and are exposed to Tailwind in `tailwind.config.js`.

## Motion

Motion uses Framer Motion only. It respects the system and in-app *reduce motion* settings, and animates transforms and opacity only.

- **Shared-layout pills** (`layoutId`) for the sidebar, tabs, range toggles and role switcher.
- **SpotlightTiltCard**: ±4° tilt with a 320px champagne radial spotlight and border glow.
- **MagneticButton**: spring with stiffness 250 and damping 18, plus a sheen sweep.
- **Lists**: stagger 0.06s with a y-offset of 14px.
- **SVG charts**: draw in with `pathLength` and morph when the filter changes.
- **Page transitions**: `AnimatePresence mode="wait"`. Page content is isolated from the route presence context, so layout-projected children cannot stall exits.

## What is simulated

| Area | Reality |
|---|---|
| Accounts and data | Supabase Auth manages staff credentials through the backend; `users` is staff-only and every application/RSVP guest lives in the `rsvp_guests` table. |
| Invitations | Authenticated organizers send backend-issued RSVP links through Gmail SMTP, with a temporary Supabase account password. Guests replace it from the RSVP page. |
| Push notifications | Simulated in the browser. |
| AI recommendations and Concierge | Rule-based scoring over local data, not a trained model. |
| QR validation | Validated by the backend when available, with a local fallback; the ticket code is a bearer credential, not a secure identity proof. Scanning a pass QR on a phone opens the guest's RSVP (`/p/:id`). |
| Initial workspace | Empty. Create an organizer account, venues, events and guest records yourself. |

## Tech stack

React 18 · TypeScript (strict) · Vite 6 · React Router 6 (lazy routes, role guards) · Zustand 5 (persisted) · Supabase Auth ·
Tailwind 3 (CSS-variable tokens) · Framer Motion 11 · Recharts + custom SVG charts · React Hook Form + Zod ·
`qrcode` / `html5-qrcode` · jsPDF (lazy) · date-fns · lucide-react · Fontsource (Fraunces, Inter, JetBrains Mono).

## Project structure

```
src/
  App.tsx                 routes and preferences
  layouts/                AppShell, Forest Sidebar, Topbar (breadcrumb, ⌘K, role pill, bell), MobileNav, CommandPalette, nav.ts
  pages/studio/           Dashboard, MasterSchedule, Attendees, FloorPlan, BudgetLedger, Analytics, Scanner, MobileCompanion
  pages/{admin,organizer,participant,shared,auth}/
  components/motion/      SpotlightTiltCard, MagneticButton, LiveDot
  components/charts/      Sparkline, AreaChart, BarChart, DonutChart, Ring, Gauge, Funnel, Meter
  components/studio/      PassCard, TierBadge, Concierge
  components/event/       EventWizard, TierPicker, EventPoster, TicketModal …
  lib/studio.ts           KPIs, velocity, occupancy, ledger, recommendations, schedule conflicts
  store/                  data (domain + actions), session, ui, live, toast, confirm
  data/seed.ts            Empty initial workspace and schema defaults
```

## Known limitations

- Single device; no multi-user sync.
- The `localStorage` quota limits large uploaded images.
- Camera scanning depends on the browser (HTTPS or localhost). Use the simulator or code entry as a fallback.
- PDFs use built-in fonts to stay small.
- English only; prices in USD.




