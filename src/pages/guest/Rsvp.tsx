import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Check, Clock, Crown, Hourglass, KeyRound, MapPin, ShieldAlert, Ticket, X } from 'lucide-react';
import { INTERESTS, TIER_LABEL } from '@/types';
import type { CampusEvent, Invitation, Registration, User } from '@/types';
import { useData } from '@/store/data';
import type { InviteError, InviteLookup } from '@/store/workflow';
import { useSeo } from '@/hooks/useSeo';
import { confirm } from '@/store/confirm';
import { toast } from '@/store/toast';
import { EventPoster } from '@/components/event/EventPoster';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { fmtDate, timeRange, cn, sleep } from '@/lib/utils';
import { GuestShell, Ornament } from './GuestShell';
import { BackendApiError, backendRequest } from '@/lib/backend';
import { z } from 'zod';
import { QR, passUrl } from '@/components/ui/QR';
import { normalizeEventCategory } from '@/lib/eventCategories';

const ease = [0.22, 1, 0.36, 1] as const;

const remoteRsvpSchema = z.object({
  guest: z.object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string().email(),
    password_temporary: z.boolean().optional(),
  }),
  event: z.object({
    id: z.string().uuid(),
    title: z.string(),
    description: z.string(),
    category: z.string().transform(normalizeEventCategory),
    poster: z.string().nullable(),
    date: z.string(),
    start_time: z.string(),
    end_time: z.string(),
    venue_id: z.string().uuid(),
    organizer_id: z.string().uuid(),
    organizer_name: z.string(),
    organizer_contact: z.string(),
    max_participants: z.coerce.number(),
    registration_deadline: z.string().nullable(),
    requirements: z.array(z.string()),
    slug: z.string(),
    invite_expiry_hours: z.coerce.number(),
    questions: z.array(z.string()),
    status: z.enum(['draft', 'published', 'cancelled']),
    access: z.enum(['application', 'invite']),
    featured: z.boolean(),
    budget: z.coerce.number(),
    budget_plan: z.record(z.coerce.number()),
    days: z.coerce.number(),
    tags: z.array(z.enum(INTERESTS)),
    prices: z.record(z.coerce.number()),
    vip_seats: z.coerce.number(),
    tagline: z.string().nullable(),
  }),
  venue: z.object({ id: z.string().uuid(), name: z.string(), building: z.string(), location: z.string() }).nullable(),
  registration: z.object({
    id: z.string().uuid(),
    reference: z.string(),
    status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
    rsvp: z.enum(['invited', 'accepted', 'declined']).nullable(),
    tier: z.enum(['general', 'vip', 'speaker']),
    ticket_code: z.string().default(''),
    checked_in_at: z.string().nullable().default(null),
    table_id: z.string().uuid().nullable(),
    table: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
  }),
  invitation: z.object({
    id: z.string().uuid(),
    issued_at: z.string(),
    expires_at: z.string(),
    opened_at: z.string().nullable(),
    response: z.enum(['accepted', 'declined']).nullable(),
    responded_at: z.string().nullable(),
    revoked_at: z.string().nullable(),
    direct: z.boolean(),
    expired: z.boolean(),
  }),
});

function mapRemoteRsvp(data: z.infer<typeof remoteRsvpSchema>): { view: InviteLookup; venue: { name: string; building: string } | null } {
  const { event: remoteEvent, registration: remoteRegistration, invitation: remoteInvitation } = data;
  const event: CampusEvent = {
    id: remoteEvent.id,
    title: remoteEvent.title,
    description: remoteEvent.description,
    category: remoteEvent.category,
    poster: remoteEvent.poster,
    date: remoteEvent.date,
    startTime: remoteEvent.start_time.slice(0, 5),
    endTime: remoteEvent.end_time.slice(0, 5),
    venueId: remoteEvent.venue_id,
    organizerId: remoteEvent.organizer_id,
    organizerName: remoteEvent.organizer_name,
    organizerContact: remoteEvent.organizer_contact,
    maxParticipants: remoteEvent.max_participants,
    registrationDeadline: remoteEvent.registration_deadline ?? remoteEvent.date,
    requirements: remoteEvent.requirements,
    slug: remoteEvent.slug,
    inviteExpiryHours: remoteEvent.invite_expiry_hours,
    questions: remoteEvent.questions,
    status: remoteEvent.status,
    access: remoteEvent.access,
    featured: remoteEvent.featured,
    budget: remoteEvent.budget,
    budgetPlan: remoteEvent.budget_plan,
    days: remoteEvent.days,
    tags: remoteEvent.tags,
    prices: remoteEvent.prices,
    vipSeats: remoteEvent.vip_seats,
    tagline: remoteEvent.tagline ?? undefined,
    createdAt: '',
    updatedAt: '',
  };
  const guest: User = {
    id: data.guest.id,
    name: data.guest.name,
    email: data.guest.email,
    role: 'participant',
    department: 'Guest',
    status: 'active',
    joinedAt: '',
    lastActiveAt: '',
  };
  const registration: Registration = {
    id: remoteRegistration.id,
    eventId: event.id,
    userId: guest.id,
    status: remoteRegistration.status,
    reference: remoteRegistration.reference,
    source: 'manual',
    registeredAt: '',
    ticketCode: remoteRegistration.ticket_code,
    checkedInAt: remoteRegistration.checked_in_at ?? undefined,
    tier: remoteRegistration.tier,
    rsvp: remoteRegistration.rsvp ?? undefined,
    tableId: remoteRegistration.table_id ?? undefined,
  };
  const invitation: Invitation = {
    id: remoteInvitation.id,
    registrationId: registration.id,
    eventId: event.id,
    guestId: guest.id,
    tokenHash: null,
    issuedAt: remoteInvitation.issued_at,
    expiresAt: remoteInvitation.expires_at,
    openedAt: remoteInvitation.opened_at ?? undefined,
    response: remoteInvitation.response ?? undefined,
    respondedAt: remoteInvitation.responded_at ?? undefined,
    revokedAt: remoteInvitation.revoked_at ?? undefined,
    sendCount: 1,
    direct: remoteInvitation.direct,
    delivery: 'email',
  };
  if (remoteInvitation.expired && remoteRegistration.rsvp !== 'accepted') {
    return { view: { ok: false, error: 'expired', event }, venue: data.venue };
  }
  if (new Date(`${event.date}T${event.startTime}`).getTime() < Date.now()) {
    return { view: { ok: false, error: 'past', event }, venue: data.venue };
  }
  return {
    view: { ok: true, invitation, registration, event, guest },
    venue: data.venue,
  };
}

/**
 * /rsvp/:token — the guest opens their private invitation. No account: the 256-bit token in the link
 * is the authorization (only its hash is stored). Confirm → a registration with pass, schedule and
 * table; decline → the place is released. Designed states for invalid, expired, revoked, cancelled.
 */
export default function Rsvp() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isBackendRsvp = searchParams.get('source') === 'supabase';
  const lookupInvitation = useData((s) => s.lookupInvitation);
  const respondInvitation = useData((s) => s.respondInvitation);
  // re-run the lookup whenever the stored data changes (e.g. organizer revokes in another tab)
  const invitations = useData((s) => s.invitations);
  const registrations = useData((s) => s.registrations);
  const venues = useData((s) => s.venues);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const localView: InviteLookup = useMemo(() => lookupInvitation(token), [token, invitations, registrations, lookupInvitation]);
  const [remoteResult, setRemoteResult] = useState<ReturnType<typeof mapRemoteRsvp> | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(isBackendRsvp);
  const [remoteFailure, setRemoteFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!isBackendRsvp) return;
    let active = true;
    setRemoteLoading(true);
    setRemoteFailure(null);
    backendRequest(`/api/rsvp/${encodeURIComponent(token)}`, remoteRsvpSchema)
      .then((data) => {
        if (!active) return;
        setPasswordTemporary(!!data.guest.password_temporary);
        setRemoteResult(mapRemoteRsvp(data));
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof BackendApiError) {
          const message = error.message.toLowerCase();
          const reason: InviteError = message.includes('revoked')
            ? 'revoked'
            : message.includes('cancelled')
              ? 'cancelled'
              : error.status === 410
                ? 'expired'
                : error.status === 409
                  ? 'past'
                  : 'invalid';
          if (error.status === 400 || error.status === 404 || error.status === 409 || error.status === 410) {
            setRemoteResult({ view: { ok: false, error: reason }, venue: null });
          } else {
            setRemoteFailure(error.message);
          }
        } else {
          setRemoteFailure(error instanceof Error ? error.message : 'An unexpected error occurred.');
        }
      })
      .finally(() => {
        if (active) setRemoteLoading(false);
      });
    return () => { active = false; };
  }, [isBackendRsvp, token]);
  useEffect(() => {
    if (!isBackendRsvp) lookupInvitation(token, true);
  }, [isBackendRsvp, token, lookupInvitation]);
  const view: InviteLookup = isBackendRsvp
    ? remoteResult?.view ?? { ok: false, error: 'invalid' }
    : localView;
  const [busy, setBusy] = useState<'accepted' | 'declined' | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [passwordTemporary, setPasswordTemporary] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const reduced = useReducedMotionPref();
  useSeo({ title: view.ok ? `Your invitation — ${view.event.title}` : 'Your invitation', index: false });

  if (isBackendRsvp && remoteLoading) {
    return <GuestShell realEmail><div className="glass rounded-[28px] px-6 py-12 text-center text-muted" role="status">Loading your invitation…</div></GuestShell>;
  }
  if (isBackendRsvp && remoteFailure) {
    return (
      <GuestShell realEmail>
        <div className="glass rounded-[28px] px-6 py-12 text-center" role="alert">
          <h1 className="font-display text-3xl text-ink">We couldn’t load this RSVP link</h1>
          <p className="mt-3 text-muted">{remoteFailure}</p>
          <button type="button" className="pill-outline mt-6" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </GuestShell>
    );
  }
  if (!view.ok) return <GuestShell event={view.event} realEmail={isBackendRsvp}><InviteProblem error={view.error} eventTitle={view.event?.title} /></GuestShell>;

  const { event: e, guest: g, registration: r, invitation: inv } = view;
  const venue = isBackendRsvp ? remoteResult?.venue : venues.find((v) => v.id === e.venueId);
  const state = r.rsvp === 'accepted' ? 'accepted' : r.rsvp === 'declined' ? 'declined' : 'pending';
  const first = g.name.split(' ')[0];

  const answer = async (response: 'accepted' | 'declined') => {
    if (response === 'declined') {
      const ok = await confirm({ title: 'Decline this invitation?', message: `${e.organizerName} will be told you can’t attend and your place will be offered to someone else.`, confirmLabel: 'Decline invitation', tone: 'danger' });
      if (!ok) return;
    }
    setBusy(response);
    await sleep(reduced ? 0 : 650);
    if (isBackendRsvp) {
      try {
        const updated = await backendRequest(`/api/rsvp/${encodeURIComponent(token)}`, remoteRsvpSchema, {
          method: 'POST',
          body: JSON.stringify({ response }),
        });
        setPasswordTemporary(!!updated.guest.password_temporary);
        setRemoteResult(mapRemoteRsvp(updated));
      } catch (error) {
        setBusy(null);
        toast.error('We couldn’t record your reply', error instanceof Error ? error.message : 'Please try again.');
        return;
      }
      setBusy(null);
      if (response === 'accepted') { setCelebrate(true); toast.success('You’re confirmed', 'Your pass and event details are ready.'); }
      else toast.info('Thanks for letting us know', 'Your reply was sent to the organizer.');
      return;
    }
    const res = respondInvitation(token, response);
    setBusy(null);
    if (!res.ok) { toast.error('We couldn’t record your reply', res.error === 'expired' ? 'This invitation has expired.' : 'Please refresh and try again.'); return; }
    if (response === 'accepted') { setCelebrate(true); toast.success('You’re confirmed', 'Your pass and event details are ready.'); }
    else toast.info('Thanks for letting us know', 'Your reply was sent to the organizer.');
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 8 || !/\d/.test(newPassword)) {
      setPasswordError('Use at least 8 characters, including one number.');
      return;
    }
    setPasswordBusy(true);
    try {
      await backendRequest(
        `/api/rsvp/${encodeURIComponent(token)}/password`,
        z.object({ updated: z.boolean() }),
        { method: 'POST', body: JSON.stringify({ new_password: newPassword }) },
      );
      setPasswordTemporary(false);
      setNewPassword('');
      toast.success('Password updated', 'Your temporary password has been replaced.');
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Could not update your password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <GuestShell event={e} realEmail={isBackendRsvp}>
      <motion.article initial={reduced ? false : { opacity: 0, y: 30, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.9, ease }}
        className="glass glow-edge relative overflow-hidden rounded-[30px]" aria-labelledby="inv-title">
        <EventPoster event={e} size="lg" showTitle={false} priority className="h-52 sm:h-64" />
        <div className="relative px-6 pb-8 pt-7 text-center sm:px-12 sm:pb-10">
          <p className="text-[0.72rem] font-bold uppercase tracking-[0.26em] text-gold-ink dark:text-champagne">{inv.direct ? 'A personal invitation' : 'Your application was accepted'}</p>
          <p className="mt-4 text-[1.05rem] text-muted">Dear {first},</p>
          <p className="mt-1 text-muted">{e.organizerName} requests the pleasure of your company at</p>
          <h1 id="inv-title" className="mx-auto mt-4 max-w-xl font-display text-[clamp(2rem,5.4vw,3.2rem)] leading-[1.04] tracking-[-0.015em] text-ink">{e.title}</h1>
          {e.tagline && <p className="mt-2 font-display text-lg italic text-gold-ink dark:text-champagne">{e.tagline}</p>}
          <Ornament className="my-7" />
          <dl className="mx-auto grid max-w-lg gap-3 text-left sm:grid-cols-2">
            <Info icon={CalendarDays} label="Date" value={fmtDate(e.date, 'EEEE, d MMMM yyyy')} />
            <Info icon={Clock} label="Time" value={timeRange(e.startTime, e.endTime)} />
            <Info icon={MapPin} label="Venue" value={venue ? `${venue.name}${venue.building ? ` · ${venue.building}` : ''}` : 'To be announced'} />
            <Info icon={r.tier === 'vip' ? Crown : Ticket} label="Your pass" value={TIER_LABEL[r.tier ?? 'general']} />
          </dl>

          <AnimatePresence mode="wait" initial={false}>
            {state === 'pending' && (
              <motion.div key="ask" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="mt-9">
                <p className="text-sm text-muted">Kindly reply by <strong className="text-ink">{fmtDate(inv.expiresAt.slice(0, 10), 'EEEE d MMMM')}</strong> <Countdown to={inv.expiresAt} /></p>
                <div className="mt-5 flex flex-col justify-center gap-3 xs:flex-row">
                  <button type="button" className="pill-champagne" onClick={() => answer('accepted')} disabled={!!busy} aria-busy={busy === 'accepted'}>
                    {busy === 'accepted' ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-forest/40 border-t-forest" aria-hidden /> : <Check className="h-5 w-5" aria-hidden />}
                    {busy === 'accepted' ? 'Confirming…' : 'Joyfully accept'}
                  </button>
                  <button type="button" className="pill-outline" onClick={() => answer('declined')} disabled={!!busy}>
                    <X className="h-5 w-5" aria-hidden /> Regretfully decline
                  </button>
                </div>
              </motion.div>
            )}
            {state === 'accepted' && (
              <motion.div key="yes" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }} className="relative mt-9" role="status">
                {celebrate && !reduced && <Sparkles />}
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-success ring-1 ring-success/40"><Check className="h-8 w-8" aria-hidden /></span>
                <p className="mt-4 font-display text-2xl text-ink">You’re on the guest list.</p>
                <p className="mt-1 text-muted">{isBackendRsvp ? 'Your RSVP is confirmed. A confirmation email has been sent with your event details.' : `Your QR pass, schedule${r.tableId ? ' and table' : ''} are ready on your event page.`}</p>
                {isBackendRsvp && r.ticketCode && (
                  <div className="mt-5 flex flex-col items-center gap-2">
                    <div className="rounded-2xl border border-ink/10 bg-surface p-3">
                      <QR value={passUrl(r.id, r.ticketCode, token, 'supabase')} size={168} label="Your QR pass" />
                    </div>
                    <p className="text-xs text-muted">Show this QR code at the door.</p>
                  </div>
                )}
                <div className="mt-6 flex flex-col justify-center gap-3 xs:flex-row">
                  {!isBackendRsvp && <button type="button" className="pill-champagne" onClick={() => navigate(`/guest/${token}`)}>Open my event page</button>}
                  <button type="button" className={isBackendRsvp ? 'pill-champagne' : 'pill-outline'} onClick={() => window.open(passUrl(r.id, r.ticketCode, token, isBackendRsvp ? 'supabase' : undefined), '_blank', 'noopener,noreferrer')}>View my pass & QR</button>
                  <button type="button" className="pill-outline" onClick={() => answer('declined')}>I can no longer attend</button>
                </div>
              </motion.div>
            )}
            {state === 'declined' && (
              <motion.div key="no" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-9" role="status">
                <p className="font-display text-2xl text-ink">We’ll miss you.</p>
                <p className="mx-auto mt-1 max-w-md text-muted">You declined on {fmtDate((inv.respondedAt ?? inv.issuedAt).slice(0, 10), 'd MMM')}. {new Date(inv.expiresAt).getTime() > Date.now() ? 'Changed your mind? You can still accept while the invitation is open.' : 'The RSVP window has now closed.'}</p>
                {new Date(inv.expiresAt).getTime() > Date.now() && (
                  <button type="button" className="pill-outline mt-6" onClick={() => answer('accepted')} disabled={!!busy}>{busy ? 'Confirming…' : 'Accept after all'}</button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.article>
      {isBackendRsvp && passwordTemporary && (
        <section className="glass mt-5 rounded-[24px] p-6" aria-labelledby="guest-password-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-champagne/15 text-gold-ink dark:text-champagne"><KeyRound className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h2 id="guest-password-title" className="font-display text-lg font-semibold text-ink">Replace your temporary password</h2>
              <p className="mt-1 text-sm text-muted">Your invitation email contains a temporary Eventopia password. Choose your own below so it cannot be reused from that email.</p>
              <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={savePassword}>
                <label className="sr-only" htmlFor="guest-new-password">New password</label>
                <input id="guest-new-password" className="input sm:flex-1" type="password" autoComplete="new-password" minLength={8} required
                  value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setPasswordError(null); }}
                  placeholder="At least 8 characters and a number" />
                <button type="submit" className="pill-champagne whitespace-nowrap !h-11" disabled={passwordBusy} aria-busy={passwordBusy}>
                  {passwordBusy ? 'Saving…' : 'Save new password'}
                </button>
              </form>
              {passwordError && <p className="mt-2 text-sm font-semibold text-danger" role="alert">{passwordError}</p>}
            </div>
          </div>
        </section>
      )}
      <p className="mt-6 text-center text-sm text-muted">
        Reference <span className="font-mono font-semibold text-ink">{r.reference}</span> · Questions? Contact {e.organizerName} at <a className="font-semibold text-ink underline decoration-champagne/50 underline-offset-4" href={`mailto:${e.organizerContact}`}>{e.organizerContact}</a>
      </p>
      {!isBackendRsvp && <p className="mt-2 text-center text-sm"><Link to={`/events/${e.slug}`} className="font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">View the public event page</Link></p>}
    </GuestShell>
  );
}

function Info({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-ink/10 bg-bg/40 px-4 py-3">
      <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-gold dark:text-champagne" aria-hidden />
      <div className="min-w-0"><dt className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-muted">{label}</dt><dd className="mt-0.5 font-semibold text-ink">{value}</dd></div>
    </div>
  );
}

function Countdown({ to }: { to: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);
  const ms = new Date(to).getTime() - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86400_000), h = Math.floor((ms % 86400_000) / 3600_000);
  return <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-champagne/[0.12] px-2 py-0.5 text-xs font-bold text-gold-ink dark:text-champagne"><Hourglass className="h-3 w-3" aria-hidden />{d ? `${d}d ${h}h left` : `${h}h left`}</span>;
}

/** Champagne sparkles burst once on acceptance (skipped under reduced motion). */
function Sparkles() {
  const bits = Array.from({ length: 22 }, (_, i) => ({ a: (i / 22) * Math.PI * 2, d: 70 + (i % 5) * 26, s: 4 + (i % 3) * 3 }));
  return (
    <div aria-hidden className="pointer-events-none absolute left-1/2 top-8">
      {bits.map((b, i) => (
        <motion.span key={i} className={cn('absolute rounded-full', i % 3 ? 'bg-champagne' : 'bg-sage')} style={{ width: b.s, height: b.s }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4 }} animate={{ x: Math.cos(b.a) * b.d, y: Math.sin(b.a) * b.d, opacity: 0, scale: 1 }}
          transition={{ duration: 1.1, ease: 'easeOut', delay: (i % 4) * 0.03 }} />
      ))}
    </div>
  );
}

const PROBLEM: Record<InviteError, { title: string; body: string; icon: typeof KeyRound }> = {
  invalid: { title: 'This link isn’t valid', body: 'It may be incomplete, or a newer link was sent to you (each new link replaces the previous one). You can request a fresh link with your email and reference.', icon: KeyRound },
  revoked: { title: 'This invitation was withdrawn', body: 'The organizer has withdrawn this invitation. If you think this is a mistake, please contact them directly.', icon: ShieldAlert },
  expired: { title: 'This invitation has expired', body: 'The RSVP window closed before a reply was received. Contact the organizer if you would still like to attend — they can send a new invitation.', icon: Hourglass },
  cancelled: { title: 'This event was cancelled', body: 'We’re sorry — the organizer has cancelled this event. No further action is needed.', icon: ShieldAlert },
  past: { title: 'This event has already started', body: 'RSVPs close when doors open. If you have a confirmed place, your event page is still available through the link in your confirmation email.', icon: Clock },
};

export function InviteProblem({ error, eventTitle }: { error: InviteError; eventTitle?: string }) {
  const p = PROBLEM[error];
  return (
    <div className="glass mx-auto max-w-lg rounded-[28px] px-6 py-12 text-center sm:px-10" role="alert">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-champagne/[0.12] text-gold-ink ring-1 ring-champagne/30 dark:text-champagne"><p.icon className="h-6 w-6" aria-hidden /></span>
      <h1 className="mt-5 font-display text-3xl text-ink">{p.title}</h1>
      {eventTitle && <p className="mt-1 text-sm font-semibold text-muted">{eventTitle}</p>}
      <p className="mt-3 text-muted">{p.body}</p>
      <div className="mt-7 flex flex-col justify-center gap-3 xs:flex-row">
        <Link to="/guest/access" className="pill-champagne !h-12 !text-[0.95rem]">Get a fresh link</Link>
        <Link to="/events" className="pill-outline !h-12 !text-[0.95rem]">Browse events</Link>
      </div>
    </div>
  );
}

