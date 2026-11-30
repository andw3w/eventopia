/**
 * API-first data source for staff tools (applications, attendance, scanner, schedule).
 * As on the public site, every loader returns `null` when the API is unavailable so callers can
 * keep using their persisted local workspace. Mutations do the same: `null` means "try locally".
 */
import { z } from 'zod';
import type { CampusEvent, CertificateTemplate, EvaluationForm, EvaluationResponse, Expense, Registration, Reservation, SeatTable, Session, Task, TeamMember, TicketTier, User, Venue } from '@/types';
import type { ScanResult } from '@/store/data';
import { BackendApiError, backendRequest } from '@/lib/backend';
import { eventRowSchema, sessionRowSchema, venueRowSchema, toCampusEvent, toSession, toVenue } from '@/lib/publicApi';

const registrationSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  guest_id: z.string().optional(),
  user_id: z.string().optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  reference: z.string(),
  source: z.string().default('public'),
  answers: z.record(z.string()).default({}),
  needs: z.string().nullable().default(null),
  consent_at: z.string().nullable().default(null),
  registered_at: z.string(),
  decided_at: z.string().nullable().default(null),
  ticket_code: z.string(),
  tier: z.enum(['general', 'vip', 'speaker']).default('general'),
  amount: z.coerce.number().default(0),
  manual: z.boolean().default(false),
  checked_in_at: z.string().nullable().default(null),
  check_in_method: z.enum(['camera', 'simulated', 'manual', 'code']).nullable().default(null),
  note: z.string().nullable().default(null),
  rsvp: z.enum(['invited', 'accepted', 'declined']).nullable().default(null),
  table_id: z.string().nullable().default(null),
  guest: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    department: z.string().default(''),
    job_title: z.string().nullable().default(null),
    phone: z.string().nullable().default(null),
    avatar: z.string().nullable().default(null),
    status: z.string().default('active'),
  }).nullable().optional(),
  table: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
}).passthrough();

const listSchema = z.object({
  items: z.array(registrationSchema),
  total: z.number(),
});
const taskRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  title: z.string(),
  description: z.string().nullable().default(null),
  assignee_id: z.string().nullable().default(null),
  priority: z.enum(['low', 'medium', 'high']),
  deadline: z.string().nullable().default(null),
  status: z.enum(['todo', 'in_progress', 'completed']),
  created_at: z.string().default(''),
}).passthrough();
const teamMemberRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string().default(''),
  email: z.string().nullable().default(null),
}).passthrough();
const expenseRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  category: z.enum(['Venue', 'Catering', 'Production/AV', 'Speakers', 'Marketing']),
  description: z.string(),
  estimated: z.coerce.number(),
  amount: z.coerce.number(),
  date: z.string(),
  vendor: z.string().nullable().default(null),
  receipt: z.string().nullable().default(null),
  created_at: z.string().default(''),
}).passthrough();
const evaluationQuestionSchema = z.object({
  id: z.string(),
  type: z.enum(['rating', 'choice', 'text']),
  label: z.string(),
  options: z.array(z.string()).optional(),
  required: z.boolean().default(false),
});
const evaluationFormRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  title: z.string(),
  intro: z.string().default(''),
  questions: z.array(evaluationQuestionSchema).default([]),
  published: z.boolean().default(false),
  created_at: z.string().default(''),
}).passthrough();
const evaluationResponseRowSchema = z.object({
  id: z.string(),
  form_id: z.string(),
  event_id: z.string(),
  guest_id: z.string(),
  answers: z.record(z.union([z.string(), z.number()])),
  submitted_at: z.string(),
  guest: z.object({ id: z.string(), name: z.string(), email: z.string().nullable().default(null) }).nullable().optional(),
}).passthrough();
const certificateTemplateRowSchema = z.object({
  event_id: z.string(),
  title: z.string(),
  subtitle: z.string().default(''),
  body: z.string().default(''),
  signatory1: z.string().default(''),
  signatory1_title: z.string().default(''),
  signatory2: z.string().default(''),
  signatory2_title: z.string().default(''),
  style: z.enum(['classic', 'modern', 'minimal']),
  require_evaluation: z.boolean().default(false),
}).passthrough();
const seatTableRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  name: z.string(),
  seats: z.coerce.number(),
  shape: z.enum(['round', 'long']),
  x: z.coerce.number(),
  y: z.coerce.number(),
}).passthrough();

function toTask(row: z.infer<typeof taskRowSchema>): Task {
  return {
    id: row.id,
    eventId: row.event_id,
    title: row.title,
    description: row.description ?? undefined,
    assigneeId: row.assignee_id ?? '',
    priority: row.priority,
    deadline: row.deadline ?? '',
    status: row.status,
    createdAt: row.created_at,
  };
}

function toTeamMember(row: z.infer<typeof teamMemberRowSchema>): TeamMember {
  return { id: row.id, name: row.name, role: row.role, email: row.email ?? '' };
}

function toExpense(row: z.infer<typeof expenseRowSchema>): Expense {
  return {
    id: row.id,
    eventId: row.event_id,
    category: row.category,
    description: row.description,
    estimated: row.estimated,
    amount: row.amount,
    date: row.date,
    vendor: row.vendor ?? undefined,
    receipt: row.receipt,
    createdAt: row.created_at,
  };
}

function toEvaluationForm(row: z.infer<typeof evaluationFormRowSchema>): EvaluationForm {
  return {
    id: row.id,
    eventId: row.event_id,
    title: row.title,
    intro: row.intro,
    questions: row.questions,
    published: row.published,
    createdAt: row.created_at,
  };
}

function toCertificateTemplate(row: z.infer<typeof certificateTemplateRowSchema>): CertificateTemplate {
  return {
    eventId: row.event_id,
    title: row.title,
    subtitle: row.subtitle,
    body: row.body,
    signatory1: row.signatory1,
    signatory1Title: row.signatory1_title,
    signatory2: row.signatory2,
    signatory2Title: row.signatory2_title,
    style: row.style,
    requireEvaluation: row.require_evaluation,
  };
}

function toSeatTable(row: z.infer<typeof seatTableRowSchema>): SeatTable {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    seats: row.seats,
    shape: row.shape,
    x: row.x,
    y: row.y,
  };
}

export interface RegistrationSnapshot {
  registrations: Registration[];
  users: User[];
}

type RegistrationRow = z.infer<typeof registrationSchema>;

function toRegistration(row: RegistrationRow): Registration {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.guest_id ?? row.user_id ?? '',
    status: row.status,
    reference: row.reference,
    source: (row.source as Registration['source']) ?? 'public',
    answers: row.answers,
    needs: row.needs ?? undefined,
    consentAt: row.consent_at ?? undefined,
    registeredAt: row.registered_at,
    decidedAt: row.decided_at ?? undefined,
    ticketCode: row.ticket_code,
    tier: row.tier,
    amount: row.amount,
    manual: row.manual,
    checkedInAt: row.checked_in_at ?? undefined,
    checkInMethod: row.check_in_method ?? undefined,
    note: row.note ?? undefined,
    rsvp: row.rsvp ?? undefined,
    tableId: row.table_id ?? undefined,
  };
}

function toUser(row: NonNullable<RegistrationRow['guest']>): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: 'participant',
    department: row.department,
    jobTitle: row.job_title ?? undefined,
    phone: row.phone ?? undefined,
    avatar: row.avatar,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    joinedAt: '',
    lastActiveAt: '',
  };
}

function snapshot(rows: RegistrationRow[]): RegistrationSnapshot {
  const users = new Map<string, User>();
  rows.forEach((row) => { if (row.guest) users.set(row.guest.id, toUser(row.guest)); });
  return { registrations: rows.map(toRegistration), users: [...users.values()] };
}

function unavailable(error: unknown): null {
  if (import.meta.env.DEV) console.warn('[staffApi] API unavailable, using local workspace.', error);
  return null;
}

/* -------------------------------------------------------------------- loaders */

export async function loadRegistrations(eventId: string, status?: Registration['status']): Promise<RegistrationSnapshot | null> {
  try {
    const items: RegistrationRow[] = [];
    let offset = 0;
    let total = 0;
    do {
      const query = new URLSearchParams({ limit: '200', offset: String(offset) });
      if (status) query.set('status', status);
      const data = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/registrations?${query}`, listSchema);
      items.push(...data.items);
      total = data.total;
      offset += data.items.length;
      if (!data.items.length) break;
    } while (offset < total);
    return snapshot(items);
  } catch (error) {
    return unavailable(error);
  }
}

export async function loadMyEvents(): Promise<CampusEvent[] | null> {
  try {
    const schema = z.object({ items: z.array(eventRowSchema), total: z.number() });
    const rows: z.infer<typeof eventRowSchema>[] = [];
    let offset = 0;
    let total = 0;
    do {
      const data = await backendRequest(`/api/events?limit=100&offset=${offset}`, schema);
      rows.push(...data.items);
      total = data.total;
      offset += data.items.length;
      if (!data.items.length) break;
    } while (offset < total);
    return rows.map(toCampusEvent);
  } catch (error) {
    return unavailable(error);
  }
}

export async function publishEvent(id: string): Promise<CampusEvent | null | false> {
  try {
    const row = await backendRequest(`/api/events/${encodeURIComponent(id)}/publish`, eventRowSchema, { method: 'POST' });
    return toCampusEvent(row);
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function deleteEventRemote(id: string): Promise<boolean | null | false> {
  try {
    const result = await backendRequest(`/api/events/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
    return result.deleted;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

  export async function loadTeam(): Promise<TeamMember[] | null> {
    try {
      const rows = await backendRequest('/api/team', z.array(teamMemberRowSchema));
      return rows.map(toTeamMember);
    } catch (error) {
      return unavailable(error);
    }
  }

  export async function addTeamMemberRemote(input: Omit<TeamMember, 'id'>): Promise<TeamMember | null | false> {
    try {
      const row = await backendRequest('/api/team', teamMemberRowSchema, {
        method: 'POST',
        body: JSON.stringify({ name: input.name, role: input.role, email: input.email || undefined }),
      });
      return toTeamMember(row);
    } catch (error) {
      if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
      return unavailable(error);
    }
  }

  export async function loadTasks(eventId: string): Promise<Task[] | null> {
    try {
      const rows = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/tasks`, z.array(taskRowSchema));
      return rows.map(toTask);
    } catch (error) {
      return unavailable(error);
    }
  }

  export async function saveTaskRemote(
    input: Omit<Task, 'id' | 'createdAt'> & { id?: string },
  ): Promise<Task | null | false> {
    const body = {
      title: input.title,
      description: input.description ?? null,
      assignee_id: input.assigneeId || null,
      priority: input.priority,
      deadline: input.deadline || null,
      status: input.status,
    };
    try {
      const path = input.id
        ? `/api/tasks/${encodeURIComponent(input.id)}`
        : `/api/events/${encodeURIComponent(input.eventId)}/tasks`;
      const row = await backendRequest(path, taskRowSchema, {
        method: input.id ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      return toTask(row);
    } catch (error) {
      if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
      return unavailable(error);
    }
  }

  export async function deleteTaskRemote(id: string): Promise<boolean | null | false> {
    try {
      const result = await backendRequest(`/api/tasks/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
      return result.deleted;
    } catch (error) {
      if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
      return unavailable(error);
    }
  }

    export async function loadExpenses(eventId: string): Promise<Expense[] | null> {
      try {
        const data = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/expenses`, z.object({
          items: z.array(expenseRowSchema),
          budget: z.coerce.number(),
          spent: z.coerce.number(),
          remaining: z.coerce.number(),
        }));
        return data.items.map(toExpense);
      } catch (error) {
        return unavailable(error);
      }
    }

    export async function saveExpenseRemote(input: Omit<Expense, 'createdAt'> & { createdAt?: string }): Promise<Expense | null | false> {
      try {
        const body = {
          category: input.category,
          description: input.description,
          estimated: input.estimated,
          amount: input.amount,
          date: input.date,
          vendor: input.vendor || null,
          receipt: input.receipt ?? null,
        };
        const row = await backendRequest(
          input.id ? `/api/expenses/${encodeURIComponent(input.id)}` : `/api/events/${encodeURIComponent(input.eventId)}/expenses`,
          expenseRowSchema,
          { method: input.id ? 'PATCH' : 'POST', body: JSON.stringify(body) },
        );
        return toExpense(row);
      } catch (error) {
        if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
        return unavailable(error);
      }
    }

    export async function deleteExpenseRemote(id: string): Promise<boolean | null | false> {
      try {
        const result = await backendRequest(`/api/expenses/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
        return result.deleted;
      } catch (error) {
        if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
        return unavailable(error);
      }
    }

    export async function setEventBudgetRemote(eventId: string, budget: number, budgetPlan: Record<string, number>): Promise<boolean | null | false> {
      try {
        await backendRequest(`/api/events/${encodeURIComponent(eventId)}/budget`, z.object({ id: z.string() }).passthrough(), {
          method: 'PATCH',
          body: JSON.stringify({ budget, budget_plan: budgetPlan }),
        });
        return true;
      } catch (error) {
        if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
        return unavailable(error);
      }
    }

      export async function loadEvaluations(eventId: string): Promise<{ forms: EvaluationForm[]; responses: EvaluationResponse[]; guests: User[] } | null> {
        try {
          const [forms, responses] = await Promise.all([
            backendRequest(`/api/events/${encodeURIComponent(eventId)}/forms`, z.array(evaluationFormRowSchema)),
            backendRequest(`/api/events/${encodeURIComponent(eventId)}/responses`, z.array(evaluationResponseRowSchema)),
          ]);
          const guests = responses.flatMap((row) => row.guest ? [{
            id: row.guest.id,
            name: row.guest.name,
            email: row.guest.email ?? '',
            role: 'participant' as const,
            department: '',
            status: 'active' as const,
            joinedAt: row.submitted_at,
            lastActiveAt: row.submitted_at,
          }] : []);
          return {
            forms: forms.map(toEvaluationForm),
            responses: responses.map((row) => ({
              id: row.id,
              formId: row.form_id,
              eventId: row.event_id,
              userId: row.guest_id,
              answers: row.answers,
              submittedAt: row.submitted_at,
            })),
            guests: [...new Map(guests.map((guest) => [guest.id, guest])).values()],
          };
        } catch (error) {
          return unavailable(error);
        }
      }

      export async function saveEvaluationRemote(
        eventId: string,
        input: Omit<EvaluationForm, 'id' | 'createdAt'> & { id?: string },
      ): Promise<EvaluationForm | null | false> {
        try {
          const body = JSON.stringify({
            title: input.title,
            intro: input.intro,
            questions: input.questions,
            published: input.published,
          });
          const row = await backendRequest(
            input.id ? `/api/forms/${encodeURIComponent(input.id)}` : `/api/events/${encodeURIComponent(eventId)}/forms`,
            evaluationFormRowSchema,
            { method: input.id ? 'PATCH' : 'POST', body },
          );
          return toEvaluationForm(row);
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function deleteEvaluationRemote(id: string): Promise<boolean | null | false> {
        try {
          const result = await backendRequest(`/api/forms/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
          return result.deleted;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function loadCertificateTemplate(eventId: string): Promise<{ template: CertificateTemplate | null } | null | false> {
        try {
          const row = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/certificate-template`, certificateTemplateRowSchema.nullable());
          return { template: row ? toCertificateTemplate(row) : null };
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function saveCertificateTemplateRemote(template: CertificateTemplate): Promise<boolean | null | false> {
        try {
          await backendRequest(`/api/events/${encodeURIComponent(template.eventId)}/certificate-template`, certificateTemplateRowSchema, {
            method: 'PUT',
            body: JSON.stringify({
              title: template.title,
              subtitle: template.subtitle,
              body: template.body,
              signatory1: template.signatory1,
              signatory1_title: template.signatory1Title,
              signatory2: template.signatory2,
              signatory2_title: template.signatory2Title,
              style: template.style,
              require_evaluation: template.requireEvaluation,
            }),
          });
          return true;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function notifyCertificatesRemote(eventId: string): Promise<number | null | false> {
        try {
          const result = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/certificates/notify`, z.object({ notified: z.number() }), { method: 'POST' });
          return result.notified;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function verifyCertificateRemote(code: string): Promise<{
        valid: boolean;
        guest?: { name: string } | null;
        event?: { title: string; date: string } | null;
        checked_in_at?: string;
      } | null | false> {
        try {
          return await backendRequest(`/api/certificates/verify/${encodeURIComponent(code.trim().toUpperCase())}`, z.object({
            valid: z.boolean(),
            guest: z.object({ name: z.string() }).nullable().optional(),
            event: z.object({ title: z.string(), date: z.string() }).nullable().optional(),
            checked_in_at: z.string().optional(),
          }));
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function loadSeatTables(eventId: string): Promise<SeatTable[] | null> {
        try {
          const rows = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/tables`, z.array(seatTableRowSchema));
          return rows.map(toSeatTable);
        } catch (error) {
          return unavailable(error);
        }
      }

      export async function saveSeatTableRemote(input: Omit<SeatTable, 'id'> & { id?: string }): Promise<SeatTable | null | false> {
        try {
          const body = JSON.stringify({ name: input.name, seats: input.seats, shape: input.shape, x: input.x, y: input.y });
          const path = input.id
            ? `/api/events/${encodeURIComponent(input.eventId)}/tables/${encodeURIComponent(input.id)}`
            : `/api/events/${encodeURIComponent(input.eventId)}/tables`;
          const row = await backendRequest(path, seatTableRowSchema, { method: input.id ? 'PATCH' : 'POST', body });
          return toSeatTable(row);
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function deleteSeatTableRemote(eventId: string, tableId: string): Promise<boolean | null | false> {
        try {
          const result = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/tables/${encodeURIComponent(tableId)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
          return result.deleted;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function assignSeatRemote(registrationId: string, tableId: string | null): Promise<boolean | null | false> {
        try {
          await backendRequest(`/api/registrations/${encodeURIComponent(registrationId)}/table`, z.object({ table_id: z.string().nullable() }), {
            method: 'PATCH',
            body: JSON.stringify({ table_id: tableId }),
          });
          return true;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function autoSeatRemote(eventId: string): Promise<{ assignments: { registration_id: string; table_id: string }[] } | null | false> {
        try {
          return await backendRequest(`/api/events/${encodeURIComponent(eventId)}/seating/auto`, z.object({
            assignments: z.array(z.object({ registration_id: z.string(), table_id: z.string() })),
          }), { method: 'POST' });
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

      export async function clearSeatAssignmentsRemote(eventId: string): Promise<number | null | false> {
        try {
          const result = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/seating/clear`, z.object({ cleared: z.number() }), { method: 'POST' });
          return result.cleared;
        } catch (error) {
          if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
          return unavailable(error);
        }
      }

const reservationSchema = z.object({
  id: z.string(),
  venue_id: z.string(),
  event_id: z.string().nullable().optional(),
  requested_by: z.string(),
  title: z.string(),
  date: z.string(),
  start_time: z.string(),
  end_time: z.string(),
  attendees: z.coerce.number().default(0),
  notes: z.string().nullable().default(null),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  created_at: z.string().default(''),
}).passthrough();

/** Venues + the caller's reservations (admin sees all), both from Supabase. */
export async function loadVenues(): Promise<{ venues: Venue[]; reservations: Reservation[] } | null> {
  try {
    const [rows, resRows] = await Promise.all([
      backendRequest('/api/venues', z.array(venueRowSchema)),
      backendRequest('/api/venues/reservations/list', z.array(reservationSchema)),
    ]);
    return {
      venues: rows.map(toVenue),
      reservations: resRows.map((r) => ({
        id: r.id,
        venueId: r.venue_id,
        eventId: r.event_id ?? undefined,
        requestedBy: r.requested_by,
        title: r.title,
        date: r.date,
        startTime: r.start_time,
        endTime: r.end_time,
        attendees: r.attendees,
        notes: r.notes ?? undefined,
        status: r.status,
        createdAt: r.created_at,
      })),
    };
  } catch (error) {
    return unavailable(error);
  }
}

export async function loadSessions(eventId: string): Promise<Session[] | null> {
  try {
    const rows = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/sessions`, z.array(sessionRowSchema));
    return rows.map((row) => toSession(row, eventId));
  } catch (error) {
    return unavailable(error);
  }
}

/* --------------------------------------------------------------------- schedule */

export async function saveSession(eventId: string, input: {
  id?: string; title: string; track: string; venueId: string; date: string;
  startTime: string; endTime: string; speaker: string; speakerRole?: string;
  description: string; capacity: number; kind?: Session['kind'];
}): Promise<string | null> {
  const body = {
    title: input.title,
    track: input.track,
    venue_id: input.venueId,
    date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    speaker: input.speaker,
    speaker_role: input.speakerRole ?? null,
    description: input.description,
    capacity: input.capacity,
    kind: input.kind ?? 'talk',
  };
  try {
    const path = input.id
      ? `/api/events/sessions/${input.id}`
      : `/api/events/${encodeURIComponent(eventId)}/sessions`;
    const row = await backendRequest(path, sessionRowSchema, {
      method: input.id ? 'PATCH' : 'POST',
      body: JSON.stringify(body),
    });
    return row.id;
  } catch (error) {
    return unavailable(error);
  }
}

export async function deleteSession(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/events/sessions/${id}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
    return true;
  } catch (error) {
    return unavailable(error);
  }
}

export async function setSessionHeadcount(id: string, attended: number): Promise<number | null> {
  try {
    const result = await backendRequest(`/api/events/sessions/${encodeURIComponent(id)}/headcount`, z.object({
      id: z.string(),
      attended: z.number(),
    }), {
      method: 'PATCH',
      body: JSON.stringify({ attended }),
    });
    return result.attended;
  } catch (error) {
    return unavailable(error);
  }
}

/* ------------------------------------------------------------------- mutations */

/** `null` = API unavailable; `false` = the API rejected the action (caller should not retry locally). */
export async function decideRegistration(id: string, status: 'approved' | 'rejected'): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/decision`, registrationSchema, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

/** Approval is invitation on the backend too: issue the private RSVP link after the decision. */
export async function issueInvitation(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/invitation`, z.object({ link: z.string() }), {
      method: 'POST',
      body: JSON.stringify({ kind: 'invitation' }),
    });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function bulkDecide(ids: string[], status: 'approved' | 'rejected'): Promise<number | null> {
  try {
    const result = await backendRequest('/api/registrations/bulk-decision', z.object({ updated: z.number(), failed: z.array(z.unknown()) }), {
      method: 'POST',
      body: JSON.stringify({ ids, status }),
    });
    return result.updated;
  } catch (error) {
    return unavailable(error);
  }
}

export async function cancelRegistration(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/cancel`, registrationSchema, { method: 'POST' });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function manualRegister(eventId: string, input: { name?: string; email?: string; department?: string; tier?: TicketTier; userId?: string }): Promise<Registration | null | false> {
  try {
    const row = await backendRequest(`/api/events/${eventId}/registrations`, registrationSchema, {
      method: 'POST',
      body: JSON.stringify({
        guest_id: input.userId || undefined,
        name: input.name || undefined,
        email: input.email || undefined,
        department: input.department || undefined,
        tier: input.tier ?? 'general',
      }),
    });
    return toRegistration(row);
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

/* -------------------------------------------------------------------- check-in */

const scanSchema = z.object({
  status: z.enum(['success', 'duplicate', 'not-approved', 'not-confirmed', 'wrong-event', 'invalid']),
  message: z.string().optional(),
  registration: registrationSchema.optional(),
  guest: z.object({
    id: z.string(), name: z.string(), department: z.string().nullable().optional(), job_title: z.string().nullable().optional(), avatar: z.string().nullable().optional(),
  }).nullable().optional(),
  event: z.object({ id: z.string(), title: z.string(), slug: z.string(), date: z.string() }).nullable().optional(),
});

function toScanResult(data: z.infer<typeof scanSchema>): ScanResult {
  if (data.status === 'invalid' || !data.registration) {
    return { status: 'invalid', message: data.message ?? 'This QR code is not a recognized Eventopia ticket.' };
  }
  const reg = toRegistration(data.registration);
  const user: User | undefined = data.guest ? {
    id: data.guest.id,
    name: data.guest.name,
    email: '',
    role: 'participant',
    department: data.guest.department ?? '',
    jobTitle: data.guest.job_title ?? undefined,
    avatar: data.guest.avatar,
    status: 'active',
    joinedAt: '',
    lastActiveAt: '',
  } : undefined;
  // The scanner only renders the title from this event summary; the rest of the CampusEvent shape
  // is irrelevant for a scan result, so keep it as a narrow view.
  const event = data.event ? { ...data.event, startTime: '', endTime: '' } : undefined;
  return { status: data.status, registration: reg, user, event } as ScanResult;
}

export async function checkIn(id: string, method: Registration['checkInMethod']): Promise<ScanResult | null> {
  try {
    const data = await backendRequest(`/api/registrations/${id}/check-in`, scanSchema, {
      method: 'POST',
      body: JSON.stringify({ method }),
    });
    return toScanResult(data);
  } catch (error) {
    return unavailable(error);
  }
}

export async function undoCheckIn(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/undo-check-in`, z.object({ undone: z.boolean() }), { method: 'POST' });
    return true;
  } catch (error) {
    return unavailable(error);
  }
}

export async function scanTicket(payload: string, eventId: string | null, method: Registration['checkInMethod']): Promise<ScanResult | null> {
  try {
    const data = await backendRequest('/api/check-in/scan', scanSchema, {
      method: 'POST',
      body: JSON.stringify({ payload, event_id: eventId, method }),
    });
    return toScanResult(data);
  } catch (error) {
    return unavailable(error);
  }
}
