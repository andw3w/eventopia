import { Bell, Gauge, Wallet, CalendarClock, CheckCircle2, ClipboardList, Award, MapPin, Megaphone, QrCode, UserCheck, XCircle, MessageSquareHeart, Settings2, type LucideIcon } from 'lucide-react';
import type { NotificationType } from '@/types';

export const NOTIFY_META: Record<NotificationType, { icon: LucideIcon; label: string; color: string }> = {
  registration: { icon: ClipboardList, label: 'Registration', color: 'text-info bg-info/10' },
  approval: { icon: CheckCircle2, label: 'Approval', color: 'text-success bg-success/10' },
  rejection: { icon: XCircle, label: 'Rejection', color: 'text-danger bg-danger/10' },
  reminder: { icon: Bell, label: 'Reminder', color: 'text-warning bg-warning/10' },
  schedule: { icon: CalendarClock, label: 'Schedule change', color: 'text-warning bg-warning/10' },
  venue: { icon: MapPin, label: 'Venue', color: 'text-gold bg-brand/10' },
  announcement: { icon: Megaphone, label: 'Announcement', color: 'text-gold bg-brand/10' },
  ticket: { icon: QrCode, label: 'Digital pass', color: 'text-forest bg-champagne/30 dark:text-champagne dark:bg-champagne/10' },
  attendance: { icon: UserCheck, label: 'Attendance', color: 'text-success bg-success/10' },
  evaluation: { icon: MessageSquareHeart, label: 'Evaluation', color: 'text-info bg-info/10' },
  certificate: { icon: Award, label: 'Certificate', color: 'text-gold bg-champagne/25' },
  capacity: { icon: Gauge, label: 'Capacity', color: 'text-warning bg-warning/10' },
  budget: { icon: Wallet, label: 'Budget', color: 'text-gold bg-champagne/20' },
  system: { icon: Settings2, label: 'System', color: 'text-muted bg-surface2' },
};

const FALLBACK_META = { icon: Bell, label: 'Notification', color: 'text-muted bg-surface2' };
/** Unknown/legacy notification types must never crash the bell or Alerts page. */
export const metaOf = (type: string) => NOTIFY_META[type as NotificationType] ?? FALLBACK_META;

/** Map a notification deep-link to a route that exists for the viewer's role. */
export function resolveLink(link: string | undefined, role: 'admin' | 'organizer' | 'participant'): string | undefined {
  if (!link) return undefined;
  const m = link.match(/^\/(admin|organizer|participant)(\/.*)?$/);
  if (!m) return link;
  const rest = m[2] ?? '';
  if (m[1] === role) return link;
  if (role === 'participant') return '/guest/access';
  if (role === 'admin') {
    const known = [
      '/events', '/organizers', '/oversight', '/moderation', '/bookings', '/scanner',
      '/announcements', '/content', '/analytics', '/reports', '/notifications',
      '/platform', '/audit', '/access', '/settings', '/venues', '/users', '/profile',
      '/help', '/tickets', '/budget', '/attendees', '/schedule', '/mobile',
    ];
    if (rest === '' || rest === '/') return '/admin';
    if (known.some((p) => rest === p || rest.startsWith(p + '/'))) return `/admin${rest}`;
    return '/admin/notifications';
  }
  return rest.startsWith('/events/') ? `/organizer${rest}` : `/organizer${rest || ''}`;
}
