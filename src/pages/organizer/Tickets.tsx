import { useMemo, useState } from 'react';
import { Ticket, Download, ScanLine, Eye } from 'lucide-react';
import type { Registration } from '@/types';
import { useData } from '@/store/data';
import { useMyEvents, useEventParam } from '@/hooks/useMyEvents';
import { PageHeader, EmptyState, Card, Avatar } from '@/components/ui/Misc';
import { Button, ButtonLink } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/Field';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { QR, ticketPayload } from '@/components/ui/QR';
import { EventPicker } from '@/components/event/EventPicker';
import { TicketModal } from '@/components/event/TicketModal';
import { downloadTicketPDF } from '@/lib/pdf';
import { fmtDate, sleep, timeRange } from '@/lib/utils';
import { toast } from '@/store/toast';
import { useStaffRegistrations } from '@/hooks/useStaffData';

export default function Tickets() {
  const mine = useMyEvents();
  const [eventId, setEventId] = useEventParam(mine[0]?.id, false, mine);
  const { registrations, users, loading, error } = useStaffRegistrations(eventId ?? 'all', eventId ? [eventId] : mine.map((event) => event.id));
  const venues = useData((state) => state.venues);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Registration | null>(null);
  const [busy, setBusy] = useState(false);
  const event = mine.find((e) => e.id === eventId);
  const venue = venues.find((v) => v.id === event?.venueId);
  const tickets = useMemo(() => registrations.filter((r) => r.eventId === eventId && r.status === 'approved').filter((r) => { const u = users.find((x) => x.id === r.userId); const t = q.toLowerCase(); return !t || u?.name.toLowerCase().includes(t) || r.ticketCode.toLowerCase().includes(t); }), [registrations, eventId, users, q]);

  const dlAll = async () => {
    if (!event) return;
    setBusy(true);
    for (const r of tickets.slice(0, 10)) {
      const u = users.find((x) => x.id === r.userId)!;
      await downloadTicketPDF({ participant: u.name, studentId: u.studentId, eventTitle: event.title, date: fmtDate(event.date, 'EEE, MMM d, yyyy'), time: timeRange(event.startTime, event.endTime), venue: venue?.name ?? '', code: r.ticketCode, payload: ticketPayload(r.id, r.ticketCode), status: r.status });
      await sleep(250);
    }
    setBusy(false);
    toast.success('Tickets downloaded', tickets.length > 10 ? 'First 10 tickets saved (demo limit to avoid flooding downloads).' : `${tickets.length} ticket PDF(s) saved.`);
  };

  if (!mine.length || !event) return <div><PageHeader title="Digital passes" /><Card><EmptyState icon={Ticket} title="No events yet" action={<ButtonLink to="/organizer/events/new">Create event</ButtonLink>} /></Card></div>;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Participants" title="Digital passes" description="Each approved registration automatically gets a unique QR ticket. Codes are demo identifiers, not cryptographically secure."
        actions={<><ButtonLink to={`/organizer/scanner?event=${event.id}`} variant="secondary" icon={<ScanLine className="h-4 w-4" />}>Scanner</ButtonLink><Button icon={<Download className="h-4 w-4" />} loading={busy} disabled={!tickets.length} onClick={dlAll}>Download PDFs</Button></>} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <EventPicker events={mine} value={eventId} onChange={setEventId} />
        <SearchInput value={q} onChange={setQ} placeholder="Search participant or code" className="sm:max-w-xs" />
        <p className="text-sm text-muted sm:ml-auto sm:self-center">{tickets.length} issued · {tickets.filter((t) => t.checkedInAt).length} used</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">Pass records could not be refreshed from the database. Showing any previously loaded records.</p>}
      {loading && <p className="text-sm text-muted" role="status">Refreshing pass records…</p>}
      {tickets.length ? (
        <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {tickets.map((r) => { const u = users.find((x) => x.id === r.userId); return (
            <article key={r.id} className="card-flat relative flex gap-4 overflow-hidden p-4">
              <div className="rounded-xl bg-white p-2 text-forest"><QR value={ticketPayload(r.id, r.ticketCode)} size={84} fg="#1F2526" bg="#ffffff" label={`QR ticket for ${u?.name}`} /></div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2"><Avatar name={u?.name ?? '?'} src={u?.avatar} size={24} /><p className="truncate text-sm font-semibold">{u?.name}</p></div>
                <p className="mt-1 font-mono text-xs tracking-wider text-muted">{r.ticketCode}</p>
                <div className="mt-2 flex flex-wrap gap-1">{r.checkedInAt ? <Badge tone="success" dot>Checked in</Badge> : <StatusBadge status="approved" />}{r.manual && <Badge tone="champagne">Walk-in</Badge>}</div>
                <Button variant="ghost" size="sm" className="mt-auto self-start" icon={<Eye className="h-4 w-4" />} onClick={() => setOpen(r)}>View</Button>
              </div>
            </article>); })}
        </div>
      ) : <Card><EmptyState icon={Ticket} title="No tickets issued yet" message="Tickets are generated when registrations are approved." action={<ButtonLink to={`/organizer/attendees?event=${event.id}&status=pending`}>Review registrations</ButtonLink>} /></Card>}
      <TicketModal reg={open} onClose={() => setOpen(null)} />
    </div>
  );
}
