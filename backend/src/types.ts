/** Row shapes returned by Supabase. Kept intentionally close to the SQL columns. */

export type UserRole = 'admin' | 'organizer' | 'participant';
export type AdminLevel = 'owner' | 'moderator' | 'analyst';
export type AccountStatus = 'active' | 'suspended';
export type EventStatus = 'draft' | 'published' | 'cancelled';
export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type RsvpState = 'invited' | 'accepted' | 'declined';
export type CheckInMethod = 'camera' | 'simulated' | 'manual' | 'code';
export type OutboxKind =
  | 'application_received'
  | 'decision_approved'
  | 'decision_rejected'
  | 'invitation'
  | 'reminder'
  | 'link_resent'
  | 'rsvp_confirmed'
  | 'announcement';

export interface DbUser {
  id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  job_title: string | null;
  interests: string[];
  student_id: string | null;
  phone: string | null;
  bio: string | null;
  avatar: string | null;
  status: AccountStatus;
  admin_level: AdminLevel | null;
  review: 'pending' | 'approved' | 'flagged' | null;
  suspended_reason: string | null;
  joined_at: string;
  last_active_at: string;
}

export interface DbEvent {
  id: string;
  title: string;
  description: string;
  category: string;
  poster: string | null;
  date: string;
  start_time: string;
  end_time: string;
  venue_id: string;
  organizer_id: string;
  organizer_name: string;
  organizer_contact: string;
  max_participants: number;
  registration_deadline: string | null;
  requirements: string[];
  slug: string;
  invite_expiry_hours: number;
  questions: string[];
  status: EventStatus;
  access: 'application' | 'invite';
  featured: boolean;
  budget: number;
  budget_plan: Record<string, number>;
  days: number;
  tags: string[];
  prices: Record<string, number>;
  vip_seats: number;
  tagline: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbRsvpGuest {
  id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  password_temporary: boolean;
  credentials_sent_at: string | null;
  department: string;
  job_title: string | null;
  interests: string[];
  student_id: string | null;
  phone: string | null;
  bio: string | null;
  avatar: string | null;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface DbRegistration {
  id: string;
  event_id: string;
  guest_id: string;
  status: RegistrationStatus;
  reference: string;
  source: string;
  answers: Record<string, string>;
  needs: string | null;
  consent_at: string | null;
  registered_at: string;
  decided_at: string | null;
  ticket_code: string;
  tier: 'general' | 'vip' | 'speaker';
  amount: number;
  manual: boolean;
  checked_in_at: string | null;
  check_in_method: CheckInMethod | null;
  note: string | null;
  rsvp: RsvpState | null;
  table_id: string | null;
}

export interface DbInvitation {
  id: string;
  registration_id: string;
  event_id: string;
  guest_id: string;
  token_hash: string | null;
  issued_at: string;
  expires_at: string;
  opened_at: string | null;
  response: 'accepted' | 'declined' | null;
  responded_at: string | null;
  revoked_at: string | null;
  send_count: number;
  migrated: boolean;
  direct: boolean;
}
