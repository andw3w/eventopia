/**
 * Central workspace data store (Zustand + localStorage persistence).
 * Every mutation goes through an action here so derived dashboards stay consistent.
 * Nothing here talks to a server — it is a frontend simulation.
 */
import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { buildSeed, type SeedData } from '@/data/seed';
import type {
  Activity, AppNotification, CampusEvent, CertificateTemplate, EvaluationForm, Expense, Invitation, NotificationType,
  OutboxMessage, Registration, Reservation, Session, Task, TeamMember, TicketTier, User, Venue,
} from '@/types';
import { overlaps, ticketCode, uid, todayYMD, fmtDate, timeRange, money } from '@/lib/utils';
import { uniqueSlug } from '@/data/migrate';
import { toV6 } from '@/data/migrateV6';
import { createWorkflowActions, isConfirmed, type WorkflowActions } from './workflow';
import { renderTemplate } from '@/lib/mail';
import { referenceCode } from '@/lib/crypto';
import { isEligibleForCertificate } from '@/lib/selectors';
import { parseEventCategory } from '@/lib/eventCategories';
import { parseTicketPayload } from '@/components/ui/QR';

export type ScanResult =
  | { status: 'success'; registration: Registration; user?: User; event?: CampusEvent }
  | { status: 'duplicate'; registration: Registration; user?: User; event?: CampusEvent }
  | { status: 'wrong-event'; registration: Registration; user?: User; event?: CampusEvent }
  | { status: 'not-approved'; registration: Registration; user?: User; event?: CampusEvent }
  /** Approved but the guest hasn't confirmed their RSVP (or declined). Only confirmed guests get in. */
  | { status: 'not-confirmed'; registration: Registration; user?: User; event?: CampusEvent }
  | { status: 'invalid'; message: string };

export interface RegisterResult { ok: boolean; reason?: string; registration?: Registration }

/** Public application form input (no account, no password — the email identifies the guest). */
export interface ApplicationInput {
  name: string; email: string; company: string; jobTitle?: string; phone?: string;
  tier: TicketTier; needs?: string; note?: string; answers?: Record<string, string>; interests?: User['interests'];
  consent: boolean;
}
export type ApplyResult =
  | { ok: true; reference: string; registration: Registration }
  | { ok: false; code: 'not-found' | 'closed' | 'full' | 'tier-full' | 'duplicate' | 'consent' | 'invite-only'; reason: string; reference?: string };
interface Actions extends WorkflowActions {
  resetWorkspace: () => void;
  // users
  addUser: (u: Omit<User, 'id' | 'joinedAt' | 'lastActiveAt'>, actorId?: string) => User;
  updateUser: (id: string, patch: Partial<User>, actorId?: string) => void;
  deleteUser: (id: string, actorId: string) => void;
  // events
  createEvent: (e: Omit<CampusEvent, 'id' | 'createdAt' | 'updatedAt' | 'slug'> & { id?: string; slug?: string }, actorId: string) => string;
  syncRemoteInvitation: (guest: User, registration: Registration, invitation: Invitation) => void;
  updateEvent: (id: string, patch: Partial<CampusEvent>, actorId: string) => void;
  deleteEvent: (id: string, actorId: string) => void;
  togglePublish: (id: string, actorId: string) => void;
  // registrations
  register: (eventId: string, userId: string, opts?: { tier?: TicketTier; note?: string }) => RegisterResult;
  /** Public application (from /events/:slug/apply). Always lands as `pending` for organizer review. */
  apply: (eventId: string, input: ApplicationInput) => ApplyResult;
  /** Simulated email (kept in the outbox; nothing leaves the browser). */
  sendMail: (m: Omit<OutboxMessage, 'id' | 'createdAt'>) => OutboxMessage;
  bulkDecide: (regIds: string[], status: 'approved' | 'rejected', actorId: string) => number;
  bulkCheckIn: (regIds: string[], actorId: string) => number;
  cancelRegistration: (regId: string, actorId: string) => void;
  decideRegistration: (regId: string, status: 'approved' | 'rejected', actorId: string) => void;
  manualRegister: (eventId: string, input: { userId?: string; name?: string; email?: string; department?: string; tier?: TicketTier }, actorId: string) => RegisterResult;
  // sessions (multi-track schedule)
  saveSession: (x: Omit<Session, 'id' | 'attended'> & { id?: string; attended?: number }, actorId: string) => string;
  deleteSession: (id: string, actorId: string) => void;
  adjustSessionCount: (id: string, delta: number) => void;
  // attendance
  checkIn: (regId: string, method: Registration['checkInMethod'], actorId: string) => ScanResult;
  undoCheckIn: (regId: string, actorId: string) => void;
  scanTicket: (payload: string, eventId: string | null, method: Registration['checkInMethod'], actorId: string) => ScanResult;
  // venues & reservations
  saveVenue: (v: Omit<Venue, 'id'> & { id?: string }, actorId: string) => string;
  deleteVenue: (id: string, actorId: string) => void;
  requestReservation: (r: Omit<Reservation, 'id' | 'createdAt' | 'status'>, actorId: string) => { reservation: Reservation; conflicts: Reservation[] };
  setReservationStatus: (id: string, status: Reservation['status'], actorId: string) => void;
  // budget
  setBudget: (eventId: string, amount: number, actorId: string) => void;
  saveExpense: (x: Omit<Expense, 'id' | 'createdAt'> & { id?: string }, actorId: string) => void;
  deleteExpense: (id: string, actorId: string) => void;
  // tasks
  saveTask: (t: Omit<Task, 'id' | 'createdAt'> & { id?: string }, actorId: string) => void;
  deleteTask: (id: string) => void;
  setTaskStatus: (id: string, status: Task['status'], actorId: string) => void;
  addTeamMember: (m: Omit<TeamMember, 'id'>) => void;
  // evaluations & certificates
  saveForm: (f: Omit<EvaluationForm, 'id' | 'createdAt'> & { id?: string }, actorId: string) => string;
  deleteForm: (id: string) => void;
  setFormPublished: (id: string, published: boolean, actorId: string) => void;
  submitEvaluation: (formId: string, userId: string, answers: Record<string, string | number>) => void;
  saveCertificateTemplate: (t: CertificateTemplate, actorId: string) => void;
  notifyCertificates: (eventId: string, actorId: string) => number;
  // notifications
  notify: (userId: string, type: NotificationType, title: string, message: string, link?: string) => void;
  markRead: (id: string) => void;
  markAllRead: (userId: string) => void;
  deleteNotification: (id: string) => void;
  clearNotifications: (userId: string) => void;
  /** Undo support: puts notifications back (replacing any with the same id), newest first. */
  restoreNotifications: (list: AppNotification[]) => void;
  log: (actorId: string, type: Activity['type'], message: string) => void;
}

export type DataState = SeedData & Actions;

const now = () => new Date().toISOString();
const STORAGE_KEY = 'eventopia:data';
const SCHEMA_VERSION = 7; // v7: empty initial workspace

// Storage wrapper that never throws (quota exceeded, private mode, etc.)
const safeStorage: StateStorage = {
  getItem: (name) => {
    try { return localStorage.getItem(name); } catch { return null; }
  },
  setItem: (name, value) => {
    try { localStorage.setItem(name, value); } catch (err) {
      console.warn('[Eventopia] Could not persist workspace state (storage full?)', err);
      window.dispatchEvent(new CustomEvent('eventopia:storage-full'));
    }
  },
  removeItem: (name) => { try { localStorage.removeItem(name); } catch { /* ignore */ } },
};

const BASE_KEYS = ['users', 'venues', 'events', 'sessions', 'registrations', 'reservations', 'expenses', 'team', 'tasks', 'evaluationForms', 'evaluationResponses', 'certificateTemplates', 'notifications', 'activities'] as const;
const KEYS: (keyof SeedData)[] = [...BASE_KEYS, 'invitations', 'outbox', 'tables', 'reports', 'announcements', 'templates', 'tickets', 'platform'];
const isValidSnapshot = (p: unknown): p is SeedData =>
  !!p && typeof p === 'object' && KEYS.every((k) => Array.isArray((p as Record<string, unknown>)[k]));
const withoutLegacyCredentials = (user: User): User => {
  const { password: _password, passwordHash: _hash, passwordSalt: _salt, passwordIter: _iterations, ...safe } = user;
  return safe;
};

export const useData = create<DataState>()(
  persist(
    (set, get) => {
      const notify = (userId: string, type: NotificationType, title: string, message: string, link?: string) =>
        set((s) => ({ notifications: [{ id: uid('n'), userId, type, title, message, link, createdAt: now(), read: false }, ...s.notifications].slice(0, 400) }));
      const log = (actorId: string, type: Activity['type'], message: string) =>
        set((s) => ({ activities: [{ id: uid('a'), actorId, type, message, createdAt: now() }, ...s.activities].slice(0, 300) }));
      const ev = (id: string) => get().events.find((e) => e.id === id);
      const usr = (id: string) => get().users.find((u) => u.id === id);

      /** The session of an event that is running right now (or the next one today) gets the headcount. */
      const bumpRunningSession = (eventId: string, delta: number) => {
        const today = todayYMD();
        const d = new Date();
        const nowHM = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const list = get().sessions.filter((x) => x.eventId === eventId && x.date === today && x.kind !== 'break').sort((a, b) => a.startTime.localeCompare(b.startTime));
        const target = list.find((x) => x.startTime <= nowHM && x.endTime > nowHM) ?? list.find((x) => x.startTime > nowHM) ?? list[list.length - 1];
        if (target) set((s) => ({ sessions: s.sessions.map((x) => (x.id === target.id ? { ...x, attended: Math.max(0, Math.min(x.capacity, x.attended + delta)) } : x)) }));
      };
      const activeCount = (eventId: string) => get().registrations.filter((r) => r.eventId === eventId && (r.status === 'pending' || r.status === 'approved')).length;
      /** Organizer gets a capacity warning when an event crosses 85% / 100%. */
      const capacityCheck = (eventId: string, before: number) => {
        const e = ev(eventId);
        if (!e || !e.maxParticipants) return;
        const after = activeCount(eventId);
        for (const th of [0.85, 1]) {
          if (before / e.maxParticipants < th && after / e.maxParticipants >= th)
            notify(e.organizerId, 'capacity', th === 1 ? `Sold out: ${e.title}` : `Capacity warning: ${e.title}`, th === 1 ? 'Every seat is taken. New requests are being declined.' : `${e.title} is at ${Math.round((after / e.maxParticipants) * 100)}% of capacity.`, '/organizer/attendees');
        }
      };
      const patchReg = (id: string, patch: Partial<Registration>) =>
        set((s) => ({ registrations: s.registrations.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));

      const doCheckIn = (reg: Registration, method: Registration['checkInMethod'], actorId: string): ScanResult => {
        const event = ev(reg.eventId);
        const user = usr(reg.userId);
        if (reg.status !== 'approved') return { status: reg.rsvp === 'declined' ? 'not-confirmed' : 'not-approved', registration: reg, user, event };
        if (!isConfirmed(reg)) return { status: 'not-confirmed', registration: reg, user, event };
        if (reg.checkedInAt) return { status: 'duplicate', registration: reg, user, event };
        const updated = { ...reg, checkedInAt: now(), checkInMethod: method };
        patchReg(reg.id, { checkedInAt: updated.checkedInAt, checkInMethod: method });
        bumpRunningSession(reg.eventId, 1);
        notify(reg.userId, 'attendance', 'Welcome — you’re checked in', `Enjoy “${event?.title}”. Your pass was scanned at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`, '/guest/access');
        log(actorId, 'attendance', `checked in ${user?.name ?? 'a participant'} to ${event?.title}`);
        return { status: 'success', registration: updated, user, event };
      };

      const sendMail = (m: Omit<OutboxMessage, 'id' | 'createdAt'>) => {
        const msg: OutboxMessage = { ...m, id: uid('mail'), createdAt: now() };
        set((s) => ({ outbox: [msg, ...s.outbox].slice(0, 500) }));
        return msg;
      };
      const activeFor = (eventId: string, userId: string) => get().registrations.find((r) => r.eventId === eventId && r.userId === userId && (r.status === 'pending' || r.status === 'approved'));

      return {
        ...buildSeed(),
        sendMail,
        ...createWorkflowActions({ set: set as never, get: get as never, notify, log, sendMail, activeCount }),

        resetWorkspace: () => set({ ...buildSeed() }),

        // ---------------------------------------------------------- users
        addUser: (u, actorId) => {
          const user: User = { ...u, id: uid('u'), joinedAt: now(), lastActiveAt: now() };
          set((s) => ({ users: [user, ...s.users] }));
          log(actorId ?? user.id, 'user', actorId ? `created account for ${user.name}` : user.role === 'participant' ? `${user.name} applied as a guest` : `${user.name} created an organizer account`);
          return user;
        },
        updateUser: (id, patch, actorId) => {
          set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
          if (actorId && patch.status) log(actorId, 'user', `${patch.status === 'suspended' ? 'suspended' : 'reactivated'} account of ${usr(id)?.name}`);
          else if (actorId && patch.role) log(actorId, 'user', `changed role of ${usr(id)?.name} to ${patch.role}`);
        },
        deleteUser: (id, actorId) => {
          const name = usr(id)?.name;
          set((s) => ({
            users: s.users.filter((u) => u.id !== id),
            registrations: s.registrations.filter((r) => r.userId !== id),
            notifications: s.notifications.filter((n) => n.userId !== id),
          }));
          log(actorId, 'user', `removed account of ${name}`);
        },

        // ---------------------------------------------------------- events
        createEvent: (e, actorId) => {
          const id = e.id ?? uid('e');
          const slug = e.slug || uniqueSlug(e.title, new Set(get().events.map((x) => x.slug)));
          const event: CampusEvent = { ...e, slug, id, createdAt: now(), updatedAt: now() };
          set((s) => ({ events: [event, ...s.events] }));
          // auto-request the venue
          const venue = get().venues.find((v) => v.id === e.venueId);
          if (venue && e.status !== 'cancelled') {
            get().requestReservation({ venueId: e.venueId, eventId: id, requestedBy: actorId, title: e.title, date: e.date, startTime: e.startTime, endTime: e.endTime, attendees: Math.min(e.maxParticipants, venue.capacity) }, actorId);
          }
          log(actorId, 'event', `${e.status === 'published' ? 'published' : 'drafted'} ${e.title}`);
          if (e.status === 'published') {
            get().users.filter((u) => u.role === 'participant' && u.status === 'active').slice(0, 60).forEach((u) =>
              notify(u.id, 'announcement', 'New event at Aurelia House', `${e.title} · ${fmtDate(e.date)} — applications are open.`, `/events/${slug}`));
          }
          return id;
        },
        syncRemoteInvitation: (guest, registration, invitation) => set((s) => ({
          users: [guest, ...s.users.filter((x) => x.id !== guest.id)],
          registrations: [registration, ...s.registrations.filter((x) => x.id !== registration.id)],
          invitations: [invitation, ...s.invitations.filter((x) => x.id !== invitation.id)],
        })),
        updateEvent: (id, patch, actorId) => {
          const before = ev(id);
          if (!before) return;
          set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: now() } : e)) }));
          const after = ev(id)!;
          const affected = get().registrations.filter((r) => r.eventId === id && (r.status === 'approved' || r.status === 'pending'));
          const scheduleChanged = before.date !== after.date || before.startTime !== after.startTime || before.endTime !== after.endTime;
          const venueChanged = before.venueId !== after.venueId;
          if (after.status === 'published') {
            if (scheduleChanged) affected.forEach((r) => notify(r.userId, 'schedule', 'Schedule changed', `${after.title} is now on ${fmtDate(after.date)}, ${timeRange(after.startTime, after.endTime)}.`, '/guest/access'));
            if (venueChanged) {
              const v = get().venues.find((x) => x.id === after.venueId);
              affected.forEach((r) => notify(r.userId, 'venue', 'Venue changed', `${after.title} moved to ${v?.name}.`, '/guest/access'));
            }
          }
          if (patch.status === 'cancelled' && before.status !== 'cancelled') {
            affected.forEach((r) => notify(r.userId, 'announcement', 'Event cancelled', `${after.title} has been cancelled by the organizer.`, '/guest/access'));
          }
          // keep linked reservation in sync
          if (scheduleChanged || venueChanged) {
            set((s) => ({ reservations: s.reservations.map((r) => (r.eventId === id ? { ...r, venueId: after.venueId, date: after.date, startTime: after.startTime, endTime: after.endTime, status: venueChanged ? 'pending' : r.status } : r)) }));
          }
          log(actorId, 'event', `updated ${after.title}${scheduleChanged ? ' (schedule)' : ''}${venueChanged ? ' (venue)' : ''}`);
        },
        deleteEvent: (id, actorId) => {
          const e = ev(id);
          const affected = get().registrations.filter((r) => r.eventId === id && (r.status === 'approved' || r.status === 'pending'));
          affected.forEach((r) => notify(r.userId, 'announcement', 'Event removed', `${e?.title} was removed from Eventopia.`));
          set((s) => ({
            events: s.events.filter((x) => x.id !== id),
            registrations: s.registrations.filter((r) => r.eventId !== id),
            expenses: s.expenses.filter((x) => x.eventId !== id),
            tasks: s.tasks.filter((t) => t.eventId !== id),
            sessions: s.sessions.filter((x) => x.eventId !== id),
            reservations: s.reservations.filter((r) => r.eventId !== id),
            evaluationForms: s.evaluationForms.filter((f) => f.eventId !== id),
            evaluationResponses: s.evaluationResponses.filter((r) => r.eventId !== id),
            certificateTemplates: s.certificateTemplates.filter((t) => t.eventId !== id),
          }));
          log(actorId, 'event', `deleted ${e?.title}`);
        },
        togglePublish: (id, actorId) => {
          const e = ev(id);
          if (!e) return;
          const status = e.status === 'published' ? 'draft' : 'published';
          set((s) => ({ events: s.events.map((x) => (x.id === id ? { ...x, status, updatedAt: now() } : x)) }));
          log(actorId, 'event', `${status === 'published' ? 'published' : 'unpublished'} ${e.title}`);
        },

        // ---------------------------------------------------------- registrations
        register: (eventId, userId, opts = {}) => {
          const e = ev(eventId);
          if (!e) return { ok: false, reason: 'Event not found.' };
          if (e.status !== 'published') return { ok: false, reason: 'This event is not open for registration.' };
          if (e.registrationDeadline < todayYMD()) return { ok: false, reason: 'The registration deadline has passed.' };
          const existing = get().registrations.find((r) => r.eventId === eventId && r.userId === userId && (r.status === 'pending' || r.status === 'approved'));
          if (existing) return { ok: false, reason: 'You are already registered for this event.', registration: existing };
          const taken = activeCount(eventId);
          if (taken >= e.maxParticipants) return { ok: false, reason: 'This event is full.' };
          const tier: TicketTier = opts.tier ?? 'general';
          if (tier === 'vip' && e.vipSeats) {
            const vipTaken = get().registrations.filter((r) => r.eventId === eventId && r.tier === 'vip' && (r.status === 'pending' || r.status === 'approved')).length;
            if (vipTaken >= e.vipSeats) return { ok: false, reason: 'The VIP Champagne Pass is sold out — General tickets are still available.' };
          }
          // Every application is reviewed by the organizer (auto-approval is retired).
          const status = 'pending' as const;
          const reg: Registration = { id: uid('r'), eventId, userId, status, tier, amount: e.prices?.[tier] ?? 0, note: opts.note, registeredAt: now(), ticketCode: ticketCode(), reference: referenceCode(), source: 'public' };
          set((s) => ({ registrations: [reg, ...s.registrations] }));
          const u = usr(userId);
          const tierName = tier === 'vip' ? 'VIP Champagne Pass' : tier === 'speaker' ? 'Speaker pass' : 'General ticket';
          notify(userId, 'registration', 'Application received', `You applied for a ${tierName} for “${e.title}”. The organizer will review it.`, '/guest/access');
          notify(e.organizerId, 'registration', 'New application', `${u?.name} applied for ${e.title} (${tierName}) — needs review.`, '/organizer/attendees');
          capacityCheck(eventId, taken);
          log(userId, 'registration', `registered for ${e.title}`);
          return { ok: true, registration: reg };
        },
        apply: (eventId, input) => {
          const e = ev(eventId);
          if (!e || e.status === 'draft') return { ok: false, code: 'not-found', reason: 'This event could not be found.' };
          if (e.access === 'invite') return { ok: false, code: 'invite-only', reason: 'This event is by invitation only — the organizer invites guests directly.' };
          if (!input.consent) return { ok: false, code: 'consent', reason: 'Please agree to the privacy notice so the organizer can review your application.' };
          if (e.status !== 'published' || e.registrationDeadline < todayYMD()) return { ok: false, code: 'closed', reason: 'Applications for this event are closed.' };
          const email = input.email.trim().toLowerCase();
          // The email is the guest's identity. Reuse an existing guest record; never touch staff accounts.
          let guest = get().users.find((x) => x.role === 'participant' && x.email.toLowerCase() === email);
          const dup = guest && activeFor(eventId, guest.id);
          if (dup) return { ok: false, code: 'duplicate', reason: 'An application with this email is already in for this event.', reference: dup.reference };
          const taken = activeCount(eventId);
          if (taken >= e.maxParticipants) return { ok: false, code: 'full', reason: 'This event is fully booked.' };
          const tier = input.tier;
          if (tier === 'vip' && e.vipSeats) {
            const vipTaken = get().registrations.filter((r) => r.eventId === eventId && r.tier === 'vip' && (r.status === 'pending' || r.status === 'approved')).length;
            if (vipTaken >= e.vipSeats) return { ok: false, code: 'tier-full', reason: 'The VIP Champagne Pass is fully requested — please choose General.' };
          }
          const profile = { name: input.name.trim(), department: input.company.trim(), jobTitle: input.jobTitle?.trim() || undefined, phone: input.phone?.trim() || undefined, interests: input.interests?.length ? input.interests : undefined };
          if (guest) {
            const patch = profile;
            set((s) => ({ users: s.users.map((x) => (x.id === guest!.id ? { ...x, ...patch, lastActiveAt: now() } : x)) }));
          } else {
            guest = get().addUser({ ...profile, email, role: 'participant', status: 'active' });
          }
          const reg: Registration = {
            id: uid('r'), eventId, userId: guest.id, status: 'pending', tier, amount: e.prices?.[tier] ?? 0,
            note: input.note?.trim() || undefined, needs: input.needs?.trim() || undefined, answers: input.answers,
            registeredAt: now(), ticketCode: ticketCode(), reference: referenceCode(), source: 'public', consentAt: now(),
          };
          set((s) => ({ registrations: [reg, ...s.registrations] }));
          const tierName = tier === 'vip' ? 'VIP Champagne Pass' : tier === 'speaker' ? 'Speaker pass' : 'General pass';
          sendMail({ kind: 'application_received', to: email, toName: profile.name, guestId: guest.id, eventId, registrationId: reg.id,
            subject: `We received your application — ${e.title}`,
            body: `Thank you for applying for a ${tierName} to ${e.title} on ${fmtDate(e.date)}. ${e.organizerName} reviews every application personally. Your reference is ${reg.reference}; you can check your status at any time with it and this email address.`,
            link: `/status?ref=${reg.reference}` });
          notify(e.organizerId, 'registration', 'New application', `${profile.name} applied for ${e.title} (${tierName}) — needs review.`, '/organizer/attendees');
          capacityCheck(eventId, taken);
          log(guest.id, 'registration', `applied for ${e.title}`);
          return { ok: true, reference: reg.reference, registration: reg };
        },
        cancelRegistration: (regId, actorId) => {
          const r = get().registrations.find((x) => x.id === regId);
          if (!r) return;
          patchReg(regId, { status: 'cancelled', decidedAt: now(), tableId: undefined });
          const e = ev(r.eventId);
          notify(r.userId, 'registration', 'Registration cancelled', `Your registration for “${e?.title}” was cancelled.`, '/guest/access');
          log(actorId, 'registration', `cancelled a registration for ${e?.title}`);
        },
        decideRegistration: (regId, status, actorId) => {
          const r = get().registrations.find((x) => x.id === regId);
          if (!r || r.status === status) return;
          const e = ev(r.eventId);
          const g = usr(r.userId);
          log(actorId, 'registration', `${status} ${g?.name}’s application for ${e?.title}`);
          if (status === 'approved') {
            // Approval IS the invitation: the guest receives a private, expiring RSVP link.
            patchReg(regId, { status: 'approved', rsvp: 'invited', decidedAt: now() });
            get().issueInvitation(regId, actorId, 'invitation');
            return;
          }
          patchReg(regId, { status, decidedAt: now(), tableId: undefined });
          if (g && e) {
            const { subject, body } = renderTemplate(get().templates, 'decision_rejected', { name: g.name.split(' ')[0], event: e.title, organizer: e.organizerName });
            sendMail({ kind: 'decision_rejected', to: g.email, toName: g.name, guestId: g.id, eventId: e.id, registrationId: r.id, subject, body });
          }
        },
        manualRegister: (eventId, input, actorId) => {
          const e = ev(eventId);
          if (!e) return { ok: false, reason: 'Event not found.' };
          let userId = input.userId;
          if (!userId) {
            const email = (input.email || '').trim().toLowerCase();
            const found = get().users.find((u) => u.email.toLowerCase() === email);
            if (found) userId = found.id;
            // Guest record only — no password, no sign-in.
            else userId = get().addUser({ name: input.name!.trim(), email, role: 'participant', department: input.department || 'Walk-in guest', status: 'active' }, actorId).id;
          }
          const existing = get().registrations.find((r) => r.eventId === eventId && r.userId === userId && (r.status === 'pending' || r.status === 'approved'));
          if (existing) return { ok: false, reason: 'This person is already registered.', registration: existing };
          const taken = activeCount(eventId);
          if (taken >= e.maxParticipants) return { ok: false, reason: 'Event is at full capacity.' };
          const tier: TicketTier = input.tier ?? 'general';
          const reg: Registration = { id: uid('r'), eventId, userId: userId!, status: 'approved', rsvp: 'accepted', tier, amount: e.prices?.[tier] ?? 0, registeredAt: now(), decidedAt: now(), ticketCode: ticketCode(), manual: true, reference: referenceCode(), source: 'manual' };
          set((s) => ({ registrations: [reg, ...s.registrations] }));
          notify(userId!, 'approval', 'Registered by organizer', `You were added to “${e.title}”. Your digital pass is ready.`, '/guest/access');
          capacityCheck(eventId, taken);
          log(actorId, 'registration', `manually registered ${usr(userId!)?.name} for ${e.title}`);
          return { ok: true, registration: reg };
        },

        // ---------------------------------------------------------- attendance
        checkIn: (regId, method, actorId) => {
          const r = get().registrations.find((x) => x.id === regId);
          if (!r) return { status: 'invalid', message: 'Registration not found.' };
          return doCheckIn(r, method, actorId);
        },
        undoCheckIn: (regId, actorId) => {
          const r = get().registrations.find((x) => x.id === regId);
          if (!r?.checkedInAt) return;
          patchReg(regId, { checkedInAt: undefined, checkInMethod: undefined });
          bumpRunningSession(r.eventId, -1);
          log(actorId, 'attendance', `checked out ${usr(r.userId)?.name} from ${ev(r.eventId)?.title}`);
        },
        scanTicket: (payload, eventId, method, actorId) => {
          // Accept a pass URL (phone QR), the legacy "EVENTOPIA|id|code", or a bare code.
          const scanned = parseTicketPayload(payload);
          let reg: Registration | undefined;
          if (scanned.id) reg = get().registrations.find((r) => r.id === scanned.id && r.ticketCode.toUpperCase() === scanned.code);
          else reg = get().registrations.find((r) => r.ticketCode.toUpperCase() === scanned.code);
          if (!reg) return { status: 'invalid', message: 'This QR code is not a recognized Eventopia ticket.' };
          if (eventId && reg.eventId !== eventId) return { status: 'wrong-event', registration: reg, user: usr(reg.userId), event: ev(reg.eventId) };
          return doCheckIn(reg, method, actorId);
        },

        // ---------------------------------------------------------- venues
        saveVenue: (v, actorId) => {
          if (v.id) {
            set((s) => ({
              venues: s.venues.some((x) => x.id === v.id)
                ? s.venues.map((x) => (x.id === v.id ? ({ ...x, ...v } as Venue) : x))
                : [{ ...(v as Venue) }, ...s.venues],
            }));
            log(actorId, 'venue', `updated venue ${v.name}`);
            return v.id;
          } else {
            const id = uid('v');
            set((s) => ({ venues: [{ ...(v as Venue), id }, ...s.venues] }));
            log(actorId, 'venue', `added venue ${v.name}`);
            return id;
          }
        },
        deleteVenue: (id, actorId) => {
          const name = get().venues.find((v) => v.id === id)?.name;
          set((s) => ({ venues: s.venues.filter((v) => v.id !== id), reservations: s.reservations.filter((r) => r.venueId !== id) }));
          log(actorId, 'venue', `removed venue ${name}`);
        },
        requestReservation: (r, actorId) => {
          const conflicts = get().reservations.filter(
            (x) => x.venueId === r.venueId && x.date === r.date && (x.status === 'approved' || x.status === 'pending') && x.eventId !== r.eventId && overlaps(x.startTime, x.endTime, r.startTime, r.endTime),
          );
          const reservation: Reservation = { ...r, id: uid('res'), status: 'pending', createdAt: now(), notes: conflicts.length ? `Conflicts with: ${conflicts.map((c) => c.title).join(', ')}` : r.notes };
          set((s) => ({ reservations: [reservation, ...s.reservations] }));
          const v = get().venues.find((x) => x.id === r.venueId);
          log(actorId, 'venue', `requested ${v?.name} for ${r.title}`);
          get().users.filter((u) => u.role === 'admin').forEach((a) =>
            notify(a.id, conflicts.length ? 'system' : 'venue', conflicts.length ? 'Reservation conflict detected' : 'New reservation request', `${r.title} · ${v?.name} · ${fmtDate(r.date)}${conflicts.length ? ` overlaps ${conflicts.length} booking(s).` : ''}`, '/admin/bookings'));
          return { reservation, conflicts };
        },
        setReservationStatus: (id, status, actorId) => {
          const r = get().reservations.find((x) => x.id === id);
          if (!r) return;
          set((s) => ({ reservations: s.reservations.map((x) => (x.id === id ? { ...x, status } : x)) }));
          const v = get().venues.find((x) => x.id === r.venueId);
          if (r.requestedBy !== actorId) notify(r.requestedBy, 'venue', `Reservation ${status}`, `${v?.name} for “${r.title}” on ${fmtDate(r.date)} was ${status}.`, '/organizer/bookings');
          log(actorId, 'venue', `${status} reservation “${r.title}” at ${v?.name}`);
        },

        // ---------------------------------------------------------- budget
        setBudget: (eventId, amount, actorId) => {
          set((s) => ({ events: s.events.map((e) => (e.id === eventId ? { ...e, budget: amount } : e)) }));
          log(actorId, 'budget', `set the budget of ${ev(eventId)?.title} to ${money(amount)}`);
        },
        saveExpense: (x, actorId) => {
          if (x.id) set((s) => ({ expenses: s.expenses.map((e) => (e.id === x.id ? ({ ...e, ...x } as Expense) : e)) }));
          else set((s) => ({ expenses: [{ ...(x as Expense), id: uid('x'), createdAt: now() }, ...s.expenses] }));
          log(actorId, 'budget', `${x.id ? 'updated' : 'logged'} ${money(x.amount)} for ${x.description}`);
          // budget alert
          const e = ev(x.eventId);
          if (e) {
            const spent = get().expenses.filter((q) => q.eventId === e.id).reduce((a, b) => a + b.amount, 0);
            const before = spent - (x.id ? 0 : x.amount);
            if (e.budget > 0 && spent / e.budget >= 0.85 && (x.id || before / e.budget < 0.85 || spent > e.budget)) notify(e.organizerId, 'budget', spent > e.budget ? 'Over budget' : 'Budget alert: 85% reached', `${e.title} has used ${Math.round((spent / e.budget) * 100)}% of its ${money(e.budget)} budget.`, '/organizer/budget');
          }
        },
        deleteExpense: (id, actorId) => {
          const x = get().expenses.find((e) => e.id === id);
          set((s) => ({ expenses: s.expenses.filter((e) => e.id !== id) }));
          log(actorId, 'budget', `removed expense ${x?.description}`);
        },

        // ---------------------------------------------------------- bulk actions
        bulkDecide: (regIds, status, actorId) => {
          let n = 0;
          regIds.forEach((id) => { const r = get().registrations.find((x) => x.id === id); if (r && r.status === 'pending') { get().decideRegistration(id, status, actorId); n++; } });
          return n;
        },
        bulkCheckIn: (regIds, actorId) => {
          let n = 0;
          regIds.forEach((id) => { const r = get().registrations.find((x) => x.id === id); if (r && r.status === 'approved' && !r.checkedInAt && doCheckIn(r, 'manual', actorId).status === 'success') n++; });
          return n;
        },

        // ---------------------------------------------------------- sessions
        saveSession: (x, actorId) => {
          const id = x.id ?? uid('s');
          if (x.id) set((s) => ({ sessions: s.sessions.map((q) => (q.id === x.id ? ({ ...q, ...x } as Session) : q)) }));
          else set((s) => ({ sessions: [...s.sessions, { ...x, id, attended: x.attended ?? 0 } as Session] }));
          const e = ev(x.eventId);
          log(actorId, 'event', `${x.id ? 'updated' : 'added'} session “${x.title}” to ${e?.title}`);
          if (x.id && e && e.status === 'published') {
            get().registrations.filter((r) => r.eventId === e.id && r.status === 'approved').slice(0, 80).forEach((r) =>
              notify(r.userId, 'schedule', `Schedule update: ${e.title}`, `“${x.title}” is now ${timeRange(x.startTime, x.endTime)} on ${fmtDate(x.date, 'EEE, MMM d')}.`, '/guest/access'));
          }
          return id;
        },
        deleteSession: (id, actorId) => {
          const x = get().sessions.find((q) => q.id === id);
          set((s) => ({ sessions: s.sessions.filter((q) => q.id !== id) }));
          if (x) log(actorId, 'event', `removed session “${x.title}”`);
        },
        adjustSessionCount: (id, delta) => set((s) => ({ sessions: s.sessions.map((q) => (q.id === id ? { ...q, attended: Math.max(0, Math.min(q.capacity, q.attended + delta)) } : q)) })),

        // ---------------------------------------------------------- tasks
        saveTask: (t, actorId) => {
          if (t.id) set((s) => ({ tasks: s.tasks.map((x) => (x.id === t.id ? ({ ...x, ...t } as Task) : x)) }));
          else set((s) => ({ tasks: [{ ...(t as Task), id: uid('t'), createdAt: now() }, ...s.tasks] }));
          log(actorId, 'task', `${t.id ? 'updated' : 'assigned'} task “${t.title}”`);
        },
        deleteTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
        setTaskStatus: (id, status, actorId) => {
          const t = get().tasks.find((x) => x.id === id);
          set((s) => ({ tasks: s.tasks.map((x) => (x.id === id ? { ...x, status } : x)) }));
          if (status === 'completed') log(actorId, 'task', `completed “${t?.title}”`);
        },
        addTeamMember: (m) => set((s) => ({ team: [...s.team, { ...m, id: uid('tm') }] })),

        // ---------------------------------------------------------- evaluations
        saveForm: (f, actorId) => {
          const id = f.id ?? uid('f');
          const wasPublished = !!get().evaluationForms.find((x) => x.id === f.id)?.published;
          if (f.id) set((s) => ({ evaluationForms: s.evaluationForms.map((x) => (x.id === f.id ? ({ ...x, ...f } as EvaluationForm) : x)) }));
          else set((s) => ({ evaluationForms: [{ ...(f as EvaluationForm), id, createdAt: now() }, ...s.evaluationForms] }));
          log(actorId, 'evaluation', `${f.id ? 'updated' : 'created'} evaluation form for ${ev(f.eventId)?.title}`);
          if (f.published && !wasPublished) get().setFormPublished(id, true, actorId);
          return id;
        },
        deleteForm: (id) => set((s) => ({ evaluationForms: s.evaluationForms.filter((f) => f.id !== id), evaluationResponses: s.evaluationResponses.filter((r) => r.formId !== id) })),
        setFormPublished: (id, published, actorId) => {
          const f = get().evaluationForms.find((x) => x.id === id);
          if (!f) return;
          set((s) => ({ evaluationForms: s.evaluationForms.map((x) => (x.id === id ? { ...x, published } : x)) }));
          if (published) {
            const e = ev(f.eventId);
            const done = new Set(get().evaluationResponses.filter((r) => r.formId === id).map((r) => r.userId));
            get().registrations.filter((r) => r.eventId === f.eventId && r.checkedInAt && !done.has(r.userId)).forEach((r) =>
              notify(r.userId, 'evaluation', 'Evaluation open', `Share feedback on “${e?.title}” to unlock your certificate.`, '/guest/access'));
            log(actorId, 'evaluation', `published evaluation for ${e?.title}`);
          }
        },
        submitEvaluation: (formId, userId, answers) => {
          const f = get().evaluationForms.find((x) => x.id === formId);
          if (!f) return;
          if (get().evaluationResponses.some((r) => r.formId === formId && r.userId === userId)) return;
          set((s) => ({ evaluationResponses: [{ id: uid('er'), formId, eventId: f.eventId, userId, answers, submittedAt: now() }, ...s.evaluationResponses] }));
          const e = ev(f.eventId);
          log(userId, 'evaluation', `submitted an evaluation for ${e?.title}`);
          const reg = get().registrations.find((r) => r.eventId === f.eventId && r.userId === userId && r.status === 'approved');
          if (reg && isEligibleForCertificate(get(), reg).eligible) {
            notify(userId, 'certificate', 'Certificate available', `Your certificate for “${e?.title}” is ready to download.`, '/guest/access');
          }
          if (e) notify(e.organizerId, 'evaluation', 'New evaluation response', `${usr(userId)?.name} evaluated ${e.title}.`, '/organizer/evaluations');
        },
        saveCertificateTemplate: (t, actorId) => {
          set((s) => ({ certificateTemplates: [t, ...s.certificateTemplates.filter((x) => x.eventId !== t.eventId)] }));
          log(actorId, 'certificate', `saved certificate template for ${ev(t.eventId)?.title}`);
        },
        notifyCertificates: (eventId, actorId) => {
          const e = ev(eventId);
          const state = get();
          const eligible = state.registrations.filter((r) => r.eventId === eventId && isEligibleForCertificate(state, r).eligible);
          eligible.forEach((r) => notify(r.userId, 'certificate', 'Certificate available', `Your certificate for “${e?.title}” is ready.`, '/guest/access'));
          log(actorId, 'certificate', `released ${eligible.length} certificates for ${e?.title}`);
          return eligible.length;
        },

        // ---------------------------------------------------------- notifications
        notify,
        markRead: (id) => set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
        markAllRead: (userId) => set((s) => ({ notifications: s.notifications.map((n) => (n.userId === userId ? { ...n, read: true } : n)) })),
        deleteNotification: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
        clearNotifications: (userId) => set((s) => ({ notifications: s.notifications.filter((n) => n.userId !== userId) })),
        restoreNotifications: (list) => set((s) => {
          const ids = new Set(list.map((n) => n.id));
          return { notifications: [...list, ...s.notifications.filter((n) => !ids.has(n.id))].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)) };
        }),
        log,
      };
    },
    {
      name: STORAGE_KEY,
      version: SCHEMA_VERSION,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({
        ...Object.fromEntries(KEYS.map((k) => [k, s[k]])),
        users: s.users.map(withoutLegacyCredentials),
      }) as unknown as DataState,
      // Prior versions contain sample records; start clean rather than carrying them into the workspace.
      migrate: () => buildSeed() as unknown as DataState,
      merge: (persisted, current) => {
        if (!isValidSnapshot(persisted)) return current;
        return {
          ...current,
          ...persisted,
          // A stale/unknown category must never crash store creation (that would
          // white-screen every page). Fall back to the first valid category.
          events: persisted.events.map((event) => ({ ...event, category: parseEventCategory(event.category) || 'Conferences & Conventions' })),
          platform: persisted.platform.map((settings) => ({
            ...settings,
            disabledCategories: (settings.disabledCategories ?? []).map((category) => parseEventCategory(category) || 'Conferences & Conventions'),
          })),
          users: persisted.users.map(withoutLegacyCredentials),
        };
      },
    },
  ),
);

export type { AppNotification };
