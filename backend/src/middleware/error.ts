import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ApiError } from '../lib/http';

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: { message: `No route for ${req.method} ${req.path}` } });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = err instanceof ApiError ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Unexpected error';

  if (status >= 500) console.error('[api]', err);

  res.status(status).json({
    error: {
      message,
      ...(err instanceof ApiError && err.details ? { details: err.details } : {}),
    },
  });
};
