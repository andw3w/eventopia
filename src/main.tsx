import React from 'react';
import ReactDOM from 'react-dom/client';
// Nocturne type: Fraunces (all axes — the SOFT axis gives the friendly, rounded serif) + Plus Jakarta Sans (warm geometric UI sans).
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import '@fontsource-variable/plus-jakarta-sans/wght-italic.css';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import 'lenis/dist/lenis.css';
import './styles/index.css';
import App from './App';
import { startBoot } from './boot';
import { installPressFX } from './animations/pressfx';
import { preloadLanding } from './routes/landing';
import { TransitionRouter } from './routes/TransitionRouter';
import { loadShell } from './routes/shell';

startBoot();
installPressFX();

const mount = () => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TransitionRouter>
      <App />
    </TransitionRouter>
  </React.StrictMode>,
);

// On "/", load the landing page's code first so its very first render is the real page (the pre-rendered
// HTML or the intro covers the wait) — no Suspense fallback, no skeleton, no second paint.
// Same for workspace URLs and the shell chunk (the intro covers the wait on a full load).
if (location.pathname === '/') preloadLanding().then(mount, mount);
else if (/^\/(admin|organizer)(\/|$)/.test(location.pathname)) loadShell().then(mount, mount);
else mount();
