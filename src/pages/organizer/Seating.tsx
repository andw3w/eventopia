import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Armchair, Eraser, GripVertical, LayoutGrid, Plus, Search, Sparkles, Trash2, Users, Wand2, X } from 'lucide-react';
import type { Registration, SeatTable } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { confirm } from '@/store/confirm';
import { toast } from '@/store/toast';
import { PageHeader, EmptyState, Avatar } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { useMyEvents, defaultEventId, rsvpOf } from '@/lib/organizer';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { cn } from '@/lib/utils';
import { EventSelect } from './EventSelect';
import { useStaffRegistrations } from '@/hooks/useStaffData';
import { assignSeatRemote, autoSeatRemote, clearSeatAssignmentsRemote, deleteSeatTableRemote, loadSeatTables, saveSeatTableRemote } from '@/lib/staffApi';

/**
 * Seating — a visual floor plan. Drag confirmed guests onto tables (or use the "Seat at" menu — keyboard
 * and touch friendly), drag tables to arrange the room, auto-seat keeps colleagues together and VIPs first.
 * The table name appears on each guest's pass.
 */
export default function Seating() {
  const me = useCurrentUser()!;
  const mine = useMyEvents().filter((e) => e.status !== 'cancelled');
  const [sp, setSp] = useSearchParams();
  const eventId = sp.get('event') && mine.some((e) => e.id === sp.get('event')) ? sp.get('event')! : defaultEventId(mine, (e) => useData.getState().tables.some((t) => t.eventId === e.id));
  const event = mine.find((e) => e.id === eventId);
  const { registrations: regs } = useStaffRegistrations(eventId ?? 'all', eventId ? [eventId] : []);
  const tables = useData((s) => s.tables).filter((t) => t.eventId === eventId);
  const users = useData((s) => s.users);
  const { updateTable, deleteTable, assignTable, clearSeating } = useData();
  const reduced = useReducedMotionPref();
  const [loadError, setLoadError] = useState(false);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dragReg, setDragReg] = useState<string | null>(null);
  const [overTable, setOverTable] = useState<string | null>(null);
  const floor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    void loadSeatTables(eventId).then((remote) => {
      if (!alive) return;
      setLoadError(remote === null);
      if (remote) useData.setState((state) => ({
        tables: [...state.tables.filter((table) => table.eventId !== eventId), ...remote],
      }));
    });
    return () => { alive = false; };
  }, [eventId]);

  const confirmed = regs.filter((r) => r.eventId === eventId && r.status === 'approved' && rsvpOf(r) === 'accepted');
  const unseated = confirmed.filter((r) => !r.tableId || !tables.some((t) => t.id === r.tableId));
  const name = (r: Registration) => users.find((u) => u.id === r.userId)?.name ?? 'Guest';
  const org = (r: Registration) => users.find((u) => u.id === r.userId)?.department ?? '';
  const filtered = unseated.filter((r) => !q || `${name(r)} ${org(r)}`.toLowerCase().includes(q.toLowerCase()));
  const at = (t: SeatTable) => confirmed.filter((r) => r.tableId === t.id);
  const capacity = tables.reduce((a, t) => a + t.seats, 0);
  const sel = tables.find((t) => t.id === selected);

  const persistTable = async (id: string) => {
    const table = useData.getState().tables.find((item) => item.id === id);
    if (!table) return;
    const saved = await saveSeatTableRemote(table);
    if (!saved) { toast.error('Could not save table', 'The database did not confirm the change.'); return; }
    useData.setState((state) => ({ tables: state.tables.map((item) => item.id === saved.id ? saved : item) }));
  };
  const seat = async (regId: string, tableId: string | null) => {
    if (await assignSeatRemote(regId, tableId) !== true) { toast.error('Could not update seating', 'The database did not confirm the assignment.'); return; }
    const res = assignTable(regId, tableId);
    if (!res.ok) toast.error('Seating changed remotely', res.reason);
  };
  const onAuto = async () => {
    if (!tables.length) return toast.info('Add a table first');
    const result = await autoSeatRemote(eventId!);
    if (!result) { toast.error('Could not auto-seat guests', 'The database did not confirm the seating changes.'); return; }
    const assignments = new Map(result.assignments.map((item) => [item.registration_id, item.table_id]));
    useData.setState((state) => ({
      registrations: state.registrations.map((registration) => assignments.has(registration.id)
        ? { ...registration, tableId: assignments.get(registration.id) }
        : registration),
    }));
    result.assignments.length ? toast.success(`Seated ${result.assignments.length} guest${result.assignments.length > 1 ? 's' : ''}`, 'VIPs first, colleagues kept together.') : toast.info(unseated.length ? 'No free seats left' : 'Everyone already has a seat');
  };
  const onClear = async () => {
    if (!(await confirm({ title: 'Clear the seating plan?', message: 'Every guest is unseated. Tables stay where they are.', confirmLabel: 'Clear seats', tone: 'danger' }))) return;
    const count = await clearSeatAssignmentsRemote(eventId!);
    if (count === null || count === false) { toast.error('Could not clear seating', 'The database did not confirm the change.'); return; }
    clearSeating(eventId!, me.id); toast.success('Seating cleared');
  };
  const onAdd = async (shape: SeatTable['shape']) => {
    const n = tables.length;
    const saved = await saveSeatTableRemote({ eventId: eventId!, name: `Table ${n + 1}`, shape, seats: shape === 'long' ? 12 : 8, x: 15 + ((n * 23) % 72), y: 22 + Math.floor(n / 4) * 26 > 85 ? 50 : 22 + Math.floor(n / 4) * 26 });
    if (!saved) { toast.error('Could not add table', 'The database did not confirm the change.'); return; }
    useData.setState((state) => ({ tables: [...state.tables, saved] }));
    setSelected(saved.id);
  };
  const onDelete = async (t: SeatTable) => {
    const n = at(t).length;
    if (!(await confirm({ title: `Delete ${t.name}?`, message: n ? `${n} guest${n > 1 ? 's' : ''} will be unseated.` : 'This table is empty.', confirmLabel: 'Delete table', tone: 'danger' }))) return;
    if (await deleteSeatTableRemote(eventId!, t.id) !== true) { toast.error('Could not delete table', 'The database did not confirm the deletion.'); return; }
    deleteTable(t.id); setSelected(null); toast.success(`${t.name} deleted`);
  };

  // drag tables around the floor (pointer events — mouse, pen and touch)
  const moveRef = useRef<{ id: string; moved: boolean } | null>(null);
  const onTablePointerDown = (e: RPointerEvent, t: SeatTable) => {
    if (e.button !== 0) return;
    moveRef.current = { id: t.id, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onTablePointerMove = (e: RPointerEvent) => {
    const m = moveRef.current; const box = floor.current?.getBoundingClientRect();
    if (!m || !box || !(e.buttons & 1)) return;
    m.moved = true;
    const x = Math.max(6, Math.min(94, ((e.clientX - box.left) / box.width) * 100));
    const y = Math.max(9, Math.min(91, ((e.clientY - box.top) / box.height) * 100));
    updateTable(m.id, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  };
  const onTablePointerUp = (t: SeatTable) => {
    const m = moveRef.current;
    moveRef.current = null;
    if (m?.moved) void persistTable(t.id);
    else if (m) setSelected((s) => (s === t.id ? null : t.id));
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader eyebrow="Guests" title="Seating plan" description="Drag guests onto tables, arrange the room, or let auto-seat do the first pass. Guests see their table on their pass."
        actions={<div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<Eraser className="h-4 w-4" />} onClick={onClear} disabled={!event || confirmed.every((r) => !r.tableId)}>Clear</Button>
          <Button variant="lime" icon={<Wand2 className="h-4 w-4" />} onClick={onAuto} disabled={!event}>Auto-seat</Button>
        </div>} />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <EventSelect events={mine} value={eventId ?? ''} onChange={(v) => { setSp({ event: v }); setSelected(null); }} />
        {event && <p className="text-sm text-muted"><strong className="text-ink">{confirmed.length - unseated.length}</strong> of {confirmed.length} confirmed guests seated · <strong className="text-ink">{tables.length}</strong> tables · {capacity} seats</p>}
      </div>
      {loadError && <p role="alert" className="mb-4 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">Seating data could not be loaded from the database. Displayed assignments may be stale.</p>}

      {!event ? <EmptyState icon={Armchair} title="No events yet" message="Create an event to plan its seating." /> : (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          {/* guest list */}
          <aside className="flex max-h-[680px] flex-col rounded-[22px] border border-ink/10 bg-surface/80 p-4" aria-labelledby="unseated-h"
            onDragOver={(e) => { if (dragReg) e.preventDefault(); }}             onDrop={(e) => { e.preventDefault(); if (dragReg) void seat(dragReg, null); setDragReg(null); }}>
            <h2 id="unseated-h" className="flex items-center gap-2 font-extrabold text-ink"><Users className="h-4 w-4 text-gold dark:text-champagne" aria-hidden />Unseated <span className="text-sm font-semibold text-muted">{unseated.length}</span></h2>
            <label className="relative mt-3">
              <span className="sr-only">Search unseated guests</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="input h-10 w-full pl-9" />
            </label>
            <ul className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filtered.length === 0 && <li className="py-8 text-center text-sm text-muted">{confirmed.length ? (unseated.length ? 'No matches.' : 'Everyone has a seat 🎉') : 'No confirmed guests yet.'}</li>}
              {filtered.map((r) => (
                <li key={r.id} draggable onDragStart={(e) => { setDragReg(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.id); }} onDragEnd={() => { setDragReg(null); setOverTable(null); }}
                  className={cn('group relative flex cursor-grab items-center gap-2 rounded-xl border border-ink/10 bg-bg/40 p-2 transition hover:border-champagne/40 active:cursor-grabbing', dragReg === r.id && 'opacity-40')}>
                  <GripVertical className="h-4 w-4 shrink-0 text-muted/60" aria-hidden />
                  <Avatar name={name(r)} size={28} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-ink">{name(r)}{r.tier === 'vip' && <span className="ml-1.5 text-[0.62rem] font-extrabold text-gold-ink dark:text-champagne">VIP</span>}</span><span className="block truncate text-[0.72rem] text-muted">{org(r)}</span></span>
                  <label className="shrink-0">
                    <span className="sr-only">Seat {name(r)} at</span>
                    <select className="h-8 max-w-[92px] rounded-lg border border-ink/15 bg-bg px-1.5 text-xs font-semibold text-ink transition hover:border-champagne/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-champagne/50 dark:[color-scheme:dark]" value="" onChange={(e) => e.target.value && void seat(r.id, e.target.value)}>
                      <option value="">Seat…</option>
                      {tables.map((t) => <option key={t.id} value={t.id} disabled={at(t).length >= t.seats}>{t.name} ({at(t).length}/{t.seats})</option>)}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-ink/10 pt-3 text-[0.72rem] text-muted">Only confirmed RSVPs appear. Drop a seated guest back here to unseat them.</p>
          </aside>

          {/* floor */}
          <div className="relative">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => onAdd('round')}>Round table</Button>
              <Button size="sm" variant="secondary" icon={<LayoutGrid className="h-4 w-4" />} onClick={() => onAdd('long')}>Long table</Button>
              <span className="ml-auto hidden text-xs text-muted sm:block">Drag a table to move it · click to edit</span>
            </div>
            <div ref={floor} className="relative aspect-[4/3] w-full touch-none select-none overflow-hidden rounded-[22px] border border-ink/10 bg-[radial-gradient(ellipse_at_50%_0%,rgb(var(--c-champagne)/0.10),transparent_60%),linear-gradient(rgb(var(--c-ink)/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--c-ink)/0.035)_1px,transparent_1px)] bg-[length:100%_100%,28px_28px,28px_28px] bg-surface/60 md:aspect-[16/10]"
              role="application" aria-label={`Floor plan for ${event.title}`}>
              <div aria-hidden className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-champagne/30 bg-champagne/10 px-5 py-1 text-[0.65rem] font-bold uppercase tracking-[0.25em] text-gold-ink dark:text-champagne">Stage</div>
              {tables.length === 0 && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center"><Armchair className="h-10 w-10 text-gold dark:text-champagne" aria-hidden /><p className="font-bold text-ink">No tables yet</p><p className="max-w-xs text-sm text-muted">Add round or long tables, then drag guests onto them.</p></div>}
              {tables.map((t) => {
                const guests = at(t); const full = guests.length >= t.seats; const isOver = overTable === t.id; const isSel = selected === t.id;
                const long = t.shape === 'long';
                return (
                  <motion.div key={t.id} layout={!reduced && !moveRef.current} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${t.x}%`, top: `${t.y}%` }}
                    onDragOver={(e) => { if (dragReg) { e.preventDefault(); setOverTable(t.id); } }} onDragLeave={() => setOverTable((o) => (o === t.id ? null : o))}
                    onDrop={(e) => { e.preventDefault(); if (dragReg) void seat(dragReg, t.id); setDragReg(null); setOverTable(null); }}>
                    <button type="button" aria-label={`${t.name}: ${guests.length} of ${t.seats} seats taken. Press to edit.`} aria-pressed={isSel}
                      onPointerDown={(e) => onTablePointerDown(e, t)} onPointerMove={onTablePointerMove} onPointerUp={() => onTablePointerUp(t)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(isSel ? null : t.id); } }}
                      className={cn('relative flex cursor-move flex-col items-center justify-center border-2 text-center shadow-[0_14px_30px_-16px_rgb(0_0_0/0.6)] transition-[background,border,transform] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-champagne/40',
                        long ? 'h-14 w-36 rounded-xl sm:h-16 sm:w-44' : 'h-[68px] w-[68px] rounded-full sm:h-20 sm:w-20',
                        isOver ? (full ? 'scale-105 border-danger bg-danger/20' : 'scale-110 border-champagne bg-champagne/30') : isSel ? 'border-champagne bg-ivory text-forest ring-4 ring-champagne/30' : full ? 'border-sage bg-sage/80 text-forest' : 'border-forest/25 bg-white text-forest dark:border-ivory/40 dark:bg-ivory/85')}>
                      <span className="max-w-[90%] truncate text-[0.66rem] font-extrabold uppercase tracking-wide">{t.name}</span>
                      <span className="font-display text-base leading-none">{guests.length}<span className="text-xs opacity-60">/{t.seats}</span></span>
                    </button>
                    {!long && <Seats n={Math.min(t.seats, 14)} filled={Math.round((guests.length / t.seats) * Math.min(t.seats, 14))} />}
                  </motion.div>
                );
              })}
            </div>

            {/* table inspector */}
            {sel && (
              <motion.div initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-[22px] border border-champagne/30 bg-surface/90 p-5 backdrop-blur" role="region" aria-label={`${sel.name} details`}>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex-1"><span className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Name</span>
                    <input className="input mt-1 h-10 w-full" value={sel.name} onChange={(e) => updateTable(sel.id, { name: e.target.value.slice(0, 32) || 'Table' })} onBlur={() => { void persistTable(sel.id); }} /></label>
                  <label className="w-28"><span className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Seats</span>
                    <input className="input mt-1 h-10 w-full" type="number" min={Math.max(1, at(sel).length)} max={30} value={sel.seats} onChange={(e) => updateTable(sel.id, { seats: Math.max(at(sel).length, Number(e.target.value) || 1) })} onBlur={() => { void persistTable(sel.id); }} /></label>
                  <label className="w-32"><span className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Shape</span>
                    <select className="input mt-1 h-10 w-full" value={sel.shape} onChange={(e) => { updateTable(sel.id, { shape: e.target.value as SeatTable['shape'] }); void persistTable(sel.id); }}><option value="round">Round</option><option value="long">Long</option></select></label>
                  <Button size="sm" variant="secondary" icon={<Trash2 className="h-4 w-4" />} onClick={() => onDelete(sel)}>Delete</Button>
                  <button type="button" onClick={() => setSelected(null)} className="flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-ink/5 hover:text-ink" aria-label="Close table details"><X className="h-4 w-4" /></button>
                </div>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {at(sel).length === 0 && <li className="text-sm text-muted">Nobody here yet — drag guests in, or use “Seat…” in the list.</li>}
                  {at(sel).map((r) => (
                    <li key={r.id} draggable onDragStart={(e) => { setDragReg(r.id); e.dataTransfer.setData('text/plain', r.id); }} onDragEnd={() => setDragReg(null)}
                      className="flex cursor-grab items-center gap-2 rounded-full border border-ink/10 bg-bg/40 py-1 pl-1 pr-1.5 text-sm">
                      <Avatar name={name(r)} size={24} /><span className="font-semibold text-ink">{name(r)}</span>
                      <button type="button" onClick={() => { void seat(r.id, null); }} className="flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger" aria-label={`Unseat ${name(r)}`}><X className="h-3.5 w-3.5" /></button>
                    </li>
                  ))}
                </ul>
              </motion.div>
            )}
            {!sel && confirmed.length > 0 && unseated.length > 0 && tables.length > 0 && (
              <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Sparkles className="h-4 w-4 text-gold dark:text-champagne" aria-hidden />{unseated.length} guest{unseated.length > 1 ? 's' : ''} still need a seat{capacity < confirmed.length ? ` — and you’re ${confirmed.length - capacity} seats short` : ''}.</p>
            )}
            {confirmed.length === 0 && <p className="mt-3 text-sm text-muted">Guests appear here once they confirm. <Link className="font-semibold text-ink underline decoration-champagne/60 underline-offset-4" to={`/organizer/invitations?event=${eventId}`}>Manage invitations</Link></p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Seats({ n, filled }: { n: number; filled: number }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {Array.from({ length: n }, (_, k) => {
        const a = (k / n) * Math.PI * 2 - Math.PI / 2;
        return <span key={k} className={cn('absolute left-1/2 top-1/2 h-2.5 w-2.5 rounded-full border border-bg/50', k < filled ? 'bg-sage' : 'bg-ink/25')} style={{ transform: `translate(calc(-50% + ${Math.cos(a) * 46}px), calc(-50% + ${Math.sin(a) * 46}px))` }} />;
      })}
    </span>
  );
}
