import { useMemo } from 'react';
import { EVENT_CATEGORIES, type CampusEvent, type EventCategory } from '@/types';
import { useData } from '@/store/data';
import { eventStats, isUpcoming, sortByDate } from '@/lib/selectors';
import { computeKpis, ledger, tierMix } from '@/lib/studio';
import { todayYMD } from '@/lib/utils';

/**
 * Everything the landing shows, derived from the live (local) store — no invented numbers.
 * Selectors return store slices only (Zustand 5: never build objects inside a selector).
 */
export function useLandingData() {
  const events = useData((s) => s.events);
  const regs = useData((s) => s.registrations);
  const venues = useData((s) => s.venues);
  const sessions = useData((s) => s.sessions);
  const expenses = useData((s) => s.expenses);
  const evaluationForms = useData((s) => s.evaluationForms);
  const evaluationResponses = useData((s) => s.evaluationResponses);
  const users = useData((s) => s.users);

  return useMemo(() => {
    const published = events.filter((e) => e.status === 'published');
    const upcoming = published.filter(isUpcoming).sort(sortByDate);
    const spotlight: CampusEvent | undefined = upcoming[0];
    const today = todayYMD();
    const venueName = (id?: string) => venues.find((v) => v.id === id)?.name;

    const approved = regs.filter((r) => r.status === 'approved').length;
    const attended = regs.filter((r) => r.checkedInAt).length;
    const stats = {
      events: events.filter((e) => e.status !== 'draft').length,
      guests: regs.length,
      rate: approved ? Math.round((attended / approved) * 100) : 0,
      formats: new Set(published.map((e) => e.category)).size,
    };

    const spot = spotlight ? (() => {
      const st = eventStats({ registrations: regs }, spotlight);
      const eRegs = regs.filter((r) => r.eventId === spotlight.id);
      const sess = sessions.filter((x) => x.eventId === spotlight.id && x.date === spotlight.date).sort((a, b) => a.startTime.localeCompare(b.startTime));
      const led = ledger({ expenses }, [spotlight]);
      const kpis = computeKpis({ registrations: regs, expenses, evaluationResponses, evaluationForms, users }, published);
      const pass = eRegs.find((r) => r.tier === 'vip' && r.status === 'approved') ?? eRegs.find((r) => r.status === 'approved');
      return {
        event: spotlight, stats: st, isToday: spotlight.date === today, venue: venueName(spotlight.venueId),
        tiers: tierMix(eRegs), sessions: sess, tracks: [...new Set(sess.map((x) => x.track))],
        ledger: led, satisfaction: kpis.satisfaction, responses: kpis.responses, pass,
        passUser: pass ? users.find((u) => u.id === pass.userId) : undefined,
      };
    })() : null;

    const formats = EVENT_CATEGORIES.map((c: EventCategory) => {
      const all = published.filter((e) => e.category === c);
      const next = upcoming.filter((e) => e.category === c);
      const guests = regs.filter((r) => all.some((e) => e.id === r.eventId)).length;
      return { category: c, count: all.length, upcoming: next.length, next: next[0], guests };
    });

    return { upcoming, spotlight, stats, spot, formats, venueName };
  }, [events, regs, venues, sessions, expenses, evaluationForms, evaluationResponses, users]);
}

export type LandingData = ReturnType<typeof useLandingData>;
