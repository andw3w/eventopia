import { createHash, randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

const pick = (n: number) => {
  const bytes = randomBytes(n);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
};

/** Human-friendly application reference, e.g. EVT-7K2Q9M. */
export const referenceCode = () => `EVT-${pick(6)}`;

/** Ticket code matching the frontend format, e.g. AH-7K2Q-9M4P. */
export const ticketCode = () => {
  const s = pick(8);
  return `AH-${s.slice(0, 4)}-${s.slice(4)}`;
};

/** 256-bit RSVP token. Only its SHA-256 hash is stored in the database. */
export const invitationToken = () => randomBytes(32).toString('base64url');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** URL-safe slug from a title. */
export const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'event';

export const isoDate = (d = new Date()) => d.toISOString().slice(0, 10);
