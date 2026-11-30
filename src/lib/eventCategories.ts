import { EVENT_CATEGORIES, type EventCategory } from '@/types';

const LEGACY_CATEGORY_MAP: Record<string, EventCategory> = {
  Summit: 'Conferences & Conventions',
  Gala: 'Team-Building & Appreciation Events',
  Forum: 'Board, Shareholder & Networking Events',
  Concert: 'Product Launches',
  Masterclass: 'Workshops & Training',
  Salon: 'Board, Shareholder & Networking Events',
  Workshop: 'Workshops & Training',
  Retreat: 'Team-Building & Appreciation Events',
};

export function parseEventCategory(value: string | null | undefined): EventCategory | '' {
  if (!value) return '';
  return EVENT_CATEGORIES.find((category) => category === value) ?? LEGACY_CATEGORY_MAP[value] ?? '';
}

export function normalizeEventCategory(value: string): EventCategory {
  const category = parseEventCategory(value);
  if (category) return category;
  throw new Error(`Unsupported event category "${value}".`);
}
