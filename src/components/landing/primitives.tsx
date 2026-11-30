import { isTraveling } from './travel';
import { useEffect, useRef, useState, type ElementType, type ReactNode, type SVGProps } from 'react';
import { motion, useInView } from 'framer-motion';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { editorial } from '@/animations/transitions';
import { cn } from '@/lib/utils';

/**
 * Landing-page primitives for "The Evening, Composed".
 * Everything here animates transform/opacity (or SVG pathLength) only, and collapses to a static,
 * fully composed state under reduced motion.
 */

/** Headline whose lines rise out of a mask, staggered. Screen readers get one plain string. */
export function MaskedLines({ lines, as: Tag = 'h2', className, lineClassName, delay = 0, onMount = false, label, id }: {
  lines: ReactNode[]; as?: ElementType; id?: string; className?: string; lineClassName?: string; delay?: number; onMount?: boolean; label: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const reduced = useReducedMotionPref();
  const show = onMount || seen;
  return (
    <Tag ref={ref} id={id} className={className} aria-label={label}>
      {lines.map((l, i) => (
        <span key={i} aria-hidden className="block overflow-hidden pb-[0.2em] [margin-bottom:-0.2em]">
          <motion.span
            className={cn('block will-change-transform', lineClassName)}
            initial={reduced ? false : { y: '108%' }}
            animate={show || reduced ? { y: '0%' } : undefined}
            transition={{ duration: editorial.dur.slow, ease: editorial.ease, delay: delay + i * editorial.stagger.lines }}
          >
            {l}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

/** An SVG path that draws itself in. `when` lets a parent orchestrate it (defaults to on mount). */
export function DrawPath({ delay = 0, duration = editorial.dur.draw, when = true, ...props }: SVGProps<SVGPathElement> & { delay?: number; duration?: number; when?: boolean }) {
  const reduced = useReducedMotionPref();
  const { onAnimationStart: _a, onDrag: _b, onDragStart: _c, onDragEnd: _d, ...rest } = props;
  return (
    <motion.path
      {...(rest as object)}
      initial={reduced ? false : ({ pathLength: 0, opacity: 0 } as never)}
      animate={when || reduced ? ({ pathLength: 1, opacity: 1 } as never) : undefined}
      transition={{ pathLength: { duration, delay, ease: editorial.ease }, opacity: { duration: 0.2, delay } }}
    />
  );
}

/** Fade + rise on first view. */
export function Rise({ children, className, delay = 0, as = 'div', amount = 0.25 }: { children: ReactNode; className?: string; delay?: number; as?: 'div' | 'li' | 'article' | 'section' | 'p'; amount?: number }) {
  const reduced = useReducedMotionPref();
  const M = motion[as];
  return (
    <M className={className}
      initial={reduced ? false : { opacity: 0, y: editorial.rise }}
      whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount }}
      transition={{ duration: editorial.dur.base + 0.2, ease: editorial.ease, delay }}>
      {children}
    </M>
  );
}

/** Header state: scrolled past the top, and hidden while scrolling down (shown again on scroll up). */
export function useScrollChrome(threshold = 24) {
  const [state, setState] = useState({ scrolled: false, hidden: false, progress: 0 });
  useEffect(() => {
    let last = window.scrollY, raf = 0;
    const read = () => {
      raf = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - innerHeight;
      const delta = y - last;
      setState((s) => {
        const hidden = y < 200 || isTraveling() ? false : Math.abs(delta) < 6 ? s.hidden : delta > 0;
        const next = { scrolled: y > threshold, hidden, progress: max > 0 ? Math.min(1, y / max) : 0 };
        return next.scrolled === s.scrolled && next.hidden === s.hidden && Math.abs(next.progress - s.progress) < 0.002 ? s : next;
      });
      last = y;
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    addEventListener('scroll', on, { passive: true });
    return () => { removeEventListener('scroll', on); cancelAnimationFrame(raf); };
  }, [threshold]);
  return state;
}

/** Which landing section is under the masthead, and whether that spot is "night" (data-tone="night"). */
export function useSectionWatch(ids: string[], probeY = 40) {
  const [active, setActive] = useState<string | null>(null);
  const [night, setNight] = useState(false);
  const key = ids.join('|');
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      let cur: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= innerHeight * 0.35 && r.bottom > innerHeight * 0.35) cur = id;
      }
      setActive(cur);
      // tone probe: the topmost toned element under the masthead line (the masthead itself is ignored)
      const stack = document.elementsFromPoint(innerWidth / 2, probeY);
      const toned = stack.find((n) => !(n as HTMLElement).closest('[data-masthead]') && (n as HTMLElement).closest('[data-tone]'));
      setNight(((toned as HTMLElement | undefined)?.closest('[data-tone]') as HTMLElement | null)?.dataset.tone === 'night');
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    return () => { removeEventListener('scroll', on); removeEventListener('resize', on); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, probeY]);
  return { active, night };
}

/** True on devices with a fine pointer that can hover (desktop). Touch gets tap-first interactions. */
export function useFinePointer() {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(hover: hover) and (pointer: fine)');
    const on = () => setFine(mq.matches); on();
    mq.addEventListener('change', on); return () => mq.removeEventListener('change', on);
  }, []);
  return fine;
}
