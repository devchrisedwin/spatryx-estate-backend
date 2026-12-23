import type { Request, RequestHandler } from 'express';
import type { AdminRole, UserRole } from '../../generated/prisma/enums.js';
import { ForbiddenError, UnauthorizedError } from '../errors/index.js';
import { verifyAdminAccessToken, verifyCustomerAccessToken } from '../utils/jwt.js';

export interface OpenApiAuthMetadata {
  scheme: 'customer' | 'admin';
  required: boolean;
  roles?: string[];
}

export type DocumentedAuthHandler = RequestHandler & {
  __openapiAuth?: OpenApiAuthMetadata;
};

function documentedAuth(handler: RequestHandler, metadata: OpenApiAuthMetadata): RequestHandler {
  (handler as DocumentedAuthHandler).__openapiAuth = metadata;
  return handler;
}

export function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export const authenticate: RequestHandler = documentedAuth(
  (req, _res, next) => {
    const token = getBearerToken(req);
    if (!token) {
      next(new UnauthorizedError('Authentication token is missing'));
      return;
    }

    try {
      const payload = verifyCustomerAccessToken(token);
      req.auth = { userId: payload.sub, role: payload.role, tokenId: payload.sid };
      next();
    } catch (error) {
      next(error);
    }
  },
  { scheme: 'customer', required: true },
);

export const optionalAuthenticate: RequestHandler = documentedAuth(
  (req, _res, next) => {
    const token = getBearerToken(req);
    if (!token) {
      next();
      return;
    }
    try {
      const payload = verifyCustomerAccessToken(token);
      req.auth = { userId: payload.sub, role: payload.role, tokenId: payload.sid };
    } catch {
      // Ignore invalid tokens for optional authentication.
    }
    next();
  },
  { scheme: 'customer', required: false },
);

export function requireRole(...roles: UserRole[]): RequestHandler {
  return documentedAuth(
    (req, _res, next) => {
      if (!req.auth) {
        next(new UnauthorizedError('Authentication required'));
        return;
      }
      if (roles.length > 0 && !roles.includes(req.auth.role)) {
        next(new ForbiddenError('You do not have permission to access this resource'));
        return;
      }
      next();
    },
    { scheme: 'customer', required: true, roles },
  );
}

export const authenticateAdmin: RequestHandler = documentedAuth(
  (req, _res, next) => {
    const token = getBearerToken(req);
    if (!token) {
      next(new UnauthorizedError('Admin authentication token is missing'));
      return;
    }

    try {
      const payload = verifyAdminAccessToken(token);
      req.admin = { adminId: payload.sub, role: payload.role, tokenId: payload.sid };
      next();
    } catch (error) {
      next(error);
    }
  },
  { scheme: 'admin', required: true },
);

export function requireAdminRole(...roles: AdminRole[]): RequestHandler {
  return documentedAuth(
    (req, _res, next) => {
      if (!req.admin) {
        next(new UnauthorizedError('Admin authentication required'));
        return;
      }
      if (roles.length > 0 && !roles.includes(req.admin.role)) {
        next(new ForbiddenError('Your admin role is not permitted to perform this action'));
        return;
      }
      next();
    },
    { scheme: 'admin', required: true, roles },
  );
}

export function requireCustomer(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.auth;
}
