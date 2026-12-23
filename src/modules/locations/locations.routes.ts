import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate } from '../../shared/middleware/auth.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';

const stateParamsSchema = z.object({ stateId: z.uuid() });

export const locationsRouter = Router();

locationsRouter.get(
  '/states',
  asyncHandler(async (_req, res) => {
    const states = await prisma.state.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true },
    });
    sendSuccess(res, { message: 'States retrieved', data: states });
  }),
);

locationsRouter.get(
  '/states/:stateId/lgas',
  validate(stateParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { stateId } = getValidated<{ stateId: string }>(req, 'params');
    const state = await prisma.state.findUnique({ where: { id: stateId }, select: { id: true } });
    if (!state) {
      throw new NotFoundError('State was not found', undefined, 'STATE_NOT_FOUND');
    }
    const lgas = await prisma.lga.findMany({
      where: { stateId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    sendSuccess(res, { message: 'LGAs retrieved', data: lgas });
  }),
);

locationsRouter.get(
  '/geocode',
  authenticate,
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      throw new BadRequestError('Query parameter "q" is required', undefined, 'VALIDATION_ERROR');
    }

    if (!env.GOOGLE_MAPS_API_KEY) {
      sendSuccess(res, {
        message: 'Geocoding is not configured',
        data: { predictions: [] },
      });
      return;
    }

    const url =
      'https://maps.googleapis.com/maps/api/place/autocomplete/json' +
      `?input=${encodeURIComponent(q)}&components=country:ng&key=${env.GOOGLE_MAPS_API_KEY}`;
    const response = await fetch(url);
    const body = (await response.json()) as { predictions?: unknown[]; status?: string };

    sendSuccess(res, {
      message: 'Geocoding results retrieved',
      data: { predictions: body.predictions ?? [], providerStatus: body.status ?? null },
    });
  }),
);
