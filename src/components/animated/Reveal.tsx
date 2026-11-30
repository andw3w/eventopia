import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ease } from '@/animations/transitions';

type Tag = 'div' | 'section' | 'article' | 'aside' | 'ul';

/**
 * Scroll-triggered reveal for major sections: fade + 12px rise, once.
 * The section is in the DOM and readable by assistive tech from the start; only its opacity animates.
 */
export function Reveal({ as = 'section', children, className, delay = 0, amount = 0.15, y = 12, ...rest }: { as?: Tag; children: ReactNode; className?: string; delay?: number; amount?: number; y?: number } & Record<string, unknown>) {
  const M = motion[as] as typeof motion.section;
  return (
    <M
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount, margin: '0px 0px -6% 0px' }}
      transition={{ duration: 0.32, ease: ease.enter as unknown as [number, number, number, number], delay }}
      className={className}
      {...rest}
    >
      {children}
    </M>
  );
}
