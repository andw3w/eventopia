import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { useToasts } from '@/store/toast';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/hooks/useMedia';
import { t as tr } from '@/animations/transitions';

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info, warning: AlertTriangle };
const COLORS = { success: 'text-success', error: 'text-danger', info: 'text-info', warning: 'text-warning' };

export function Toaster() {
  const { toasts, dismiss, pause, resume } = useToasts();
  // Phones: toasts drop in from the top edge. Desktop: they rise from the bottom-right corner.
  const desktop = useMediaQuery('(min-width: 768px)');
  const from = desktop ? 10 : -10;
  return (
    <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+var(--safe-top))] z-[90] flex flex-col items-center gap-2 px-3 md:inset-x-auto md:bottom-6 md:right-6 md:top-auto md:items-end">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = ICONS[t.tone];
          return (
            <motion.div
              key={t.id} layout="position"
              initial={{ opacity: 0, y: from }} animate={{ opacity: 1, y: 0, transition: tr.enter(0.22) }}
              exit={{ opacity: 0, x: desktop ? 24 : 0, y: desktop ? 0 : -8, transition: tr.exit(0.16) }}
              transition={{ layout: tr.layout }}
              role={t.tone === 'error' ? 'alert' : 'status'}
              onPointerEnter={() => pause(t.id)} onPointerLeave={() => resume(t.id)} onFocus={() => pause(t.id)} onBlur={() => resume(t.id)}
              className={cn('glass-elevated pointer-events-auto relative flex w-full max-w-sm items-start gap-3 overflow-hidden rounded-2xl border p-3.5 pr-2 shadow-lift', 'before:absolute before:inset-y-0 before:left-0 before:w-1', { success: 'before:bg-success', error: 'before:bg-danger', info: 'before:bg-info', warning: 'before:bg-warning' }[t.tone])}
            >
              <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', COLORS[t.tone])} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">{t.title}</p>
                {t.message && <p className="mt-0.5 text-[0.8rem] leading-snug text-muted">{t.message}</p>}
                {t.action && <button onClick={() => { t.action!.onClick(); dismiss(t.id); }} className="mt-1.5 text-[0.8rem] font-semibold text-gold-ink underline-offset-2 hover:underline">{t.action.label}</button>}
              </div>
              <button onClick={() => dismiss(t.id)} className="press flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface2 hover:text-ink" aria-label="Dismiss notification"><X className="h-4 w-4" /></button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
