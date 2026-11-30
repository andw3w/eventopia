import type { CampusEvent, EventCategory } from '@/types';

/**
 * Bundled event photography (public/images/events, AI-generated for the demo; 1280px + 640px WebP).
 * An organizer-uploaded poster always wins; otherwise a photo is chosen per seed event, then per
 * category, so events created in the demo also get a fitting image.
 */
export type PhotoKey = 'gala' | 'chamber' | 'family-concert' | 'jazz' | 'roundtable' | 'breakfast' | 'summit' | 'forum' | 'floral' | 'retreat';

const BY_EVENT: Record<string, PhotoKey> = {
  'e-gala': 'gala', 'e-draft': 'gala', 'e-ceo': 'gala',
  'e-aurelia': 'chamber', 'e-quartet': 'family-concert', 'e-cancel': 'family-concert',
  'e-jazz': 'jazz', 'e-spring': 'jazz',
  'e-ai': 'roundtable', 'e-dataviz': 'roundtable',
  'e-founders': 'breakfast',
  'e-nordic': 'summit', 'e-ux': 'summit', 'e-arch': 'summit',
  'e-forum': 'forum', 'e-climate': 'forum',
  'e-floral': 'floral', 'e-craft': 'floral',
  'e-wellness': 'retreat', 'e-zero': 'retreat',
};
const BY_CATEGORY: Record<EventCategory, PhotoKey> = {
  'Conferences & Conventions': 'summit',
  'Trade Shows & Exhibitions': 'forum',
  'Workshops & Training': 'floral',
  'Product Launches': 'chamber',
  'Team-Building & Appreciation Events': 'gala',
  'Board, Shareholder & Networking Events': 'breakfast',
};

export const photoSrc = (k: PhotoKey, small = false) => `/images/events/${k}${small ? '-sm' : ''}.webp`;

export function eventPhoto(e: Pick<CampusEvent, 'id' | 'category'>): PhotoKey {
  return BY_EVENT[e.id] ?? BY_CATEGORY[e.category] ?? 'gala';
}
