import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ExternalLink, Inbox, Info, Mail, MailOpen, Search } from 'lucide-react';
import type { OutboxKind } from '@/types';
import { useData } from '@/store/data';
import { useSeo } from '@/hooks/useSeo';
import { EmptyState } from '@/components/ui/Misc';
import { cn, relTime } from '@/lib/utils';
import { GuestShell } from './GuestShell';

const KIND: Record<OutboxKind, string> = {
  application_received: 'Application received', decision_approved: 'Approved', decision_rejected: 'Decision', invitation: 'Invitation',
  reminder: 'Reminder', link_resent: 'Fresh link', rsvp_confirmed: 'Confirmed', announcement: 'Announcement',
};

/**
 * /inbox — the demo mailbox. Eventopia is frontend-only, so the "emails" guests would receive are kept
 * in this browser's outbox and shown here; links work exactly as they would from a real inbox.
 * In production these go to the guest's own email and this page would not exist.
 */
export default function DemoInbox() {
  useSeo({ title: 'Demo inbox', index: false });
  const outbox = useData((s) => s.outbox);
  const events = useData((s) => s.events);
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('to') ?? '');
  const [openId, setOpenId] = useState<string | null>(null);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return outbox.filter((m) => m.kind !== 'announcement' && (!needle || m.to.toLowerCase().includes(needle) || m.toName.toLowerCase().includes(needle) || m.subject.toLowerCase().includes(needle))).slice(0, 120);
  }, [outbox, q]);
  const open = list.find((m) => m.id === openId) ?? null;

  return (
    <GuestShell wide>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.72rem] font-bold uppercase tracking-[0.24em] text-gold-ink dark:text-champagne">Simulated email</p>
          <h1 className="mt-2 font-display text-[clamp(2rem,4.6vw,3rem)] leading-tight text-ink">Demo inbox</h1>
        </div>
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Filter by email, name or subject</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpenId(null); setSp(e.target.value ? { to: e.target.value } : {}, { replace: true }); }}
            placeholder="Filter by email or name" className="h-12 w-full rounded-full border border-ink/15 bg-surface/70 pl-10 pr-4 text-sm text-ink outline-none backdrop-blur transition focus:border-champagne/70" />
        </label>
      </div>
      <p className="mt-4 flex items-start gap-2 rounded-2xl border border-champagne/25 bg-champagne/[0.07] px-4 py-3 text-sm text-ink/85">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold dark:text-champagne" aria-hidden />
        Eventopia is a frontend-only demo, so no email is actually sent. Messages guests would receive land here instead — open one and follow its link just like you would from your own inbox.
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <ul className={cn('glass max-h-[70vh] divide-y divide-ink/10 overflow-y-auto rounded-[24px]', open && 'hidden lg:block')} aria-label="Messages">
          {list.length === 0 && <li><EmptyState icon={Inbox} title="No messages" message={q ? 'Nothing matches that filter.' : 'Messages appear here when guests apply, are invited or confirm.'} /></li>}
          {list.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => setOpenId(m.id)} aria-current={m.id === openId || undefined}
                className={cn('flex w-full gap-3 px-4 py-3.5 text-left transition hover:bg-ink/[0.04]', m.id === openId && 'bg-champagne/[0.08]')}>
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-champagne/[0.12] text-gold-ink dark:text-champagne">{m.id === openId ? <MailOpen className="h-4 w-4" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-ink">{m.toName}</span><span className="shrink-0 text-xs text-muted">{relTime(m.createdAt)}</span></span>
                  <span className="block truncate text-sm text-ink/85">{m.subject}</span>
                  <span className="mt-1 inline-block rounded-full bg-ink/[0.06] px-2 py-0.5 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-muted">{KIND[m.kind]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <AnimatePresence mode="wait">
          {open ? (
            <motion.article key={open.id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="glass rounded-[24px] p-6 sm:p-8" aria-labelledby="mail-subject">
              <button type="button" onClick={() => setOpenId(null)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink lg:hidden"><ArrowLeft className="h-4 w-4" aria-hidden />All messages</button>
              <p className="text-xs text-muted">From <strong className="text-ink">Eventopia</strong> · To {open.toName} &lt;{open.to}&gt; · {relTime(open.createdAt)}</p>
              <h2 id="mail-subject" className="mt-3 font-display text-2xl leading-snug text-ink">{open.subject}</h2>
              {open.eventId && <p className="mt-1 text-sm text-muted">{events.find((e) => e.id === open.eventId)?.title}</p>}
              <div className="mt-5 whitespace-pre-line border-t border-ink/10 pt-5 leading-relaxed text-ink/90">{open.body.replace(/https?:\/\/\S+/g, '').trim()}</div>
              {open.link && (
                <Link to={open.link} className="pill-champagne mt-7 !h-12 !text-[0.95rem]">
                  {open.kind === 'rsvp_confirmed' ? 'Open my event page' : open.link.startsWith('/rsvp') ? 'View invitation & RSVP' : 'Open link'} <ExternalLink className="h-4 w-4" aria-hidden />
                </Link>
              )}
            </motion.article>
          ) : (
            <div className="glass hidden items-center justify-center rounded-[24px] p-10 text-center text-muted lg:flex"><p>Select a message to read it.</p></div>
          )}
        </AnimatePresence>
      </div>
    </GuestShell>
  );
}
