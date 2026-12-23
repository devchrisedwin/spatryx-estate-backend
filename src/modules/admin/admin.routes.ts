import { Router } from 'express';
import { adminAuthRouter } from './admin-auth.routes.js';
import { adminStaffRouter } from './admin-staff.routes.js';
import { adminDashboardRouter } from './admin-dashboard.routes.js';
import { adminUsersRouter } from './admin-users.routes.js';
import { adminVerificationsRouter } from './admin-verifications.routes.js';
import { adminListingsRouter } from './admin-listings.routes.js';
import { adminServicesRouter } from './admin-services.routes.js';
import { adminBillingRouter } from './admin-billing.routes.js';
import { adminFinanceRouter } from './admin-finance.routes.js';
import { adminDealsRouter } from './admin-deals.routes.js';

export const adminRouter = Router();

adminRouter.use(adminAuthRouter);
adminRouter.use(adminStaffRouter);
adminRouter.use(adminDashboardRouter);
adminRouter.use(adminUsersRouter);
adminRouter.use(adminVerificationsRouter);
adminRouter.use(adminListingsRouter);
adminRouter.use(adminServicesRouter);
adminRouter.use(adminBillingRouter);
adminRouter.use(adminFinanceRouter);
adminRouter.use(adminDealsRouter);



import { adminSupportRouter } from './admin-support.routes.js';
import { adminContentRouter } from './admin-content.routes.js';

adminRouter.use(adminSupportRouter);
adminRouter.use(adminContentRouter);

import { adminReferenceRouter } from './admin-reference.routes.js';

adminRouter.use(adminReferenceRouter);

import { adminNotificationsRouter } from './admin-notifications.routes.js';
import { adminSettingsRouter } from './admin-settings.routes.js';
import { adminMonitoringRouter } from './admin-monitoring.routes.js';

adminRouter.use(adminNotificationsRouter);
adminRouter.use(adminSettingsRouter);
adminRouter.use(adminMonitoringRouter);
