import { Landmark, Wine, MessagesSquare, Music, GraduationCap, Coffee, Hammer, Leaf, type LucideIcon } from 'lucide-react';
import type { EventCategory } from '@/types';

/** Generated poster palettes — strictly Forest / Ivory / Sage / Champagne (and their deep/light tones). All text pairs are AA. */
export const CATEGORY_META: Record<EventCategory, { icon: LucideIcon; bg: string; fg: string; accent: string; dot: string }> = {
  Summit: { icon: Landmark, bg: '#1F2526', fg: '#F2EDEB', accent: '#CFB68F', dot: '#1F2526' },
  Gala: { icon: Wine, bg: '#151717', fg: '#F2EDEB', accent: '#CFB68F', dot: '#CFB68F' },
  Forum: { icon: MessagesSquare, bg: '#A8A098', fg: '#151717', accent: '#1F2526', dot: '#A8A098' },
  Concert: { icon: Music, bg: '#CFB68F', fg: '#151717', accent: '#1F2526', dot: '#B49574' },
  Masterclass: { icon: GraduationCap, bg: '#EFEAE6', fg: '#1F2526', accent: '#9B816B', dot: '#9B816B' },
  Salon: { icon: Coffee, bg: '#5F5B5C', fg: '#F2EDEB', accent: '#E8D4B9', dot: '#5F5B5C' },
  Workshop: { icon: Hammer, bg: '#E8D4B9', fg: '#151717', accent: '#1F2526', dot: '#E2C9A5' },
  Retreat: { icon: Leaf, bg: '#E6E0DA', fg: '#151717', accent: '#5F5B5C', dot: '#8E8880' },
};
