import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z, type ZodTypeAny } from 'zod';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Wrap async handlers so rejected promises reach the error middleware. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const ok = <T>(res: Response, data: T, status = 200) => res.status(status).json({ data });

export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(422, 'Validation failed', result.error.flatten());
  }
  return result.data;
}

/** `?flag=true` / `?flag=false` / `?flag=1` — avoids z.coerce.boolean() treating "false" as true. */
export const booleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

/** Turn a Supabase error into an API error. */
export function fail(error: { message: string; code?: string } | null, status = 400): never {
  if (error?.code === '23505') throw new ApiError(409, 'That record already exists.');
  if (error?.code === '23503') throw new ApiError(409, 'A referenced record does not exist.');
  throw new ApiError(status, error?.message ?? 'Database error');
}
