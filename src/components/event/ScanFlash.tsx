import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ScanFlashState { id: number; ok: boolean }

/**
 * Brief overlay played the moment a QR code is decoded. Rings expand out from a
 * check (or a cross for an unrecognised pass), then fade so the viewfinder is
 * clear again for the next guest.
 */
export function ScanFlash({ flash }: { flash: ScanFlashState | null }) {
  return (
    <AnimatePresence>
      {flash && (
        <motion.div key={flash.id} className="pointer-events-none absolute inset-0 z-[8] flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} aria-hidden>
          {[0, 0.16].map((delay) => (
            <motion.span key={delay} className={cn('absolute h-32 w-32 rounded-full border-4', flash.ok ? 'border-success' : 'border-danger')}
              initial={{ scale: 0.45, opacity: 0.95 }} animate={{ scale: 2.3, opacity: 0 }} transition={{ duration: 0.85, delay, ease: [0, 0, 0.2, 1] }} />
          ))}
          <motion.span className={cn('flex h-16 w-16 items-center justify-center rounded-full shadow-lift', flash.ok ? 'bg-success text-white' : 'bg-danger text-white')}
            initial={{ scale: 0, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ type: 'spring', stiffness: 460, damping: 18 }}>
            {flash.ok ? <CheckCircle2 className="h-8 w-8" /> : <XCircle className="h-8 w-8" />}
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Fire a flash and clear it shortly after. Returns the flash state to store. */
export function flashFor(ok: boolean): ScanFlashState {
  return { id: Date.now() + Math.random(), ok };
}
