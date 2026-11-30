import type {
  Activity, AppNotification, CampusEvent, CertificateTemplate, EvaluationForm, EvaluationResponse, Expense, Invitation,
  OutboxMessage, Registration, Reservation, Session, Task, TeamMember, User, Venue,
} from '@/types';
import { toV6, type V6Extras } from './migrateV6';

/** The persisted data model (store schema v7). */
export interface SeedData extends V6Extras {
  users: User[]; venues: Venue[]; events: CampusEvent[]; sessions: Session[]; registrations: Registration[];
  reservations: Reservation[]; expenses: Expense[]; team: TeamMember[]; tasks: Task[];
  evaluationForms: EvaluationForm[]; evaluationResponses: EvaluationResponse[]; certificateTemplates: CertificateTemplate[];
  notifications: AppNotification[]; activities: Activity[];
  invitations: Invitation[];
  outbox: OutboxMessage[];
}

export const HOST = {
  name: 'Eventopia',
  tagline: 'Event management',
  address: '',
  short: 'Eventopia',
};
/** Back-compat alias used by older screens. */
export const CAMPUS = { name: HOST.name, campus: HOST.tagline, address: HOST.address, short: HOST.short };

/** New and reset workspaces start empty; schema defaults are added without sample records. */
export const buildSeed = (): SeedData => toV6({
  users: [],
  venues: [],
  events: [],
  sessions: [],
  registrations: [],
  reservations: [],
  expenses: [],
  team: [],
  tasks: [],
  evaluationForms: [],
  evaluationResponses: [],
  certificateTemplates: [],
  notifications: [],
  activities: [],
  invitations: [],
  outbox: [],
});
