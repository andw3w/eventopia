/**
 * Pure derived calculations. Everything shown on dashboards is computed from
 * the current store state through these helpers, so numbers respond to user actions.
 */
import type { SeedData } from '@/data/seed';
import type { CampusEvent, EventCategory, Registration } from '@/types';
import { EVENT_CATEGORIES, EXPENSE_CATEGORIES } from '@/types';
import { addDaysYMD, parseYMD, timeToMin, todayYMD, toYMD } from '@/lib/utils';
import { format } from 'date-fns';

type S = Pick<SeedData, 'events' | 'registrations' | 'evaluationForms' | 'evaluationResponses' | 'certificateTemplates'>;

export type Phase = 'draft' | 'cancelled' | 'upcoming' | 'live' | 'today' | 'completed';

export function eventPhase(e: CampusEvent, at = new Date()): Phase {
  if (e.status === 'draft') return 'draft';
  if (e.status === 'cancelled') return 'cancelled';
  const t = toYMD(at);
  if (e.date > t) return 'upcoming';
  if (e.date < t) return 'completed';
  const m = at.getHours() * 60 + at.getMinutes();
  if (m >= timeToMin(e.startTime) && m <= timeToMin(e.endTime)) return 'live';
  if (m > timeToMin(e.endTime)) return 'completed';
  return 'today';
}
export const isUpcoming = (e: CampusEvent) => ['upcoming', 'today', 'live'].includes(eventPhase(e));
export const isCompleted = (e: CampusEvent) => eventPhase(e) === 'completed';

export const activeRegs = (regs: Registration[], eventId: string) =>
  regs.filter((r) => r.eventId === eventId && (r.status === 'approved' || r.status === 'pending'));

export function eventStats(s: Pick<SeedData, 'registrations'>, e: CampusEvent) {
  const regs = s.registrations.filter((r) => r.eventId === e.id);
  const approved = regs.filter((r) => r.status === 'approved').length;
  const pending = regs.filter((r) => r.status === 'pending').length;
  const rejected = regs.filter((r) => r.status === 'rejected').length;
  const cancelled = regs.filter((r) => r.status === 'cancelled').length;
  const attended = regs.filter((r) => r.checkedInAt).length;
  const taken = approved + pending;
  /** RSVP funnel (v6): approved = invited + confirmed. */
  const confirmed = regs.filter((r) => r.status === 'approved' && (r.rsvp === undefined || r.rsvp === 'accepted')).length;
  const awaiting = regs.filter((r) => r.status === 'approved' && r.rsvp === 'invited').length;
  const declined = regs.filter((r) => r.rsvp === 'declined').length;
  return {
    total: regs.length, approved, pending, rejected, cancelled, attended, taken, confirmed, awaiting, declined,
    slotsLeft: Math.max(0, e.maxParticipants - taken),
    fill: e.maxParticipants ? taken / e.maxParticipants : 0,
    attendanceRate: approved ? attended / approved : 0,
  };
}

export function registrationOpen(e: CampusEvent, s: Pick<SeedData, 'registrations'>) {
  if (e.status !== 'published') return { open: false, reason: e.status === 'cancelled' ? 'Cancelled' : 'Not published' };
  if (e.registrationDeadline < todayYMD()) return { open: false, reason: 'Registration closed' };
  if (eventStats(s, e).slotsLeft <= 0) return { open: false, reason: 'Fully booked' };
  return { open: true, reason: '' };
}

export function isEligibleForCertificate(s: S, reg: Registration) {
  const tpl = s.certificateTemplates.find((t) => t.eventId === reg.eventId);
  const form = s.evaluationForms.find((f) => f.eventId === reg.eventId && f.published);
  const requireEval = !!form && (tpl ? tpl.requireEvaluation : true);
  const approved = reg.status === 'approved';
  const attended = !!reg.checkedInAt;
  const evaluated = !form || s.evaluationResponses.some((r) => r.formId === form.id && r.userId === reg.userId);
  const eligible = approved && attended && (!requireEval || evaluated);
  return { eligible, approved, attended, evaluated, requireEval, hasForm: !!form };
}

export function pendingEvaluationsFor(s: S, userId: string) {
  return s.registrations
    .filter((r) => r.userId === userId && r.checkedInAt)
    .map((r) => ({ reg: r, form: s.evaluationForms.find((f) => f.eventId === r.eventId && f.published) }))
    .filter((x) => x.form && !s.evaluationResponses.some((er) => er.formId === x.form!.id && er.userId === userId));
}

export function budgetSummary(s: Pick<SeedData, 'expenses'>, e: CampusEvent) {
  const xs = s.expenses.filter((x) => x.eventId === e.id);
  const spent = xs.reduce((a, b) => a + b.amount, 0);
  const estimated = xs.reduce((a, b) => a + b.estimated, 0);
  return { spent, estimated, budget: e.budget, remaining: e.budget - spent, utilization: e.budget ? spent / e.budget : 0, count: xs.length };
}

export function expenseByCategory(s: Pick<SeedData, 'expenses'>, eventIds: string[]) {
  const set = new Set(eventIds);
  return EXPENSE_CATEGORIES.map((c) => {
    const xs = s.expenses.filter((x) => set.has(x.eventId) && x.category === c);
    return { category: c, short: c.split(' ')[0], estimated: xs.reduce((a, b) => a + b.estimated, 0), actual: xs.reduce((a, b) => a + b.amount, 0) };
  });
}

export function categoryDistribution(events: CampusEvent[]) {
  return EVENT_CATEGORIES.map((c: EventCategory) => ({ name: c, value: events.filter((e) => e.category === c).length })).filter((x) => x.value > 0);
}

/** Last N months (including current), counting events, registrations, attendance. */
export function monthlyTrend(s: Pick<SeedData, 'events' | 'registrations'>, months = 6, eventFilter?: (e: CampusEvent) => boolean, offsetYears = 0) {
  const now = new Date();
  const out: { key: string; label: string; events: number; registrations: number; attendance: number }[] = [];
  const evs = eventFilter ? s.events.filter(eventFilter) : s.events;
  const evIds = new Set(evs.map((e) => e.id));
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear() - offsetYears, now.getMonth() - i, 1);
    const key = format(d, 'yyyy-MM');
    out.push({
      key,
      label: format(d, 'MMM'),
      events: evs.filter((e) => e.date.startsWith(key) && e.status !== 'draft').length,
      registrations: s.registrations.filter((r) => evIds.has(r.eventId) && r.registeredAt.slice(0, 7) === key).length,
      attendance: s.registrations.filter((r) => evIds.has(r.eventId) && r.checkedInAt && r.checkedInAt.slice(0, 7) === key).length,
    });
  }
  return out;
}

/** Daily registrations for the last N days — used in sparklines. */
export function dailySeries(isoDates: string[], days = 14) {
  const t = todayYMD();
  const res: { d: string; v: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = addDaysYMD(t, -i);
    res.push({ d: day, v: isoDates.filter((x) => toYMD(new Date(x)) === day).length });
  }
  return res;
}

export function venueUtilization(s: Pick<SeedData, 'events'>, venues: { id: string; name: string; partner?: boolean }[]) {
  return venues.filter((v) => !v.partner).map((v) => {
    const evs = s.events.filter((e) => e.venueId === v.id && e.status !== 'cancelled' && e.status !== 'draft');
    const hours = evs.reduce((a, e) => a + (timeToMin(e.endTime) - timeToMin(e.startTime)) / 60, 0);
    return { name: v.name.replace('Main Building ', '').replace(' Auditorium', ''), events: evs.length, hours: Math.round(hours) };
  }).sort((a, b) => b.hours - a.hours);
}

export function satisfaction(s: Pick<SeedData, 'evaluationForms' | 'evaluationResponses'>, eventIds?: string[]) {
  const forms = s.evaluationForms.filter((f) => !eventIds || eventIds.includes(f.eventId));
  const ratingIds = new Set(forms.flatMap((f) => f.questions.filter((q) => q.type === 'rating').map((q) => q.id)));
  const values: number[] = [];
  s.evaluationResponses.filter((r) => forms.some((f) => f.id === r.formId)).forEach((r) =>
    Object.entries(r.answers).forEach(([k, v]) => { if (ratingIds.has(k) && typeof v === 'number') values.push(v); }));
  const dist = [1, 2, 3, 4, 5].map((n) => ({ rating: `${n}★`, count: values.filter((v) => v === n).length }));
  return { avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0, count: values.length, dist, responses: s.evaluationResponses.filter((r) => forms.some((f) => f.id === r.formId)).length };
}

export const sortByDate = (a: CampusEvent, b: CampusEvent) => (a.date + a.startTime).localeCompare(b.date + b.startTime);

export const eventDateObj = (e: CampusEvent) => parseYMD(e.date);
