import { Link } from 'react-router-dom';
import { ArrowUp } from 'lucide-react';
import { motion } from 'framer-motion';
import { Logo } from '@/components/brand/Logo';
import { useReducedMotionPref } from '@/animations/MotionProvider';
import { LANDING_NAV } from './Masthead';
import { ease } from './v3/kit';

/** Footer: the house, three quiet link columns, an honest note about the demo, and a giant outlined wordmark. */
export function Colophon() {
  const reduced = useReducedMotionPref();
  const col = 'text-[0.78rem] font-semibold uppercase tracking-[0.16em] text-gold-ink dark:text-champagne';
  const link = 'l-link text-[0.94rem]';
  return (
    <footer className="relative overflow-hidden border-t border-ink/[0.08]" style={{ paddingBottom: 'var(--safe-bottom)' }}>
      <div className="l-wrap grid gap-x-10 gap-y-12 pb-10 pt-20 md:grid-cols-12">
        <div className="md:col-span-5">
          <Logo size={28} />
          <p className="l-display mt-6 max-w-sm text-[1.6rem] leading-[1.25] tracking-[-0.01em]">Every gathering, <span className="l-accent">beautifully</span> hosted.</p>
          <p className="mt-5 max-w-sm text-[0.92rem] leading-[1.7] text-muted">
            Eventopia stores organizer accounts and event records in this browser. Invitation messages are kept in the local inbox and are not emailed.
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3 md:col-span-7">
          <div>
            <p className={col}>Explore</p>
            <ul className="mt-5 space-y-3">
              {LANDING_NAV.map((n) => <li key={n.id}><a href={`#${n.id}`} className={link}>{n.label}</a></li>)}
            </ul>
          </div>
          <div>
            <p className={col}>Guests</p>
            <ul className="mt-5 space-y-3">
              <li><Link to="/events" className={link}>Browse events</Link></li>
              <li><Link to="/guest/access" className={link}>Open my invitation</Link></li>
              <li><Link to="/status" className={link}>Check an application</Link></li>
              <li><Link to="/privacy" className={link}>Privacy</Link></li>
            </ul>
          </div>
          <div>
            <p className={col}>Hosts</p>
            <ul className="mt-5 space-y-3">
              <li><Link to="/login" className={link}>Sign in</Link></li>
              <li><Link to="/signup" className={link}>Create account</Link></li>
            </ul>
          </div>
        </nav>
      </div>
      <div className="l-wrap"><div className="flex flex-col-reverse items-start justify-between gap-4 border-t border-ink/[0.08] py-6 text-[0.84rem] text-muted sm:flex-row sm:items-center">
        <p>Set in Fraunces &amp; Plus Jakarta Sans · Ivory, Slate &amp; Champagne · Works offline</p>
        <a href="#top" className="group inline-flex items-center gap-2 font-semibold text-ink">
          Back to the top
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/[0.14] transition-[border-color,background-color] duration-500 group-hover:border-champagne group-hover:bg-champagne/10">
            <ArrowUp className="h-4 w-4 transition-transform duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)] group-hover:-translate-y-0.5" aria-hidden />
          </span>
        </a>
      </div></div>
      <motion.p aria-hidden className="l-wordmark pointer-events-none select-none whitespace-nowrap text-center text-[clamp(4rem,17vw,16rem)] [margin-bottom:-0.12em]"
        initial={reduced ? false : { opacity: 0, y: 60 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.3 }} transition={{ duration: 1.6, ease }}>
        EVENTOPIA
      </motion.p>
    </footer>
  );
}
