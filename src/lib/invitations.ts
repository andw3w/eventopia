import type { CampusEvent } from '@/types';

/** Default life of an RSVP invitation link. */
export const DEFAULT_INVITE_HOURS = 7 * 24;

/**
 * When an invitation issued at `issuedAt` expires (decision 3): the event's own setting (default 7 days),
 * but never later than 24 h before doors — guests need time to plan. If doors are less than 24 h away,
 * the link stays valid until doors open.
 */
export function invitationExpiry(e: Pick<CampusEvent, 'date' | 'startTime' | 'inviteExpiryHours'>, issuedAt: string) {
  const issued = new Date(issuedAt).getTime();
  const doors = new Date(`${e.date}T${e.startTime || '09:00'}:00`).getTime();
  const wanted = issued + (e.inviteExpiryHours ?? DEFAULT_INVITE_HOURS) * 3600_000;
  let cap = doors - 24 * 3600_000;
  if (cap <= issued) cap = doors;
  return new Date(Math.max(issued, Math.min(wanted, cap))).toISOString();
}
