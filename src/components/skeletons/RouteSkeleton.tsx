import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { preloadPath } from '@/routes/preload';
import { Skeleton as S } from '@/components/ui/Misc';
import { LogoMark } from '@/components/brand/Logo';
import { cn } from '@/lib/utils';

/**
 * Route-level loading placeholders that mirror each page's real layout — same containers, grid
 * columns, card paddings and heights — so swapping skeleton → page causes no layout shift.
 *
 * Timing: the skeleton fades in after a short delay (fast loads never flash it) and the page that
 * replaces it fades in (see SuspenseReveal), so there's never a hard cut.
 */

// ---------------------------------------------------------------- timing
/** How long a page's skeleton stays on screen after an in-app navigation (tune here). */
export const SKELETON_MIN_MS = 750;
/** Fade of the real page replacing its skeleton. */
const REVEAL_MS = 320;

// Full page loads have the brand intro as their loading state, so the first route render (and any
// redirect it triggers right away) is not gated. Every later navigation is.
const appStart = typeof performance !== 'undefined' ? performance.now() : 0;
const isInitialLoad = () => typeof performance === 'undefined' || performance.now() - appStart < 900;
/** Routes that only redirect elsewhere — gating them would show two skeletons in a row. */
const REDIRECTS = /^\/(participant(\/|$)|dashboard$|organizer\/registrations$)/;
/** The landing page never shows a skeleton: the brand intro (or nothing) leads straight into it. */
export const NO_SKELETON = /^\/$/;

/**
 * Shows `skeleton` for SKELETON_MIN_MS after an in-app navigation, then the page. The page's code is
 * prefetched meanwhile, so the swap is usually instant; if it isn't, the Suspense fallback (the same
 * skeleton) simply continues without restarting its fade.
 */
export function RouteGate({ pathname, skeleton, children }: { pathname: string; skeleton: ReactNode; children: ReactNode }) {
  const [ready, setReady] = useState(() => isInitialLoad() || REDIRECTS.test(pathname) || NO_SKELETON.test(pathname));
  useEffect(() => {
    if (ready) return;
    preloadPath(pathname);
    const t = window.setTimeout(() => { handoffAt = performance.now(); setReady(true); }, SKELETON_MIN_MS);
    return () => window.clearTimeout(t);
  }, [ready, pathname]);
  return <>{ready ? children : skeleton}</>;
}

// ---------------------------------------------------------------- reveal coordination
let pendingReveal = false;
let lastSkeletonEnd = -1e9;
/** When a RouteGate last handed over to its page (React.lazy suspends once even for a cached chunk). */
let handoffAt = -1e9;
/** Shimmer period (index.css .skeleton::after); every skeleton shares one clock so swaps don't jump. */
const SHIMMER_MS = 1600;
/** Marks that a skeleton was on screen, so the content that replaces it fades in. */
function useMarkShown() {
  useLayoutEffect(() => { pendingReveal = true; return () => { lastSkeletonEnd = performance.now(); }; }, []);
}

/** Wrap lazy content inside a Suspense boundary: fades the page in only if a skeleton preceded it. */
export function SuspenseReveal({ children }: { children: ReactNode }) {
  return <><RevealProbe />{children}</>;
}
function RevealProbe() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!pendingReveal) return;
    pendingReveal = false;
    // The probe renders nothing visible; fade the element that follows it (the page root).
    const el = ref.current?.nextElementSibling as HTMLElement | null;
    if (!el || document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0, transform: 'translate3d(0,6px,0)' }, { opacity: 1, transform: 'none' }], { duration: REVEAL_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, []);
  return <span ref={ref} data-reveal-anchor hidden />;
}

function Frame({ children, className, label = 'Loading page' }: { children: ReactNode; className?: string; label?: string }) {
  // A skeleton that directly continues another (gate → Suspense fallback) must not fade in again.
  const [{ continued, phase }] = useState(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    return { continued: now - Math.max(lastSkeletonEnd, handoffAt) < 150, phase: -Math.round(now % SHIMMER_MS) };
  });
  useMarkShown();
  return (
    <div className={cn('route-sk', continued && 'route-sk-cont', className)} style={{ ['--sk-phase' as string]: `${phase}ms` }} role="status" aria-live="polite" aria-busy="true" data-testid="route-skeleton">
      <span className="sr-only">{label}…</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- building blocks
const Card = ({ className, children }: { className?: string; children?: ReactNode }) => <div className={cn('card', className)}>{children}</div>;
const Pill = ({ w = 'w-20', h = 'h-9', className }: { w?: string; h?: string; className?: string }) => <S className={cn(h, w, 'rounded-full', className)} />;
const Line = ({ w = 'w-full', h = 'h-3' }: { w?: string; h?: string }) => <S className={cn(h, w)} />;
const times = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Same centred max-width as the page root. */
const Wrap = ({ w, children }: { w: string; children: ReactNode }) => <div className={cn('mx-auto', w)}>{children}</div>;
const wrap = (w: string, f: () => ReactNode) => () => <Wrap w={w}>{f()}</Wrap>;

/** Mirrors PageHeader: eyebrow, 2.35rem title, description, actions bottom-right. */
function Header({ actions = 0, desc = 2, back, title = 'w-72', wideAction }: { actions?: number; desc?: number; back?: boolean; title?: string; wideAction?: boolean }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-8 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 max-w-3xl flex-1">
        {back && <div className="mb-3 flex h-10 items-center"><S className="h-4 w-28" /></div>}
        <S className="mb-3 h-3 w-36" />
        <S className={cn('sk-title h-9 max-w-full sm:h-10', title)} />
        {desc > 0 && <div className="mt-3 max-w-2xl space-y-2">{times(desc).map((i) => <Line key={i} h="h-3.5" w={i === desc - 1 ? 'w-3/5' : 'w-full'} />)}</div>}
      </div>
      {actions > 0 && <div className="flex gap-2">{times(actions).map((i) => <S key={i} className={cn('h-10 rounded-control', i === actions - 1 ? (wideAction ? 'w-40' : 'w-32') : 'w-24')} />)}</div>}
    </div>
  );
}
function Stats({ n = 4, h = 'h-[104px]', cols }: { n?: number; h?: string; cols?: string }) {
  return (
    <div className={cn('mb-6 grid grid-cols-2 gap-4', cols ?? (n === 3 ? 'lg:grid-cols-3' : n === 6 ? 'md:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-4'))}>
      {times(n).map((i) => (
        <Card key={i} className={cn('flex flex-col justify-between p-4', h)}>
          <div className="flex items-center justify-between"><Line w="w-20" /><S className="h-7 w-7 rounded-lg" /></div>
          <div className="space-y-2"><S className="h-7 w-16" /><Line w="w-24" h="h-2.5" /></div>
        </Card>
      ))}
    </div>
  );
}
/** Select · chips · search row. */
function Toolbar({ select = true, chips = 0, search = false, right = 0 }: { select?: boolean; chips?: number; search?: boolean; right?: number }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      {select && <S className="h-10 w-64 rounded-control" />}
      {chips > 0 && <div className="flex gap-1.5">{times(chips).map((i) => <Pill key={i} w={i === 0 ? 'w-16' : 'w-24'} />)}</div>}
      <div className="ml-auto flex gap-2">
        {search && <S className="h-10 w-60 rounded-control" />}
        {times(right).map((i) => <S key={i} className="h-10 w-28 rounded-control" />)}
      </div>
    </div>
  );
}
function PanelHead({ action }: { action?: boolean }) {
  return <div className="mb-5 flex items-start justify-between"><div className="space-y-2"><S className="h-4 w-36" /><Line w="w-48" h="h-2.5" /></div>{action && <Pill w="w-24" h="h-8" />}</div>;
}
function Table({ rows = 8, cols = 5, avatar = true, check = false, thumb = false }: { rows?: number; cols?: number; avatar?: boolean; check?: boolean; thumb?: boolean }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-4 border-b border-line/70 bg-surface2/40 px-5 py-3">
        {check && <S className="h-4 w-4 rounded" />}<Line w="w-24" h="h-2.5" />
        <div className="ml-auto hidden gap-10 md:flex">{times(cols - 1).map((i) => <Line key={i} w="w-14" h="h-2.5" />)}</div>
      </div>
      <div className="divide-y divide-line/60">
        {times(rows).map((i) => (
          <div key={i} className="flex h-[58px] items-center gap-3 px-5">
            {check && <S className="h-4 w-4 rounded" />}
            {thumb ? <S className="h-9 w-12 rounded-md" /> : avatar && <S className="h-9 w-9 rounded-full" />}
            <div className="min-w-0 flex-1 space-y-2"><Line w={i % 2 ? 'w-40' : 'w-48'} h="h-3.5" /><Line w="w-56 max-w-full" h="h-2.5" /></div>
            <div className="hidden items-center gap-8 md:flex">
              {times(cols - 2).map((c) => <Line key={c} w={c === 0 ? 'w-20' : 'w-12'} />)}
              <Pill w="w-24" h="h-7" />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
function ListRows({ rows = 6, card = true, aside = true }: { rows?: number; card?: boolean; aside?: boolean }) {
  const body = times(rows).map((i) => (
    <div key={i} className={cn('flex items-center gap-3 px-4 py-3', !card && 'rounded-xl border border-line/70')}>
      <S className="h-9 w-9 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2"><Line w={i % 2 ? 'w-36' : 'w-44'} h="h-3.5" /><Line w="w-52 max-w-full" h="h-2.5" /></div>
      {aside && <><Pill w="w-20" h="h-6" /><div className="hidden gap-1 sm:flex">{times(3).map((x) => <S key={x} className="h-7 w-7 rounded-lg" />)}</div></>}
    </div>
  ));
  return card ? <Card className="divide-y divide-line/60 overflow-hidden">{body}</Card> : <div className="space-y-2">{body}</div>;
}
function Chart({ h = 'h-56', bars }: { h?: string; bars?: boolean }) {
  const H = [42, 58, 35, 66, 52, 80, 61, 72, 48, 88, 64, 76];
  return (
    <div className={cn('relative flex items-end gap-2 border-b border-l border-line/50 pb-px pl-px', h)}>
      {bars ? H.map((v, i) => <div key={i} className="skeleton flex-1 rounded-t-md" style={{ height: `${v}%` }} />)
        : <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full text-surface2"><path d="M0 80 C30 70 50 85 80 60 S130 30 160 55 S220 20 250 40 S290 25 300 30 V100 H0Z" fill="currentColor" /></svg>}
    </div>
  );
}
function Donut({ size = 'h-40 w-40' }: { size?: string }) {
  return <div className={cn('mx-auto rounded-full border-[14px] border-surface2', size)} />;
}
function MediaCard({ img = 'aspect-[16/10]', foot = true }: { img?: string; foot?: boolean }) {
  return (
    <Card className="overflow-hidden">
      <S className={cn('rounded-none', img)} />
      <div className="flex gap-3 p-4">
        <S className="h-[52px] w-11 shrink-0 rounded-lg" />
        <div className="flex-1 space-y-2 pt-0.5"><Line w="w-4/5" h="h-4" /><Line w="w-3/5" h="h-2.5" /><Line w="w-2/5" h="h-2.5" /></div>
      </div>
      {foot && <div className="flex items-center justify-between border-t border-line/60 px-4 py-3"><Line w="w-20" h="h-2.5" /><div className="flex gap-1">{times(3).map((i) => <S key={i} className="h-7 w-7 rounded-lg" />)}</div></div>}
    </Card>
  );
}
function Field({ w = 'w-full', h = 'h-11', label = 'w-28' }: { w?: string; h?: string; label?: string }) {
  return <div className={cn('space-y-2', w)}><Line w={label} h="h-3" /><S className={cn('rounded-control', h)} /></div>;
}
function FormCard({ fields = 4, className, title = true }: { fields?: number; className?: string; title?: boolean }) {
  return <Card className={cn('space-y-5 p-5 sm:p-6', className)}>{title && <PanelHead />}{times(fields).map((i) => <Field key={i} h={i === fields - 1 && fields > 3 ? 'h-24' : 'h-11'} />)}</Card>;
}

// ---------------------------------------------------------------- workspace pages
const W = {
  orgHome: () => (
    <>
      <div className="mb-8 space-y-3"><S className="h-3 w-40" /><S className="sk-title h-12 w-[26rem] max-w-full" /><Line w="w-80 max-w-full" h="h-3.5" /></div>
      <div className="mb-6 grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <S className="h-[300px] rounded-2xl" />
        <div className="grid grid-cols-2 gap-4">{times(4).map((i) => <Card key={i} className="flex flex-col justify-between p-4"><S className="h-8 w-8 rounded-lg" /><div className="space-y-2"><S className="h-8 w-14" /><Line w="w-24" h="h-2.5" /></div></Card>)}</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5"><PanelHead action /><div className="flex items-center justify-around py-4">{times(3).map((i) => <S key={i} className="h-24 w-24 rounded-full" />)}</div></Card>
        <Card className="p-5"><PanelHead action /><div className="grid grid-cols-4 gap-4 py-4">{times(8).map((i) => <S key={i} className="mx-auto h-14 w-14 rounded-full" />)}</div></Card>
      </div>
    </>
  ),
  adminHome: () => (
    <>
      <Header desc={1} title="w-80" />
      <Stats n={6} h="h-[92px]" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5"><PanelHead /><ListRows rows={6} card={false} aside={false} /></Card>
        <Card className="p-5"><PanelHead action /><Chart h="h-64" bars /></Card>
      </div>
    </>
  ),
  events: () => (
    <>
      <Header actions={2} desc={1} title="w-56" />
      <div className="mb-4 flex gap-2"><Pill w="w-28" /><Pill w="w-28" /></div>
      <div className="mb-5 flex flex-wrap items-center gap-1.5">{times(5).map((i) => <Pill key={i} w={i ? 'w-24' : 'w-12'} />)}<div className="ml-auto flex gap-2"><S className="h-10 w-40 rounded-control" /><S className="h-10 w-40 rounded-control" /><S className="h-10 w-20 rounded-control" /></div></div>
      <EventsGrid />
    </>
  ),
  editor: () => (
    <>
      <Header back desc={2} title="w-[30rem]" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">{times(3).map((i) => <S key={i} className="h-14 rounded-xl" />)}</div>
          <Card className="space-y-5 p-6"><Field /><Field /><div className="flex flex-wrap gap-2">{times(8).map((i) => <Pill key={i} w="w-20" h="h-8" />)}</div><Field h="h-28" /></Card>
        </div>
        <div className="hidden space-y-3 xl:block"><Line w="w-24" /><S className="aspect-[4/5] rounded-2xl" /></div>
      </div>
    </>
  ),
  eventDetail: () => (
    <>
      <div className="mb-3 flex h-10 items-center"><S className="h-4 w-24" /></div>
      <div className="card-flat mb-6 grid overflow-hidden md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[19rem_minmax(0,1fr)]">
        <S className="aspect-[16/10] rounded-none md:aspect-auto md:min-h-[18rem]" />
        <div className="flex min-w-0 flex-col p-5 sm:p-7">
          <div className="flex h-6 items-center gap-2">{times(3).map((i) => <Pill key={i} w="w-20" h="h-5" />)}</div>
          <S className="mt-4 h-10 w-4/5" /><Line w="w-1/2" h="h-3.5" />
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">{times(4).map((i) => <S key={i} className="h-16 rounded-xl" />)}</div>
          <div className="mt-5 flex flex-wrap gap-2">{times(5).map((i) => <S key={i} className="h-10 w-28 rounded-control" />)}</div>
        </div>
      </div>
      <div className="mb-5 flex gap-2"><Pill w="w-24" /><Pill w="w-32" /></div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"><Card className="space-y-3 p-5"><PanelHead /><Line /><Line /><Line w="w-2/3" /></Card><Card className="space-y-4 p-5">{times(6).map((i) => <div key={i} className="flex justify-between"><Line w="w-20" /><Line w="w-28" /></div>)}</Card></div>
    </>
  ),
  schedule: () => (
    <>
      <Header actions={1} desc={2} title="w-72" />
      <div className="mb-3 flex flex-wrap gap-2"><S className="h-10 w-72 rounded-control" /><Pill w="w-24" /><div className="ml-auto flex gap-2"><S className="h-10 w-36 rounded-control" /><S className="h-10 w-20 rounded-control" /></div></div>
      <div className="mb-4 flex gap-1.5">{times(3).map((i) => <Pill key={i} w="w-24" h="h-8" />)}</div>
      <Card className="overflow-hidden"><div className="grid grid-cols-[4rem_1fr_1fr] border-b border-line/60">{times(3).map((i) => <div key={i} className="space-y-2 p-3">{i > 0 && <><Line w="w-24" /><Line w="w-16" h="h-2.5" /></>}</div>)}</div>
        <div className="grid h-[420px] grid-cols-[4rem_1fr_1fr]"><div className="space-y-[52px] p-3">{times(7).map((i) => <Line key={i} w="w-10" h="h-2.5" />)}</div><div className="relative border-l border-line/50"><S className="absolute inset-x-2 top-16 h-24 rounded-lg" /><S className="absolute inset-x-2 top-60 h-16 rounded-lg" /></div><div className="relative border-l border-line/50"><S className="absolute inset-x-2 top-32 h-32 rounded-lg" /></div></div>
      </Card>
    </>
  ),
  calendar: () => (
    <>
      <Header actions={1} desc={1} title="w-64" />
      <div className="mb-5 flex gap-2"><S className="h-10 w-48 rounded-control" /><S className="h-10 w-48 rounded-control" /><Pill w="w-32" h="h-10" /></div>
      <Card className="p-4"><div className="mb-4 flex items-center gap-3"><S className="h-8 w-8 rounded-lg" /><S className="h-8 w-8 rounded-lg" /><S className="h-6 w-36" /><div className="ml-auto flex gap-1">{times(5).map((i) => <S key={i} className="h-8 w-16 rounded-lg" />)}</div></div>
        <div className="grid grid-cols-7 gap-px">{times(7).map((i) => <div key={i} className="p-2"><Line w="w-8" h="h-2.5" /></div>)}{times(35).map((i) => <div key={i} className="h-[92px] border border-line/40 p-2"><Line w="w-4" h="h-2.5" />{(i % 9 === 3 || i % 11 === 6) && <S className="mt-2 h-5 rounded" />}</div>)}</div>
      </Card>
    </>
  ),
  tasks: () => (
    <>
      <Header actions={2} desc={2} title="w-56" />
      <div className="mb-5 flex flex-wrap items-end gap-2"><S className="h-10 w-48 rounded-control" /><S className="h-10 w-36 rounded-control" /><S className="h-10 w-36 rounded-control" /><div className="ml-auto w-56 space-y-2"><Line w="w-20" h="h-2.5" /><S className="h-2 rounded-full" /></div></div>
      <div className="grid gap-4 lg:grid-cols-3">{times(3).map((c) => <Card key={c} className="space-y-3 bg-surface2/30 p-3"><div className="flex items-center justify-between px-1"><Line w="w-24" h="h-3.5" /><S className="h-6 w-6 rounded-full" /></div>{times(4 - c % 2).map((i) => <div key={i} className="space-y-3 rounded-xl border border-line/70 bg-surface p-3"><Line w="w-4/5" h="h-3.5" /><Line w="w-1/2" h="h-2.5" /><div className="flex justify-between"><div className="flex gap-1.5"><Pill w="w-14" h="h-5" /><Pill w="w-14" h="h-5" /></div><S className="h-6 w-6 rounded-full" /></div></div>)}</Card>)}</div>
    </>
  ),
  table: (o: { actions?: number; chips?: number; search?: boolean; select?: boolean; stats?: number; check?: boolean; thumb?: boolean }) => () => (
    <>
      <Header actions={o.actions ?? 0} desc={2} title="w-64" />
      {o.stats ? <Stats n={o.stats} h="h-[84px]" /> : null}
      <Toolbar select={o.select ?? true} chips={o.chips ?? 0} search={o.search ?? true} />
      <Table rows={8} check={o.check} thumb={o.thumb} />
    </>
  ),
  invitations: () => (
    <>
      <Header actions={1} desc={2} title="w-72" />
      <Toolbar select chips={0} search />
      <Stats n={4} h="h-[84px]" />
      <div className="mb-4 flex gap-1.5">{times(5).map((i) => <Pill key={i} w={i ? 'w-24' : 'w-14'} h="h-8" />)}</div>
      <ListRows rows={7} />
    </>
  ),
  seating: () => (
    <>
      <Header actions={2} desc={2} title="w-56" />
      <div className="mb-4 flex items-center gap-3"><S className="h-10 w-64 rounded-control" /><Line w="w-56" /></div>
      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Card className="space-y-2 p-3"><Line w="w-28" h="h-3.5" /><S className="h-9 rounded-control" />{times(9).map((i) => <div key={i} className="flex items-center gap-2 py-1"><S className="h-7 w-7 rounded-full" /><div className="flex-1 space-y-1.5"><Line w="w-24" h="h-2.5" /><Line w="w-16" h="h-2" /></div><S className="h-7 w-14 rounded-md" /></div>)}</Card>
        <Card className="relative h-[560px] overflow-hidden p-4"><div className="mb-4 flex gap-2"><S className="h-9 w-28 rounded-control" /><S className="h-9 w-28 rounded-control" /></div><S className="mx-auto mb-10 h-6 w-28 rounded-full" />
          <div className="grid grid-cols-3 gap-12 px-10">{times(6).map((i) => <S key={i} className="mx-auto h-24 w-24 rounded-full" />)}</div></Card>
      </div>
    </>
  ),
  tickets: () => (
    <>
      <Header actions={2} desc={2} title="w-56" />
      <Toolbar select search />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{times(9).map((i) => <Card key={i} className="flex gap-4 p-4"><S className="h-20 w-20 shrink-0 rounded-lg" /><div className="flex-1 space-y-2.5"><div className="flex items-center gap-2"><S className="h-7 w-7 rounded-full" /><Line w="w-28" h="h-3.5" /></div><Line w="w-24" h="h-2.5" /><Pill w="w-20" h="h-6" /></div></Card>)}</div>
    </>
  ),
  scanner: () => (
    <>
      <Header actions={1} desc={2} title="w-56" wideAction />
      <div className="mb-4 flex items-center gap-2">{times(3).map((i) => <Pill key={i} w="w-24" h="h-9" />)}<div className="ml-auto"><Line w="w-36" /></div></div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <S className="h-[460px] rounded-2xl" />
        <div className="space-y-4"><Card className="space-y-1 p-3"><PanelHead />{times(6).map((i) => <div key={i} className="flex items-center gap-2 py-1.5"><S className="h-8 w-8 rounded-full" /><div className="flex-1 space-y-1.5"><Line w="w-24" h="h-2.5" /><Line w="w-16" h="h-2" /></div><Pill w="w-14" h="h-5" /></div>)}</Card><Card className="h-28 p-4"><Line w="w-20" /></Card></div>
      </div>
    </>
  ),
  attendance: () => (
    <>
      <Header actions={2} desc={1} title="w-56" />
      <div className="mb-5"><S className="h-10 w-80 rounded-control" /></div>
      <Stats n={4} />
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]"><Card className="p-5"><PanelHead /><Donut /><div className="mt-5 grid grid-cols-2 gap-2">{times(4).map((i) => <S key={i} className="h-8 rounded-lg" />)}</div></Card><Card className="p-5"><PanelHead /><Chart h="h-64" /></Card></div>
    </>
  ),
  certificates: () => (
    <>
      <Header desc={2} title="w-56" />
      <div className="mb-5 flex justify-between"><S className="h-10 w-80 rounded-control" /><div className="flex gap-1.5">{times(3).map((i) => <Pill key={i} w="w-24" h="h-9" />)}</div></div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"><S className="aspect-[1.414] rounded-2xl" /><FormCard fields={6} /></div>
    </>
  ),
  floorPlan: () => (
    <>
      <Header actions={1} desc={2} title="w-72" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card className="p-4"><div className="mb-4 flex justify-between"><Line w="w-40" h="h-3.5" /><Line w="w-32" /></div><div className="grid grid-cols-[1.1fr_1fr] gap-4">{times(4).map((i) => <S key={i} className="h-[190px] rounded-xl" />)}</div></Card>
        <Card className="space-y-4 p-5"><Line w="w-24" h="h-2.5" /><S className="h-6 w-44" /><Line w="w-36" /><S className="mx-auto h-28 w-48 rounded-t-full" /><div className="grid grid-cols-3 gap-2">{times(3).map((i) => <S key={i} className="h-14 rounded-lg" />)}</div><div className="flex flex-wrap gap-1.5">{times(6).map((i) => <Pill key={i} w="w-24" h="h-6" />)}</div></Card>
      </div>
    </>
  ),
  bookings: () => (
    <>
      <Header actions={2} desc={1} title="w-72" />
      <div className="mb-4 flex gap-1.5">{times(3).map((i) => <Pill key={i} w="w-28" h="h-9" />)}</div>
      <div className="mb-5 flex gap-2"><S className="h-10 w-80 rounded-control" /><S className="h-10 w-40 rounded-control" /></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{times(6).map((i) => <Card key={i} className="overflow-hidden"><S className="h-36 rounded-none" /><div className="space-y-2.5 p-4"><Pill w="w-16" h="h-5" /><Line w="w-3/5" h="h-4" /><Line w="w-2/5" h="h-2.5" /><div className="flex gap-1.5">{times(3).map((x) => <Pill key={x} w="w-20" h="h-5" />)}</div></div></Card>)}</div>
    </>
  ),
  insights: (variant: 'analytics' | 'budget') => () => (
    <>
      <Header actions={variant === 'budget' ? 3 : 2} desc={2} title="w-72" />
      <div className="mb-5"><S className="h-10 w-72 rounded-control" /></div>
      <Stats n={4} h="h-[96px]" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card className="p-5"><PanelHead action />{variant === 'budget' ? <div className="space-y-5 pt-2">{times(5).map((i) => <div key={i} className="space-y-2"><div className="flex justify-between"><Line w="w-24" /><Line w="w-28" /></div><S className="h-2.5 rounded-full" /></div>)}</div> : <Chart h="h-64" />}</Card>
        <Card className="p-5"><PanelHead /><Donut />{variant === 'budget' ? <div className="mt-6"><Chart h="h-24" bars /></div> : <div className="mt-5 space-y-2.5">{times(3).map((i) => <div key={i} className="flex justify-between"><Line w="w-28" /><Line w="w-12" /></div>)}</div>}</Card>
      </div>
    </>
  ),
  evaluations: () => (
    <>
      <Header desc={2} title="w-56" />
      <div className="mb-5 flex justify-between"><div className="flex gap-2"><S className="h-10 w-72 rounded-control" /><Pill w="w-28" h="h-10" /></div><div className="flex gap-1.5"><Pill w="w-28" /><Pill w="w-20" /></div></div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4"><Card className="space-y-5 p-5"><Field /><Field h="h-24" /></Card><Card className="space-y-4 p-5"><Line w="w-28" /><S className="h-11 rounded-control" /><div className="flex gap-2">{times(5).map((i) => <S key={i} className="h-6 w-6 rounded" />)}</div></Card></div>
        <Card className="space-y-3 self-start p-5"><Line w="w-36" h="h-3.5" />{times(4).map((i) => <S key={i} className="h-10 rounded-control" />)}</Card>
      </div>
    </>
  ),
  assistant: () => (
    <>
      <Header desc={2} title="w-80" />
      <Card className="flex min-h-[460px] flex-col p-5">
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6"><S className="h-12 w-12 rounded-2xl" /><S className="h-6 w-56" /><Line w="w-96 max-w-full" /><Line w="w-72 max-w-full" />
          <div className="mt-4 grid w-full max-w-2xl gap-3 sm:grid-cols-2">{times(4).map((i) => <S key={i} className="h-[76px] rounded-xl" />)}</div></div>
        <S className="h-12 rounded-xl" />
      </Card>
    </>
  ),
  notifications: () => (
    <div className="mx-auto max-w-4xl">
      <Header actions={2} desc={2} title="w-60" />
      <div className="mb-4 flex items-center gap-3"><S className="h-10 w-44 rounded-full" /><div className="ml-auto flex gap-2"><S className="h-10 w-56 rounded-control" /><S className="h-10 w-24 rounded-control" /></div></div>
      {[3, 2, 2].map((n, g) => <div key={g} className="mb-5"><Line w="w-20" h="h-2.5" /><div className="mt-3"><ListRows rows={n} card={false} /></div></div>)}
    </div>
  ),
  settings: () => (
    <>
      <Header desc={1} title="w-44" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-5 p-6"><PanelHead /><div className="flex items-center gap-4"><S className="h-16 w-16 rounded-full" /><Line w="w-48" /></div><div className="grid gap-4 sm:grid-cols-2"><Field /><Field /></div><Field /><Field h="h-24" /></Card>
        <Card className="space-y-5 p-6"><PanelHead /><div className="grid grid-cols-3 gap-2">{times(3).map((i) => <S key={i} className="h-16 rounded-xl" />)}</div><Line w="w-20" /><div className="grid grid-cols-3 gap-2">{times(3).map((i) => <S key={i} className="h-11 rounded-xl" />)}</div><div className="grid grid-cols-2 gap-2"><S className="h-12 rounded-xl" /><S className="h-12 rounded-xl" /></div>{times(2).map((i) => <div key={i} className="flex items-center justify-between"><div className="space-y-1.5"><Line w="w-28" /><Line w="w-48" h="h-2.5" /></div><S className="h-6 w-11 rounded-full" /></div>)}</Card>
      </div>
    </>
  ),
  mobile: () => (
    <>
      <Header desc={2} title="w-80" />
      <div className="grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <S className="mx-auto h-[560px] w-[280px] rounded-[2.5rem]" />
        <div className="space-y-4"><Card className="flex items-center gap-3 p-5"><S className="h-10 w-10 rounded-xl" /><div className="flex-1 space-y-2"><Line w="w-48" h="h-3.5" /><Line w="w-64 max-w-full" h="h-2.5" /></div><S className="h-10 w-36 rounded-control" /></Card><FormCard fields={4} title={false} /><div className="grid gap-4 sm:grid-cols-2"><S className="h-36 rounded-2xl" /><S className="h-36 rounded-2xl" /></div></div>
      </div>
    </>
  ),
  moderation: () => (
    <>
      <Header desc={2} title="w-72" />
      <div className="mb-4 flex gap-1.5"><Pill w="w-32" /><Pill w="w-32" /></div>
      <div className="mb-4 flex gap-1.5">{times(3).map((i) => <Pill key={i} w="w-16" h="h-8" />)}</div>
      <div className="space-y-4">{times(2).map((i) => <Card key={i} className="space-y-3 p-5"><div className="flex gap-2"><Pill w="w-20" h="h-5" /><Pill w="w-14" h="h-5" /><Line w="w-40" h="h-2.5" /></div><Line w="w-2/3" h="h-4" /><Line w="w-1/2" /><S className="h-20 rounded-control" /><div className="flex gap-2">{times(4).map((x) => <S key={x} className="h-9 w-24 rounded-control" />)}</div></Card>)}</div>
    </>
  ),
  announcements: () => (
    <>
      <Header desc={2} title="w-80" />
      <div className="mb-4 flex gap-1.5"><Pill w="w-32" /><Pill w="w-32" /></div>
      <S className="mb-4 h-10 w-44 rounded-control" />
      <div className="space-y-3">{times(4).map((i) => <Card key={i} className="space-y-2.5 p-4"><div className="flex gap-2"><Pill w="w-12" h="h-5" /><Pill w="w-20" h="h-5" /><Line w="w-28" h="h-2.5" /></div><Line w="w-1/2" h="h-4" /><Line w="w-4/5" /></Card>)}</div>
    </>
  ),
  content: () => (
    <>
      <Header actions={1} desc={2} title="w-64" />
      <div className="grid gap-5 lg:grid-cols-2"><FormCard fields={3} /><Card className="space-y-4 p-6"><PanelHead /><div className="grid grid-cols-2 gap-4">{times(8).map((i) => <div key={i} className="flex items-center justify-between"><div className="space-y-1.5"><Line w="w-20" /><Line w="w-10" h="h-2" /></div><S className="h-6 w-11 rounded-full" /></div>)}</div></Card></div>
      <Card className="mt-5 p-5"><PanelHead /><div className="grid gap-3 sm:grid-cols-3">{times(6).map((i) => <S key={i} className="h-14 rounded-xl" />)}</div></Card>
    </>
  ),
  platform: () => (
    <div className="mx-auto max-w-[1000px]">
      <Header desc={1} title="w-72" />
      <div className="space-y-5"><Card className="space-y-5 p-6"><PanelHead />{times(2).map((i) => <div key={i} className="flex items-center justify-between"><div className="space-y-1.5"><Line w="w-40" /><Line w="w-64 max-w-full" h="h-2.5" /></div><S className="h-6 w-11 rounded-full" /></div>)}<div className="grid gap-4 sm:grid-cols-3"><Field /><Field /><Field /></div><S className="h-10 w-28 rounded-control" /></Card><Card className="space-y-4 p-6"><PanelHead /><ListRows rows={2} card={false} aside={false} /></Card></div>
    </div>
  ),
  audit: () => (
    <div className="mx-auto max-w-[1000px]">
      <Header actions={1} desc={2} title="w-48" />
      <div className="mb-4 flex flex-wrap items-center gap-1.5">{times(4).map((i) => <Pill key={i} w="w-24" h="h-9" />)}<S className="ml-auto h-10 w-64 rounded-control" /></div>
      <S className="mb-5 h-8 w-48 rounded-control" />
      {[3, 2].map((n, g) => <div key={g} className="mb-5 space-y-2"><Line w="w-44" h="h-2.5" />{times(n).map((i) => <Card key={i} className="flex items-center gap-3 p-3"><S className="h-7 w-7 rounded-full" /><Line w="w-2/3" /><Pill w="w-20" h="h-5" /><Line w="w-10" h="h-2.5" /></Card>)}</div>)}
    </div>
  ),
  access: () => (
    <div className="mx-auto max-w-[1000px]">
      <Header desc={2} title="w-56" />
      <Card className="mb-5 space-y-4 p-5"><PanelHead /><div className="flex items-center gap-3"><S className="h-10 w-10 rounded-full" /><div className="flex-1 space-y-1.5"><Line w="w-40" /><Line w="w-56" h="h-2.5" /></div><S className="h-9 w-28 rounded-control" /></div></Card>
      <Card className="space-y-3 p-5"><PanelHead />{times(7).map((i) => <div key={i} className="flex items-center gap-4 border-b border-line/50 py-2"><Line w="w-1/2" /><div className="ml-auto flex gap-16">{times(3).map((x) => <S key={x} className="h-4 w-4 rounded" />)}</div></div>)}</Card>
    </div>
  ),
  reports: () => (
    <>
      <Header actions={1} desc={2} title="w-80" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{times(6).map((i) => <Card key={i} className="space-y-3 p-5"><div className="flex justify-between"><S className="h-9 w-9 rounded-xl" /><Line w="w-8" /></div><Line w="w-1/2" h="h-4" /><Line /><Line w="w-2/3" h="h-2.5" /><div className="flex gap-2 pt-1">{times(3).map((x) => <S key={x} className="h-8 w-20 rounded-control" />)}</div></Card>)}</div>
    </>
  ),
};

/** Events card grid (also used by the Events page's own data-loading state). */
export function EventsGrid() {
  return (
    <div aria-hidden>
      <S className="mb-3 h-5 w-20" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 3xl:grid-cols-4">{times(6).map((i) => <MediaCard key={i} />)}</div>
    </div>
  );
}

const WORKSPACE: [RegExp, (role: 'organizer' | 'admin') => ReactNode][] = [
  [/^$/, (r) => <Wrap w="max-w-[1400px]">{r === 'admin' ? W.adminHome() : W.orgHome()}</Wrap>],
  [/^events$/, W.events],
  [/^events\/(new|[^/]+\/edit)$/, W.editor],
  [/^events\/[^/]+$/, W.eventDetail],
  [/^schedule$/, W.schedule],
  [/^calendar$/, W.calendar],
  [/^tasks$/, W.tasks],
  [/^applications$/, wrap('max-w-[1200px]', W.table({ chips: 3, check: true }))],
  [/^invitations$/, wrap('max-w-[1200px]', W.invitations)],
  [/^attendees$/, W.table({ actions: 2, chips: 5, select: false, check: true })],
  [/^seating$/, wrap('max-w-[1400px]', W.seating)],
  [/^tickets$/, W.tickets],
  [/^scanner$/, W.scanner],
  [/^attendance$/, W.attendance],
  [/^certificates$/, W.certificates],
  [/^venues$/, W.floorPlan],
  [/^bookings$/, W.bookings],
  [/^budget$/, W.insights('budget')],
  [/^evaluations$/, W.evaluations],
  [/^analytics$/, W.insights('analytics')],
  [/^assistant$/, W.assistant],
  [/^notifications$/, W.notifications],
  [/^settings$/, W.settings],
  [/^mobile$/, W.mobile],
  [/^organizers$/, wrap('max-w-[1200px]', W.table({ chips: 5, select: false }))],
  [/^oversight$/, wrap('max-w-[1300px]', W.table({ chips: 6, select: false, thumb: true }))],
  [/^moderation$/, wrap('max-w-[1100px]', W.moderation)],
  [/^announcements$/, wrap('max-w-[1100px]', W.announcements)],
  [/^content$/, wrap('max-w-[1100px]', W.content)],
  [/^platform$/, W.platform],
  [/^audit$/, W.audit],
  [/^access$/, W.access],
  [/^reports$/, W.reports],
  [/^users$/, W.table({ actions: 2, stats: 3, chips: 4, select: false })],
];

/** Skeleton for a workspace route (rendered inside the AppShell main column). */
export function WorkspaceSkeleton({ pathname }: { pathname: string }) {
  const role = pathname.startsWith('/admin') ? 'admin' : 'organizer';
  const tail = pathname.replace(/^\/(admin|organizer)\/?/, '').replace(/\/$/, '');
  const hit = WORKSPACE.find(([re]) => re.test(tail));
  return <Frame>{hit ? hit[1](role) : W.table({})()}</Frame>;
}

// ---------------------------------------------------------------- public / guest pages
function Masthead() {
  return (
    <div className="sticky top-0 z-40 border-b border-line/80 bg-bg/90">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <span className="flex items-center gap-2.5 opacity-80"><LogoMark size={26} /><S className="hidden h-3.5 w-28 sm:block" /></span>
        <div className="ml-auto hidden gap-2 md:flex"><Pill w="w-16" /><Pill w="w-28" /><Pill w="w-32" /></div>
      </div>
    </div>
  );
}
function GuestHead() {
  return (
    <div className="px-3 pt-3 sm:px-5"><div className="glass mx-auto flex h-16 max-w-[1120px] items-center justify-between rounded-[20px] px-4 sm:px-6"><span className="opacity-80"><LogoMark size={26} /></span><Pill w="w-28" h="h-8" /></div></div>
  );
}
// Landing hero copy, drawn as word-shaped bars in the real fonts so the skeleton wraps exactly like the page.
const HERO_LINES = ['Every gathering,', 'beautifully hosted.'];
const HERO_LEAD = 'Discover and host memorable events — from intimate dinners to community celebrations. Apply in a minute, answer your invitation from one private link, and keep your pass on your phone.';
function Words({ text, h, first, italicLast }: { text: string; h: string; first?: boolean; italicLast?: boolean }) {
  const words = text.split(' ');
  return <>{words.map((w, i) => (
    <span key={i}>{i > 0 && ' '}<span className={cn('skeleton inline-block overflow-hidden rounded-[0.18em] text-transparent', h, first && i === 0 && 'sk-title', italicLast && i === 0 && 'italic')}>{w}</span></span>
  ))}</>;
}

const P = {
  events: () => (
    <><Masthead /><div className="mx-auto max-w-[1280px] px-4 pt-10 sm:px-6 sm:pt-14 lg:px-8">
      <Line w="w-40" /><S className="sk-title mt-3 h-14 w-60" /><div className="mt-3 max-w-2xl space-y-2"><Line h="h-3.5" /><Line w="w-2/3" h="h-3.5" /></div>
      <div className="mt-8 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
        <div className="hidden space-y-5 lg:block"><Field /><div className="space-y-2"><Line w="w-12" /><div className="flex gap-1.5"><Pill w="w-20" h="h-8" /><Pill w="w-14" h="h-8" /></div></div><div className="space-y-2"><Line w="w-14" /><div className="flex flex-wrap gap-1.5">{times(7).map((i) => <Pill key={i} w="w-20" h="h-8" />)}</div></div><Field /></div>
        <div><Line w="w-16" h="h-2.5" /><S className="mt-6 h-[300px] rounded-[1.25rem]" /><div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{times(3).map((i) => <S key={i} className="aspect-[4/5] rounded-[1.25rem]" />)}</div></div>
      </div></div></>
  ),
  detail: () => (
    <><Masthead /><div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6 lg:px-8">
      <div className="flex h-5 items-center"><Line w="w-56" h="h-2.5" /></div><S className="mt-5 aspect-[16/10] rounded-[1.5rem] sm:aspect-[21/8] lg:aspect-auto lg:h-[320px]" />
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div><Line w="w-14" /><S className="sk-title mt-3 h-[50px] w-3/4" /><Line w="w-1/2" h="h-4" /><div className="mt-6 grid gap-3 sm:grid-cols-3">{times(3).map((i) => <S key={i} className="h-16 rounded-xl" />)}</div><div className="mt-8 space-y-2.5"><S className="h-6 w-40" /><Line /><Line /><Line w="w-3/4" /></div></div>
        <Card className="hidden space-y-4 self-start p-5 lg:block"><Line w="w-16" />{times(2).map((i) => <div key={i} className="flex justify-between"><Line w="w-32" /><Line w="w-12" /></div>)}<S className="h-20 rounded-xl" /><S className="h-11 rounded-full" /></Card>
      </div></div></>
  ),
  apply: () => (
    <><Masthead /><div className="mx-auto max-w-[1100px] px-4 pt-6 sm:px-6 lg:px-8">
      <Line w="w-64" h="h-2.5" />
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="space-y-5"><Line w="w-36" /><S className="sk-title h-9 w-40" /><div className="flex justify-between">{times(3).map((i) => <S key={i} className="h-8 w-8 rounded-full" />)}</div>{times(3).map((i) => <Field key={i} />)}<div className="grid gap-5 sm:grid-cols-2"><Field /><Field /></div></div>
        <Card className="hidden self-start overflow-hidden lg:block"><S className="aspect-[16/10] rounded-none" /><div className="space-y-2 p-4"><Line w="w-3/4" h="h-4" /><Line w="w-1/2" /><Line w="w-1/3" /></div></Card>
      </div></div></>
  ),
  status: () => (
    <><Masthead /><div className="mx-auto max-w-[760px] px-4 pt-10 sm:px-6 sm:pt-14"><Line w="w-28" /><S className="sk-title mt-3 h-12 w-80 max-w-full" /><Line w="w-2/3" h="h-3.5" /><Card className="mt-8 grid gap-4 p-5 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end sm:p-6"><Field /><Field /><Pill w="w-32" h="h-11" /></Card></div></>
  ),
  privacy: () => (
    <><Masthead /><div className="mx-auto max-w-[1100px] px-4 pt-10 sm:px-6 sm:pt-14 lg:px-8"><Line w="w-16" /><S className="sk-title mt-3 h-12 w-72" /><Line w="w-40" /><S className="mt-6 h-16 max-w-[65ch] rounded-xl" />
      <div className="mt-10 grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)]"><div className="hidden space-y-2.5 lg:block">{times(8).map((i) => <Line key={i} w={i % 2 ? 'w-32' : 'w-40'} h="h-2.5" />)}</div><div className="max-w-[65ch] space-y-3"><S className="h-6 w-40" /><Line /><Line /><Line w="w-4/5" /><S className="mt-6 h-6 w-48" /><Line /><Line /><Line w="w-2/3" /></div></div></div></>
  ),
  auth: () => (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <S className="hidden rounded-none lg:block" />
      <div className="flex flex-col px-5 pt-5 sm:px-10">
        <Pill w="w-20" h="h-10" />
        {/* mirrors AuthLayout's top-anchored column (pt clamp) so the title lands in place */}
        <div className="mx-auto w-full max-w-[27rem] space-y-5 pt-[clamp(2rem,calc(15vh-5rem),7rem)]">
          <Pill w="w-full" h="h-10" /><S className="sk-title !mt-[42px] h-10 w-56" /><Line w="w-4/5" />
          <div className="grid grid-cols-2 gap-2"><S className="h-14 rounded-xl" /><S className="h-14 rounded-xl" /></div><S className="h-14 rounded-xl" /><Field /><Field /><S className="h-11 rounded-control" />
        </div>
      </div>
    </div>
  ),
  forgot: () => (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <S className="hidden rounded-none lg:block" />
      <div className="flex min-h-dvh flex-col px-5 pb-6 pt-5 sm:px-10">
        <Pill w="w-[6.75rem]" h="h-[38px]" />
        <div className="mx-auto flex w-full max-w-[27rem] flex-1 flex-col pb-8 pt-[clamp(2rem,calc(15vh-5rem),7rem)]">
          <S className="sk-title my-1 h-[34px] w-64" /><Line w="w-64 mt-3" h="h-4" />
          <div className="mt-7 space-y-4"><Field label="w-24" /><S className="h-12 rounded-control" /><Line w="w-80 max-w-full" h="h-3" /></div>
        </div>
        <Line w="w-28 mx-auto" h="h-4" />
      </div>
    </div>
  ),
  rsvp: () => (
    // Mirrors pages/guest/Rsvp: the invitation article (poster, greeting, title, details, reply).
    <><GuestHead /><div className="mx-auto w-full max-w-[760px] px-4 pt-8 sm:px-6 sm:pt-12">
      <div className="glass overflow-hidden rounded-[30px]">
        <S className="h-52 rounded-none sm:h-64" />
        <div className="flex flex-col items-center px-6 pb-8 pt-7 sm:px-12 sm:pb-10">
          <Line w="w-56" h="h-3" /><Line w="w-24 mt-5" h="h-4" /><Line w="w-80 max-w-full mt-2" h="h-4" />
          <S className="sk-title mx-auto mt-5 h-[0.86em] w-[88%] text-[clamp(2rem,5.4vw,3.2rem)]" /><S className="mx-auto mt-[0.18em] h-[0.86em] w-3/5 text-[clamp(2rem,5.4vw,3.2rem)]" />
          <Line w="w-52 mt-3" h="h-4" /><S className="my-7 h-2 w-24" />
          <div className="grid w-full max-w-lg gap-3 sm:grid-cols-2">{times(4).map((i) => <S key={i} className="h-[68px] rounded-2xl" />)}</div>
          <Line w="w-72 max-w-full mt-9" h="h-4" />
          <div className="mt-5 flex w-full flex-col justify-center gap-3 xs:flex-row"><Pill w="w-full xs:w-44" h="h-12" /><Pill w="w-full xs:w-52" h="h-12" /></div>
        </div>
      </div>
    </div></>
  ),
  guestCard: () => (
    <><GuestHead /><div className="mx-auto w-full max-w-[760px] px-4 pt-8 sm:px-6 sm:pt-12"><div className="glass mx-auto max-w-lg space-y-4 rounded-[30px] px-6 py-10 sm:px-10"><S className="mx-auto h-12 w-12 rounded-full" /><S className="sk-title mx-auto !mt-[29px] h-10 w-56" /><Line w="w-4/5 mx-auto" /><Field /><Field /><S className="h-12 rounded-full" /></div></div></>
  ),
  guestHub: () => (
    <><GuestHead /><div className="mx-auto w-full max-w-[760px] space-y-4 px-4 pt-8 sm:px-6 sm:pt-12"><S className="h-56 rounded-[30px]" /><S className="h-8 w-2/3" /><Line w="w-1/2" /><div className="grid gap-3 sm:grid-cols-2"><S className="h-40 rounded-2xl" /><S className="h-40 rounded-2xl" /></div></div></>
  ),
  inbox: () => (
    <><GuestHead /><div className="mx-auto w-full max-w-[1120px] px-4 pt-8 sm:px-6 sm:pt-12"><Line w="w-28" /><S className="sk-title mt-3 h-10 w-52" /><S className="mt-5 h-14 rounded-xl" /><div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"><ListRows rows={7} aside={false} /><S className="hidden h-[460px] rounded-2xl lg:block" /></div></div></>
  ),
  notFound: () => (
    <div className="grid-motif flex min-h-dvh items-center justify-center p-6">
      <div className="card flex w-full max-w-md flex-col items-center p-8">
        <S className="h-12 w-12 rounded-full" /><S className="mt-4 h-[52px] w-28" /><S className="sk-title mx-auto mt-3 h-7 w-72 max-w-full" />
        <Line w="w-full mt-3" h="h-3.5" /><Line w="w-2/3 mt-2" h="h-3.5" />
        <div className="mt-6 flex gap-2"><Pill w="w-40" h="h-10" /><Pill w="w-28" h="h-10" /></div>
      </div>
    </div>
  ),
};
const PUBLIC: [RegExp, () => ReactNode][] = [
  [/^\/events\/?$/, P.events],
  [/^\/events\/[^/]+\/apply\/?$/, P.apply],
  [/^\/events\/[^/]+\/?$/, P.detail],
  [/^\/status/, P.status],
  [/^\/privacy/, P.privacy],
  [/^\/(login|signup)/, P.auth],
  [/^\/forgot-password/, P.forgot],
  [/^\/rsvp\//, P.rsvp],
  [/^\/guest\/access/, P.guestCard],
  [/^\/guest\//, P.guestHub],
  [/^\/inbox/, P.inbox],
];

/** Skeleton for a top-level (non-workspace) route; returns null when there's no specific layout. */
export function PublicSkeleton({ pathname }: { pathname: string }) {
  // Landing: a plain canvas (it's preloaded, so this is at most a frame or two) — never a skeleton.
  if (NO_SKELETON.test(pathname)) return <div className="min-h-dvh bg-bg" aria-hidden />;
  const hit = PUBLIC.find(([re]) => re.test(pathname));
  return <Frame className="min-h-dvh bg-bg">{hit ? hit[1]() : P.notFound()}</Frame>;
}
