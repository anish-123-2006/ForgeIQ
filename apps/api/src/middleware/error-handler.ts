import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: 'Validation failed.', details: error.flatten().fieldErrors });
  }
  const dbCode = (error as { code?: string }).code;
  if (dbCode === '23505') return res.status(409).json({ error: 'A record with this value already exists.' });
  const status = Number((error as { status?: number }).status) || 500;
  const message = status >= 500 ? 'An unexpected server error occurred.' : (error as Error).message;
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: message });
};
