/**
 * Live staff data: local workspace first (so pages render immediately and work offline), then
 * replace with API records when available. Used by applications, attendance, scanner and schedule.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CampusEvent, Registration, Reservation, Session, User, Venue } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { loadMyEvents, loadRegistrations, loadSessions, loadVenues, type RegistrationSnapshot } from '@/lib/staffApi';

const EMPTY: RegistrationSnapshot = { registrations: [], users: [] };

/** `eventId === 'all'` merges every scoped event; `eventIds` defines that scope. */
export function useStaffRegistrations(eventId: string | 'all', eventIds: string[] = []) {
  const localRegs = useData((s) => s.registrations);
  const localUsers = useData((s) => s.users);
  const [remote, setRemote] = useState<RegistrationSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  const local = useMemo(() => {
    const ids = eventId === 'all' ? new Set(eventIds) : new Set([eventId]);
    const registrations = localRegs.filter((r) => ids.has(r.eventId));
    const used = new Set(registrations.map((r) => r.userId));
    return { registrations, users: localUsers.filter((u) => used.has(u.id)) };
  }, [localRegs, localUsers, eventId, eventIds]);

  const idsKey = eventIds.join('|');
  useEffect(() => {
    let alive = true;
    setRemote(null);
    setLoading(true);
    const ids = eventId === 'all' ? eventIds : [eventId];
    const work = ids.length ? Promise.all(ids.map((id) => loadRegistrations(id))) : Promise.resolve([EMPTY]);
    void work.then((snapshots) => {
      if (!alive || snapshots.some((s) => s === null)) return;
      const merged = (snapshots as RegistrationSnapshot[]).reduce<RegistrationSnapshot>((acc, s) => ({
        registrations: [...acc.registrations, ...s.registrations],
        users: [...acc.users, ...s.users],
      }), EMPTY);
      setRemote({
        registrations: [...new Map(merged.registrations.map((r) => [r.id, r])).values()],
        users: [...new Map(merged.users.map((u) => [u.id, u])).values()],
      });
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, idsKey, tick]);

  return { ...(remote ?? local), loading, refresh: () => setTick((n) => n + 1) };
}

export function useStaffEvents(): CampusEvent[] {
  const me = useCurrentUser();
  const local = useData((s) => s.events);
  const [remote, setRemote] = useState<CampusEvent[] | null>(null);

  useEffect(() => {
    let alive = true;
    void loadMyEvents().then((events) => { if (alive && events) setRemote(events); });
    return () => { alive = false; };
  }, []);

  const scoped = (list: CampusEvent[]) => me?.role === 'admin' ? list : list.filter((e) => e.organizerId === me?.id);
  return remote ? scoped(remote) : scoped(local);
}

export function useStaffVenues(): { venues: Venue[]; reservations: Reservation[] } {
  const localVenues = useData((s) => s.venues);
  const localReservations = useData((s) => s.reservations);
  const [remote, setRemote] = useState<{ venues: Venue[]; reservations: Reservation[] } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadVenues().then((data) => { if (alive && data) setRemote(data); });
    return () => { alive = false; };
  }, []);

  return remote ?? { venues: localVenues, reservations: localReservations };
}

export function useStaffSessions(eventId: string): { sessions: Session[]; loading: boolean } {
  const local = useData((s) => s.sessions);
  const [remote, setRemote] = useState<Session[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    setRemote(null);
    setLoading(true);
    void loadSessions(eventId).then((sessions) => {
      if (alive && sessions) setRemote(sessions);
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [eventId]);

  return { sessions: remote ?? local.filter((s) => s.eventId === eventId), loading };
}
