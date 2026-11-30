import type { DbUser } from '../types';

declare global {
  namespace Express {
    interface Request {
      /** Populated by `authenticate` / `optionalAuth`. */
      user?: DbUser;
    }
  }
}

export {};
