import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import { getMonitoringOverview } from './admin-monitoring.service.js';
import { getIncident, listIncidents, resolveIncident } from './admin-incident.service.js';
import {
  incidentIdParamsSchema,
  incidentListQuerySchema,
  incidentResolveSchema,
} from './admin-monitoring.validation.js';
import type { IncidentListQuery, IncidentResolveInput } from './admin-monitoring.validation.js';

export const adminMonitoringRouter = Router();

adminMonitoringRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'OPERATIONS'));

adminMonitoringRouter.get(
  '/monitoring/overview',
  asyncHandler(async (_req, res) => {
    const data = await getMonitoringOverview();
    sendSuccess(res, { message: 'Monitoring overview retrieved', data });
  }),
);

adminMonitoringRouter.get(
  '/monitoring/incidents',
  validate(incidentListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<IncidentListQuery>(req, 'query');
    const data = await listIncidents(query);
    sendSuccess(res, { message: 'Incidents retrieved', data, meta: data.meta });
  }),
);

adminMonitoringRouter.get(
  '/monitoring/incidents/:id',
  validate(incidentIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await getIncident(id);
    sendSuccess(res, { message: 'Incident retrieved', data });
  }),
);

adminMonitoringRouter.patch(
  '/monitoring/incidents/:id/resolve',
  validate(incidentIdParamsSchema, 'params'),
  validate(incidentResolveSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<IncidentResolveInput>(req, 'body');
    const data = await resolveIncident(adminContext(req), id, body.note);
    sendSuccess(res, { message: 'Incident resolved', data });
  }),
);
