import { COMMISSION_STATUSES } from '../models/Commission.js';
import { parseRange } from '../services/adminService.js';
import { addRate, changeStatus, listCommissions, listRates, rateProblem } from '../services/commissionService.js';
import { logStep } from '../services/stepLogService.js';
import { cleanText, maxPageSize, toInt } from '../utils/request.js';

const MAX_IDS = 500;
const bad = (res, message) => res.status(400).json({ success: false, message });

export const getCommissions = async (req, res) => {
  const { from, to, status } = req.query;
  // No dates means all dates, so old unpaid commissions are not missed.
  const range = from || to ? parseRange({ from, to }) : null;
  if ((from || to) && !range) return bad(res, 'Invalid date range.');
  if (status && !COMMISSION_STATUSES.includes(status)) return bad(res, 'Unknown status.');
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, maxPageSize(req.dashboardUser.role));
  const data = await listCommissions(range, {
    agentId: toInt(req.query.agentId, null, Number.MAX_SAFE_INTEGER), status, search: cleanText(req.query.search), page, size,
  });
  if (size > 100) {
    await logStep({ step: 'admin_commissions_exported', detail: { by: req.dashboardUser.id, from: from || null, to: to || null, rows: data.commissions.length } });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, ...data } });
};

export const postCommissionStatus = async (req, res) => {
  const { ids, status } = req.body ?? {};
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    return bad(res, `Choose 1 to ${MAX_IDS} commissions.`);
  }
  if (!COMMISSION_STATUSES.includes(status)) return bad(res, `Status must be one of: ${COMMISSION_STATUSES.join(', ')}.`);
  const result = await changeStatus([...new Set(ids)], status, cleanText(req.body.note, 255), req.dashboardUser);
  if (result.error) return res.status(result.httpStatus).json({ success: false, message: result.error });
  res.json({ success: true, data: result });
};

export const getCommissionRates = async (_req, res) => {
  const history = await listRates();
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { current: history[0] ?? null, history } });
};

export const postCommissionRates = async (req, res) => {
  const { agentRate, ddinRate } = req.body ?? {};
  const problem = rateProblem(agentRate, ddinRate);
  if (problem) return bad(res, problem);
  const [current] = await listRates();
  if (current?.agentRate === agentRate && current?.ddinRate === ddinRate) return bad(res, 'These rates are already in use.');
  await addRate(agentRate, ddinRate, req.dashboardUser.id);
  await logStep({
    step: 'commission_rates_changed',
    detail: { by: req.dashboardUser.id, before: current ? { agentRate: current.agentRate, ddinRate: current.ddinRate } : null, after: { agentRate, ddinRate } },
  });
  await getCommissionRates(req, res.status(201));
};
