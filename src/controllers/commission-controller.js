import { COMMISSION_STATUSES } from '../models/Commission.js';
import { kigaliDay, parseRange } from '../services/adminService.js';
import { AMOUNT_FIELDS, PAID_AS, ruleProblem, teamProblem } from '../services/commissionRules.js';
import {
  applyChanges, changeStatus, findRule, listCommissions, listPeople, listRates, listRules, saveRule, saveTeam,
} from '../services/commissionService.js';
import { logStep } from '../services/stepLogService.js';
import { cleanText, maxPageSize, toInt } from '../utils/request.js';

const MAX_IDS = 500;
const bad = (res, message) => res.status(400).json({ success: false, message });

export const getCommissions = async (req, res) => {
  const { from, to, status, role } = req.query;
  // No dates means all dates, so old unpaid commissions are not missed.
  const range = from || to ? parseRange({ from, to }) : null;
  if ((from || to) && !range) return bad(res, 'Invalid date range.');
  if (status && !COMMISSION_STATUSES.includes(status)) return bad(res, 'Unknown status.');
  if (role && !PAID_AS.includes(role)) return bad(res, 'Unknown role.');
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, maxPageSize(req.dashboardUser.role));
  const data = await listCommissions(range, {
    agentId: toInt(req.query.agentId, null, Number.MAX_SAFE_INTEGER), status, role, search: cleanText(req.query.search), page, size,
  });
  if (size > 100) {
    await logStep({ step: 'admin_commissions_exported', detail: { by: req.dashboardUser.id, from: from || null, to: to || null, rows: data.commissions.length } });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, ...data } });
};

// What each person is owed and has been paid.
export const getCommissionPeople = async (req, res) => {
  const { from, to } = req.query;
  const range = from || to ? parseRange({ from, to }) : null;
  if ((from || to) && !range) return bad(res, 'Invalid date range.');
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, maxPageSize(req.dashboardUser.role));
  const data = await listPeople(range, { search: cleanText(req.query.search), page, size });
  if (size > 100) {
    await logStep({ step: 'admin_commission_people_exported', detail: { by: req.dashboardUser.id, from: from || null, to: to || null, rows: data.people.length } });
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
  res.json({ success: true, data: { current: null, history } });
};

// Percentages are no longer used, so a change here would have no effect.
export const postCommissionRates = (_req, res) =>
  res.status(409).json({ success: false, message: 'Commissions are now fixed amounts per device. Change them in the commission rules.' });

export const getCommissionRules = async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: await listRules() });
};

const RULE_FIELDS = ['isActive', 'tierLimit', 'tierMode', 'volumeGroup', ...AMOUNT_FIELDS];
const pick = (from) => Object.fromEntries(RULE_FIELDS.filter((f) => from?.[f] !== undefined).map((f) => [f, from[f]]));

// Fields left out keep the value of the rule already in force on fromDate.
export const postCommissionRule = async (req, res) => {
  const device = cleanText(req.body?.device, 101);
  const { fromDate = kigaliDay(new Date()) } = req.body ?? {};
  const start = { device, fromDate, isActive: true, tierMode: 'all', volumeGroup: device, tcOnChampionSale: 0 };
  const before = device && !ruleProblem({ ...start, tierLimit: 0, ddinUpTo: 0, ddinAbove: 0, sellerAmount: 0, championAmount: 0, tcAmount: 0 })
    ? await findRule(device, fromDate) : null;
  const rule = { ...start, ...pick(before), ...pick(req.body) };
  const problem = ruleProblem(rule);
  if (problem) return bad(res, problem);
  await saveRule(rule, req.dashboardUser.id);
  await logStep({ step: 'commission_rule_changed', detail: { by: req.dashboardUser.id, before, after: rule } });
  res.status(201).json({ success: true, data: { rule, applied: await applyChanges() } });
};

export const putAgentTeam = async (req, res) => {
  const { role, championId = null, tcId = null, fromDate = kigaliDay(new Date()) } = req.body ?? {};
  const team = { userId: Number(req.params.id), role, championId, tcId, fromDate };
  const problem = teamProblem(team) ?? await saveTeam(team, req.dashboardUser.id);
  if (problem) return bad(res, problem);
  await logStep({ step: 'seller_team_changed', detail: { by: req.dashboardUser.id, ...team } });
  res.json({ success: true, data: { ...team, applied: await applyChanges() } });
};
