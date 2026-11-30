import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Camera, CameraOff, CheckCircle2, Info, Keyboard, MousePointerClick, Repeat, ScanLine, AlertTriangle, XCircle, Zap, Pause, Play, Upload } from 'lucide-react';
import type { Registration, Role } from '@/types';
import { useData, type ScanResult } from '@/store/data';
import { useStaffEvents, useStaffRegistrations } from '@/hooks/useStaffData';
import { scanTicket as apiScanTicket, undoCheckIn as apiUndoCheckIn } from '@/lib/staffApi';
import { useCurrentUser } from '@/store/session';
import { PageHeader, EmptyState, Avatar } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { ticketPayload, passUrl } from '@/components/ui/QR';
import { MagneticButton, SpotlightTiltCard, LiveDot } from '@/components/motion/MotionPrimitives';
import { PassCard } from '@/components/studio/PassCard';
import { TierBadge } from '@/components/studio/TierBadge';
import { CountUp } from '@/components/animated/CountUp';
import { eventPhase, eventStats, sortByDate } from '@/lib/selectors';
import { cn, relTime, todayYMD } from '@/lib/utils';
import { t } from '@/animations/transitions';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { toast } from '@/store/toast';
import { SwitchPill } from '@/components/motion/SwitchPill';
import { ScanFlash, flashFor, type ScanFlashState } from '@/components/event/ScanFlash';

type Mode = 'simulator' | 'code' | 'camera';
interface LogItem { id: string; at: string; result: ScanResult }

const META = {
  success: { label: 'Verified · Admitted', icon: CheckCircle2, cls: 'bg-success text-white', ring: 'rgb(47 110 70)' },
  duplicate: { label: 'Already checked in', icon: Repeat, cls: 'bg-champagne text-forest', ring: 'rgb(var(--c-champagne))' },
  'wrong-event': { label: 'Pass for another event', icon: AlertTriangle, cls: 'bg-champagne text-forest', ring: 'rgb(var(--c-champagne))' },
  'not-approved': { label: 'Registration not approved', icon: XCircle, cls: 'bg-danger text-white', ring: 'rgb(168 50 42)' },
  'not-confirmed': { label: 'RSVP not confirmed — not admitted', icon: XCircle, cls: 'bg-danger text-white', ring: 'rgb(168 50 42)' },
  invalid: { label: 'Invalid pass', icon: XCircle, cls: 'bg-danger text-white', ring: 'rgb(168 50 42)' },
} as const;

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220; o.type = ok ? 'sine' : 'square'; g.gain.value = 0.05;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.12 : 0.3));
    o.onended = () => ctx.close();
  } catch { /* audio unavailable */ }
}

type Frame = { kind: 'reg'; reg: Registration } | { kind: 'fake' };

export default function Scanner({ role }: { role: Role }) {
  const me = useCurrentUser()!;
  const { venues } = useData();
  const localScan = useData((s) => s.scanTicket);
  const localUndo = useData((s) => s.undoCheckIn);
  const reduced = useReducedMotionPref();
  const events = useStaffEvents().filter((e) => e.status === 'published');
  const ordered = useMemo(() => {
    const today = todayYMD();
    const rank = (p: string) => (p === 'live' ? 0 : p === 'today' ? 1 : p === 'upcoming' ? 2 : 3);
    return [...events].sort((a, b) => rank(eventPhase(a)) - rank(eventPhase(b)) || (a.date >= today && b.date >= today ? sortByDate(a, b) : sortByDate(b, a)));
  }, [events]);
  const [sp] = useSearchParams();
  const [eventId, setEventId] = useState(() => (sp.get('event') && ordered.some((e) => e.id === sp.get('event')) ? sp.get('event')! : ordered[0]?.id ?? ''));
  // Events arrive asynchronously from the API, so the initial value can be empty
  // (or stale). Keep the selection in sync once they load.
  useEffect(() => {
    if (!eventId && ordered[0]) setEventId(ordered[0].id);
    else if (eventId && !ordered.some((e) => e.id === eventId)) setEventId(ordered[0]?.id ?? '');
  }, [eventId, ordered]);
  const event = events.find((e) => e.id === eventId);
  const { registrations, users, refresh } = useStaffRegistrations(eventId, []);
  const cameraOk = typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  const [mode, setMode] = useState<Mode>('simulator');
  const [last, setLast] = useState<ScanResult | null>(null);
  const [log, setLog] = useState<LogItem[]>([]);
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'ready' | 'scanning' | 'result'>('ready');
  const [frame, setFrame] = useState<Frame | null>(null);
  const [auto, setAuto] = useState(false);
  const busy = useRef(false);

  const queue = useMemo(() => registrations.filter((r) => r.eventId === eventId && r.status === 'approved' && !r.checkedInAt).sort((a, b) => (b.tier === 'vip' ? 1 : 0) - (a.tier === 'vip' ? 1 : 0) || a.registeredAt.localeCompare(b.registeredAt)), [registrations, eventId]);
  const stats = event ? eventStats({ registrations }, event) : null;
  const otherTicket = registrations.find((r) => r.eventId !== eventId && r.status === 'approved');
  const pendingTicket = registrations.find((r) => r.eventId === eventId && r.status === 'pending');
  const dupTicket = registrations.find((r) => r.eventId === eventId && r.checkedInAt);

  useEffect(() => { setFrame(queue[0] ? { kind: 'reg', reg: queue[0] } : null); setLast(null); setPhase('ready'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [eventId]);
  useEffect(() => { if (!frame && queue[0] && phase === 'ready') setFrame({ kind: 'reg', reg: queue[0] }); }, [frame, queue, phase]);

  const handle = useCallback(async (payload: string, method: Registration['checkInMethod']) => {
    const remote = await apiScanTicket(payload, eventId || null, method);
    const r = remote ?? localScan(payload, eventId || null, method, me.id);
    setLast(r);
    setLog((l) => [{ id: Math.random().toString(36).slice(2), at: new Date().toISOString(), result: r }, ...l].slice(0, 30));
    beep(r.status === 'success');
    if (navigator.vibrate) navigator.vibrate(r.status === 'success' ? 60 : [80, 60, 80]);
    if (r.status === 'success') refresh();
    return r;
  }, [localScan, eventId, me.id, refresh]);

  const undo = useCallback(async (id: string) => {
    const done = await apiUndoCheckIn(id);
    if (done === null) localUndo(id, me.id);
    refresh();
    setLast(null);
  }, [localUndo, me.id, refresh]);

  const scanFrame = useCallback((f: Frame | null = frame) => {
    if (!f || busy.current) return;
    busy.current = true;
    setPhase('scanning');
    window.setTimeout(() => {
      handle(f.kind === 'fake' ? 'EVENTOPIA|r-forged|ZZZZ-0000' : ticketPayload(f.reg.id, f.reg.ticketCode), 'simulated');
      setPhase('result');
      window.setTimeout(() => {
        busy.current = false;
        setPhase('ready');
        // Clear the frame so the next guest comes from the refreshed API-backed queue.
        setFrame(null);
      }, reduced ? 500 : 1300);
    }, reduced ? 150 : 950);
  }, [frame, handle, eventId, reduced]);

  useEffect(() => {
    if (!auto || mode !== 'simulator') return;
    if (phase === 'ready' && frame) { const id = window.setTimeout(() => scanFrame(), 450); return () => window.clearTimeout(id); }
    if (phase === 'ready' && !frame) { setAuto(false); toast.success('Everyone is in', 'No more approved guests waiting.'); }
  }, [auto, phase, frame, mode, scanFrame]);

  const place = (f: Frame) => { if (phase !== 'ready') return; setFrame(f); setLast(null); };

  if (!event) return <div><PageHeader eyebrow="Experience" title="Pass scanner" /><div className="bento"><EmptyState icon={ScanLine} title="No published events" message="Publish an event to start verifying passes." /></div></div>;
  const frameReg = frame?.kind === 'reg' ? frame.reg : undefined;
  const ringColor = last ? META[last.status].ring : 'rgb(var(--c-champagne))';

  return (
    <div>
      <PageHeader eyebrow="Experience" title="Pass scanner" description="Verify Forest and Champagne passes. The simulator sweeps a laser over the pass, runs the same validation as a real scan, and updates headcounts everywhere."
        actions={<Select value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="Event" className="sm:w-72">{ordered.map((e) => <option key={e.id} value={e.id}>{eventPhase(e) === 'live' ? '● ' : ''}{e.title}</option>)}</Select>} />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex rounded-xl border border-sage/40 bg-surface p-1" role="tablist" aria-label="Scan mode">
          {([['simulator', MousePointerClick, 'Simulator'], ['code', Keyboard, 'Enter code'], ['camera', Camera, 'Camera']] as const).map(([v, I, l]) => (
            <button key={v} role="tab" aria-selected={mode === v} onClick={() => setMode(v)} className={cn('relative flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', mode === v ? 'text-ivory dark:text-forest' : 'text-muted hover:text-ink')}>
              {mode === v && <SwitchPill layoutId="scan-mode" className="absolute inset-0 rounded-lg bg-forest dark:bg-champagne" />}<I className="relative h-4 w-4" /><span className="relative">{l}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 sm:ml-auto" data-testid="scan-counter">
          {eventPhase(event) === 'live' && <span className="flex items-center gap-1.5 text-xs font-semibold text-gold-ink dark:text-champagne"><LiveDot />Doors open</span>}
          <span className="font-mono text-2xl font-semibold tabular-nums"><CountUp value={String(stats!.attended)} /></span>
          <span className="text-sm text-muted">/ <span className="font-mono">{stats!.approved}</span> checked in</span>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4 md:gap-6">
        <div className="col-span-12 lg:col-span-7">
          {mode === 'simulator' && (
            <SpotlightTiltCard tone="forest" tilt={false} className="p-4 sm:p-6">
              <div className="relative z-[2]">
                {/* Viewfinder */}
                <div className="relative mx-auto flex aspect-[4/5] max-h-[520px] w-full max-w-[380px] items-center justify-center overflow-hidden rounded-3xl bg-[rgb(14_28_19)] p-6 ring-1 ring-champagne/25 [--pass-notch:rgb(14_28_19)]" data-testid="viewfinder">
                  {/* corner brackets */}
                  {['left-4 top-4 border-l-2 border-t-2 rounded-tl-xl', 'right-4 top-4 border-r-2 border-t-2 rounded-tr-xl', 'left-4 bottom-4 border-l-2 border-b-2 rounded-bl-xl', 'right-4 bottom-4 border-r-2 border-b-2 rounded-br-xl'].map((c) => <span key={c} className={cn('pointer-events-none absolute z-[3] h-8 w-8 border-champagne', c)} aria-hidden />)}
                  <AnimatePresence mode="wait">
                    {frame ? (
                      <motion.button key={frame.kind === 'reg' ? frame.reg.id : 'fake'} onClick={() => scanFrame()} disabled={phase !== 'ready'} initial={{ opacity: 0, y: 30, rotate: -2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, y: -40, scale: 0.94 }} transition={{ duration: 0.35, ease: [0.2, 0, 0, 1] }} className="relative w-full max-w-[280px] text-left" aria-label="Scan the pass in the frame">
                        {frameReg ? <PassCard reg={frameReg} event={event} user={users.find((u) => u.id === frameReg.userId)} venue={venues.find((v) => v.id === event.venueId)} compact qrSize={70} />
                          : <div className="rounded-[1.4rem] border-2 border-dashed border-danger/60 bg-ivory/5 p-6 text-center text-ivory"><p className="font-mono text-sm">EVENTOPIA|r-forged</p><p className="mt-2 text-xs text-ivory/60">Tampered QR (edge case)</p></div>}
                      </motion.button>
                    ) : (
                      <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center text-ivory/70"><CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-champagne" /><p className="font-semibold text-ivory">Everyone’s in</p><p className="text-xs">No approved guests waiting for this event.</p></motion.div>
                    )}
                  </AnimatePresence>
                  {/* Laser beam */}
                  <AnimatePresence>
                    {phase === 'scanning' && (
                      <motion.div key="laser" className="pointer-events-none absolute inset-0 z-[4]" initial={{ y: '-100%' }} animate={{ y: ['-100%', '0%', '-100%'] }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0.15 : 0.95, ease: 'easeInOut' }} aria-hidden data-testid="laser">
                        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-champagne/25" />
                        <div className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-champagne shadow-[0_0_14px_3px_rgb(var(--c-champagne)/0.85),0_0_40px_8px_rgb(var(--c-champagne)/0.35)]" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {/* Verification pulse */}
                  <AnimatePresence>
                    {phase === 'result' && last && (
                      <motion.div key={log[0]?.id} className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center" initial={{ opacity: 1 }} exit={{ opacity: 0 }} aria-hidden>
                        {[0, 0.18].map((d) => <motion.span key={d} className="absolute h-40 w-40 rounded-full border-4" style={{ borderColor: ringColor }} initial={{ scale: 0.5, opacity: 0.9 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 1, delay: d, ease: [0, 0, 0.2, 1] }} />)}
                        <motion.span className={cn('flex h-16 w-16 items-center justify-center rounded-full shadow-lift', META[last.status].cls)} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 18 }}>
                          {(() => { const I = META[last.status].icon; return <I className="h-8 w-8" />; })()}
                        </motion.span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <MagneticButton variant="champagne" size="lg" icon={<ScanLine className="h-5 w-5" />} onClick={() => scanFrame()} disabled={!frame || phase !== 'ready'} data-testid="scan-pass">{phase === 'scanning' ? 'Scanning…' : 'Scan pass'}</MagneticButton>
                  <button onClick={() => setAuto((a) => !a)} aria-pressed={auto} className={cn('press flex h-12 items-center gap-2 rounded-xl px-4 text-sm font-semibold', auto ? 'bg-ivory text-forest' : 'border border-ivory/25 text-ivory hover:bg-ivory/10')}>{auto ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{auto ? 'Stop auto-scan' : 'Auto-scan queue'}</button>
                </div>
                <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs">
                  <span className="text-ivory/60">Edge cases:</span>
                  {dupTicket && <button onClick={() => place({ kind: 'reg', reg: dupTicket })} className="rounded-full border border-ivory/25 px-2.5 py-1 text-ivory/85 hover:bg-ivory/10">Already in</button>}
                  {otherTicket && <button onClick={() => place({ kind: 'reg', reg: otherTicket })} className="rounded-full border border-ivory/25 px-2.5 py-1 text-ivory/85 hover:bg-ivory/10">Other event</button>}
                  {pendingTicket && <button onClick={() => place({ kind: 'reg', reg: pendingTicket })} className="rounded-full border border-ivory/25 px-2.5 py-1 text-ivory/85 hover:bg-ivory/10">Unapproved</button>}
                  <button onClick={() => place({ kind: 'fake' })} className="rounded-full border border-ivory/25 px-2.5 py-1 text-ivory/85 hover:bg-ivory/10">Tampered QR</button>
                </div>
              </div>
            </SpotlightTiltCard>
          )}
          {mode === 'code' && (
            <div className="bento p-5 sm:p-6">
              <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { handle(code, 'code'); setCode(''); } }}>
                <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. AH-7KQ2-M9PX" aria-label="Pass code" className="font-mono tracking-wider" autoFocus />
                <Button type="submit" disabled={!code.trim()}>Verify</Button>
              </form>
              <p className="mt-2 text-xs text-muted">Type the code printed under the guest’s QR — useful when a screen is cracked or dim.</p>
              {queue[0] && <p className="mt-3 text-xs text-muted">Try: <button className="font-mono text-ink underline decoration-champagne" onClick={() => setCode(queue[0].ticketCode)}>{queue[0].ticketCode}</button></p>}
            </div>
          )}
          {mode === 'camera' && <CameraScanner ok={cameraOk} onScan={(x) => handle(x, 'camera')} onFallback={() => setMode('simulator')} />}
        </div>

        <div className="col-span-12 space-y-4 md:space-y-6 lg:col-span-5">
          <AnimatePresence mode="wait">
            {last && mode !== 'simulator' ? <ResultCard key={log[0]?.id} r={last} onUndo={last.status === 'success' ? () => { void undo(last.registration.id); } : undefined} /> : null}
          </AnimatePresence>
          {mode === 'simulator' && last && phase !== 'scanning' && <ResultCard key={log[0]?.id} r={last} onUndo={last.status === 'success' ? () => { void undo(last.registration.id); } : undefined} />}

          <div className="bento overflow-hidden">
            <div className="flex items-center justify-between border-b border-sage/30 px-5 py-3.5"><p className="text-sm font-semibold">Arriving guests</p><span className="font-mono text-xs text-muted">{queue.length} waiting</span></div>
            <ul className="max-h-72 overflow-y-auto p-2">
              {queue.slice(0, 12).map((r) => { const u = users.find((x) => x.id === r.userId); const inFrame = frameReg?.id === r.id; return (
                <li key={r.id}><button onClick={() => { setMode('simulator'); place({ kind: 'reg', reg: r }); }} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-surface2/70', inFrame && 'bg-champagne/15 ring-1 ring-champagne/50')}>
                  <Avatar name={u?.name ?? '?'} size={30} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{u?.name}</span><span className="block font-mono text-[0.68rem] text-muted">{r.ticketCode}</span></span><TierBadge tier={r.tier} />
                </button></li>); })}
              {!queue.length && <li className="py-6 text-center text-sm text-muted">No one waiting.</li>}
            </ul>
          </div>

          <div className="bento overflow-hidden">
            <div className="flex items-center justify-between border-b border-sage/30 px-5 py-3.5"><p className="flex items-center gap-2 text-sm font-semibold"><Zap className="h-4 w-4 text-gold dark:text-champagne" />Scan log</p><span className="text-xs text-muted">This session</span></div>
            <ul className="max-h-72 divide-y divide-sage/20 overflow-y-auto px-5">
              <AnimatePresence initial={false}>
                {log.map((l) => { const m = META[l.result.status]; const u = l.result.status !== 'invalid' ? (l.result.user ?? users.find((x) => x.id === (l.result as { registration: Registration }).registration.userId)) : undefined; return (
                  <motion.li key={l.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="flex items-center gap-3 py-2.5 text-sm">
                    <m.icon className={cn('h-4 w-4 shrink-0', l.result.status === 'success' ? 'text-success' : l.result.status === 'invalid' || l.result.status === 'not-approved' || l.result.status === 'not-confirmed' ? 'text-danger' : 'text-gold-ink')} />
                    <span className="min-w-0 flex-1 truncate">{u?.name ?? 'Unknown code'} <span className="text-muted">· {m.label}</span></span>
                    <span className="shrink-0 font-mono text-[0.68rem] text-muted">{relTime(l.at)}</span>
                  </motion.li>); })}
              </AnimatePresence>
              {!log.length && <li className="py-5 text-sm text-muted">No scans yet.</li>}
            </ul>
          </div>
        </div>
      </div>
      <p className="mt-5 flex items-start gap-2 text-xs text-muted"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />Passes are validated against the API when it’s available; the local workspace is used as an offline fallback. A pass opens the guest’s RSVP when scanned with a phone camera.</p>
    </div>
  );
}

function ResultCard({ r, onUndo }: { r: ScanResult; onUndo?: () => void }) {
  const users = useData((s) => s.users);
  const events = useData((s) => s.events);
  const m = META[r.status];
  const u = r.status !== 'invalid' ? r.user ?? users.find((x) => x.id === r.registration.userId) : undefined;
  const ev = r.status !== 'invalid' ? r.event ?? events.find((x) => x.id === r.registration.eventId) : undefined;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.94, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.24, ease: [0, 0, 0.2, 1] }}
      className="overflow-hidden rounded-2xl border bg-surface shadow-lift" style={{ borderColor: m.ring }} role="status" aria-live="assertive" data-testid="scan-result">
      <div className={cn('flex items-center gap-3 px-5 py-3.5', m.cls)}><m.icon className="h-6 w-6" /><p className="font-semibold">{m.label}</p></div>
      <div className="flex items-center gap-4 p-5">
        {u ? <Avatar name={u.name} src={u.avatar} size={52} /> : <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-surface2"><CameraOff className="h-6 w-6 text-muted" /></span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{u?.name ?? 'Unrecognised code'}</p>
          <p className="truncate text-sm text-muted">{r.status === 'invalid' ? r.message : `${u?.jobTitle ?? ''}${u?.department ? ' · ' + u.department : ''}`}</p>
          {r.status === 'wrong-event' && <p className="mt-1 text-xs text-gold-ink dark:text-champagne">Pass is for “{ev?.title}”.</p>}
          {r.status === 'duplicate' && r.registration.checkedInAt && <p className="mt-1 text-xs text-muted">First admitted {relTime(r.registration.checkedInAt)}</p>}
          {r.status !== 'invalid' && (
            <>
              <p className="mt-1 text-xs text-muted">
                RSVP: <span className="font-semibold">{r.registration.rsvp === 'accepted' ? 'Confirmed' : r.registration.rsvp === 'invited' ? 'Invited · awaiting reply' : r.registration.rsvp === 'declined' ? 'Declined' : 'Pending'}</span>
                {ev?.title ? ` · ${ev.title}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2"><TierBadge tier={r.registration.tier} /><span className="font-mono text-xs text-muted">{r.registration.ticketCode}</span>
                <a className="ml-auto text-xs font-semibold text-forest underline underline-offset-2 dark:text-champagne" href={passUrl(r.registration.id, r.registration.ticketCode)} target="_blank" rel="noreferrer">View RSVP on phone ↗</a>
              </div>
            </>
          )}
        </div>
      </div>
      {onUndo && <div className="border-t border-line px-5 py-2.5"><Button variant="ghost" size="sm" onClick={onUndo}>Undo check-in</Button></div>}
    </motion.div>
  );
}

function CameraScanner({ ok, onScan, onFallback }: { ok: boolean; onScan: (text: string) => Promise<ScanResult> | void; onFallback: () => void }) {
  const [state, setState] = useState<'idle' | 'starting' | 'running' | 'error'>('idle');
  const [err, setErr] = useState('');
  const [flash, setFlash] = useState<ScanFlashState | null>(null);
  const [uploading, setUploading] = useState(false);
  const ref = useRef<{ stop: () => Promise<void>; isScanning?: boolean } | null>(null);
  const lastRef = useRef<{ t: string; at: number }>({ t: '', at: 0 });
  const cb = useRef(onScan); cb.current = onScan;
  const fire = (success: boolean) => {
    const next = flashFor(success);
    setFlash(next);
    window.setTimeout(() => setFlash((f) => (f?.id === next.id ? null : f)), 1100);
  };
  const stop = useCallback(async () => { try { if (ref.current) await ref.current.stop(); } catch { /* ignore */ } ref.current = null; setState('idle'); }, []);
  useEffect(() => () => { void stop(); }, [stop]);
  const start = async () => {
    setState('starting'); setErr('');
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      // ZXing reads our small, dense pass QR codes more reliably than the
      // platform BarcodeDetector, and restricting formats avoids wasted scans.
      const q = new Html5Qrcode('qr-reader', {
        verbose: false,
        useBarCodeDetectorIfSupported: false,
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      });
      ref.current = q;
      await q.start(
        // html5-qrcode accepts only one key here (facingMode or deviceId).
        // Extra resolution constraints belong in videoConstraints below.
        { facingMode: 'environment' },
        {
          fps: 20,
          videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          qrbox: (width, height) => {
            // A fixed 240px box is larger than many phone viewfinders. Scale it
            // to the actual stream so the encoder always sees a useful region.
            const shortest = Math.min(width, height);
            const side = Math.min(shortest, Math.max(160, Math.floor(shortest * 0.8)));
            return { width: side, height: side };
          },
        },
        (text) => {
          const now = Date.now();
          if (text === lastRef.current.t && now - lastRef.current.at < 2500) return;
          lastRef.current = { t: text, at: now };
          void Promise.resolve(cb.current(text))
            .then((r) => fire(!r || r.status === 'success'))
            .catch(() => fire(false));
        },
        () => { /* frame without code */ },
      );
      setState('running');
    } catch (e) { setState('error'); setErr(e instanceof Error ? e.message : String(e)); ref.current = null; }
  };

  /** Decode a QR from a saved image — works on devices with no camera. */
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true); setErr('');
    try {
      await stop();
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      const reader = new Html5Qrcode('qr-upload', { verbose: false, useBarCodeDetectorIfSupported: false, formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE] });
      const text = await reader.scanFile(file, false);
      reader.clear();
      void Promise.resolve(cb.current(text))
        .then((r) => fire(!r || r.status === 'success'))
        .catch(() => fire(false));
    } catch (e) {
      fire(false);
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setUploading(false); }
  };
  if (!ok) return <div className="bento p-6"><EmptyState icon={CameraOff} title="Camera not available here" message="Browsers only allow camera access on HTTPS or localhost, with permission. Use the simulator for the demo." action={<Button onClick={onFallback}>Use simulator</Button>} /></div>;
  return (
    <div className="bento overflow-hidden">
      <div className="relative aspect-video max-h-[420px] w-full bg-forest">
        <div id="qr-reader" className="h-full w-full" />
        <div id="qr-upload" className="hidden" />
        {state !== 'running' && (
          <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center gap-3 p-6 text-center text-ivory">
            <div className="relative h-40 w-40 rounded-2xl border-2 border-dashed border-champagne/70"><ScanLine className="absolute inset-0 m-auto h-12 w-12 text-champagne" /></div>
            {state === 'error' ? <>
              <p className="font-semibold">Couldn’t start the camera</p>
              <p className="max-w-sm text-sm text-ivory/70">{err.includes('NotFoundError') ? 'No camera found on this device. Try uploading the QR image or enter the code instead.' : err || 'Permission denied or no camera found.'}</p>
              <label className="press flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-ivory/30 px-3 text-sm font-semibold">
                <Upload className="h-4 w-4" />{uploading ? 'Reading…' : 'Upload QR image'}
                <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </> : <p className="text-sm text-ivory/80">Point the camera at a guest’s pass QR.</p>}
          </div>
        )}
        {state === 'running' && <div className="pointer-events-none absolute inset-x-[15%] top-1/2 h-0.5 animate-pulse bg-champagne shadow-[0_0_12px_2px_rgb(var(--c-champagne)/0.7)]" />}
        <ScanFlash flash={flash} />
      </div>
      <div className="flex flex-wrap gap-2 p-4">
        {state === 'running' ? <Button variant="secondary" icon={<CameraOff className="h-4 w-4" />} onClick={stop}>Stop camera</Button> : <Button icon={<Camera className="h-4 w-4" />} loading={state === 'starting'} onClick={start}>{state === 'error' ? 'Try again' : 'Start camera'}</Button>}
        <Button variant="ghost" onClick={async () => { await stop(); onFallback(); }}>Switch to simulator</Button>
      </div>
    </div>
  );
}
