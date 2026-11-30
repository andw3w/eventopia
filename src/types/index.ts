/**
 * Roles. Only `admin` and `organizer` are staff accounts, authenticated by Supabase through the backend.
 * `participant` is the internal key for a guest record; guests use RSVP authorization rather than sign-in.
 */
export type Role = 'admin' | 'organizer' | 'participant';
export type StaffRole = Exclude<Role, 'participant'>;
export type AdminLevel = 'owner' | 'moderator' | 'analyst';
export const ADMIN_LEVEL_LABEL: Record<AdminLevel, string> = { owner: 'Owner', moderator: 'Moderator', analyst: 'Analyst' };

export interface User {
  id: string;
  /** Supabase Auth UUID for staff accounts. */
  authUserId?: string;
  name: string;
  email: string;
  /** @deprecated Legacy browser credentials; stripped when workspace data is loaded or persisted. */
  password?: string;
  /** @deprecated Legacy browser credentials; new passwords are never stored in workspace data. */
  passwordHash?: string;
  passwordSalt?: string;
  passwordIter?: number;
  role: Role;
  /** Organisation / company. */
  department: string;
  /** Job title, e.g. "Principal Architect". */
  jobTitle?: string;
  /** Attendee interests used by the AI recommendations. */
  interests?: Interest[];
  /** Member / badge number. */
  studentId?: string;
  phone?: string;
  bio?: string;
  avatar?: string | null; // data URL
  status: 'active' | 'suspended';
  /** Admin access level (admins only, v6). Owners can change settings and other admins. */
  adminLevel?: AdminLevel;
  /** Organizer review state (v6): new organizer accounts can be reviewed by an admin. */
  review?: 'pending' | 'approved' | 'flagged';
  /** Reason recorded when an admin suspends the account. */
  suspendedReason?: string;
  joinedAt: string; // ISO
  lastActiveAt: string; // ISO
}

export const EVENT_CATEGORIES = [
  'Conferences & Conventions',
  'Trade Shows & Exhibitions',
  'Workshops & Training',
  'Product Launches',
  'Team-Building & Appreciation Events',
  'Board, Shareholder & Networking Events',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** Interest pills for AI recommendations. */
export const INTERESTS = ['Design', 'Sustainability', 'AI & Tech', 'Executive'] as const;
export type Interest = (typeof INTERESTS)[number];

export const TICKET_TIERS = ['general', 'vip', 'speaker'] as const;
export type TicketTier = (typeof TICKET_TIERS)[number];
export const TIER_LABEL: Record<TicketTier, string> = { general: 'General', vip: 'VIP Champagne Pass', speaker: 'Speaker' };
export const TIER_SHORT: Record<TicketTier, string> = { general: 'General', vip: 'VIP', speaker: 'Speaker' };

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type EventAccess = 'application' | 'invite';

export interface CampusEvent {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  poster: string | null; // data URL or null → generated poster
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  venueId: string;
  organizerId: string;
  organizerName: string;
  organizerContact: string;
  maxParticipants: number;
  registrationDeadline: string; // YYYY-MM-DD
  requirements: string[];
  /** Public URL segment: /events/:slug. Stable once published (renaming an event keeps its URL). */
  slug: string;
  /** Hours an RSVP invitation stays valid. Default: 7 days, capped at 24 h before doors (see invitationExpiry). */
  inviteExpiryHours?: number;
  /** Extra questions the organizer asks on the public application form. */
  questions?: string[];
  status: EventStatus;
  /** How guests get in: 'application' = public apply → organizer review → invitation;
   *  'invite' = private, shown publicly as "By invitation"; the organizer invites guests directly. Default 'application'. */
  access?: EventAccess;
  featured?: boolean;
  /** Total planned budget (= sum of budgetPlan). */
  budget: number;
  /** Planned budget per category. */
  budgetPlan?: Partial<Record<ExpenseCategory, number>>;
  /** Number of days (multi-day summits/forums). */
  days?: number;
  /** Interest tags for recommendations. */
  tags?: Interest[];
  /** Ticket prices per tier (USD). Speaker passes are complimentary. */
  prices?: Partial<Record<TicketTier, number>>;
  /** Seats reserved for the VIP Champagne Pass. */
  vipSeats?: number;
  /** Short editorial tagline. */
  tagline?: string;
  createdAt: string;
  updatedAt: string;
}

/** Application lifecycle. Every application is reviewed by the organizer (no auto-approval). `cancelled` = withdrawn. */
export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** An application to attend (historically "registration"). `userId` points at the guest record. */
export interface Registration {
  id: string;
  eventId: string;
  userId: string;
  status: RegistrationStatus;
  /** Public reference the applicant uses on /status, e.g. EVT-7K2Q9M. */
  reference: string;
  /** How it arrived: the public form, added by the organizer, or carried over from the old model. */
  source?: 'public' | 'manual' | 'seed' | 'migrated';
  /** Answers to the event's application questions. */
  answers?: Record<string, string>;
  /** Dietary / accessibility needs (shared only with the organizer). */
  needs?: string;
  /** When the applicant agreed to the privacy notice. */
  consentAt?: string;
  registeredAt: string;
  decidedAt?: string;
  ticketCode: string;
  tier?: TicketTier;
  /** Amount paid (USD). */
  amount?: number;
  manual?: boolean;
  checkedInAt?: string;
  checkInMethod?: 'camera' | 'simulated' | 'manual' | 'code';
  note?: string;
  /** RSVP state of an approved registration (v6). undefined on legacy rows = accepted.
   *  'invited' = invitation sent, awaiting the guest; 'accepted' = confirmed registration; 'declined'. */
  rsvp?: 'invited' | 'accepted' | 'declined';
  /** Seating: the table this guest is assigned to (v6). */
  tableId?: string;
}

/** A table on an event's seating plan (v6). Positions are % of the plan canvas. */
export interface SeatTable {
  id: string;
  eventId: string;
  name: string;
  seats: number;
  shape: 'round' | 'long';
  x: number;
  y: number;
}

export interface Venue {
  id: string;
  name: string;
  building: string;
  location: string;
  type: 'Hall' | 'Pavilion' | 'Mezzanine' | 'Atrium';
  capacity: number;
  facilities: string[];
  description: string;
  hourlyRate: number;
  status: 'available' | 'maintenance';
  hue: number; // decorative hue for generated imagery
  partner?: boolean; // off-site listing (illustrative)
  /** Position on the 2D floor plan (units of a 100 × 64 grid). */
  plan?: { x: number; y: number; w: number; h: number };
  seating?: 'Theatre' | 'Banquet' | 'Cabaret' | 'Gallery standing';
  /** Floor level label. */
  level?: string;
}

/** A slot on the multi-track agenda. */
export interface Session {
  id: string;
  eventId: string;
  title: string;
  track: string;
  venueId: string;
  date: string;
  startTime: string;
  endTime: string;
  speaker: string;
  speakerRole?: string;
  description: string;
  capacity: number;
  /** Live headcount in the room. */
  attended: number;
  kind?: 'keynote' | 'talk' | 'panel' | 'workshop' | 'break' | 'performance' | 'dining';
}

export type ReservationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface Reservation {
  id: string;
  venueId: string;
  eventId?: string;
  requestedBy: string; // user id
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  attendees: number;
  notes?: string;
  status: ReservationStatus;
  createdAt: string;
}

export const EXPENSE_CATEGORIES = ['Venue', 'Catering', 'Production/AV', 'Speakers', 'Marketing'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  eventId: string;
  category: ExpenseCategory;
  description: string;
  estimated: number;
  amount: number; // actual
  date: string;
  vendor?: string;
  receipt?: string | null;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  email: string;
}

export type TaskStatus = 'todo' | 'in_progress' | 'completed';
export type Priority = 'low' | 'medium' | 'high';

export interface Task {
  id: string;
  eventId: string;
  title: string;
  description?: string;
  assigneeId: string;
  priority: Priority;
  deadline: string;
  status: TaskStatus;
  createdAt: string;
}

export type QuestionType = 'rating' | 'choice' | 'text';
export interface EvalQuestion {
  id: string;
  type: QuestionType;
  label: string;
  options?: string[];
  required: boolean;
}
export interface EvaluationForm {
  id: string;
  eventId: string;
  title: string;
  intro: string;
  questions: EvalQuestion[];
  published: boolean;
  createdAt: string;
}
export interface EvaluationResponse {
  id: string;
  formId: string;
  eventId: string;
  userId: string;
  answers: Record<string, string | number>;
  submittedAt: string;
}

export interface CertificateTemplate {
  eventId: string;
  title: string;
  subtitle: string;
  body: string;
  signatory1: string;
  signatory1Title: string;
  signatory2: string;
  signatory2Title: string;
  style: 'classic' | 'modern' | 'minimal';
  requireEvaluation: boolean;
}

export type NotificationType =
  | 'registration'
  | 'approval'
  | 'rejection'
  | 'reminder'
  | 'schedule'
  | 'venue'
  | 'announcement'
  | 'ticket'
  | 'attendance'
  | 'evaluation'
  | 'certificate'
  | 'capacity'
  | 'budget'
  | 'system';

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  link?: string;
}

export interface Activity {
  id: string;
  actorId: string;
  type: 'event' | 'registration' | 'attendance' | 'user' | 'venue' | 'budget' | 'task' | 'evaluation' | 'certificate' | 'system';
  message: string;
  createdAt: string;
}

/* ==========================================================
   RSVP invitations (Elevation II). Only the SHA-256 hash of the link token is stored; the token itself
   exists once, in the outbox message. Resending rotates the token (old links stop working).
   ========================================================== */
export interface Invitation {
  id: string;
  registrationId: string;
  eventId: string;
  guestId: string;
  /** SHA-256 of the 256-bit link token, or null when no live link exists (e.g. migrated rows). */
  tokenHash: string | null;
  issuedAt: string;
  expiresAt: string;
  openedAt?: string;
  response?: 'accepted' | 'declined';
  respondedAt?: string;
  revokedAt?: string;
  sendCount: number;
  /** Carried over from the pre-invitation model (approved registration → accepted invitation). */
  migrated?: boolean;
  /** Invited directly by the organizer (no application). */
  direct?: boolean;
  delivery?: 'email' | 'local';
}

export type OutboxKind = 'application_received' | 'decision_approved' | 'decision_rejected' | 'invitation' | 'reminder' | 'link_resent' | 'rsvp_confirmed' | 'announcement';

/** Simulated email. Nothing leaves the browser; organizers can read the outbox to see what guests receive. */
export interface OutboxMessage {
  id: string;
  kind: OutboxKind;
  to: string;
  toName: string;
  guestId?: string;
  eventId?: string;
  registrationId?: string;
  subject: string;
  body: string;
  /** Link included in the message (may contain a one-time token for invitations). */
  link?: string;
  createdAt: string;
}


/* ------------------------------------------------------------------ platform administration (v6) */

/** A report against a public event (policy concern), raised from the event page or by staff. */
export interface ContentReport {
  id: string;
  eventId: string;
  reason: 'misleading' | 'inappropriate' | 'spam' | 'safety' | 'other';
  details: string;
  reporterEmail?: string;
  createdAt: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  resolution?: string;
  handledBy?: string;
  handledAt?: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'organizers' | 'admins';
  status: 'draft' | 'scheduled' | 'sent';
  scheduledFor?: string;
  sentAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface MessageTemplate {
  id: string;
  kind: OutboxKind;
  name: string;
  subject: string;
  body: string;
  updatedAt: string;
}

export interface SupportTicket {
  id: string;
  name: string;
  email: string;
  role: 'organizer' | 'guest';
  subject: string;
  body: string;
  status: 'open' | 'pending' | 'closed';
  priority: 'low' | 'normal' | 'high';
  createdAt: string;
  replies: { by: string; body: string; at: string }[];
}

/** Platform-wide settings + landing content. Stored as a single-row collection. */
export interface PlatformSettings {
  id: 'platform';
  heroEyebrow: string;
  heroSubtitle: string;
  featuredEventIds: string[];
  disabledCategories: EventCategory[];
  policies: { requireOrganizerReview: boolean; maxCapacity: number; allowInviteOnly: boolean; reportAutoHide: number; guestDataRetentionDays: number };
  integrations: { id: string; name: string; description: string; enabled: boolean }[];
  updatedAt: string;
}
