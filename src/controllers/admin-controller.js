import { UniqueConstraintError } from 'sequelize';
import DashboardUser, { DASHBOARD_ROLES } from '../models/DashboardUser.js';
import { SELLER_ROLES } from '../services/commissionRules.js';
import { getAnalytics, listAgents, listSales, listStores, parseRange } from '../services/adminService.js';
import {
  USERNAME_RE, login, passwordProblem, setPassword, signDashboardToken, temporaryPassword, verifyPassword,
} from '../services/dashboardAuthService.js';
import { logStep } from '../services/stepLogService.js';
import { cleanText, maxPageSize, toInt } from '../utils/request.js';

const userView = (u) => ({
  id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, isActive: u.isActive,
  mustChangePassword: u.mustChangePassword, lockedUntil: u.lockedUntil, lastLoginAt: u.lastLoginAt,
  createdBy: u.createdBy, createdAt: u.createdAt,
});
const meView = (u) => ({ ...userView(u), canExport: u.role !== 'viewer' });
// Dashboard actions go to the step log; agentId stays NULL because these are not DDIN agents.
const audit = (req, step, detail = {}) => logStep({ step, detail: { by: req.dashboardUser?.id ?? null, ...detail } });

const rangeOr400 = (req, res) => {
  const range = parseRange(req.query);
  if (!range) res.status(400).json({ success: false, message: 'Invalid date range.' });
  return range;
};

// ── Sign-in ──
export const postLogin = async (req, res) => {
  const result = await login(req.body?.username, req.body?.password);
  if (result.error) {
    await logStep({ step: 'dashboard_login_failed', status: 'failed', detail: { username: cleanText(req.body?.username), status: result.status } });
    return res.status(result.status).json({ success: false, message: result.error });
  }
  await logStep({ step: 'dashboard_login', detail: { by: result.user.id } });
  res.json({ success: true, data: { token: signDashboardToken(result.user), user: meView(result.user) } });
};

export const postChangePassword = async (req, res) => {
  const user = req.dashboardUser;
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || !(await verifyPassword(currentPassword, user.passwordHash))) {
    return res.status(400).json({ success: false, message: 'Your current password is wrong.' });
  }
  const problem = passwordProblem(newPassword, user.username);
  if (problem) return res.status(400).json({ success: false, message: problem });
  if (await verifyPassword(newPassword, user.passwordHash)) {
    return res.status(400).json({ success: false, message: 'Choose a password different from the current one.' });
  }
  await setPassword(user, newPassword, { temporary: false });
  await audit(req, 'dashboard_password_changed');
  // Older tokens stop working, so give a fresh one.
  res.json({ success: true, data: { token: signDashboardToken(user), user: meView(user) } });
};

export const getMe = (req, res) => {
  res.json({ success: true, data: meView(req.dashboardUser) });
};

// ── Data ──
export const getAdminAnalytics = async (req, res) => {
  const range = rangeOr400(req, res);
  if (!range) return;
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: await getAnalytics(range) });
};

export const getAdminSales = async (req, res) => {
  const range = rangeOr400(req, res);
  if (!range) return;
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, maxPageSize(req.dashboardUser.role));
  const agentId = toInt(req.query.agentId, null, Number.MAX_SAFE_INTEGER);
  const { total, sales } = await listSales(range, {
    agentId, store: cleanText(req.query.store, 255), search: cleanText(req.query.search), page, size,
  });
  if (size > 100) await audit(req, 'admin_sales_exported', { from: range.from, to: range.to, rows: sales.length });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, total, sales, range: { from: range.from, to: range.to } } });
};

export const getAdminStores = async (_req, res) => {
  res.json({ success: true, data: await listStores() });
};

export const getAdminAgents = async (req, res) => {
  const { role } = req.query;
  if (role && ![...SELLER_ROLES, 'none'].includes(role)) return res.status(400).json({ success: false, message: 'Unknown role.' });
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, maxPageSize(req.dashboardUser.role));
  const { total, agents } = await listAgents({ search: cleanText(req.query.search), role, page, size });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, total, agents } });
};

// ── Users (admin only) ──
export const listDashboardUsers = async (_req, res) => {
  const users = await DashboardUser.findAll({ order: [['isActive', 'DESC'], ['role', 'ASC'], ['username', 'ASC']] });
  res.json({ success: true, data: users.map(userView) });
};

// Creates the user with a temporary password, shown once in the response.
export const addDashboardUser = async (req, res) => {
  const username = cleanText(req.body?.username).toLowerCase();
  const { role } = req.body ?? {};
  if (!USERNAME_RE.test(username)) {
    return res.status(400).json({ success: false, message: 'Username: 3 to 50 characters, using a-z, 0-9, dot, dash or underscore.' });
  }
  if (!DASHBOARD_ROLES.includes(role)) {
    return res.status(400).json({ success: false, message: `Role must be one of: ${DASHBOARD_ROLES.join(', ')}.` });
  }
  const password = temporaryPassword();
  const user = DashboardUser.build({
    username, role, name: cleanText(req.body.name, 255) || null, email: cleanText(req.body.email, 255) || null,
    createdBy: req.dashboardUser.id, passwordHash: 'pending', passwordChangedAt: new Date(),
  });
  try {
    await setPassword(user, password, { temporary: true });
  } catch (error) {
    if (error instanceof UniqueConstraintError) return res.status(409).json({ success: false, message: 'This username is taken.' });
    throw error;
  }
  await audit(req, 'dashboard_user_added', { userId: user.id, username, role });
  res.status(201).json({ success: true, data: { user: userView(user), temporaryPassword: password } });
};

const findUserOr404 = async (req, res) => {
  const id = toInt(req.params.id, null, Number.MAX_SAFE_INTEGER);
  const user = id && await DashboardUser.findByPk(id);
  if (!user) res.status(404).json({ success: false, message: 'User not found.' });
  return user;
};

export const updateDashboardUser = async (req, res) => {
  const user = await findUserOr404(req, res);
  if (!user) return;
  const changes = {};
  if (req.body?.role !== undefined) {
    if (!DASHBOARD_ROLES.includes(req.body.role)) return res.status(400).json({ success: false, message: 'Unknown role.' });
    changes.role = req.body.role;
  }
  if (req.body?.isActive !== undefined) {
    if (typeof req.body.isActive !== 'boolean') return res.status(400).json({ success: false, message: 'isActive must be true or false.' });
    changes.isActive = req.body.isActive;
  }
  if (req.body?.name !== undefined) changes.name = cleanText(req.body.name, 255) || null;
  if (req.body?.email !== undefined) changes.email = cleanText(req.body.email, 255) || null;
  // An admin cannot lock themselves out.
  if (user.id === req.dashboardUser.id && (changes.isActive === false || (changes.role && changes.role !== 'admin'))) {
    return res.status(400).json({ success: false, message: 'You cannot remove your own admin access.' });
  }
  const before = { role: user.role, isActive: user.isActive };
  await user.update(changes);
  await audit(req, 'dashboard_user_changed', { userId: user.id, before, after: { role: user.role, isActive: user.isActive } });
  res.json({ success: true, data: userView(user) });
};

// Gives a new temporary password, shown once, and signs the user out everywhere.
export const resetDashboardUserPassword = async (req, res) => {
  const user = await findUserOr404(req, res);
  if (!user) return;
  const password = temporaryPassword();
  await setPassword(user, password, { temporary: true });
  await audit(req, 'dashboard_password_reset', { userId: user.id });
  res.json({ success: true, data: { user: userView(user), temporaryPassword: password } });
};
