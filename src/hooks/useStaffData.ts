/**
 * Live staff data: local workspace first (so pages render immediately and work offline), then
 * replace with API records when available. Used by applications, attendance, scanner and schedule.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CampusEvent, EvaluationResponse, Registration, Reservation, Session, User, Venue } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { loadEvaluations, loadExpenses, loadMyEvents, loadRegistrations, loadSessions, loadVenues, type RegistrationSnapshot } from '@/lib/staffApi';
import {
  loadAdminAnnouncements, loadAdminAudit, loadAdminPlatform, loadAdminReports, loadAdminTemplates,
  loadAdminTickets, loadAdminUsers,
} from '@/lib/adminApi';

const EMPTY: RegistrationSnapshot = { registrations: [], users: [] };

/** `eventId === 'all'` merges every scoped event; `eventIds` defines that scope. */
export function useStaffRegistrations(eventId: string | 'all', eventIds: string[] = []) {
  const localRegs = useData((s) => s.registrations);
  const localUsers = useData((s) => s.users);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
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
    setLoading(true);
    const ids = eventId === 'all' ? eventIds : [eventId];
    const work = ids.length ? Promise.all(ids.map((id) => loadRegistrations(id))) : Promise.resolve([EMPTY]);
    void work.then((snapshots) => {
      if (!alive) return;
      setLoadError(snapshots.some((snapshot) => snapshot === null));
      // One event failing must not discard the registrations we did load.
      const good = snapshots.filter((s): s is RegistrationSnapshot => s !== null);
      if (!good.length) return;
      const merged = good.reduce<RegistrationSnapshot>((acc, s) => ({
        registrations: [...acc.registrations, ...s.registrations],
        users: [...acc.users, ...s.users],
      }), EMPTY);
      const snapshot = {
        registrations: [...new Map(merged.registrations.map((r) => [r.id, r])).values()],
        users: [...new Map(merged.users.map((u) => [u.id, u])).values()],
      };
      const scope = new Set(ids.filter((_, index) => snapshots[index] !== null));
      useData.setState((state) => ({
        registrations: [...state.registrations.filter((registration) => !scope.has(registration.eventId)), ...snapshot.registrations],
        users: [...new Map([...state.users, ...snapshot.users].map((user) => [user.id, user])).values()],
      }));
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, idsKey, tick]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { ...local, loading, error: loadError, refresh };
}

export function useStaffEvents(): CampusEvent[] {
  const me = useCurrentUser();
  const local = useData((s) => s.events);

  useEffect(() => {
    let alive = true;
    void loadMyEvents().then((events) => {
      if (alive && events) useData.setState({ events });
    });
    return () => { alive = false; };
  }, []);

  const scoped = (list: CampusEvent[]) => me?.role === 'admin' ? list : list.filter((e) => e.organizerId === me?.id);
  return scoped(local);
}

export function useStaffVenues(): { venues: Venue[]; reservations: Reservation[] } {
  const localVenues = useData((s) => s.venues);
  const localReservations = useData((s) => s.reservations);

  useEffect(() => {
    let alive = true;
    void loadVenues().then((data) => {
      if (alive && data) useData.setState({ venues: data.venues, reservations: data.reservations });
    });
    return () => { alive = false; };
  }, []);

  return { venues: localVenues, reservations: localReservations };
}

export function useStaffSessions(eventId: string): { sessions: Session[]; loading: boolean } {
  const local = useData((s) => s.sessions);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    setLoading(true);
    void loadSessions(eventId).then((sessions) => {
      if (alive && sessions) {
        useData.setState((state) => ({
          sessions: [...state.sessions.filter((session) => session.eventId !== eventId), ...sessions],
        }));
      }
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [eventId]);

  return { sessions: local.filter((s) => s.eventId === eventId), loading };
}

export function useStaffSessionsForEvents(eventIds: string[]) {
  const local = useData((state) => state.sessions);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const idsKey = [...new Set(eventIds)].sort().join('|');

  useEffect(() => {
    const ids = idsKey ? idsKey.split('|') : [];
    if (!ids.length) return;
    let alive = true;
    setLoading(true);
    void Promise.all(ids.map((id) => loadSessions(id))).then((results) => {
      if (!alive) return;
      setError(results.some((result) => result === null));
      const loaded = results.flatMap((result) => result ?? []);
      const success = new Set(ids.filter((_, index) => results[index] !== null));
      useData.setState((state) => ({
        sessions: [...state.sessions.filter((session) => !success.has(session.eventId)), ...loaded],
      }));
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [idsKey]);

  const ids = new Set(idsKey ? idsKey.split('|') : []);
  return { sessions: local.filter((session) => ids.has(session.eventId)), loading, error };
}

export function useStaffExpenses(eventIds: string[]) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const idsKey = [...new Set(eventIds)].sort().join('|');

  useEffect(() => {
    const ids = idsKey ? idsKey.split('|') : [];
    if (!ids.length) return;
    let alive = true;
    setLoading(true);
    void Promise.all(ids.map((id) => loadExpenses(id))).then((results) => {
      if (!alive) return;
      setError(results.some((result) => result === null));
      const loaded = results.flatMap((result) => result ?? []);
      const success = new Set(ids.filter((_, index) => results[index] !== null));
      useData.setState((state) => ({
        expenses: [...state.expenses.filter((expense) => !success.has(expense.eventId)), ...loaded],
      }));
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [idsKey]);

  return { loading, error };
}

export function useStaffEvaluations(eventIds: string[]) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const idsKey = [...new Set(eventIds)].sort().join('|');

  useEffect(() => {
    const ids = idsKey ? idsKey.split('|') : [];
    if (!ids.length) return;
    let alive = true;
    setLoading(true);
    void Promise.all(ids.map((id) => loadEvaluations(id))).then((results) => {
      if (!alive) return;
      setError(results.some((result) => result === null));
      const success = new Set(ids.filter((_, index) => results[index] !== null));
      const forms = results.flatMap((result) => result?.forms ?? []);
      const responses: EvaluationResponse[] = results.flatMap((result) => result?.responses ?? []);
      const guests: User[] = results.flatMap((result) => result?.guests ?? []);
      useData.setState((state) => ({
        evaluationForms: [...state.evaluationForms.filter((form) => !success.has(form.eventId)), ...forms],
        evaluationResponses: [...state.evaluationResponses.filter((response) => !success.has(response.eventId)), ...responses],
        users: [...new Map([...state.users, ...guests].map((user) => [user.id, user])).values()],
      }));
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [idsKey]);

  return { loading, error };
}

export function useAdminWorkspaceData(enabled: boolean) {
  const events = useData((state) => state.events);
  const eventIds = useMemo(() => events.map((event) => event.id), [events]);
  const { error: registrationsError } = useStaffRegistrations('all', enabled ? eventIds : []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    void Promise.all([
      loadAdminUsers(),
      loadAdminReports(),
      loadAdminAnnouncements(),
      loadAdminTemplates(),
      loadAdminTickets(),
      loadAdminPlatform(),
      loadAdminAudit(),
    ]).then(([users, reports, announcements, templates, tickets, platform, audit]) => {
      if (!alive) return;
      // `platform` is legitimately null when the singleton row is absent — that
      // is not a load failure. Only real request failures should show the banner.
      setError([users, reports, announcements, templates, tickets, audit].some((value) => value === null));
      useData.setState((state) => {
        return {
          // Keep guest profiles merged in by the registrations loader — the
          // admin users endpoint only returns staff rows.
          ...(users && { users: [...new Map([...state.users.filter((u) => u.role === 'participant'), ...users].map((u) => [u.id, u] as const)).values()] }),
          ...(reports && { reports }),
          ...(announcements && { announcements }),
          ...(templates && { templates }),
          ...(tickets && { tickets }),
          ...(platform && { platform: [platform] }),
          ...(audit && { activities: audit.activities }),
        };
      });
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [enabled]);

  return { loading, error: error || registrationsError };
}
