import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ChevronLeft, Lock } from 'lucide-react';
import type { Role } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { PageHeader, EmptyState } from '@/components/ui/Misc';
import { ButtonLink } from '@/components/ui/Button';
import { EventWizard } from '@/components/event/EventWizard';
import { toast } from '@/store/toast';
import { sleep } from '@/lib/utils';
import { backendRequest, toBackendEvent } from '@/lib/backend';
import { z } from 'zod';

const savedEventSchema = z.object({ id: z.string().uuid(), slug: z.string() });

export default function EventEditor({ role }: { role: Role }) {
  const { id } = useParams();
  const me = useCurrentUser()!;
  const event = useData((s) => s.events.find((e) => e.id === id));
  const { createEvent, updateEvent } = useData();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const base = `/${role}`;

  if (id && !event) return <div className="card"><EmptyState icon={Lock} title="Event not found" message="It may have been deleted." action={<ButtonLink to={`${base}/events`}>Back to events</ButtonLink>} /></div>;
  if (event && event.organizerId !== me.id) {
    return <div className="card"><EmptyState icon={Lock} title="You can only edit your own events" message={`“${event.title}” belongs to ${event.organizerName}. You can still view its details.`} action={<ButtonLink to={`${base}/events/${event.id}`}>View event</ButtonLink>} /></div>;
  }

  return (
    <div>
      <Link to={event ? `${base}/events/${event.id}` : `${base}/events`} className="mb-3 inline-flex min-h-[40px] items-center gap-1 text-sm font-medium text-muted hover:text-ink"><ChevronLeft className="h-4 w-4" />{event ? 'Back to event' : 'Back to events'}</Link>
      <PageHeader eyebrow={event ? 'Edit event' : 'Create event'} title={event ? event.title : <>Compose an evening <span className="italic text-gold dark:text-champagne">worth dressing for</span></>} description={event ? 'Schedule or room changes notify registered guests automatically (simulated).' : 'Three steps — basics, schedule & room, tickets & budget. The card on the right updates as you type.'} />
      <EventWizard
        initial={event}
        organizer={{ id: me.id, name: me.name, email: me.email, authUserId: me.authUserId }}
        submitting={busy}
        onCancel={() => navigate(-1)}
        onSubmit={async (v) => {
          setBusy(true);
          try {
            if (me.authUserId) {
              const payload = JSON.stringify(toBackendEvent(v));
              if (event) {
                await backendRequest(`/api/events/${event.id}`, savedEventSchema, { method: 'PATCH', body: payload });
                updateEvent(event.id, v, me.id);
                toast.success('Changes saved', event.title);
                navigate(`${base}/events/${event.id}`);
              } else {
                const remote = await backendRequest('/api/events', savedEventSchema, { method: 'POST', body: payload });
                const newId = createEvent({ ...v, id: remote.id, slug: remote.slug }, me.id);
                toast.success(v.status === 'draft' ? 'Draft saved' : 'Event published', v.title);
                navigate(`${base}/events/${newId}`);
              }
            } else {
              await sleep(500);
              if (event) {
                updateEvent(event.id, v, me.id);
                toast.success('Changes saved', event.title);
                navigate(`${base}/events/${event.id}`);
              } else {
                const newId = createEvent(v, me.id);
                toast.success(v.status === 'draft' ? 'Draft saved' : 'Event published', v.title);
                navigate(`${base}/events/${newId}`);
              }
            }
          } catch (error) {
            toast.error('Could not save event', error instanceof Error ? error.message : 'Please try again.');
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
