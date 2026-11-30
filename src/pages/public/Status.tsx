import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Info, Search, ShieldCheck } from 'lucide-react';
import { TIER_LABEL, type CampusEvent } from '@/types';
import { useData } from '@/store/data';
import { useSeo } from '@/hooks/useSeo';
import { PublicLayout } from '@/components/public/PublicLayout';
import { Field, Input } from '@/components/ui/Field';
import { Button, ButtonLink } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Stepper, type Step } from '@/components/ui/Flow';
import { confirm } from '@/store/confirm';
import { toast } from '@/store/toast';
import { lookupApplication, lookupCooldown, normalizeReference, recordLookup, type PublicStatus, type StatusView } from '@/lib/publicEvents';
import { loadStatus, withdrawApplication, type RemoteStatus } from '@/lib/publicApi';
import { fmtDate, fmtDateTime, timeRange } from '@/lib/utils';

const NEUTRAL = 'If the details match an application, you’ll see its status here. Check the reference in your confirmation email and use the same email address you applied with.';

const HEADLINE: Record<PublicStatus, string> = {
  under_review: 'Your application is with the organizer',
  approved: 'You’ve been approved',
  invited: 'Your invitation is waiting',
  accepted: 'You’re on the guest list',
  declined: 'You’ve let the organizer know you can’t attend',
  expired: 'Your invitation has expired',
  revoked: 'This invitation is no longer valid',
  rejected: 'Thank you for applying',
  withdrawn: 'You withdrew this application',
  checked_in: 'Welcome — you’re checked in',
};

function body(v: StatusView): string {
  switch (v.status) {
    case 'under_review': return 'Every application is reviewed by a person. You’ll get an email as soon as there’s a decision.';
    case 'approved': return 'Your private RSVP invitation is on its way to your inbox. Use the link in it to confirm your place.';
    case 'invited': return `Your RSVP invitation was sent${v.invitation ? ` on ${fmtDate(v.invitation.issuedAt.slice(0, 10), 'MMM d')}` : ''}. Open the link in that email to accept or decline${v.invitation ? ` before ${fmtDateTime(v.invitation.expiresAt)}` : ''}.`;
    case 'accepted': return 'Your place is confirmed. Your pass and arrival details are behind the private link in your invitation email.';
    case 'declined': return 'Thanks for letting the organizer know. If your plans change, reply to your invitation email.';
    case 'expired': return 'The RSVP window closed before a reply was received. Contact the organizer if you’d still like to attend.';
    case 'revoked': return 'The organizer has withdrawn this invitation. Contact them if you think this is a mistake.';
    case 'rejected': return 'The organizer wasn’t able to offer you a place at this event — demand often outstrips the room. We’d love to see you at another evening this season.';
    case 'withdrawn': return 'This application is no longer active. You’re welcome to apply again while applications are open.';
    case 'checked_in': return 'Enjoy the evening.';
  }
}

function steps(s: PublicStatus): Step[] {
  const order = ['Received', 'Under review', 'Approved', 'Invitation sent', 'RSVP'];
  const reached: Record<PublicStatus, number> = { under_review: 1, approved: 3, invited: 4, accepted: 5, checked_in: 5, declined: 5, expired: 4, revoked: 4, rejected: 2, withdrawn: 1 };
  const n = reached[s];
  return order.map((label, i) => {
    if (s === 'rejected' && i === 2) return { id: label, label: 'Not offered a place', state: 'blocked' };
    if (s === 'withdrawn' && i === 1) return { id: label, label: 'Withdrawn', state: 'blocked' };
    if ((s === 'expired' || s === 'revoked') && i === 4) return { id: label, label: s === 'expired' ? 'RSVP expired' : 'Invitation withdrawn', state: 'blocked' };
    if (s === 'declined' && i === 4) return { id: label, label: 'Not attending', state: 'done' };
    if (i === 4 && (s === 'accepted' || s === 'checked_in')) return { id: label, label: s === 'checked_in' ? 'Checked in' : 'Attending', state: 'done' };
    const state: Step['state'] = i < n ? 'done' : i === n && !['rejected', 'withdrawn'].includes(s) ? 'current' : (s === 'rejected' || s === 'withdrawn') ? 'blocked' : 'upcoming';
    return { id: label, label, state };
  });
}

export default function PublicStatus() {
  useSeo({ title: 'Check your application', index: false });
  const [sp] = useSearchParams();
  const [ref, setRef] = useState(sp.get('ref') ?? '');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<{ ref?: string; email?: string }>({});
  const [query, setQuery] = useState<{ ref: string; email: string } | null>(null);
  const [remote, setRemote] = useState<RemoteStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const registrations = useData((s) => s.registrations);
  const users = useData((s) => s.users);
  const invitations = useData((s) => s.invitations);
  const events = useData((s) => s.events);
  const venues = useData((s) => s.venues);
  const cancelRegistration = useData((s) => s.cancelRegistration);
  // API result wins; the local store is the offline fallback (and stays live for local-only data).
  const localView = query ? lookupApplication({ registrations, users, invitations }, query.ref, query.email) : null;
  const view = remote?.view ?? localView;
  type StatusEvent = Pick<CampusEvent, 'id' | 'title' | 'slug' | 'date' | 'startTime' | 'endTime' | 'status' | 'venueId'>;
  const localEvent = view ? events.find((e) => e.id === view.eventId) : undefined;
  const event: StatusEvent | undefined = remote ? remote.event : localEvent;
  const venueName = remote ? remote.venueName : event ? venues.find((v) => v.id === event.venueId)?.name : undefined;

  useEffect(() => { if (sp.get('ref')) emailRef.current?.focus(); }, [sp]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!/^EVT-[A-Z0-9]{6}$/.test(normalizeReference(ref))) errs.ref = 'References look like EVT-7K2Q9M.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = 'Enter the email address you applied with.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const wait = lookupCooldown();
    if (wait > 0) { setQuery(null); setNotice(`Too many lookups in a short time. Please try again in ${wait} second${wait === 1 ? '' : 's'}.`); return; }
    recordLookup();
    setBusy(true);
    const started = Date.now();
    const q = { ref: normalizeReference(ref), email: email.trim() };
    const lookup = await loadStatus(q.ref, q.email);
    // Equal delay for hits and misses, whatever the API latency.
    const remaining = 450 - (Date.now() - started);
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
    setBusy(false);

    if (lookup === null) {
      // API unavailable — fall back to the local workspace.
      const found = lookupApplication({ registrations, users, invitations }, q.ref, q.email);
      setRemote(null);
      setQuery(found ? q : null);
      setNotice(found ? null : NEUTRAL);
    } else if (!lookup.found) {
      // Same reasoning as event details: an API with an empty database shouldn't hide local records.
      const found = lookupApplication({ registrations, users, invitations }, q.ref, q.email);
      setRemote(null);
      setQuery(found ? q : null);
      setNotice(found ? null : NEUTRAL);
    } else {
      setRemote(lookup.data);
      setQuery(q);
      setNotice(null);
    }
    requestAnimationFrame(() => resultRef.current?.focus());
  };

  const withdraw = async () => {
    if (!view || !event || !query) return;
    if (!(await confirm({ title: 'Withdraw your application?', message: `The organizer of “${event.title}” will be told you no longer wish to attend.`, confirmLabel: 'Withdraw', tone: 'danger' }))) return;

    const result = await withdrawApplication(view.reference, query.email);
    if (result === true) {
      setRemote(null);
      setQuery(null);
      setNotice('Your application has been withdrawn.');
      toast.info('Application withdrawn');
      return;
    }
    if (result === false) {
      toast.error('Could not withdraw', 'The organizer may already be processing this application.');
      return;
    }

    // API unavailable — use the local action when the record exists here too.
    const reg = registrations.find((r) => r.id === view.registrationId);
    if (!reg) {
      toast.error('Could not withdraw', 'Please try again when the API is available.');
      return;
    }
    cancelRegistration(reg.id, reg.userId);
    toast.info('Application withdrawn');
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-[760px] px-4 pt-10 sm:px-6 sm:pt-14">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold-ink dark:text-champagne">Guests</p>
        <h1 className="mt-2 font-display text-[clamp(2rem,4.4vw,3rem)] font-semibold leading-tight">Check your application</h1>
        <p className="mt-2 text-muted">Enter the reference from your confirmation email and the email address you applied with.</p>

        <form onSubmit={submit} noValidate className="mt-8 grid gap-4 rounded-[1.25rem] border border-line bg-surface p-5 sm:grid-cols-[1fr_1.4fr_auto] sm:items-start sm:p-6">
          <Field label="Reference" htmlFor="st-ref" error={errors.ref}><Input id="st-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="EVT-7K2Q9M" autoCapitalize="characters" spellCheck={false} className="font-mono uppercase" /></Field>
          <Field label="Email" htmlFor="st-email" error={errors.email}><Input ref={emailRef} id="st-email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" spellCheck={false} /></Field>
          <Button type="submit" loading={busy} loadingText="Checking…" className="sm:mt-[1.6rem]" icon={<Search className="h-4 w-4" aria-hidden />}>Check status</Button>
        </form>

        <div ref={resultRef} tabIndex={-1} aria-live="polite" className="mt-8 outline-none">
          {notice && (
            <div className="flex items-start gap-3 rounded-xl border border-line bg-surface2/70 p-4 text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
              <p>{notice}</p>
            </div>
          )}

          {view && event && (
            <section aria-labelledby="st-h" className="rounded-[1.25rem] border border-line bg-surface p-5 sm:p-7" data-testid="status-result">
              <div className="flex flex-wrap items-center gap-3">
                <StatusBadge status={view.status} />
                <span className="font-mono text-xs text-muted">{view.reference}</span>
              </div>
              <h2 id="st-h" className="mt-3 font-display text-2xl font-semibold">{HEADLINE[view.status]}{view.status === 'under_review' || view.status === 'approved' ? `, ${view.firstName}` : ''}</h2>
              <p className="mt-2 max-w-prose text-muted">{body(view)}</p>

              <div className="mt-5 flex items-start gap-3 rounded-xl bg-surface2/70 p-4">
                <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-forest dark:text-champagne" aria-hidden />
                <div className="min-w-0 text-sm">
                  <Link to={`/events/${event.slug}`} className="font-semibold hover:underline">{event.title}</Link>
                  <p className="text-muted">{fmtDate(event.date, 'EEEE, MMMM d')} · {timeRange(event.startTime, event.endTime)}{venueName ? ` · ${venueName}` : ''}</p>
                  {view.tier && <p className="text-muted">{TIER_LABEL[view.tier]}</p>}
                  {event.status === 'cancelled' && <p className="mt-1 font-semibold text-danger">This event has been cancelled.</p>}
                </div>
              </div>

              <Stepper steps={steps(view.status)} orientation="vertical" className="mt-7" label="Application timeline" />
              <p className="mt-2 text-xs text-muted">Submitted {fmtDateTime(view.submittedAt)}{view.decidedAt && view.status !== 'under_review' ? ` · updated ${fmtDateTime(view.decidedAt)}` : ''}</p>

              <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-5">
                {view.status === 'rejected' || view.status === 'withdrawn' ? <ButtonLink to="/events">Browse other events</ButtonLink> : <ButtonLink to={`/events/${event.slug}`} variant="secondary">View event</ButtonLink>}
                {(view.status === 'under_review' || view.status === 'approved') && event.status === 'published' && <Button variant="ghost" onClick={withdraw}>Withdraw application</Button>}
              </div>
            </section>
          )}
        </div>

        <p className="mt-8 flex items-start gap-2 text-xs text-muted"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />For your privacy we show the same message whether or not details match, and limit lookups to five a minute.</p>
      </div>
    </PublicLayout>
  );
}
