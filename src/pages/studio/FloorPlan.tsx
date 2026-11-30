import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Armchair, Building2, CalendarDays, Layers, MapPin, MonitorSpeaker, Users, ArrowUpRight, Map as MapIcon } from 'lucide-react';
import type { Role, Venue } from '@/types';
import { useData } from '@/store/data';
import { PageHeader } from '@/components/ui/Misc';
import { buttonClass } from '@/components/ui/Button';
import { SpotlightTiltCard, LiveDot } from '@/components/motion/MotionPrimitives';
import { Gauge } from '@/components/charts/StudioCharts';
import { venueOccupancy } from '@/lib/studio';
import { addDaysYMD, cn, fmtDate, fmtTime, timeRange, todayYMD } from '@/lib/utils';
import { eventPhase } from '@/lib/selectors';
import { useStaffRegistrations, useStaffSessionsForEvents } from '@/hooks/useStaffData';

function Seats({ v, current, active }: { v: Venue; current: number; active: boolean }) {
  const p = v.plan!;
  const n = Math.round(v.capacity / 4);
  const filled = Math.round(current / 4);
  const pad = 3.2;
  const top = 6.2;
  const w = p.w - pad * 2, h = p.h - top - 2.2;
  const cols = Math.max(1, Math.round(Math.sqrt((n * w) / h)));
  const rows = Math.ceil(n / cols);
  const dx = w / cols, dy = h / Math.max(1, rows);
  const r = Math.min(dx, dy) * 0.28;
  return (
    <g aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const cx = p.x + pad + dx * (i % cols) + dx / 2;
        const cy = p.y + top + dy * Math.floor(i / cols) + dy / 2;
        const on = i < filled;
        return <motion.circle key={i} cx={cx} cy={cy} r={r} initial={false} animate={{ fill: on ? 'rgb(196,173,133)' : active ? 'rgb(245 241 238 / 0.28)' : 'rgb(var(--c-sage) / 0.45)' }} transition={{ duration: 0.4, delay: on ? i * 0.004 : 0 }} />;
      })}
    </g>
  );
}

export default function FloorPlan({ role }: { role: Role }) {
  const s = useData();
  const eventIds = s.events.map((event) => event.id);
  const { error: registrationError } = useStaffRegistrations('all', eventIds);
  const { error: sessionError } = useStaffSessionsForEvents(eventIds);
  const [sp, setSp] = useSearchParams();
  const occ = useMemo(() => venueOccupancy(s), [s]);
  const rooms = occ.filter((o) => o.venue.plan);
  const roomId = sp.get('room') && rooms.some((o) => o.venue.id === sp.get('room')) ? sp.get('room')! : rooms[0]?.venue.id;
  const sel = rooms.find((o) => o.venue.id === roomId);
  const base = `/${role}`;
  const today = todayYMD();
  const pick = (id: string) => { const n = new URLSearchParams(sp); n.set('room', id); setSp(n, { replace: true }); };

  const agenda = useMemo(() => {
    if (!sel) return [];
    const sess = s.sessions.filter((x) => x.venueId === sel.venue.id && x.date >= today).map((x) => ({ id: x.id, date: x.date, start: x.startTime, end: x.endTime, title: x.title, sub: x.track, to: `${base}/schedule?event=${x.eventId}&session=${x.id}` }));
    const evs = s.events.filter((e) => e.venueId === sel.venue.id && e.date >= today && e.status === 'published' && !s.sessions.some((x) => x.eventId === e.id && x.venueId === sel.venue.id)).map((e) => ({ id: e.id, date: e.date, start: e.startTime, end: e.endTime, title: e.title, sub: e.category, to: `${base}/events/${e.id}` }));
    return [...sess, ...evs].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 8);
  }, [sel, s.sessions, s.events, today, base]);

  const days = Array.from({ length: 7 }, (_, i) => addDaysYMD(today, i));

  return (
    <div>
      <PageHeader eyebrow="Intelligence" title="Venue & Floor Plan" description="Aurelia House at a glance. Seats fill in champagne as guests arrive — select a room for occupancy, seating, AV and its schedule."
        actions={<Link to={`${base}/bookings`} className={buttonClass('secondary')}><Building2 className="h-4 w-4" />Bookings & conflicts</Link>} />
      {(registrationError || sessionError) && <p role="alert" className="mb-4 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">Some occupancy or schedule data could not be loaded from the database.</p>}

      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 xl:col-span-8">
          <SpotlightTiltCard tilt={false} tone="forest" className="p-4 sm:p-6">
            <div className="relative z-[2] mb-3 flex items-center justify-between text-ivory">
              <p className="flex items-center gap-2 text-sm font-semibold"><MapIcon className="h-4 w-4 text-champagne" />Ground floor & mezzanine</p>
              <p className="flex items-center gap-3 text-[0.7rem] text-ivory/70"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-champagne" />Occupied</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sage/60" />Free · 1 dot = 4 seats</span></p>
            </div>
            <svg viewBox="0 0 100 64" className="relative z-[2] w-full" role="group" aria-label="Floor plan">
              <defs>
                <pattern id="fp-grid" width="2" height="2" patternUnits="userSpaceOnUse"><path d="M2 0H0V2" fill="none" stroke="rgb(245 241 238 / 0.05)" strokeWidth="0.1" /></pattern>
              </defs>
              <rect x="0.5" y="0.5" width="99" height="63" rx="2" fill="url(#fp-grid)" stroke="rgb(var(--c-champagne) / 0.35)" strokeWidth="0.25" />
              {/* corridor + entrances */}
              <path d="M53.8 2 V62 M2 39.5 H53.8" stroke="rgb(245 241 238 / 0.12)" strokeWidth="0.25" strokeDasharray="0.8 0.8" />
              <text x="54.9" y="62" className="fill-ivory/50" style={{ fontSize: 1.6, letterSpacing: 0.2 }}>GARDEN ENTRANCE ↓</text>
              <text x="2.5" y="62.4" className="fill-ivory/50" style={{ fontSize: 1.6, letterSpacing: 0.2 }}>MAIN LOBBY ↓</text>
              {rooms.map((o) => {
                const p = o.venue.plan!;
                const active = o.venue.id === roomId;
                const live = !!o.running || !!o.liveEvent;
                return (
                  <g key={o.venue.id} role="button" tabIndex={0} aria-pressed={active} aria-label={`${o.venue.name}, ${o.current} of ${o.capacity}`} onClick={() => pick(o.venue.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(o.venue.id))} className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-champagne">
                    <motion.rect x={p.x} y={p.y} width={p.w} height={p.h} rx="1.6" initial={false}
                      animate={{ fill: active ? 'rgb(var(--c-champagne) / 0.20)' : 'rgb(245 241 238 / 0.05)', stroke: active ? 'rgb(var(--c-champagne) / 0.95)' : 'rgb(var(--c-sage) / 0.45)', strokeWidth: active ? 0.45 : 0.25 }} transition={{ duration: 0.3 }} whileHover={{ fill: 'rgb(var(--c-champagne) / 0.12)' }} />
                    <text x={p.x + 2.2} y={p.y + 3.6} className="fill-ivory font-semibold" style={{ fontSize: 2.1 }}>{o.venue.name.replace('The ', '')}</text>
                    <text x={p.x + p.w - 2.2} y={p.y + 3.6} textAnchor="end" className="fill-champagne" style={{ fontSize: 1.8, fontFamily: 'JetBrains Mono, monospace' }}>{o.current}/{o.capacity}</text>
                    {live && <circle cx={p.x + p.w - 1.4} cy={p.y + 1.4} r="0.7" fill="rgb(196,173,133)"><animate attributeName="opacity" values="1;0.3;1" dur="1.6s" repeatCount="indefinite" /></circle>}
                    <Seats v={o.venue} current={o.current} active={active} />
                  </g>
                );
              })}
            </svg>
          </SpotlightTiltCard>

          {/* Room matrix */}
          <div className="bento mt-4 overflow-hidden md:mt-6">
            <div className="flex items-center gap-2 border-b border-sage/30 px-5 py-3.5"><CalendarDays className="h-4 w-4 text-gold dark:text-champagne" /><p className="text-sm font-semibold">Room matrix · next 7 days</p></div>
            <div className="scroll-x overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead><tr className="text-left text-muted"><th className="sticky left-0 z-[1] bg-surface px-4 py-2.5 font-semibold">Room</th>{days.map((d) => <th key={d} className={cn('px-2 py-2.5 font-semibold', d === today && 'text-gold-ink dark:text-champagne')}>{fmtDate(d, 'EEE d')}</th>)}</tr></thead>
                <tbody>
                  {rooms.map((o) => (
                    <tr key={o.venue.id} className={cn('border-t border-sage/20', o.venue.id === roomId && 'bg-champagne/[0.07]')}>
                      <th className="sticky left-0 z-[1] bg-surface px-4 py-2.5 text-left font-medium"><button onClick={() => pick(o.venue.id)} className="hover:underline">{o.venue.name.replace('The ', '')}</button></th>
                      {days.map((d) => {
                        const evs = s.events.filter((e) => e.venueId === o.venue.id && e.status === 'published' && e.date <= d && addDaysYMD(e.date, (e.days ?? 1) - 1) >= d);
                        const extra = [...new Set(s.sessions.filter((x) => x.venueId === o.venue.id && x.date === d).map((x) => x.eventId))].filter((id) => !evs.some((e) => e.id === id)).map((id) => s.events.find((e) => e.id === id)!).filter(Boolean);
                        const all = [...evs, ...extra];
                        return (
                          <td key={d} className="px-1.5 py-1.5 align-top">
                            {all.length ? all.slice(0, 2).map((e) => (
                              <Link key={e.id} to={`${base}/events/${e.id}`} title={e.title} className={cn('mb-1 block truncate rounded-md px-2 py-1 font-medium', eventPhase(e) === 'live' ? 'bg-champagne text-forest' : 'bg-forest/10 text-forest hover:bg-forest/15 dark:bg-sage/15 dark:text-sage')}>{e.title}</Link>
                            )) : <span className="block rounded-md border border-dashed border-sage/30 px-2 py-1 text-center text-muted/70">Free</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Room detail */}
        <div className="col-span-12 xl:col-span-4">
          <AnimatePresence mode="wait">
            {sel && (
              <motion.div key={sel.venue.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }} className="xl:sticky xl:top-[88px]" data-testid="room-panel">
                <SpotlightTiltCard className="p-5 sm:p-6">
                  <div className="relative z-[2]">
                    <p className="eyebrow">{sel.venue.type} · {sel.venue.level}</p>
                    <h2 className="mt-1 font-display text-2xl font-semibold leading-tight">{sel.venue.name}</h2>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><MapPin className="h-3.5 w-3.5" />{sel.venue.building} · {sel.venue.location}</p>
                    <div className="mt-4 flex justify-center">
                      <Gauge value={sel.rate} size={200} label={<p className="font-mono text-3xl font-semibold leading-none">{Math.round(sel.rate * 100)}<span className="text-base text-muted">%</span></p>} sub={<span className="flex items-center justify-center gap-1.5">{(sel.running || sel.liveEvent) && <LiveDot />}{sel.current} of {sel.capacity} in the room</span>} />
                    </div>
                    <p className="mt-2 text-center text-xs text-muted">{sel.running ? <>Now: <b className="text-ink">{sel.running.title}</b> · {timeRange(sel.running.startTime, sel.running.endTime)}</> : sel.next ? <>Next: <b className="text-ink">{sel.next.title}</b> at {fmtTime(sel.next.startTime)}</> : 'No sessions running right now.'}</p>
                    <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-surface2/60 p-2.5"><dt className="flex justify-center text-muted"><Users className="h-4 w-4" /></dt><dd className="mt-1 font-mono text-sm font-semibold">{sel.venue.capacity}</dd><dd className="text-[0.65rem] text-muted">Capacity</dd></div>
                      <div className="rounded-xl bg-surface2/60 p-2.5"><dt className="flex justify-center text-muted"><Armchair className="h-4 w-4" /></dt><dd className="mt-1 text-sm font-semibold">{sel.venue.seating ?? '—'}</dd><dd className="text-[0.65rem] text-muted">Seating</dd></div>
                      <div className="rounded-xl bg-surface2/60 p-2.5"><dt className="flex justify-center text-muted"><Layers className="h-4 w-4" /></dt><dd className="mt-1 text-sm font-semibold">{sel.venue.level?.replace(' floor', '') ?? '—'}</dd><dd className="text-[0.65rem] text-muted">Level</dd></div>
                    </dl>
                    <div className="mt-5">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted"><MonitorSpeaker className="h-3.5 w-3.5" />AV & facilities</p>
                      <div className="flex flex-wrap gap-1.5">{sel.venue.facilities.map((f) => <span key={f} className="rounded-full border border-sage/45 px-2.5 py-1 text-xs">{f}</span>)}</div>
                    </div>
                    <div className="mt-5">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted"><CalendarDays className="h-3.5 w-3.5" />Schedule</p>
                      <ul className="space-y-1.5">
                        {agenda.map((a) => (
                          <li key={a.id}><Link to={a.to} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface2/70">
                            <span className="w-14 shrink-0 font-mono text-[0.68rem] text-muted">{a.date === today ? fmtTime(a.start) : fmtDate(a.date, 'MMM d')}</span>
                            <span className="min-w-0 flex-1"><span className="block truncate text-[0.8rem] font-medium">{a.title}</span><span className="block truncate text-[0.68rem] text-muted">{a.sub}</span></span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 group-hover:opacity-100" />
                          </Link></li>
                        ))}
                        {!agenda.length && <li className="py-3 text-center text-xs text-muted">Nothing booked yet.</li>}
                      </ul>
                    </div>
                    <p className="mt-4 text-[0.7rem] text-muted">Room hire ${sel.venue.hourlyRate.toLocaleString()}/hr · {sel.venue.status === 'maintenance' ? 'Under maintenance' : 'Available'}</p>
                  </div>
                </SpotlightTiltCard>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
