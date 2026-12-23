import type { AdminAuthContext, CustomerAuthContext } from '../shared/types/auth.js';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: CustomerAuthContext;
      admin?: AdminAuthContext;
      rawBody?: Buffer;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}

export {};
