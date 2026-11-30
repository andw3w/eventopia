import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Role, User } from '@/types';
import { backendRequest } from '@/lib/backend';
import { clearNotificationCache } from '@/hooks/useNotifications';
import { z } from 'zod';

/**
 * Staff sessions (organizers and the internal admin). Guests have NO session here — they never sign in;
 * they reach protected event info through their private RSVP link (/rsvp/:token, /guest/:token).
 * Supabase credentials and tokens are handled only by the backend.
 */
interface SessionState {
  userId: string | null;
  /** The profile returned by Supabase through the backend — the only staff identity in the app. */
  user: User | null;
  /** True until /api/me has confirmed (or cleared) the session on page load. */
  hydrating: boolean;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: true; user: User } | { ok: false; error: string }>;
  registerOrganizer: (input: { name: string; email: string; company: string; jobTitle?: string; password: string }) =>
    Promise<{ ok: true; user: User } | { ok: false; error: string }>;
  logout: () => Promise<void>;
}

export const homeFor = (role: Role) => (role === 'admin' ? '/admin' : role === 'organizer' ? '/organizer' : '/guest/access');
export const isStaff = (u: Pick<User, 'role'> | null | undefined): u is User => !!u && u.role !== 'participant';

const profileSchema = z.object({
  id: z.string(),
  auth_user_id: z.string().uuid().nullable(),
  name: z.string(),
  email: z.string().email(),
  role: z.enum(['admin', 'organizer']),
  department: z.string(),
  job_title: z.string().nullable().optional(),
  interests: z.array(z.enum(['Design', 'Sustainability', 'AI & Tech', 'Executive'])).nullable().optional(),
  student_id: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  avatar: z.string().nullable().optional(),
  status: z.enum(['active', 'suspended']),
  admin_level: z.enum(['owner', 'moderator', 'analyst']).nullable().optional(),
  review: z.enum(['pending', 'approved', 'flagged']).nullable().optional(),
  suspended_reason: z.string().nullable().optional(),
  joined_at: z.string(),
  last_active_at: z.string(),
});

const loginResponseSchema = z.object({ user: profileSchema });
const registrationResponseSchema = z.object({ user: profileSchema });
const meResponseSchema = profileSchema.extend({ unread_notifications: z.number().optional() });
const logoutResponseSchema = z.object({ signed_out: z.boolean() });

function mapProfile(profile: z.infer<typeof profileSchema>): User {
  return {
    id: profile.id,
    authUserId: profile.auth_user_id ?? undefined,
    name: profile.name,
    email: profile.email,
    role: profile.role,
    department: profile.department,
    jobTitle: profile.job_title ?? undefined,
    interests: profile.interests ?? undefined,
    studentId: profile.student_id ?? undefined,
    phone: profile.phone ?? undefined,
    bio: profile.bio ?? undefined,
    avatar: profile.avatar,
    status: profile.status,
    adminLevel: profile.admin_level ?? undefined,
    review: profile.review ?? undefined,
    suspendedReason: profile.suspended_reason ?? undefined,
    joinedAt: profile.joined_at,
    lastActiveAt: profile.last_active_at,
  };
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: null,
      user: null,
      hydrating: true,
      hydrate: async () => {
        try {
          const profile = await backendRequest('/api/me', meResponseSchema);
          const user = mapProfile(profile);
          set({ user, userId: user.id, hydrating: false });
        } catch {
          // No valid cookie: stay signed out. The backend is the authority, not local storage.
          set({ user: null, userId: null, hydrating: false });
        }
      },
      login: async (email, password) => {
        try {
          const response = await backendRequest('/api/auth/login', loginResponseSchema, {
            method: 'POST',
            body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
          });
          const user = mapProfile(response.user);
          set({ user, userId: user.id, hydrating: false });
          return { ok: true, user };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : 'Could not complete sign-in.' };
        }
      },
      registerOrganizer: async (input) => {
        try {
          const response = await backendRequest('/api/auth/register', registrationResponseSchema, {
            method: 'POST',
            body: JSON.stringify({
              name: input.name,
              email: input.email.trim().toLowerCase(),
              company: input.company,
              job_title: input.jobTitle,
              password: input.password,
            }),
          });
          const user = mapProfile(response.user);
          set({ user, userId: user.id, hydrating: false });
          return { ok: true, user };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : 'Could not create the organizer account.' };
        }
      },
      logout: async () => {
        set({ user: null, userId: null, hydrating: false });
        clearNotificationCache();
        await backendRequest('/api/auth/logout', logoutResponseSchema, { method: 'POST' }).catch(() => undefined);
      },
    }),
    {
      name: 'eventopia:session',
      storage: createJSONStorage(() => localStorage),
      version: 4,
      // Only cache the profile so the shell can paint before /api/me answers; hydrate() always replaces it.
      partialize: (s) => ({ userId: s.userId, user: s.user }) as SessionState,
      migrate: () => ({ userId: null, user: null, hydrating: false }),
    },
  ),
);

export const useCurrentUser = () => useSession((s) => s.user);
