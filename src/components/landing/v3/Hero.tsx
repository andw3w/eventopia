import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { ArrowRight, CircleCheck, Link2, MapPin, Zap } from 'lucide-react';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { useData } from '@/store/data';
import { QR, ticketPayload } from '@/components/ui/QR';
import { eventPhoto, photoSrc } from '@/lib/eventImages';
import { fmtDate, fmtTime } from '@/lib/utils';
import type { LandingData } from '../useLandingData';
import { Heading, dur, ease, useBootReady } from './kit';
import { ScrollTrigger, ensureGsap, gsap, useGSAP } from './scene';

/** Pick a real, seated, approved guest from the store so the pass shows a genuine table number. */
function useHeroPass(data: LandingData) {
  const regs = useData((s) => s.registrations);
  const tables = useData((s) => s.tables);
  const users = useData((s) => s.users);
  const venues = useData((s) => s.venues);
  return useMemo(() => {
    const evs = data.upcoming;
    let reg = regs.find((r) => r.status === 'approved' && r.tableId && evs.some((e) => e.id === r.eventId));
    if (!reg && data.spot?.pass) reg = data.spot.pass;
    const event = reg ? evs.find((e) => e.id === reg!.eventId) ?? data.spotlight : data.spotlight;
    if (!event) return null;
    const table = reg?.tableId ? tables.find((t) => t.id === reg!.tableId) : undefined;
    const guest = reg ? users.find((u) => u.id === reg!.userId) : undefined;
    return {
      event, reg, table: table?.name, guest: guest?.name?.split(' ')[0] ?? 'Guest', guestFull: guest?.name ?? 'Your name',
      venue: venues.find((v) => v.id === event.venueId)?.name,
    };
  }, [data, regs, tables, users, venues]);
}

/**
 * Hero (theme v2). Headline, actions and the guest's Event pass — photo, Date / Doors / Table, guest,
 * code and QR — built from a real seated guest in the store. Lighting is the hero's own: soft sunlight
 * and window shadows in light mode, a spotlight beam with drifting dust in dark mode. Scrolling away
 * tips the pass gently back into the page.
 */
export function Hero({ data }: { data: LandingData }) {
  const ready = useBootReady();
  const reduced = useReducedMotionPref();
  const copy = useData((s) => s.platform?.[0]);
  const pass = useHeroPass(data);
  const show = ready || reduced;
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const tilt = useTransform(scrollYProgress, [0, 1], [0, 14]);
  const lift = useTransform(scrollYProgress, [0, 1], [0, -90]);
  const fade = useTransform(scrollYProgress, [0.5, 1], [1, 0.25]);
  const textY = useTransform(scrollYProgress, [0, 1], [0, -50]);
  const wide = useWide();

  // "Alive" layer (GSAP): once the entrance has played, a glint crosses the pass every few seconds and
  // the hero light drifts very slowly. Both pause while the hero is off screen; none under reduced motion.
  useGSAP(() => {
    ensureGsap();
    const root = ref.current;
    if (!root || !show || reduced) return;
    const glint = root.querySelector('.hero-glint');
    const drift = gsap.utils.toArray<HTMLElement>('.hero-drift', root);
    const tl = gsap.timeline({ repeat: -1, repeatDelay: 5.5, delay: 2.4 });
    if (glint) tl.fromTo(glint, { xPercent: -120, opacity: 0 }, { xPercent: 120, opacity: 1, duration: 1.5, ease: 'power2.inOut' }).set(glint, { opacity: 0 });
    const dr = drift.map((el, k) => gsap.to(el, { x: k ? -22 : 26, y: k ? 12 : -14, rotation: k ? -0.8 : 0.6, duration: 16 + k * 3, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
    const all = [tl, ...dr];
    ScrollTrigger.create({ trigger: root, start: 'top bottom', end: 'bottom top', onToggle: (self) => all.forEach((t) => (self.isActive ? t.resume() : t.pause())) });
  }, { scope: ref, dependencies: [show, reduced] });

  const rise = (d: number) => ({
    initial: reduced ? false as const : { opacity: 0, y: 22, filter: 'blur(6px)' },
    animate: show ? { opacity: 1, y: 0, filter: 'blur(0px)' } : undefined,
    transition: { duration: dur.base + 0.15, ease, delay: d },
  });

  return (
    <section ref={ref} id="hero" aria-labelledby="hero-title" className="relative isolate overflow-hidden pt-[calc(var(--safe-top)+76px)]">
      <HeroLight show={show} reduced={reduced} />

      <div className="l-wrap grid min-h-[calc(100svh-76px)] items-center gap-x-10 gap-y-14 pb-16 pt-10 lg:grid-cols-12 lg:pb-24 lg:pt-6">
        <motion.div className="relative z-10 lg:col-span-6 xl:col-span-6" style={reduced || !wide ? undefined : { y: textY }}>
          <motion.p {...rise(0.1)} className="l-eyebrow">
            <span className="h-2 w-2 rounded-full bg-[#D9BB8E] dark:h-1.5 dark:w-1.5 dark:bg-[#777777]" aria-hidden />
            {data.upcoming.length} {copy?.heroEyebrow || 'events this season'}
          </motion.p>
          <Heading as="h1" id="hero-title" play={show} delay={0.18} text="Every gathering, | *beautifully* hosted." className="l-h1 mt-6" />
          <motion.p {...rise(0.6)} className="l-lead mt-7 max-w-[33rem]">
            {copy?.heroSubtitle || 'Discover and host memorable events — from intimate dinners to community celebrations.'} Apply in a minute, answer your invitation from one private link, and keep your pass on your phone.
          </motion.p>
          <motion.div {...rise(0.72)} className="mt-9 flex flex-col gap-3 xs:flex-row">
            <Link to="/events" className="pill-champagne group">Explore events <ArrowRight className="h-[18px] w-[18px] transition-transform duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)] group-hover:translate-x-1" aria-hidden /></Link>
            <Link to="/signup" className="pill-outline">Host an event</Link>
          </motion.div>
          {/* Light mode: icons and dividers. Dark mode: plain text. (Both as in the references.) */}
          <motion.div {...rise(0.84)} className="hero-links mt-8 flex flex-wrap items-center gap-y-2 text-[0.9rem]">
            <span className="hero-link-item text-muted dark:text-[#7E7F7A]"><Zap className="hero-link-icon" aria-hidden />Already invited?</span>
            <Link to="/guest/access" className="hero-link-item l-link dark:text-[#D7D9D1]"><Link2 className="hero-link-icon" aria-hidden />Open your invitation</Link>
            <Link to="/status" className="hero-link-item l-link dark:text-[#D7D9D1]"><CircleCheck className="hero-link-icon" aria-hidden />Check an application</Link>
          </motion.div>
        </motion.div>

        <motion.div className="relative lg:col-span-6" style={reduced || !wide ? undefined : { y: lift, opacity: fade }}>
          {pass && <EventPass pass={pass} show={show} reduced={reduced} tilt={tilt} />}
        </motion.div>
      </div>
    </section>
  );
}

type Pass = NonNullable<ReturnType<typeof useHeroPass>>;

function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = matchMedia('(min-width: 1024px)');
    const on = () => setWide(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** Hero lighting. Light: sunlight + window-pane shadows + a thin gold arc. Dark: spotlight beam + dust. */
function HeroLight({ show, reduced }: { show: boolean; reduced: boolean }) {
  const dust = useMemo(() => Array.from({ length: 34 }, (_, i) => {
    const r = (n: number) => { const x = Math.sin((i + 1) * 9301 + n * 49297) * 233280; return x - Math.floor(x); };
    return { left: 52 + r(1) * 46, top: 4 + r(2) * 78, size: 1 + r(3) * 1.8, o: 0.25 + r(4) * 0.55, d: 14 + r(5) * 16, delay: -r(6) * 20 };
  }), []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" data-testid="hero-light">
      {/* ---- light mode ---- */}
      <div className="hero-drift absolute inset-0 dark:hidden">
        <motion.div className="hero-sun absolute -right-[10%] -top-[30%] h-[90vmax] w-[90vmax]" initial={reduced ? false : { opacity: 0 }} animate={show ? { opacity: 1 } : undefined} transition={{ duration: 2.2, ease }} />
        <motion.div className="hero-panes absolute inset-[-20%]" initial={reduced ? false : { opacity: 0 }} animate={show ? { opacity: 1 } : undefined} transition={{ duration: 2.6, ease, delay: 0.2 }} />
        <svg className="absolute bottom-[-62vw] right-[-59vw] h-[85vw] w-[85vw] text-[#C3A48A]" viewBox="0 0 100 100" fill="none"><circle cx="50" cy="50" r="49.8" stroke="currentColor" strokeWidth="0.1" opacity="0.9" /></svg>
      </div>
      {/* ---- dark mode ---- */}
      <div className="hero-drift absolute inset-0 hidden dark:block">
        <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_32%_72%,#1B1B1D,transparent_70%)]" />
        <motion.div className="hero-beam absolute" initial={reduced ? false : { opacity: 0 }} animate={show ? { opacity: 1 } : undefined} transition={{ duration: 2.4, ease, delay: 0.1 }} />
        <motion.div className="hero-beam hero-beam-2 absolute" initial={reduced ? false : { opacity: 0 }} animate={show ? { opacity: 1 } : undefined} transition={{ duration: 2.8, ease, delay: 0.3 }} />
        <div className="absolute inset-0">
          {dust.map((p, i) => <span key={i} className="hero-dust" style={{ left: `${p.left}%`, top: `${p.top}%`, width: p.size, height: p.size, opacity: p.o, animationDuration: `${p.d}s`, animationDelay: `${p.delay}s` }} />)}
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[rgb(var(--c-bg))]" />
    </div>
  );
}

/** The guest's Event pass (both themes follow the reference cards). */
function EventPass({ pass, show, reduced, tilt }: { pass: Pass; show: boolean; reduced: boolean; tilt: MotionValue<number> }) {
  const { event, reg, table, guestFull, venue } = pass;
  const photo = eventPhoto(event);
  const qr = reg ? ticketPayload(reg.id, reg.ticketCode) : `EVENTOPIA|${event.id}`;
  return (
    <div className="hero-pass-stage relative mx-auto flex w-full max-w-[600px] items-center justify-center py-6 sm:py-10 lg:py-0" style={{ perspective: 1600 }}>
      <motion.div aria-hidden className="absolute bottom-[2%] left-1/2 h-10 w-[56%] -translate-x-1/2 rounded-[50%] bg-black/20 blur-2xl dark:bg-black/70"
        initial={reduced ? false : { opacity: 0 }} animate={show ? { opacity: 1 } : undefined} transition={{ duration: 1.6, ease, delay: 0.5 }} />
      <motion.div style={reduced ? undefined : { rotateX: tilt }}>
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 46, rotateX: 16, rotateZ: -3 }}
          animate={show ? { opacity: 1, y: 0, rotateX: 0, rotateZ: 0 } : undefined}
          transition={{ duration: dur.cine, ease, delay: 0.5 }}
          className="hero-pass relative w-[min(320px,80vw)]" role="img" aria-label={`Sample event pass for ${event.title}, ${fmtDate(event.date, 'MMMM d')}`}
          data-testid="hero-pass">
          <div className="hero-pass-body relative overflow-hidden">
            <span aria-hidden className="hero-glint pointer-events-none absolute inset-y-0 left-0 z-10 w-full opacity-0" />
            <div className="hero-pass-photo relative h-[188px] overflow-hidden">
              <img src={photoSrc(photo, true)} alt="" className="h-full w-full object-cover" loading="eager" decoding="async" {...{ fetchpriority: 'high' }} />
              <span className="hero-pass-shade absolute inset-0" />
              <span className="hero-pass-chip absolute left-3.5 top-3.5 rounded-full px-3 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.12em]">Event pass</span>
              <div className="absolute inset-x-0 bottom-0 px-5 pb-4">
                <p className="font-display text-[1.32rem] leading-tight text-white [font-variation-settings:'SOFT'_60]">{event.title}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[0.75rem] text-white/85 dark:italic dark:text-white/60"><MapPin className="h-3.5 w-3.5 shrink-0 text-[#E2C9A5] dark:text-white/55" aria-hidden /><span className="truncate">{venue ?? 'Venue on your pass'}</span></p>
              </div>
            </div>
            <div className="px-5 pb-5 pt-4 dark:pt-1">
              <div className="hero-pass-grid grid grid-cols-3">
                <Field k="Date" v={fmtDate(event.date, 'MMM d')} />
                <Field k="Doors" v={fmtTime(event.startTime)} />
                <Field k="Table" v={table?.replace(/^Table\s*/i, '') || '—'} accent />
              </div>
              <div className="hero-pass-rule my-4" />
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="hero-pass-k">Guest</p>
                  <p className="hero-pass-name truncate">{guestFull}</p>
                  {reg?.ticketCode && <p className="hero-pass-code mt-0.5 truncate">{reg.ticketCode}</p>}
                </div>
                <span className="hero-pass-qr shrink-0 rounded-xl bg-white p-1.5"><QR value={qr} size={68} fg="#151717" bg="#FFFFFF" /></span>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}

function Field({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return (
    <div className="hero-pass-field">
      <p className="hero-pass-k">{k}</p>
      <p className={accent ? 'hero-pass-v hero-pass-accent' : 'hero-pass-v'}>{v}</p>
    </div>
  );
}
