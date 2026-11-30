import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type Theme = 'light' | 'dark' | 'system';
interface UIState {
  theme: Theme;
  textScale: 'md' | 'lg' | 'xl';
  highContrast: boolean;
  reduceMotion: boolean;
  density: 'comfortable' | 'compact';
  /** Desktop sidebar kept open (pushes the page). Remembered per browser. */
  sidebarPinned: boolean;
  /** Per user: when the sidebar Alerts badge was last acknowledged (ISO). Only newer unread alerts count. */
  alertsSeen: Record<string, string>;
  /** AI Event Concierge chat panel. Not persisted. */
  conciergeOpen: boolean;
  set: (p: Partial<Omit<UIState, 'set'>>) => void;
}

/** User preferences — stored locally and transparently (see Settings). */
export const useUI = create<UIState>()(
  persist(
    (set) => ({
      theme: 'dark',
      textScale: 'md',
      highContrast: false,
      reduceMotion: false,
      density: 'comfortable',
      sidebarPinned: false,
      alertsSeen: {},
      conciergeOpen: false,
      set: (p) => set(p),
    }),
    {
      name: 'eventopia:ui', storage: createJSONStorage(() => localStorage),
      partialize: ({ set: _s, conciergeOpen: _c, ...rest }) => rest,
      // v3 (Nocturne): dark is the house style — everyone starts in dark once; light stays one tap away.
      version: 3,
      migrate: (persisted, from) => {
        const st = (persisted ?? {}) as Partial<UIState> & { theme?: string };
        if (from < 3 || (st.theme !== 'light' && st.theme !== 'dark' && st.theme !== 'system')) st.theme = 'dark';
        return st as UIState;
      },
    },
  ),
);
