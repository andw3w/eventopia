import { lazy, type ComponentType } from 'react';

/**
 * The landing page is code-split (it carries GSAP, which no other page needs) but must never show a
 * loading state. main.tsx preloads it before the first render on "/", and once the module is in memory
 * <Landing> renders it directly — React.lazy would otherwise suspend for one tick even on a cached chunk,
 * which is what used to flash a skeleton behind the intro.
 */
type Mod = { default: ComponentType };
let mod: Mod | null = null;
let pending: Promise<Mod> | null = null;

export function preloadLanding(): Promise<Mod> {
  pending ??= import('@/pages/Landing').then((m) => (mod = m), (err) => { pending = null; throw err; });
  return pending;
}

const LazyLanding = lazy(preloadLanding);

export function Landing() {
  const Page = mod?.default;
  return Page ? <Page /> : <LazyLanding />;
}
