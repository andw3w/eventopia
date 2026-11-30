/**
 * Build-time pre-rendering entry (Vite SSR build → scripts/prerender.mjs). Renders the public, indexable
 * pages to static HTML so crawlers and link previews get real content and metadata without running JS.
 * Only event-level data from the seed is rendered: no applicant data can appear in this output.
 * The browser then takes over with a normal client render (see main.tsx).
 */
import { StrictMode, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { MotionProvider } from '@/animations/MotionProvider';
import { useData } from '@/store/data';
import { DEFAULT_DESCRIPTION, SITE_NAME } from '@/hooks/useSeo';
import { eventJsonLd, isPublicEvent } from '@/lib/publicEvents';
import { fmtDate } from '@/lib/utils';
import Landing from '@/pages/Landing';
import PublicEvents from '@/pages/public/Events';
import PublicEventDetail from '@/pages/public/EventDetail';
import PrivacyPage from '@/pages/public/Privacy';
import { Route, Routes } from 'react-router-dom';

export interface PrerenderRoute {
  path: string;
  title: string;
  description: string;
  type: 'website' | 'event';
  jsonLd?: object;
  lastmod?: string;
  priority: number;
}

export function routes(origin: string): PrerenderRoute[] {
  const { events, venues, registrations } = useData.getState();
  const list: PrerenderRoute[] = [
    { path: '/', title: 'Eventopia · The Evening, Composed', description: DEFAULT_DESCRIPTION, type: 'website', priority: 1 },
    { path: '/events', title: `Events · ${SITE_NAME}`, description: 'The season at Aurelia House: summits, galas, salons and masterclasses. Browse what’s on and apply to attend — no account needed.', type: 'website', priority: 0.9 },
    { path: '/privacy', title: `Privacy notice · ${SITE_NAME}`, description: 'How Eventopia and event organizers use the details you share when applying to attend an event.', type: 'website', priority: 0.3 },
  ];
  for (const e of events.filter(isPublicEvent)) {
    const venue = venues.find((v) => v.id === e.venueId);
    list.push({
      path: `/events/${e.slug}`,
      title: `${e.title} · ${SITE_NAME}`,
      description: `${fmtDate(e.date, 'EEEE, MMMM d')} · ${venue?.name ?? 'Aurelia House'}. ${e.tagline ?? e.description.slice(0, 120)}`,
      type: 'event',
      // Aggregate counts only (seats left) — eventJsonLd never reads applicant identities.
      jsonLd: eventJsonLd(e, venue, registrations, origin),
      lastmod: e.updatedAt.slice(0, 10),
      priority: e.status === 'cancelled' ? 0.4 : 0.8,
    });
  }
  return list;
}

function Shell({ url, children }: { url: string; children: ReactNode }) {
  return <StrictMode><StaticRouter location={url}><MotionProvider>{children}</MotionProvider></StaticRouter></StrictMode>;
}

export function render(url: string): string {
  return renderToString(
    <Shell url={url}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/events" element={<PublicEvents />} />
        <Route path="/events/:slug" element={<PublicEventDetail />} />
        <Route path="/privacy" element={<PrivacyPage />} />
      </Routes>
    </Shell>,
  );
}
