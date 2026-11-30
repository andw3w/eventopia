import { useSyncExternalStore } from 'react';
import { useData } from '@/store/data';
import { useUI } from '@/store/ui';
import { toast } from '@/store/toast';
import { notificationSnapshot, setNotificationCache, subscribeNotifications } from '@/hooks/useNotifications';
import { deleteNotificationApi, markAllReadApi } from '@/lib/notificationApi';

/**
 * The sidebar / bottom-nav Alerts badge counts *new* alerts: unread notifications that arrived after
 * the user last acknowledged the badge (clicking Alerts or opening the notification center).
 * The top-bar bell keeps the full unread count — reading is a separate action.
 */
function allNotifications() {
  // Plain helper: never call a hook here (it runs from effects and click handlers).
  const remote = notificationSnapshot();
  return remote.length ? remote : useData.getState().notifications;
}

export function useNewAlertCount(userId: string | null | undefined) {
  const seen = useUI((s) => (userId ? s.alertsSeen[userId] : undefined) ?? '');
  const local = useData((s) => s.notifications);
  const remote = useSyncExternalStore(subscribeNotifications, notificationSnapshot, notificationSnapshot);
  const list = remote.length ? remote : local;
  return userId ? list.filter((n) => n.userId === userId && !n.read && n.createdAt > seen).length : 0;
}

/** Acknowledge every alert received so far — the badge disappears until a genuinely new one arrives. */
export function markAlertsSeen(userId: string | null | undefined) {
  if (!userId) return;
  const latest = allNotifications().reduce((m, n) => (n.userId === userId && n.createdAt > m ? n.createdAt : m), '');
  const stamp = latest > new Date().toISOString() ? latest : new Date().toISOString();
  const cur = useUI.getState().alertsSeen;
  if (cur[userId] && cur[userId] >= stamp) return;
  useUI.getState().set({ alertsSeen: { ...cur, [userId]: stamp } });
}

/** "Mark all as read" with an Undo toast. Returns how many were marked. */
export async function markAllReadWithUndo(userId: string | null | undefined) {
  if (!userId) return 0;
  const before = allNotifications().filter((n) => n.userId === userId && !n.read);
  if (!before.length) return 0;

  const done = await markAllReadApi();
  if (done === null) useData.getState().markAllRead(userId);
  else setNotificationCache(allNotifications().map((n) => (n.userId === userId ? { ...n, read: true } : n)));

  toast.success(`Marked ${before.length} as read`, undefined, {
    label: 'Undo',
    onClick: () => setNotificationCache([...before, ...allNotifications().filter((n) => !before.some((b) => b.id === n.id))]),
  });
  return before.length;
}

/** "Clear all notifications" — immediate, with Undo (the toast stays ~7s). Returns how many were cleared. */
export async function clearAllWithUndo(userId: string | null | undefined) {
  if (!userId) return 0;
  const before = allNotifications().filter((n) => n.userId === userId);
  if (!before.length) return 0;

  const results = await Promise.all(before.map((n) => deleteNotificationApi(n.id)));
  if (results.some((r) => r === null)) useData.getState().clearNotifications(userId);
  else setNotificationCache(allNotifications().filter((n) => n.userId !== userId));

  toast.info(`Cleared ${before.length} notification${before.length === 1 ? '' : 's'}`, undefined, {
    label: 'Undo',
    onClick: () => setNotificationCache([...before, ...allNotifications().filter((n) => !before.some((b) => b.id === n.id))]),
  });
  return before.length;
}
