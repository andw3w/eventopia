import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { CalendarDays, CheckCircle2, Clock, MapPin, QrCode, RefreshCw, Ticket } from 'lucide-react';
import { TIER_LABEL, type CampusEvent } from '@/types';
import { useData } from '@/store/data';
import { useSeo } from '@/hooks/useSeo';
import { PublicLayout } from '@/components/public/PublicLayout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EventPoster } from '@/components/event/EventPoster';
import { fmtDate, timeRange } from '@/lib/utils';
import { BackendApiError, backendRequest } from '@/lib/backend';

const passSchema = z.object({
  reference: z.string(),
  tier: z.enum(['general', 'vip', 'speaker']),
  rsvp: z.enum(['invited', 'accepted', 'declined']).nullable(),
  checked_in_at: z.string().nullable(),
  registered_at: z.string(),
  guest_first_name: z.string(),
  event: z.object({
    id: z.string(), title: z.string(), slug: z.string(), date: z.string(),
    start_time: z.string(), end_time: z.string(), status: z.string(),
    venue: z.object({ name: z.string(), building: z.string() }).nullable().optional(),
  }),
});

interface PassView {
  reference: string;
  tier: 'general' | 'vip' | 'speaker';
  rsvp: 'invited' | 'accepted' | 'declined' | null;
  checkedInAt?: string;
  guestFirstName: string;
  event: {
    id: string; title: string; slug: string; date: string; startTime: string; endTime: string;
    status: string; venueName?: string;
  };
}

/** What a phone sees when the guest scans their own pass QR. No account, no email shown. */
export default function PublicPass() {
  const { regId } = useParams();
  const [sp] = useSearchParams();
  const code = sp.get('c') ?? '';
  const token = sp.get('t') ?? '';
  const source = sp.get('s');
  const [view, setView] = useState<PassView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const fallback = useCallback((): PassView | null => {
    const s = useData.getState();
    const reg = s.registrations.find((r) => r.id === regId && r.ticketCode.toUpperCase() === code.toUpperCase());
    if (!reg || reg.status !== 'approved' || reg.rsvp === 'declined') return null;
    const event = s.events.find((e) => e.id === reg.eventId);
    if (!event) return null;
    const guest = s.users.find((u) => u.id === reg.userId);
    return {
      reference: reg.reference,
      tier: reg.tier ?? 'general',
      rsvp: reg.rsvp ?? null,
      checkedInAt: reg.checkedInAt,
      guestFirstName: guest?.name.split(' ')[0] ?? 'Guest',
      event: {
        id: event.id, title: event.title, slug: event.slug, date: event.date,
        startTime: event.startTime, endTime: event.endTime, status: event.status,
        venueName: s.venues.find((v) => v.id === event.venueId)?.name,
      },
    };
  }, [regId, code]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    if (!regId || !code) {
      setView(fallback());
      setError('This pass link is incomplete — open the QR code again.');
      setLoading(false);
      return;
    }
    void backendRequest(`/api/public/pass/${encodeURIComponent(regId)}?code=${encodeURIComponent(code)}`, passSchema)
      .then((data) => {
        if (!alive) return;
        setView({
          reference: data.reference,
          tier: data.tier,
          rsvp: data.rsvp,
          checkedInAt: data.checked_in_at ?? undefined,
          guestFirstName: data.guest_first_name,
          event: {
            id: data.event.id, title: data.event.title, slug: data.event.slug,
            date: data.event.date, startTime: data.event.start_time.slice(0, 5), endTime: data.event.end_time.slice(0, 5),
            status: data.event.status, venueName: data.event.venue?.name,
          },
        });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof BackendApiError && err.status >= 400 && err.status < 500) {
          setView(null);
          setError('This pass is not valid or is no longer active.');
        } else {
          // API unavailable — use the browser's own copy.
          setView(fallback());
          setError(fallback() ? '' : 'We couldn’t load this pass. Please try again.');
        }
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [regId, code, fallback, tick]);

  useSeo({ title: view ? `Your pass · ${view.event.title}` : 'Your pass', index: false });

  return (
    <PublicLayout>
      <div className="mx-auto max-w-[520px] px-4 py-8 sm:px-6 sm:py-12">
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-gold-ink dark:text-champagne">Your Eventopia pass</p>

        {loading ? (
          <div className="mt-8 text-center text-muted" role="status">Opening your pass…</div>
        ) : !view ? (
          <div className="mt-8 rounded-[1.25rem] border border-line bg-surface p-6 text-center" role="alert">
            <QrCode className="mx-auto h-10 w-10 text-muted" aria-hidden />
            <h1 className="mt-3 font-display text-2xl font-semibold">We couldn’t open this pass</h1>
            <p className="mt-2 text-sm text-muted">{error || 'Ask the organizer for a fresh invitation.'}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2"><ButtonLink to="/guest/access" variant="secondary">Get a fresh link</ButtonLink><Button onClick={() => setTick((n) => n + 1)} icon={<RefreshCw className="h-4 w-4" />}>Try again</Button></div>
          </div>
        ) : (
          <>
            <div className="mt-5 overflow-hidden rounded-[1.5rem] border border-line bg-surface shadow-lift">
              <EventPoster event={{ title: view.event.title, date: view.event.date, id: view.event.id, category: 'Summit', poster: null } as Pick<CampusEvent, 'title' | 'date' | 'id' | 'category' | 'poster'>} size="lg" showTitle={false} className="h-40 w-full" />
              <div className="p-5 sm:p-6">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2.5 py-1 text-xs font-bold text-success"><CheckCircle2 className="h-3.5 w-3.5" />You’re on the guest list</span>
                <h1 className="mt-3 font-display text-[1.8rem] font-semibold leading-tight">{view.event.title}</h1>
                <p className="mt-1 text-sm text-muted">Welcome, {view.guestFirstName}</p>

                <dl className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="flex items-start gap-2 rounded-xl bg-surface2/70 p-3"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-forest dark:text-champagne" /><div><dt className="text-xs text-muted">Date</dt><dd className="text-sm font-semibold">{fmtDate(view.event.date, 'EEEE, MMMM d')}</dd></div></div>
                  <div className="flex items-start gap-2 rounded-xl bg-surface2/70 p-3"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-forest dark:text-champagne" /><div><dt className="text-xs text-muted">Time</dt><dd className="text-sm font-semibold">{timeRange(view.event.startTime, view.event.endTime)}</dd></div></div>
                  <div className="flex items-start gap-2 rounded-xl bg-surface2/70 p-3"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-forest dark:text-champagne" /><div><dt className="text-xs text-muted">Venue</dt><dd className="text-sm font-semibold">{view.event.venueName ?? 'Aurelia House'}</dd></div></div>
                  <div className="flex items-start gap-2 rounded-xl bg-surface2/70 p-3"><Ticket className="mt-0.5 h-4 w-4 shrink-0 text-forest dark:text-champagne" /><div><dt className="text-xs text-muted">Pass</dt><dd className="text-sm font-semibold">{TIER_LABEL[view.tier]}</dd></div></div>
                </dl>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-sm">
                  <span className="text-muted">RSVP</span>
                  <span className="font-semibold">{view.rsvp === 'accepted' ? 'Confirmed' : view.rsvp === 'invited' ? 'Awaiting your reply' : view.rsvp === 'declined' ? 'Declined' : 'Pending'}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted">At the door</span>
                  <span className={view.checkedInAt ? 'font-semibold text-success' : 'font-semibold'}>{view.checkedInAt ? `Checked in ${fmtDate(view.checkedInAt.slice(0, 10), 'MMM d')}` : 'Not yet checked in'}</span>
                </div>
                <p className="mt-4 font-mono text-xs text-muted">Reference {view.reference}</p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setTick((n) => n + 1)} icon={<RefreshCw className="h-4 w-4" />}>Refresh status</Button>
              {token && (
                <ButtonLink size="sm" to={source === 'supabase' ? `/rsvp/${token}?source=supabase` : `/guest/${token}`}>Open my invitation</ButtonLink>
              )}
              {!token && <ButtonLink size="sm" to={`/events/${view.event.slug}`} variant="ghost">View event</ButtonLink>}
            </div>
            <p className="mt-5 flex items-start justify-center gap-2 text-center text-xs text-muted"><QrCode className="mt-0.5 h-3.5 w-3.5 shrink-0" />Show the QR code from your invitation or digital pass at the door — this page is what the scanner sees.</p>
          </>
        )}
      </div>
    </PublicLayout>
  );
}
