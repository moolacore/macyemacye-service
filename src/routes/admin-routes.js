import express, { Router } from 'express';
import { authenticateDashboard, requireRole } from '../middleware/dashboardAccess.js';
import {
  addDashboardUser, getAdminAgents, getAdminAnalytics, getAdminSales, getAdminStores, getMe, listDashboardUsers,
  postChangePassword, postLogin, resetDashboardUserPassword, updateDashboardUser,
} from '../controllers/admin-controller.js';
import { getCommissionRates, getCommissions, postCommissionRates, postCommissionStatus } from '../controllers/commission-controller.js';

// Mounted at /api/macyemacye-admin. Uses the dashboard's own accounts, not DDIN logins.
const router = Router();
const body = express.json({ limit: '4kb' });

router.post('/auth/login', body, postLogin);

router.use(authenticateDashboard);
router.post('/auth/change-password', body, postChangePassword);
router.get('/me', getMe);
router.get('/analytics', getAdminAnalytics);
router.get('/sales', getAdminSales);
router.get('/stores', getAdminStores);
router.get('/agents', getAdminAgents);

const adminOnly = requireRole('admin');
router.get('/commissions', getCommissions);
router.post('/commissions/status', requireRole('admin', 'finance'), express.json({ limit: '16kb' }), postCommissionStatus);
router.get('/commissions/rates', getCommissionRates);
router.post('/commissions/rates', adminOnly, body, postCommissionRates);

router.get('/users', adminOnly, listDashboardUsers);
router.post('/users', adminOnly, body, addDashboardUser);
router.patch('/users/:id', adminOnly, body, updateDashboardUser);
router.post('/users/:id/reset-password', adminOnly, resetDashboardUserPassword);

export default router;
