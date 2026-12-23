import { Router } from 'express';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/index.js';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { verifyHmacSha512 } from '../../shared/utils/crypto.js';
import { storageService } from '../../shared/services/storage.service.js';

const PUBLIC_PREFIXES = ['avatars/', 'listings/', 'articles/', 'banners/', 'public/'];

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
};

export const filesRouter = Router();

filesRouter.get(
  /.*/,
  asyncHandler(async (req, res) => {
    const key = decodeURIComponent(req.path.replace(/^\/+/, ''));
    if (!key) {
      throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
    }

    const isPublic = PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix));

    if (!isPublic) {
      const providedSignature = typeof req.query.signature === 'string' ? req.query.signature : undefined;
      const expiresRaw = typeof req.query.expires === 'string' ? Number(req.query.expires) : Number.NaN;
      if (!providedSignature || !Number.isFinite(expiresRaw) || expiresRaw < Math.floor(Date.now() / 1000)) {
        throw new AppError('This file link is invalid or has expired', 403, 'FILE_LINK_INVALID');
      }
      const valid = verifyHmacSha512(
        env.JWT_ACCESS_SECRET,
        `${key}:${Math.floor(expiresRaw)}`,
        providedSignature,
      );
      if (!valid) {
        throw new AppError('Invalid file signature', 403, 'FILE_SIGNATURE_INVALID');
      }
    }

    const buffer = await storageService.read(key);
    const extension = key.split('.').pop()?.toLowerCase() ?? '';
    res.setHeader('Content-Type', CONTENT_TYPE_BY_EXT[extension] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', isPublic ? 'public, max-age=86400' : 'private, no-store');
    res.send(buffer);
  }),
);
