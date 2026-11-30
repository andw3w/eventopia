import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X, AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useConfirmStore } from '@/store/confirm';
import { Button } from './Button';
import { overlay, modal, sheet, drawer } from '@/animations/variants';
import { useMediaQuery } from '@/hooks/useMedia';

const FOCUSABLE = 'a[href],button:not([disabled]),textarea,input:not([disabled]),select,[tabindex]:not([tabindex="-1"])';

function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const auto = el.querySelector<HTMLElement>('[data-autofocus]');
      (auto ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab' && ref.current) {
        const nodes = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open, onClose]);
  return ref;
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** On phones, complex flows open as a near-full-screen sheet */
  fullOnMobile?: boolean;
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md', fullOnMobile = true }: ModalProps) {
  const ref = useFocusTrap(open, onClose);
  const width = { sm: 'md:max-w-md', md: 'md:max-w-xl', lg: 'md:max-w-3xl', xl: 'md:max-w-5xl' }[size];
  const desktop = useMediaQuery('(min-width: 768px)');
  const titleId = useId();
  const descId = useId();
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-overlay flex items-end justify-center md:items-center md:p-6">
          <motion.div className="glass-overlay absolute inset-0" variants={overlay} initial="initial" animate="enter" exit="exit" onClick={onClose} aria-hidden />
          <motion.div
            ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descId : undefined} tabIndex={-1}
            variants={desktop ? modal : sheet} initial="initial" animate="enter" exit="exit"
            className={cn(
              'relative flex w-full flex-col overflow-hidden border border-line bg-surface shadow-lift outline-none',
              'rounded-t-3xl md:rounded-3xl', width,
              fullOnMobile ? 'max-h-[94dvh] md:max-h-[88dvh]' : 'max-h-[85dvh]',
            )}
          >
            <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-line md:hidden" aria-hidden />
            <div className="flex items-start justify-between gap-4 border-b border-line/70 px-5 pb-4 pt-3 md:px-6 md:pt-5">
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-xl font-semibold text-ink">{title}</h2>
                {description && <p id={descId} className="mt-1 text-sm text-muted">{description}</p>}
              </div>
              <button onClick={onClose} className="press -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface2 hover:text-ink" aria-label="Close dialog">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 md:px-6">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 bg-surface2/40 px-5 py-3.5 pb-[calc(0.875rem+var(--safe-bottom))] md:px-6 md:pb-3.5">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export interface DrawerProps { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; side?: 'right' | 'left' | 'bottom'; /** Panel width on the side variants. */ width?: string }

/** Side or bottom panel with a focus trap. Labelled by its heading; Esc and the scrim close it. */
export function Drawer({ open, onClose, title, description, children, footer, side = 'right', width = 'min(26rem,92vw)' }: DrawerProps) {
  const ref = useFocusTrap(open, onClose);
  const titleId = useId();
  const descId = useId();
  const bottom = side === 'bottom';
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-overlay">
          <motion.div className="glass-overlay absolute inset-0" variants={overlay} initial="initial" animate="enter" exit="exit" onClick={onClose} aria-hidden />
          <motion.aside
            ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descId : undefined} tabIndex={-1}
            variants={bottom ? sheet : drawer(side)} initial="initial" animate="enter" exit="exit"
            className={cn('absolute flex flex-col border-line bg-surface shadow-e3 outline-none',
              bottom ? 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-card border-t' : cn('top-0 h-full', side === 'right' ? 'right-0 border-l' : 'left-0 border-r'))}
            style={bottom ? undefined : { width, paddingTop: 'var(--safe-top)' }}
          >
            {bottom && <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />}
            <div className={cn('flex items-start justify-between gap-3 border-b border-line/70 px-5', bottom ? 'pb-3.5 pt-2' : 'py-4')}>
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-lg font-semibold">{title}</h2>
                {description && <p id={descId} className="mt-0.5 text-sm text-muted">{description}</p>}
              </div>
              <button type="button" onClick={onClose} className="press -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface2 hover:text-ink" aria-label="Close panel"><X className="h-5 w-5" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 px-5 py-3.5 pb-[calc(0.875rem+var(--safe-bottom))]">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Responsive panel: a bottom sheet on phones, a right-hand drawer from 768px. */
export function Sheet(props: Omit<DrawerProps, 'side'>) {
  const desktop = useMediaQuery('(min-width: 768px)');
  return <Drawer {...props} side={desktop ? 'right' : 'bottom'} />;
}

/**
 * Filters that adapt rather than shrink: inline on desktop (≥1024px); on smaller screens a
 * "Filters" button (showing the active count) opens them in a Sheet with Reset / Show results.
 */
export function FilterSheet({ children, activeCount = 0, onReset, resultCount, title = 'Filters', className }: { children: ReactNode; activeCount?: number; onReset?: () => void; resultCount?: number; title?: string; className?: string }) {
  const wide = useMediaQuery('(min-width: 1024px)');
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (wide) return <div role="group" aria-label={title} className={cn('flex flex-wrap items-center gap-2', className)}>{children}{onReset && activeCount > 0 && <Button variant="ghost" size="sm" onClick={onReset}>Reset</Button>}</div>;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog" className={className} icon={<SlidersHorizontal className="h-4 w-4" />}>
        {title}{activeCount > 0 && <span className="ml-0.5 rounded-full bg-brand px-1.5 text-[0.68rem] text-brand-ink tabular" aria-label={`${activeCount} active`}>{activeCount}</span>}
      </Button>
      <Sheet open={open} onClose={close} title={title}
        footer={<>{onReset && <Button variant="ghost" onClick={onReset} disabled={!activeCount}>Reset</Button>}<Button onClick={close}>{resultCount === undefined ? 'Done' : `Show ${resultCount} result${resultCount === 1 ? '' : 's'}`}</Button></>}>
        <div className="flex flex-col gap-4">{children}</div>
      </Sheet>
    </>
  );
}

export function ConfirmHost() {
  const { open, opts, close } = useConfirmStore();
  return (
    <Modal open={open} onClose={() => close(false)} title={opts?.title ?? ''} size="sm" fullOnMobile={false}
      footer={<>
        <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
        <Button variant={opts?.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)} data-autofocus>{opts?.confirmLabel ?? 'Confirm'}</Button>
      </>}
    >
      <div className="flex gap-3">
        {opts?.tone === 'danger' && <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger"><AlertTriangle className="h-5 w-5" /></span>}
        <p className="text-sm leading-relaxed text-muted">{opts?.message}</p>
      </div>
    </Modal>
  );
}
