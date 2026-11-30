/**
 * Store schema migration → v5 ("Elevation II" guest model).
 *
 * One pure function upgrades BOTH the raw seed and a saved v4 snapshot, so fresh installs and existing
 * browsers end up in exactly the same shape:
 *  - events: gain a unique public `slug`; the per-event auto-approve flag is retired (every application
 *    is reviewed by the organizer).
 *  - users: guest records (role `participant`) lose any password — guests never sign in. Staff keep a
 *    legacy plain-text password only until auth.ts hashes it (PBKDF2) on first load.
 *  - registrations become applications: they gain a public reference code and a source.
 *  - approved applications become ACCEPTED invitations (same IDs, so passes, check-ins, evaluations and
 *    certificates stay linked). Their tokenHash is null: no live link exists until one is (re)issued.
 *  - new collections: invitations, outbox.
 * Idempotent: running it on v5 data changes nothing.
 */
import type { CampusEvent, Invitation, OutboxMessage, Registration } from '@/types';
import type { SeedData } from './seed';
import type { V6Extras } from './migrateV6';

export type V5Data = Omit<SeedData, keyof V6Extras>;
import { referenceFromId } from '@/lib/crypto';
import { invitationExpiry } from '@/lib/invitations';

export type LegacyEvent = Omit<CampusEvent, 'slug'> & { slug?: string; requiresApproval?: boolean };
export type LegacyRegistration = Omit<Registration, 'reference'> & { reference?: string };
export type RawData = Omit<SeedData, 'events' | 'registrations' | 'invitations' | 'outbox' | keyof V6Extras> & {
  events: LegacyEvent[]; registrations: LegacyRegistration[]; invitations?: Invitation[]; outbox?: OutboxMessage[];
};

export const slugify = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’'"]/g, '').toLowerCase()
    .replace(/\(draft\)/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72).replace(/-+$/, '') || 'event';

/** A slug not used by any other event (appends -2, -3… on collision). */
export function uniqueSlug(title: string, taken: Set<string>) {
  const base = slugify(title);
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  taken.add(slug);
  return slug;
}

export function toV5(raw: RawData): V5Data {
  const taken = new Set<string>(raw.events.map((e) => e.slug).filter((x): x is string => !!x));
  const events: CampusEvent[] = raw.events.map(({ requiresApproval: _retired, ...e }) => ({ ...e, slug: e.slug || uniqueSlug(e.title, taken) }));
  const byId = new Map(events.map((e) => [e.id, e]));

  const users = raw.users.map((u) => {
    if (u.role !== 'participant') return u;
    const { password: _never, passwordHash: _h, passwordSalt: _s, passwordIter: _i, ...guest } = u;
    return guest;
  });

  const registrations: Registration[] = raw.registrations.map((r) => ({
    ...r,
    reference: r.reference || referenceFromId(r.id),
    source: r.source ?? (r.manual ? 'manual' : 'migrated'),
  }));

  const invitations: Invitation[] = raw.invitations ? [...raw.invitations] : [];
  const invited = new Set(invitations.map((i) => i.registrationId));
  for (const r of registrations) {
    if (r.status !== 'approved' || invited.has(r.id)) continue;
    const e = byId.get(r.eventId);
    const issuedAt = r.decidedAt ?? r.registeredAt;
    invitations.push({
      id: `inv-${r.id}`, registrationId: r.id, eventId: r.eventId, guestId: r.userId,
      tokenHash: null, issuedAt, expiresAt: e ? invitationExpiry(e, issuedAt) : issuedAt,
      response: 'accepted', respondedAt: issuedAt, sendCount: 1, migrated: true,
    });
  }

  return { ...raw, users, events, registrations, invitations, outbox: raw.outbox ?? [] };
}
