import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { Suspense, useEffect, useState } from 'react';
import { useLocation, useOutlet } from 'react-router-dom';
import { AnimatePresence, motion, PresenceContext } from 'framer-motion';
import { page } from '@/animations/variants';
import type { Role } from '@/types';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPalette } from './CommandPalette';
import { Concierge } from '@/components/studio/Concierge';
import { WorkspaceSkeleton, SuspenseReveal, RouteGate } from '@/components/skeletons/RouteSkeleton';
import { useUI } from '@/store/ui';
import { useSeo } from '@/hooks/useSeo';
import { flatNav, ROLE_SHORT } from './nav';
import { useAdminWorkspaceData, useStaffEvents, useStaffVenues } from '@/hooks/useStaffData';
import { clearNotificationCache } from '@/hooks/useNotifications';

/**
 * Keeps rendering the route it was mounted with. Lets the outgoing page fade out
 * with its own content while the router has already moved on.
 */
function FrozenOutlet() {
  const outlet = useOutlet();
  const [frozen] = useState(outlet);
  return frozen;
}

/** Role workspace shell: one grouped sidebar for every screen — a hover rail on md+, a drawer on phones. */
export function AppShell({ role }: { role: Role }) {
  useStaffEvents();
  useStaffVenues();
  const adminData = useAdminWorkspaceData(role === 'admin');
  const [search, setSearch] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const loc = useLocation();
  const conciergeOpen = useUI((s) => s.conciergeOpen);

  // Every signed-in view is private: noindex, no canonical/OG. Nav label is the fallback title; a page's
  // PageHeader title (priority 1) overrides it.
  const navLabel = flatNav(role).filter((i) => loc.pathname === i.to || (i.to !== `/${role}` && loc.pathname.startsWith(i.to + '/'))).sort((a, b) => b.to.length - a.to.length)[0]?.label;
  useSeo({ title: `${navLabel ?? 'Studio'} · ${ROLE_SHORT[role]}` }, 0);
  // Scroll padding for sticky chrome only applies inside the shell (the public site has its own masthead).
  useEffect(() => { const h = document.documentElement; h.classList.add('app-scroll'); return () => h.classList.remove('app-scroll'); }, []);
  useEffect(() => setMobileNavOpen(false), [loc.pathname]);
  // A new signed-in session must not inherit the previous account's cached alerts.
  useEffect(() => { clearNotificationCache(); }, []);
  const toTop = () => window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches?.('input, textarea, select, [contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((s) => !s); }
      else if (e.key === '/' && !typing) { e.preventDefault(); setSearch(true); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only z-[100] rounded-lg bg-brand px-4 py-2 text-brand-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <Sidebar role={role} mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col" data-sb-flip>
        <Topbar role={role} onSearch={() => setSearch(true)} onMenu={() => setMobileNavOpen(true)} />
        <main id="main" className="pb-safe-nav mx-auto w-full max-w-content flex-1 px-[var(--space-page)] pt-5 md:pt-8" tabIndex={-1}>
          {role === 'admin' && adminData.loading && <p role="status" className="mb-4 text-sm text-muted">Refreshing admin data from the database…</p>}
          {role === 'admin' && adminData.error && <p role="alert" className="mb-4 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">Some admin data could not be refreshed from the database. Previously loaded records may be shown until the connection is restored.</p>}
          {/* Page transition: quick fade-out (120ms) → fade/rise-in (240ms). mode="wait" prevents overlapping pages during rapid navigation. */}
          <AnimatePresence mode="wait" onExitComplete={toTop}>
            <motion.div key={loc.pathname} variants={page} initial="initial" animate="enter" exit="exit">
              {/* Isolate page content from the route presence: layout-projected children (layoutId pills)
                  otherwise register with it and can stall mode="wait" exits indefinitely. */}
              <PresenceContext.Provider value={null}>
                <RouteGate pathname={loc.pathname} skeleton={<WorkspaceSkeleton pathname={loc.pathname} />}>
                  <Suspense fallback={<WorkspaceSkeleton pathname={loc.pathname} />}>
                    <SuspenseReveal><ErrorBoundary resetKey={loc.pathname}><FrozenOutlet /></ErrorBoundary></SuspenseReveal>
                  </Suspense>
                </RouteGate>
              </PresenceContext.Provider>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <CommandPalette open={search} onClose={() => setSearch(false)} role={role} />
      <Concierge role={role} />
    </div>
  );
}
