import { Building2, GraduationCap, Handshake, Landmark, MessagesSquare, Rocket, Store, type LucideIcon } from 'lucide-react';
import type { EventCategory } from '@/types';

/** Generated poster palettes — strictly Forest / Ivory / Sage / Champagne (and their deep/light tones). All text pairs are AA. */
/** Defensive lookup: legacy/local category strings must never crash a page. */
export const categoryMeta = (category: string) => CATEGORY_META[category as EventCategory] ?? CATEGORY_META['Conferences & Conventions'];

export const CATEGORY_META: Record<EventCategory, { icon: LucideIcon; bg: string; fg: string; accent: string; dot: string }> = {
  'Conferences & Conventions': { icon: Landmark, bg: '#1F2526', fg: '#F2EDEB', accent: '#CFB68F', dot: '#1F2526' },
  'Trade Shows & Exhibitions': { icon: Store, bg: '#151717', fg: '#F2EDEB', accent: '#CFB68F', dot: '#CFB68F' },
  'Workshops & Training': { icon: GraduationCap, bg: '#EFEAE6', fg: '#1F2526', accent: '#9B816B', dot: '#9B816B' },
  'Product Launches': { icon: Rocket, bg: '#CFB68F', fg: '#151717', accent: '#1F2526', dot: '#B49574' },
  'Team-Building & Appreciation Events': { icon: Handshake, bg: '#E8D4B9', fg: '#151717', accent: '#1F2526', dot: '#E2C9A5' },
  'Board, Shareholder & Networking Events': { icon: Building2, bg: '#A8A098', fg: '#151717', accent: '#1F2526', dot: '#A8A098' },
};
