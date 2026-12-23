import type { RequestHandler } from 'express';
import { recoverSuccessfulRequest } from '../../modules/admin/admin-incident.service.js';

export const incidentRecovery: RequestHandler = (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode < 400) {
      void recoverSuccessfulRequest(req);
    }
  });
  next();
};
