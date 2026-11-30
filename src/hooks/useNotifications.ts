import { useEffect, useSyncExternalStore } from 'react';
import type { AppNotification } from '@/types';
import { useData } from '@/store/data';
import { loadNotifications } from '@/lib/notificationApi';

/** One shared cache so the bell, sidebar badge and notification center don't each fetch separately. */
let cache: AppNotification[] = [];
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const snapshot = () => cache;
export const subscribeNotifications = subscribe;
export const notificationSnapshot = snapshot;

export function setNotificationCache(items: AppNotification[]) {
  cache = items;
  listeners.forEach((l) => l());
}

export function getNotificationCache() {
  return cache;
}

/** Drop cached alerts when the signed-in account changes, so nobody sees another user's notifications. */
export function clearNotificationCache() {
  cache = [];
  listeners.forEach((l) => l());
}

/** API notifications when available; the localStorage list only until the first answer arrives. */
export function useNotifications() {
  const local = useData((s) => s.notifications);
  const remote = useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    let alive = true;
    void loadNotifications().then((items) => { if (alive && items) setNotificationCache(items); });
    return () => { alive = false; };
  }, []);

  return remote.length ? remote : local;
}
