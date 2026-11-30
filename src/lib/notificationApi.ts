import { z } from 'zod';
import type { AppNotification } from '@/types';
import { BackendApiError, backendRequest } from '@/lib/backend';

const rowSchema = z.object({
  id: z.string(),
  user_id: z.string().nullable().optional(),
  guest_id: z.string().nullable().optional(),
  type: z.string(),
  title: z.string(),
  message: z.string(),
  link: z.string().nullable().optional(),
  read: z.boolean(),
  created_at: z.string(),
});

const listSchema = z.object({ items: z.array(rowSchema), total: z.number() });

export function toNotification(row: z.infer<typeof rowSchema>): AppNotification {
  return {
    id: row.id,
    userId: row.user_id ?? row.guest_id ?? '',
    type: row.type as AppNotification['type'],
    title: row.title,
    message: row.message,
    link: row.link ?? undefined,
    read: row.read,
    createdAt: row.created_at,
  };
}

function unavailable(error: unknown): null {
  if (import.meta.env.DEV) console.warn('[notificationApi] API unavailable, using local notifications.', error);
  return null;
}

export async function loadNotifications(): Promise<AppNotification[] | null> {
  try {
    const pageSize = 200;
    let offset = 0;
    let total = Infinity;
    const items: AppNotification[] = [];
    while (offset < total) {
      const data = await backendRequest(`/api/notifications?limit=${pageSize}&offset=${offset}`, listSchema);
      items.push(...data.items.map(toNotification));
      total = data.total;
      offset += data.items.length;
      if (data.items.length === 0) break;
    }
    return items;
  } catch (error) {
    return unavailable(error);
  }
}

export async function markReadApi(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/notifications/${encodeURIComponent(id)}/read`, rowSchema, { method: 'POST' });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function markAllReadApi(): Promise<boolean | null> {
  try {
    await backendRequest('/api/notifications/read-all', z.object({ ok: z.boolean() }), { method: 'POST' });
    return true;
  } catch (error) {
    return unavailable(error);
  }
}

export async function deleteNotificationApi(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/notifications/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}
