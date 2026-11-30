import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './env';
import { errorHandler, notFound } from './middleware/error';
import { publicRouter } from './routes/public';
import { rsvpRouter } from './routes/invitations';
import { meRouter } from './routes/me';
import { eventsRouter } from './routes/events';
import { registrationsRouter } from './routes/registrations';
import { invitationsRouter } from './routes/invitations';
import { venuesRouter } from './routes/venues';
import { budgetRouter } from './routes/budget';
import { tasksRouter } from './routes/tasks';
import { evaluationsRouter } from './routes/evaluations';
import { certificatesRouter } from './routes/certificates';
import { notificationsRouter } from './routes/notifications';
import { adminRouter } from './routes/admin';
import { authRouter } from './routes/auth';

export const app = express();

/** Browsers send Origin without a trailing slash; tolerate one in configured values. */
const normalizeOrigin = (value: string) => value.trim().replace(/\/+$/, '').toLowerCase();
const allowedOrigins = new Set([
  ...env.corsOrigins.map(normalizeOrigin),
  normalizeOrigin(env.APP_URL),
]);

/** Allow configured origins, wildcard, and Vercel deployment URLs (preview/prod). */
function isAllowedOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);
  if (allowedOrigins.has('*') || allowedOrigins.has(normalized)) return true;
  try {
    const url = new URL(normalized);
    return url.protocol === 'https:' && url.hostname.endsWith('.vercel.app');
  } catch {
    return false;
  }
}

app.use(helmet());
app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      // Allow same-origin/server-to-server calls with no Origin header.
      if (!origin || isAllowedOrigin(origin)) return callback(null, true);
      callback(new Error(`Origin ${origin} is not allowed.`));
    },
  }),
);
app.use(express.json({ limit: '6mb' })); // posters/avatars may be data URLs
app.use(morgan('dev'));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'eventopia-api', time: new Date().toISOString() });
});

app.use('/api/public', publicRouter);
app.use('/api/auth', authRouter);
app.use('/api/rsvp', rsvpRouter);
app.use('/api/me', meRouter);

// Mixed-path routers first, so their /events/:id/... routes are not intercepted.
app.use('/api', registrationsRouter);
app.use('/api', invitationsRouter);
app.use('/api', budgetRouter);
app.use('/api', tasksRouter);
app.use('/api', evaluationsRouter);
app.use('/api', certificatesRouter);

app.use('/api/events', eventsRouter);
app.use('/api/venues', venuesRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/admin', adminRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
