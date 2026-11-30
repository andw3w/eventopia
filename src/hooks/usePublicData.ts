/**
 * Shared read path for public pages: render from the local workspace immediately (also used by SSR),
 * then replace it with API data once the request resolves. If the API is unavailable the local data
 * simply stays in place.
 */
import { useEffect, useMemo, useState } from 'react';
import { useData } from '@/store/data';
import { findPublicEvent } from '@/lib/publicEvents';
import { loadCatalogue, loadEvent, type PublicEventSnapshot, type PublicSnapshot } from '@/lib/publicApi';

function useLocalSnapshot(): PublicSnapshot {
  const events = useData((s) => s.events);
  const venues = useData((s) => s.venues);
  const registrations = useData((s) => s.registrations);
  const sessions = useData((s) => s.sessions);
  return useMemo(() => ({ events, venues, registrations, sessions }), [events, venues, registrations, sessions]);
}

export function usePublicCatalogue(): PublicSnapshot {
  const local = useLocalSnapshot();
  const [remote, setRemote] = useState<PublicSnapshot | null>(null);

  useEffect(() => {
    let alive = true;
    void loadCatalogue().then((snapshot) => { if (alive && snapshot) setRemote(snapshot); });
    return () => { alive = false; };
  }, []);

  return remote ?? local;
}

export function usePublicEvent(slug: string | undefined): PublicEventSnapshot & { loading: boolean } {
  const local = useLocalSnapshot();
  const localEvent = findPublicEvent(local.events, slug);
  const [remote, setRemote] = useState<PublicEventSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let alive = true;
    setRemote(null);
    setLoading(true);
    void loadEvent(slug).then((snapshot) => {
      if (!alive) return;
      if (snapshot) setRemote(snapshot);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [slug]);

  // A 404 from the API is normally authoritative, but if this browser has a local copy of the
  // event (e.g. the API is running against an empty database) keep it usable rather than showing 404.
  const snapshot = remote && (remote.event || !localEvent)
    ? remote
    : { ...local, event: localEvent };
  return { ...snapshot, loading };
}
